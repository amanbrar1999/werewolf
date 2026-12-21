const { POWERS, STEP_REMINDERS, assignGuardianWards } = require('./powers');
const { pickDeathStory } = require('./deathStories');
const { noteNarration } = require('./endSequence');
const { recordSecret, recordPublicEvent, compactEvents } = require('./log');
const {
  sleep, promptPause, closePromptPause, sampleRoleStepPause, sampleMediumStepPause, jitteredPause,
  living, wolves, awakeWolves, isAsleep, readsWerewolf, areAdjacent, isSilenced, isDrained,
  pushLog,
} = require('./util');

// The game engine: night sequence, deaths, votes, and win checks.
// `update` (from view.js) pushes each player's private state.
module.exports = function createEngine({ io, update }) {
  // Sound effects are broadcast to everyone and only ever mark public
  // events (phase changes, vote results, wins) — never hidden information.
  function emitSound(room, name) {
    // At game over only the winning party's end theme plays (Aman,
    // Dec 13): a dawn/night transition or any other effect from the
    // same resolution must not layer over it.
    if (room.phase === 'over' && !name.startsWith('win-')) return;
    for (const player of room.players)
      if (player.socket) io.to(player.socket).emit('sound', name);
    // Public events only, so the TV spectator hears them too.
    for (const socketId of room.spectators || [])
      io.to(socketId).emit('sound', name);
  }

  function emitSay(room, text) {
    // Broadcast to everyone; each client decides whether to speak it
    // (narrator toggle), so remote players can follow along by ear.
    // The line is also the TV spectator's narrator prompt: it was spoken
    // aloud to the whole room, so showing it leaks nothing. A stale night
    // unwinding after a leader restart must not speak into the lobby.
    if (['lobby', 'reveal'].includes(room.phase)) return;
    // Feed the server-coordinated game-over timing: the ending
    // spiel is scheduled for when this narration queue drains, so
    // narrator-off screens go black with the room, not before it.
    noteNarration(room, text);
    room.narratorPrompt = text;
    for (const player of room.players)
      if (player.socket) io.to(player.socket).emit('say', text);
    // Spoken to the whole room, so the TV spectator hears it too (its
    // narrator toggle defaults off to avoid double-speaking).
    for (const socketId of room.spectators || [])
      io.to(socketId).emit('say', text);
  }

  // Queue one public narrator announcement (Guardian save, vote
  // outcome, vote-stall reminder) without pausing game flow: the client
  // playback queue speaks lines in order. Rides the same 'say'
  // broadcast, so the per-device narrator toggle and vanilla-name
  // conversion apply, and dynamic name sentences fall back to TTS.
  function announce(room, text, { headline = true } = {}) {
    if (!text) return;
    // Dynamic announcements (deaths, vote outcomes, saves) are the TV
    // headline (Aman, Dec 13): the big sentence must show "X was killed
    // in the night" etc., not only the narrator's fixed dictation lines.
    // narratorPrompt alone can't do that — queued lines emitted in the
    // same tick (dawn news, then the death story) overwrite it before
    // the TV ever renders the announcement. The headline persists until
    // the next announcement; reminders opt out so they don't replace it.
    if (headline) room.announcement = text.trim();
    emitSay(room, text);
    update(room);
  }

  async function say(room, text, pause = promptPause) {
    emitSay(room, text);
    update(room);
    // A zero pause (death stories) must not yield to the event loop:
    // the next state transition (e.g. nightfall at the two-death cap)
    // belongs in the same tick as the announcement queueing.
    const wait = jitteredPause(pause);
    if (wait > 0) await sleep(wait);
  }

  // Death stories: one server-picked story per NIGHT death, whatever
  // the cause (Aman, Dec 13 playtest — a silver-bullet kill with no
  // story leaked that the wolves didn't do it, so story presence must
  // never distinguish night causes; vote/daytime deaths still get the
  // plain announcement, no story), spoken after the death
  // announcement itself.
  // Zero pause: lines queue on narrator devices (TV included, via the
  // same 'say' broadcast) behind the preceding announcement; the
  // server never waits for speech. Stories are spoken in pronoun
  // form (story.spoken) so they always play the chosen narrator
  // voice's pre-generated clip, never device TTS; the announcement
  // before them names the victim and the log keeps the name form.
  // Synchronous on purpose: say() emits before its first await.
  function announceDeathStories(room, stories, leadIn, { announceWinner = false } = {}) {
    // The lead-in names the dead (vote-out / daytime kill) — that is the
    // TV headline; the story/winner lines queued after it must not bury it.
    if (leadIn && leadIn.trim()) room.announcement = leadIn.trim();
    if (leadIn) say(room, leadIn, 0);
    for (const story of stories) if (story.spoken) say(room, story.spoken, 0);
    if (announceWinner && room.winner)
      say(room, room.winner.endsWith('.') ? room.winner : `${room.winner}.`, 0);
  }

  // Night-step reminders: while a night step is still open, re-prompt the
  // active role every REMINDER_MS (default 30s; <= 0 disables; tests set
  // a short interval). The reminder rides the same 'say' broadcast as the
  // wake/close lines, so it inherits the per-device narrator toggle,
  // vanilla-name conversion, and voice clips with no client change — and
  // any other 'say' listener (e.g. a TV/spectator narrator) hears it too.
  //
  // Leak analysis: the timer is armed unconditionally for every night
  // step — it does not depend on whether the holder is alive, spent,
  // drained, or even dealt. Dead/spent/absent steps auto-resolve within
  // the sampled pause (<= 8s), long before the first 30s reminder, so a
  // reminder can only fire when the step has already been publicly open
  // (wake line spoken, step in every client's state) for 30s. That
  // elapsed time is observable by the whole table anyway; the reminder
  // adds no information beyond it. The Hunter prompt gets no reminder;
  // open ballots have their own reminder below.
  function reminderMs() {
    const ms = Number(process.env.REMINDER_MS ?? 30000);
    return Number.isFinite(ms) ? ms : 30000;
  }

  function startNightReminder(room, step, reminder) {
    const ms = reminderMs();
    if (!reminder || !(ms > 0)) return () => {};
    const gen = room.gen || 0;
    const timer = setInterval(() => {
      if ((room.gen || 0) !== gen || room.phase !== 'night' || room.step !== step) {
        clearInterval(timer);
        return;
      }
      emitSay(room, reminder);
    }, ms);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  // Vote-stall reminder: while ballots are open (defense phase excluded —
  // ballots are not castable yet) and some eligible voter has not cast,
  // the narrator repeats every REMINDER_MS how many ballots are still
  // outstanding. Count only: never names (the vote panel's public
  // "Waiting on" list already shows those) and never choices, weights,
  // or the briber. Outstanding is recomputed at fire time over living
  // non-silenced voters, so a mid-vote Cutthroat strike or a cast ballot
  // is reflected in the next reminder; the timer is keyed to the
  // nomination object + generation, so resolution, dismissal, a
  // cancelled vote, nightfall, or a restart all stop it (resolveVote and
  // night() also clear it explicitly), and a new vote re-arms it.
  // "Awaiting votes." has a voice clip; the count sentence is TTS.
  function stopVoteReminder(room) {
    if (room.voteReminderTimer) clearInterval(room.voteReminderTimer);
    room.voteReminderTimer = null;
  }

  function startVoteReminder(room) {
    stopVoteReminder(room);
    const ms = reminderMs();
    const nomination = room.nomination;
    if (!(ms > 0) || !nomination?.started) return;
    const gen = room.gen || 0;
    const timer = setInterval(() => {
      if ((room.gen || 0) !== gen || room.phase !== 'vote' ||
          room.nomination !== nomination || !nomination.started) {
        clearInterval(timer);
        if (room.voteReminderTimer === timer) room.voteReminderTimer = null;
        return;
      }
      const outstanding = living(room)
        .filter(p => !isSilenced(room, p) && !(p.id in nomination.votes)).length;
      if (!outstanding) return; // ballot box full; resolution is imminent
      announce(room,
        `Awaiting votes. ${outstanding} ballot${outstanding === 1 ? '' : 's'} still to cast.`,
        { headline: false });
    }, ms);
    timer.unref?.();
    room.voteReminderTimer = timer;
  }

  function wolfParity(room, alive, w) {
    const wolfSide = w - alive.filter(p => p.power === 'vytlingwolf').length +
      alive.filter(p => p.allegiance === 'minion').length;
    const others = alive.filter(p =>
      !['werewolf', 'minion'].includes(p.allegiance) ||
      p.power === 'vytlingwolf').length;
    return wolfSide >= others;
  }

  // Every way a wolf can still die at parity: a wolf-side King Vraj
  // forced to vote yes; a silenced or Raven-marked wolf (the vote can
  // actually pass today); a living Pied Piper (charm win); a pending
  // Knight revenge; or a living non-wolf-side power that can kill or
  // swing a vote. Tanner is deliberately absent (see checkWin).
  function hasWolfKillPath(room, alive) {
    const wolfSide = p => ['werewolf', 'minion'].includes(p.allegiance);
    if (alive.some(p => wolfSide(p) && p.power === 'villageidiot')) return true;
    if (alive.some(p => p.allegiance === 'piedpiper')) return true;
    if (room.knightRevenge &&
      alive.some(p => p.id === room.knightRevenge.targetId)) return true;
    const silencedIds = new Set([
      ...(room.silences || []).map(s => s.id),
      ...(room.silencedId ? [room.silencedId] : []),
    ]);
    if (alive.some(p => p.allegiance === 'werewolf' && silencedIds.has(p.id)))
      return true;
    const markedIds = new Set([
      ...(room.ravenMarks || []),
      ...(room.ravenMark ? [room.ravenMark] : []),
    ]);
    if (alive.some(p => p.allegiance === 'werewolf' && markedIds.has(p.id)))
      return true;
    // An asleep wolf holding a village kill/vote power is also a path:
    // they believe they are village and may use it on a wolf.
    return alive.some(p => (!wolfSide(p) || isAsleep(p)) && (
      ['hunter', 'silencer', 'raven', 'knight', 'terrorist'].includes(p.power) ||
      (p.power === 'cutthroat' && !p.cutthroatUsed) ||
      (p.power === 'witch' && !p.witchUsed) ||
      (p.power === 'binibro' && !p.binibroUsed) ||
      (p.power === 'binillionaire' && !p.binillionaireUsed) ||
      room.silverBullets?.some(b => !b.spent && b.holderId === p.id)));
  }

  function checkWin(room) {
    const alive = living(room);
    // Everyone dead is a draw, whatever else the same death resolution
    // would have triggered (villager win, Angel, Tanner, ...). A win
    // already declared in an earlier resolution (phase 'over') stands.
    if (!alive.length && room.phase !== 'over') room.winner = 'Draw — everyone died';
    else if (room.winner) { room.phase = 'over'; return true; }
    const w = wolves(room).length;
    if (!alive.length) { /* draw set above */ }
    else if (alive.length === 1 && alive[0].power === 'whitewolf') room.winner = 'White Wolf wins';
    // Lovers is the harder win: it takes precedence over Pied Piper.
    else if (room.lovers && alive.length === 2 && alive.every(p => room.lovers.includes(p.id)))
      room.winner = 'Lovers win';
    else if (alive.some(p => p.allegiance === 'piedpiper') &&
      alive.every(p => p.allegiance === 'piedpiper' || room.charmed?.includes(p.id)))
      room.winner = 'Pied Piper wins';
    // Wolves-only endgame (lone Vytlingwolf, King-Vraj-wolf pair, ...):
    // no non-wolf remains to eliminate, so the wolves have won.
    else if (alive.length && alive.every(p => p.allegiance === 'werewolf'))
      room.winner = 'Werewolves win';
    // Piper + one wolf, uncharmed: Piper cannot win, wolves win. Piper +
    // a villager proceeds to night so the Piper can charm them.
    else if (alive.length === 2 && alive.some(p => p.allegiance === 'piedpiper') &&
      alive.some(p => p.allegiance === 'werewolf'))
      room.winner = 'Werewolves win';
    // Piper + one uncharmed villager-side player proceeds to night so
    // the Piper can charm them (ruling; ahead of the no-wolves win).
    else if (w === 0 && alive.length === 2 &&
      alive.some(p => p.allegiance === 'piedpiper') &&
      alive.some(p => ['villager', 'mason'].includes(p.allegiance))) { /* night */ }
    else if (w === 0) room.winner = 'Villagers win';
    else if (w === 1 && alive.length === 2 && alive.some(p =>
      p.allegiance === 'villager' && p.power === 'toughgirl')) room.winner = 'Villagers win';
    // Werewolves win once they match or outnumber everyone else — unless
    // a real path to kill a wolf remains. A lone Bodyguard against a
    // lone werewolf has none, so that game ends on the spot; likewise
    // wolf + Tanner (Aman, Dec 13): the Tanner cannot swing a parity
    // vote (yes votes cap at half the table) and has no night action,
    // so the wolf simply kills them — mathematically decided. A living
    // Pied Piper still blocks: they can charm the pack and win alone.
    else if (wolfParity(room, alive, w) && !hasWolfKillPath(room, alive))
      room.winner = 'Werewolves win';
    if (room.winner) {
      room.phase = 'over';
      recordPublicEvent(room, `${room.winner}.`);
      revealGameSummary(room);
    }
    return !!room.winner;
  }

  // Why the game ended, in plain lines for the end summary (phones +
  // TV). Every faction gets its actual win condition with the names
  // and numbers that satisfied it — a Pied Piper win must show the
  // charm progression, not just "Pied Piper wins" (Aman, Dec 13).
  function winExplanation(room) {
    const winner = room.winner || '';
    const alive = living(room);
    const names = list => list.map(p => p.name).join(', ');
    const fate = name => {
      const d = (room.timeline || []).find(t => t.player === name);
      if (!d) return 'survived';
      return d.cause === 'Village vote'
        ? `voted out Day ${d.round}` : `died ${d.phase === 'night' ? 'Night' : 'Day'} ${d.round} (${d.cause})`;
    };
    const lines = [];
    if (winner.includes('Pied Piper')) {
      const piper = room.players.find(p => p.allegiance === 'piedpiper');
      const charmedAlive = alive.filter(p => p !== piper);
      lines.push(`${piper?.name || 'The Pied Piper'} the Pied Piper wins alone: ` +
        `every other living player is charmed (${names(charmedAlive) || 'nobody else remains'}).`);
      for (const c of room.charmHistory || [])
        lines.push(`Night ${c.night}: charmed ${c.targets.map(t =>
          c.again?.includes(t) ? `${t} (again)` : t).join(' and ')}.`);
      const deadCharmed = room.players.filter(p => !p.alive && room.charmed?.includes(p.id));
      if (deadCharmed.length)
        lines.push(`Charmed along the way but did not survive: ${names(deadCharmed)}.`);
    } else if (winner.includes('Tanner')) {
      const tanner = room.players.find(p => p.allegiance === 'tanner');
      const voted = (room.timeline || []).some(d =>
        d.player === tanner?.name && d.cause === 'Village vote');
      lines.push(voted
        ? `${tanner.name} the Tanner wins alone: the village voted them out — exactly what a Tanner wants.`
        : `${tanner?.name || 'The Tanner'} the Tanner wins alone: the Shyamster explicitly revealed them.`);
    } else if (winner.includes('Angel')) {
      const angel = room.players.find(p => p.power === 'angel');
      lines.push(`${angel?.name || 'The Angel'} the Angel wins alone: ` +
        `they died in the first round (${angel ? fate(angel.name) : 'first round'}).`);
    } else if (winner.includes('Lovers')) {
      const lovers = (room.lovers || [])
        .map(id => room.players.find(p => p.id === id)).filter(Boolean);
      lines.push(`${names(lovers)} win together: Cupid's lovers are the last two players standing.`);
    } else if (winner.includes('White Wolf')) {
      lines.push(`${alive[0]?.name || 'The White Wolf'} the White Wolf wins alone: ` +
        'they are the last player standing, pack included.');
    } else if (winner.includes('Draw')) {
      lines.push('Nobody wins: every player died in the same resolution.');
      const last = (room.timeline || []).slice(-3);
      if (last.length) lines.push(`Last to fall: ${last.map(d => `${d.player} (${d.cause})`).join(', ')}.`);
    } else if (winner.includes('Werewolves')) {
      const wolfSide = alive.filter(p => ['werewolf', 'minion'].includes(p.allegiance));
      const others = alive.filter(p => !wolfSide.includes(p));
      if (!others.length)
        lines.push(`Only werewolves remain standing (${names(alive)}); there is nobody left to eliminate.`);
      else if (alive.length === 2 && others.some(p => p.allegiance === 'piedpiper'))
        lines.push(`Pied Piper + one werewolf: the Piper cannot charm their way out, so the werewolves win (${names(wolfSide)} over ${names(others)}).`);
      else
        lines.push(`The werewolves match or outnumber everyone else — ` +
          `${wolfSide.length} wolf-side (${names(wolfSide)}) vs ${others.length} other (${names(others)}) — ` +
          'and the village has no remaining way to kill a wolf, so the outcome is decided.');
    } else if (winner.includes('Villagers')) {
      const wolfList = room.players.filter(p => p.allegiance === 'werewolf');
      const wolfAlive = wolfList.filter(p => p.alive);
      if (wolfAlive.length)
        lines.push(`Villagers win: the last werewolf (${names(wolfAlive)}) is left ` +
          'one-on-one with the Tough Girl, whose delayed death leaves the village standing.');
      else
        lines.push(`Villagers win: every werewolf has been eliminated — ` +
          `${wolfList.map(w => `${w.name} (${fate(w.name)})`).join(', ') || 'no werewolves remained'}.`);
      const minionAlive = alive.filter(p => p.allegiance === 'minion');
      if (minionAlive.length)
        lines.push(`The Minion (${names(minionAlive)}) survives, but with no werewolves left the village still wins.`);
    } else if (winner.includes('ended by the party leader')) {
      lines.push('The party leader ended the game early, so no faction wins. Cards are revealed below.');
    } else if (winner) {
      lines.push(`${winner}.`);
    }
    // Sleeping Wolf progression: who started asleep and when they woke
    // (or died still asleep) — part of how the game was decided.
    for (const p of room.players.filter(p => p.startedAsleep))
      lines.push(p.wokeNight
        ? `${p.name} started as a sleeping wolf and woke on Night ${p.wokeNight}.`
        : `${p.name} was a sleeping wolf who never woke (${fate(p.name)}).`);
    return { headline: winner, lines };
  }

  function revealGameSummary(room) {
    if (room.gameSummary) return;
    const winner = room.winner || '';
    // Guardian Angel overlay: each Guardian whose ward is alive at game
    // end additionally wins, whatever faction won and even if the
    // Guardian is dead. A draw (or a leader-ended game, which has no
    // faction winner) grants no Guardian Angel win.
    const guardianAngelWins = (!winner || winner.includes('Draw') ||
        winner.includes('ended by the party leader')) ? []
      : room.players
        .filter(p => p.power === 'guardianangel' && p.guardianWardId)
        .map(guardian => ({ guardian, ward: room.players.find(p => p.id === guardian.guardianWardId) }))
        .filter(({ ward }) => ward?.alive)
        .map(({ guardian, ward }) => ({ guardian: guardian.name, ward: ward.name }));
    room.guardianAngelWins = guardianAngelWins;
    for (const { guardian, ward } of guardianAngelWins)
      recordPublicEvent(room,
        `Key moment: ${guardian} the Guardian Angel additionally wins — their ward ${ward} survived to the end.`,
        { key: true });
    emitSound(room,
      winner.includes('Tanner') ? 'win-tanner' :
      winner.includes('Pied Piper') ? 'win-piper' :
      winner.includes('Angel') ? 'win-angel' :
      winner.includes('Lovers') ? 'win-lovers' :
      winner.includes('White Wolf') ? 'win-whitewolf' :
      winner.includes('Draw') ? 'win-draw' :
      winner.includes('Werewolves') ? 'win-werewolves' : 'win-villagers');
    room.gameSummary = {
      cards: room.players.map(player => ({
        player: player.name,
        allegiance: player.allegiance,
        power: player.power,
        powerName: player.power ? (POWERS[player.power]?.name || player.power) + (player.isVyshnanator ? ' (Vyshnanator)' : '') : null,
        alive: player.alive,
        startedAsleep: player.startedAsleep || undefined,
        wokeNight: player.wokeNight || undefined,
      })),
      timeline: room.timeline || [],
      votes: room.voteHistory || [],
      guardianAngelWins,
      winExplanation: winExplanation(room),
      charms: room.charmHistory || [],
      charmedLiving: living(room)
        .filter(p => room.charmed?.includes(p.id)).map(p => p.name),
      events: compactEvents(room.playByPlay),
    };
  }

  function bearDetectsWolf(room) {
    // Judged on the daybreak state: the circle of living players closes up
    // over empty seats, so a Bear's neighbors are the nearest living players
    // on either side after that night's deaths have been resolved.
    const seats = [...room.players].filter(p => p.alive).sort((a, b) => a.seat - b.seat);
    if (seats.length < 2) return false;
    return seats.some((player, index) => {
      if (player.power !== 'bear' || (room.silences?.some(s => s.id === player.id) || room.silencedId === player.id) || isDrained(room, player)) return false;
      const left = seats[(index - 1 + seats.length) % seats.length];
      const right = seats[(index + 1) % seats.length];
      return [left, right].some(player => readsWerewolf(player, room));
    });
  }

  async function runAutomaticStep(room, step, wake, close, reminder) {
    await say(room, wake);
    room.step = step;
    const stopReminder = startNightReminder(room, step,
      reminder ?? POWERS[step]?.reminder);
    if (step === 'masons') {
      room.masonsRevealed = true;
      if (room.settings.masons) {
        const names = room.players.filter(p => p.allegiance === 'mason').map(p => p.name);
        recordSecret(room, `Night ${room.nightNumber}: Masons ${names.join(' and ')} recognized each other.`);
      }
    }
    update(room);
    // Give the role time to look, with the same sampled pause used for
    // every other step so duration never reveals who is acting.
    await sleep(sampleRoleStepPause());
    stopReminder();
    room.step = null;
    update(room);
    await say(room, close, closePromptPause);
  }

  // `silent`: the step is guaranteed no-act by a public rule (silver
  // bullet holder on night one — the bullet was just given and cannot
  // fire until night two; White Wolf on odd nights). The narrator does
  // not call anyone (Aman, Dec 13), but the step still gets its full
  // sampled pause so night length/timing leaks nothing.
  async function runStep(room, step, wake, close, someoneAwake, reminder, { silent = false } = {}) {
    if (!silent) await say(room, wake);
    room.step = step;
    // Armed before knowing whether anyone can act, and reset by clearing
    // on step exit — the next step arms its own fresh interval.
    const stopReminder = silent ? () => {} : startNightReminder(room, step,
      reminder ?? POWERS[step]?.reminder ??
        (POWERS[step] ? `${POWERS[step].name}, make your choice.` : null));
    const done = new Promise(r => (room.done = r));
    update(room);
    // Hold every role call open for a sampled human-like duration,
    // including dead, spent, drained, and absent roles, so a step where
    // nobody acts is indistinguishable from one where somebody does.
    const artificialPause = sleep(step === 'medium'
      ? sampleMediumStepPause() : sampleRoleStepPause());
    await Promise.all([someoneAwake && !silent ? done : Promise.resolve(), artificialPause]);
    stopReminder();
    room.step = null;
    update(room);
    if (!silent) await say(room, close, closePromptPause);
  }

  function loverDeathPending(room) {
    if (!room.lovers) return false;
    const lovers = room.lovers.map(id => room.players.find(p => p.id === id));
    return lovers.some(p => p && !p.alive) && lovers.some(p => p && p.alive);
  }

  function recordDeath(room, player, cause) {
    room.timeline = room.timeline || [];
    room.timeline.push({ round: room.nightNumber || 0,
      phase: room.phase === 'night' ? 'night' : 'day',
      player: player.name, allegiance: player.allegiance,
      power: player.power, cause });
  }

  async function resolveDeaths(room, deaths, afterDeaths = async () => {}) {
    const gen = room.gen || 0;
    const stale = () => (room.gen || 0) !== gen;
    const hunterQueue = [];
    const terroristQueue = [];
    const killed = [];
    // Guardian Angel heal: negates the ward's first death from any cause
    // (night kill, vote, chain, broken heart, ...). Only the ward is
    // saved — everyone else in the same chain still dies. The heal is
    // automatic and works even if the Guardian is dead, drained, or
    // silenced. If several Guardians guard the same ward, one heal is
    // spent per death attempt. The public line never names the Guardian.
    room.lastGuardianSaves = [];
    // One death story per NIGHT death, any cause (Aman, Dec 13 —
    // gating on the werewolf cause leaked that a story-less night
    // kill wasn't the wolves' work). Every night cause gets one:
    // wolf pack, Witch, silver bullet, White Wolf, Kamikaze, Hunter /
    // Terrorist / broken-heart chains resolved at night, delayed
    // Tough Girl, rusty sword, Village Drunk penalty, ... Daytime and
    // vote deaths (including their chains) get the plain announcement
    // with no story in the log or narration. The phase is captured
    // here: night() resolves deaths while phase is still 'night'
    // (dawn flips it inside afterDeaths), and every daytime caller
    // (vote, Cutthroat, Vishvegas, Mason word) resolves in day/vote.
    // Entries still record every death's message for the caller's
    // announcement lead-in; text/spoken are null without a story.
    const atNight = room.phase === 'night';
    const stories = [];
    const noteDeath = (player, message) => {
      const story = atNight
        ? pickDeathStory(room, player.name) : { text: null, spoken: null };
      stories.push({ name: player.name, ...story, message: message || null });
      return story.text;
    };
    const savedThisResolution = new Set();
    const guardianSave = (player, cause) => {
      const guardian = room.players.find(p => p.power === 'guardianangel' &&
        p.guardianWardId === player.id && !p.guardianHealUsed);
      if (!guardian) return false;
      guardian.guardianHealUsed = true;
      player.guardianSavedCount = (player.guardianSavedCount || 0) + 1;
      savedThisResolution.add(player.id);
      room.lastGuardianSaves.push({ guardianId: guardian.id, wardId: player.id, wardName: player.name });
      pushLog(room, `A guardian angel saved ${player.name}.`);
      // Daytime saves are announced aloud (no death, so no death story
      // lead-in covers them); night saves are named in the dawn news.
      if (room.phase !== 'night') announce(room, `A guardian angel saved ${player.name}.`);
      recordPublicEvent(room, `A guardian angel saved ${player.name}.`);
      recordSecret(room,
        `Key moment: Guardian Angel ${guardian.name}'s heal saved their ward ${player.name} from ${cause || 'death'}.`,
        { key: true });
      emitSound(room, 'guardian-save');
      return true;
    };
    for (const death of deaths) {
      const player = room.players.find(p => p.id === death.id && p.alive);
      if (!player) continue;
      if (guardianSave(player, death.cause)) {
        player.toughGirlWounded = false;
        continue;
      }
      player.alive = false;
      player.toughGirlWounded = false;
      killed.push(player.name);
      recordDeath(room, player, death.cause || 'Unknown');
      recordSecret(room, `${player.name} died${death.cause ? ` from ${death.cause}` : ''}.`);
      const message = death.message === false ? null
        : death.message || `${player.name} was killed in the night.`;
      const story = noteDeath(player, message);
      if (message) pushLog(room, story ? `${message} ${story}` : message);
      if (player.power === 'hunter') hunterQueue.push(player.id);
      if (player.power === 'terrorist') terroristQueue.push(player.id);
    }
    room.pendingHunter = null;
    update(room);

    while (!stale() && (hunterQueue.length || terroristQueue.length || loverDeathPending(room))) {
      if (!hunterQueue.length && terroristQueue.length) {
        const bomberId = terroristQueue.shift();
        const bomber = room.players.find(p => p.id === bomberId);
        // Nearest living neighbors on each side (circle closes over
        // empty seats, like Bear/Fox).
        const seats = [...room.players].filter(p => p.alive || p === bomber)
          .sort((a, b) => a.seat - b.seat);
        const index = seats.indexOf(bomber);
        const neighbors = [...new Set([seats[(index - 1 + seats.length) % seats.length],
          seats[(index + 1) % seats.length]])].filter(p => p.alive && p !== bomber);
        for (const neighbor of neighbors) {
          if (guardianSave(neighbor, `Terrorist explosion (${bomber.name})`)) {
            neighbor.toughGirlWounded = false;
            continue;
          }
          neighbor.alive = false;
          neighbor.toughGirlWounded = false;
          killed.push(neighbor.name);
          recordDeath(room, neighbor, `Terrorist explosion (${bomber.name})`);
          const message = `${neighbor.name} was caught in ${bomber.name}'s explosion.`;
          const story = noteDeath(neighbor, message);
          pushLog(room, story ? `${message} ${story}` : message);
          recordSecret(room, `${neighbor.name} died in Terrorist ${bomber.name}'s explosion.`);
          if (neighbor.power === 'hunter') hunterQueue.push(neighbor.id);
          if (neighbor.power === 'terrorist') terroristQueue.push(neighbor.id);
        }
        if (neighbors.length) emitSound(room, 'shot');
        update(room);
        continue;
      }
      if (!hunterQueue.length) {
        const partner = room.players.find(p => room.lovers.includes(p.id) && p.alive);
        if (!partner) break;
        // A ward whose own death was just negated in this same resolution
        // does not immediately die of a broken heart from a lover who
        // died in the same batch — the heal covers that resolution.
        if (savedThisResolution.has(partner.id)) break;
        if (guardianSave(partner, 'Broken heart (lover died)')) {
          partner.toughGirlWounded = false;
          update(room);
          continue;
        }
        partner.alive = false;
        partner.toughGirlWounded = false;
        killed.push(partner.name);
        recordDeath(room, partner, 'Broken heart (lover died)');
        const message = `${partner.name} died of a broken heart.`;
        const story = noteDeath(partner, message);
        pushLog(room, story ? `${message} ${story}` : message);
        recordSecret(room, `${partner.name} died of a broken heart after their lover died.`);
        if (partner.power === 'hunter') hunterQueue.push(partner.id);
        if (partner.power === 'terrorist') terroristQueue.push(partner.id);
        update(room);
        continue;
      }
      const hunterId = hunterQueue.shift();
      const hunter = room.players.find(p => p.id === hunterId);
      if (!hunter || hunter.alive || !living(room).length) continue;
      room.pendingHunter = hunterId;
      room.step = 'hunter';
      const hunterChoice = new Promise(resolve => { room.done = resolve; });
      update(room);
      await say(room, 'The Hunter, choose one player to take with you.');
      const targetId = await hunterChoice;
      if (stale()) return killed;
      room.done = null;
      room.pendingHunter = null;
      room.step = null;
      const target = room.players.find(p => p.id === targetId && p.alive);
      if (!target) continue;
      if (guardianSave(target, `Hunter shot (${hunter.name})`)) {
        target.toughGirlWounded = false;
        update(room);
        continue;
      }
      target.alive = false;
      target.toughGirlWounded = false;
      killed.push(target.name);
      recordDeath(room, target, `Hunter shot (${hunter.name})`);
      emitSound(room, 'shot');
      const message = room.phase === 'night' ? `${target.name} was killed in the night.` : `${target.name} was taken by the Hunter.`;
      const story = noteDeath(target, message);
      pushLog(room, story ? `${message} ${story}` : message);
      recordSecret(room, `${hunter.name} the Hunter took ${target.name} with them.`);
      recordSecret(room, `${target.name} died from the Hunter's shot.`);
      if (target.power === 'hunter') hunterQueue.push(target.id);
      if (target.power === 'terrorist') terroristQueue.push(target.id);
      update(room);
    }

    room.pendingHunter = null;
    room.step = null;
    const angel = room.players.find(p => p.power === 'angel' && !p.alive);
    if (angel && room.nightNumber === 1 && killed.includes(angel.name) && !room.winner && living(room).length) {
      room.winner = `${angel.name} the Angel wins`;
      recordPublicEvent(room, `${angel.name} was the Angel and wins by dying in the first round.`);
    }
    if (stale()) return killed;
    await afterDeaths(killed, stories);
    if (room.winner && room.phase !== 'over') {
      room.phase = 'over';
      revealGameSummary(room);
      update(room);
    }
    return killed;
  }

  async function night(room) {
    stopVoteReminder(room);
    const gen = room.gen || 0;
    const stale = () => (room.gen || 0) !== gen;
    Object.assign(room, { phase: 'night', step: null, nomination: null, nominations: [], lastVote: null, picks: {},
      nightDeaths: [], nightSave: false, silencedId: null, silences: [], drainedId: null, drainedIds: [], distractions: [], protectedId: null, protectedIds: [], ravenMark: null, ravenMarks: [],
      wolfChat: [], alphaConverts: [], alphaResult: null, nightNumber: (room.nightNumber || 0) + 1 });
    // A Vyshnanator copy is dormant through night one and day one; the
    // stolen power wakes when night two begins (Aman, Dec 13).
    if (room.nightNumber >= 2) {
      for (const p of room.players) {
        if (p.isVyshnanator && p.power === 'vyshnanator' &&
            p.vyshnanated && p.vyshnanated !== 'none') {
          p.power = p.vyshnanated;
          recordSecret(room, `Night ${room.nightNumber}: Vyshnanator ${p.name}'s copied ${p.power} power wakes.`);
        }
      }
    }
    // Sleeping Wolf: one random living asleep wolf wakes at the start
    // of each night, silently — no narrator line and no extra step, so
    // timing/wording cannot leak who or how many remain asleep (a wake
    // announcement would also leak that an asleep wolf is still alive).
    // Their phone flips with the ordinary nightfall update; they join
    // the pack step tonight. The pack kills only once someone is awake
    // (Aman, Dec 15) — with a wake every night, that means the pack is
    // live from the first night a wolf survives to, but only awake
    // wolves pick, chat, and see each other; asleep wolves are not
    // shown to the pack and may even be picked as the victim.
    const asleepWolves = living(room).filter(isAsleep);
    if (asleepWolves.length) {
      const waking = asleepWolves[Math.floor(Math.random() * asleepWolves.length)];
      waking.asleep = false;
      waking.wokeNight = room.nightNumber;
      recordSecret(room, `Night ${room.nightNumber}: Key moment: Sleeping wolf ${waking.name} woke up and learned they are a werewolf.`, { key: true });
    }
    assignGuardianWards(room);
    recordPublicEvent(room, `Night ${room.nightNumber} begins.`);
    update(room);
    emitSound(room, 'night');
    await say(room, 'Night falls. Everyone, close your eyes.');
    // The Distractor is called FIRST every night, ahead of the pack,
    // Cupid, and the Vyshnanator, so the distraction is in place before
    // anyone else acts. Called even after the holder dies, like every
    // selected power, so the prompt sequence leaks nothing.
    if (room.settings.powers.distractor) {
      const awake = living(room).some(p => p.power === 'distractor' && !p.isVyshnanator);
      recordSecret(room, `Night ${room.nightNumber}: Distractor were called; the role step was given its full pause${awake ? ' and an eligible living holder could act' : ''}.`);
      await runStep(room, 'distractor', POWERS.distractor.wake,
        POWERS.distractor.sleep, awake);
      if (stale()) return;
    }
    const firstNightNoKill = room.nightNumber === 1 && room.settings.firstNightKill === false;
    if (firstNightNoKill) {
      room.wolfReady = {};
      await runStep(room, 'wolves',
        'Werewolves, open your eyes and recognize your pack. There is no kill on the first night. Tap ready when you know your pack.',
        'Werewolves, close your eyes.', awakeWolves(room).length > 0, STEP_REMINDERS.wolvesReady);
    } else {
      await runStep(room, 'wolves', 'Werewolves, open your eyes and choose a victim.',
        'Werewolves, close your eyes.', awakeWolves(room).length > 0, STEP_REMINDERS.wolves);
    }
    if (stale()) return;
    const victim = firstNightNoKill || !awakeWolves(room).length ? null
      : room.players.find(p => p.id === room.picks[awakeWolves(room)[0].id]);
    if (victim) recordSecret(room, `Night ${room.nightNumber}: Werewolves agreed to kill ${victim.name}${isAsleep(victim) ? ' — a sleeping wolf the pack did not know about' : ''}.`);
    else recordSecret(room, firstNightNoKill
      ? `Night ${room.nightNumber}: No werewolf kill on the first night.`
      : `Night ${room.nightNumber}: No awake werewolf, so no pack kill.`);

    // Only powers selected during setup are narrated. A selected power is
    // still called every night after its holder dies, so the prompt
    // sequence never leaks who is gone.
    const order = Object.keys(POWERS)
      .filter(id => id !== 'distractor' && !POWERS[id].passive && room.settings.powers[id])
      .sort((a, b) => POWERS[a].nightOrder - POWERS[b].nightOrder);
    if (room.settings.masons && room.nightNumber === 1) {
      await runAutomaticStep(room, 'masons',
        'Masons, open your eyes and recognize each other.', 'Masons, close your eyes.',
        STEP_REMINDERS.masons);
      if (stale()) return;
    }
    for (const id of order) {
      if (POWERS[id].firstNightOnly && room.nightNumber !== 1) continue;
      // No wolf kill tonight means nothing for the Bodyguard to guard
      // against (first-night no-kill is a public rule, so skipping leaks
      // nothing).
      if (id === 'bodyguard' && firstNightNoKill) continue;
      if (POWERS[id].automatic) {
        recordSecret(room, `Night ${room.nightNumber}: ${POWERS[id].name} were called; the role step was given its full pause.`);
        await runAutomaticStep(room, id, POWERS[id].wake, POWERS[id].sleep);
        continue;
      }
      // Powers act even if their holder is the wolves' target tonight.
      const inPlay = !!room.settings.powers[id];
      const awake = inPlay && living(room).some(p => id === 'vyshnanator'
        ? (p.isVyshnanator || p.power === 'vyshnanator')
        : (p.power === id && !p.isVyshnanator));
      // Guaranteed no-act by public rule: White Wolf hunts only on even
      // nights, so odd nights get the sampled pause with no call.
      const silent = id === 'whitewolf' && room.nightNumber % 2 === 1;
      recordSecret(room, `Night ${room.nightNumber}: ${POWERS[id].name} were ${silent ? 'not called (guaranteed no-act night); the role step was given its full silent pause' : `called; the role step was given its full pause${awake ? ' and an eligible living holder could act' : ''}`}.`);
      await runStep(room, id, POWERS[id].wake, POWERS[id].sleep, awake, undefined, { silent });
      if (stale()) return;
    }
    if (room.settings.piedpiper) {
      const awake = living(room).some(p => p.allegiance === 'piedpiper') && living(room).length > 1;
      recordSecret(room, `Night ${room.nightNumber}: Pied Piper was called; the role step was given its full pause${awake ? ' and an eligible living holder could act' : ''}.`);
      await runStep(room, 'piedpiper',
        'Pied Piper, open your eyes and choose two players to charm.',
        'Pied Piper, close your eyes.', awake, STEP_REMINDERS.piedpiper);
      if (stale()) return;
    }

    if (room.settings.powers.silversmith) {
      // Last step of the night, after the Pied Piper. Called every night
      // the Silversmith is in the deck — bullet live, spent, lost with a
      // dead holder, or never given — so the call leaks nothing.
      // A bullet received tonight cannot be fired tonight (earliest
      // the next night), so on night one nobody can possibly act and
      // the holder does not even know yet — the narrator does not call
      // them (Aman, Dec 13), but the step still gets its full sampled
      // pause silently so timing leaks nothing. From night two the
      // holder is called every night, live/spent/lost/never given.
      const silent = room.nightNumber === 1;
      const awake = living(room).some(p => !isDrained(room, p) &&
        room.silverBullets?.some(b => !b.spent && b.holderId === p.id &&
          (b.givenNight ?? 0) < room.nightNumber));
      recordSecret(room, `Night ${room.nightNumber}: Silver bullet holder was ${silent ? 'not called (night one, bullet cannot fire yet); the role step was given its full silent pause' : `called; the role step was given its full pause${awake ? ' and an eligible living holder could act' : ''}`}.`);
      await runStep(room, 'silverbullet',
        'Silver bullet holder, open your eyes.',
        'Silver bullet holder, close your eyes.', awake, STEP_REMINDERS.silverbullet,
        { silent });
      if (stale()) return;
    }

    const extraNightDeaths = room.nightDeaths || [];
    const protectedFromWolves = !!victim && (room.protectedIds?.includes(victim.id) || room.protectedId === victim.id);
    if (protectedFromWolves)
      recordSecret(room, `Night ${room.nightNumber}: The Bodyguard's protection saved ${victim.name} from the werewolf attack.`);
    const wolvesSickEarly = room.wolvesSickDue === room.nightNumber;
    // Alpha Wolf conversion (Sanchit + Aman, Dec 13): armed privately
    // during the pack step, resolved here at dawn. Sick wolves never
    // reach the victim, so the power is kept; otherwise it is spent
    // whatever happens. Protection (Bodyguard / Witch blanket save)
    // stops the conversion and the victim lives; a drained Alpha's
    // power fails and the pack kill lands normally; a victim dying to
    // another cause that night still dies. A converted player flips to
    // werewolf allegiance and loses their old power entirely; they
    // learn at dawn (view.js banner) and wake with the pack next night.
    // The Guardian Angel heal negates deaths, not conversions, so it
    // neither blocks this nor is spent by it.
    const alphaArmed = (room.alphaConverts || [])
      .map(id => room.players.find(p => p.id === id))
      .filter(p => p && p.power === 'alphawolf' && !p.alphaUsed);
    let alphaTurns = false;
    if (alphaArmed.length && victim) {
      const byIds = alphaArmed.map(p => p.id);
      if (wolvesSickEarly) {
        room.alphaResult = { byIds, targetName: victim.name, outcome: 'sick', night: room.nightNumber };
        recordSecret(room, `Night ${room.nightNumber}: The Alpha Wolf conversion was armed, but the wolves were too sick to reach ${victim.name} — the power is kept.`);
      } else {
        for (const alpha of alphaArmed) alpha.alphaUsed = true;
        const undrained = alphaArmed.some(p => !isDrained(room, p));
        if (!undrained) {
          room.alphaResult = { byIds, targetName: victim.name, outcome: 'drained', night: room.nightNumber };
          recordSecret(room, `Night ${room.nightNumber}: The Alpha Wolf was drained, so the conversion failed and the pack kill on ${victim.name} lands normally.`);
        } else if (room.nightSave || protectedFromWolves) {
          room.alphaResult = { byIds, targetName: victim.name, outcome: 'protected', night: room.nightNumber };
          recordSecret(room, `Night ${room.nightNumber}: Key moment: The Alpha Wolf tried to turn ${victim.name}, but protection stopped the conversion. The power is spent.`, { key: true });
        } else if (extraNightDeaths.some(death => death.id === victim.id)) {
          room.alphaResult = { byIds, targetName: victim.name, outcome: 'died', night: room.nightNumber };
          recordSecret(room, `Night ${room.nightNumber}: The Alpha Wolf tried to turn ${victim.name}, but they died to another cause that night. The power is spent.`);
        } else {
          alphaTurns = true;
          const oldPower = victim.power;
          victim.allegiance = 'werewolf';
          victim.power = null;
          victim.isVyshnanator = false;
          victim.vyshnanated = null;
          victim.toughGirlWounded = false;
          victim.convertedNight = room.nightNumber;
          victim.asleep = false; // conversion wakes a sleeping wolf too
          room.alphaResult = { byIds, targetName: victim.name, outcome: 'converted', night: room.nightNumber };
          recordSecret(room, `Night ${room.nightNumber}: Key moment: The Alpha Wolf turned ${victim.name} into a werewolf instead of killing them${oldPower ? `; their ${oldPower} power is gone` : ''}. They wake with the pack from the next night.`, { key: true });
        }
      }
    }
    const toughGirlsDue = living(room).filter(p => p.power === 'toughgirl' && p.toughGirlWounded);
    const newlyWounded = !alphaTurns && !wolvesSickEarly && !room.nightSave && !protectedFromWolves && victim?.power === 'toughgirl' && !victim.toughGirlWounded &&
      !extraNightDeaths.some(death => death.id === victim.id);
    if (newlyWounded) {
      victim.toughGirlWounded = true;
      recordSecret(room, `Night ${room.nightNumber}: The wolves attacked Tough Girl ${victim.name}; the delayed death was scheduled for the following night.`);
    }
    if (room.nightSave) {
      recordSecret(room, `Night ${room.nightNumber}: The Witch used the blanket save${extraNightDeaths.length ? `; it prevented ${extraNightDeaths.map(d => room.players.find(p => p.id === d.id)?.name).filter(Boolean).join(', ')} from dying` : ''}.`);
      // The blanket save does not stop a Tough Girl's delayed death:
      // she was wounded last night and dies tonight regardless.
    }
    const wolvesSick = room.wolvesSickDue === room.nightNumber;
    if (wolvesSick) {
      recordSecret(room, `Night ${room.nightNumber}: The werewolves were too sick to kill ${victim?.name}.`);
      room.wolvesSickDue = null;
    }
    const cursedTurns = !alphaTurns && !room.nightSave && !protectedFromWolves && !wolvesSick && victim?.power === 'cursed' &&
      victim.allegiance === 'villager' &&
      !extraNightDeaths.some(death => death.id === victim.id);
    if (cursedTurns) {
      victim.allegiance = 'werewolf';
      recordSecret(room, `Night ${room.nightNumber}: The wolves attacked Cursed ${victim.name}, who turned into a werewolf instead of dying.`);
    }
    // Village Drunk penalty: reported for talking during the day, dies
    // tonight. It is a rules penalty, not an attack — the Witch's blanket
    // save and the Bodyguard do not prevent it (like the Tough Girl's
    // delayed death). Listed first so the dawn message names the Drunk
    // even if the wolves also picked them.
    const drunkDeaths = (room.drunkDeathsDue || [])
      .filter(d => d.dueNight === room.nightNumber)
      .map(d => room.players.find(p => p.id === d.id && p.alive))
      .filter(Boolean)
      .map(p => ({ id: p.id, cause: 'Village Drunk talked',
        message: `${p.name} was the Village Drunk and died for talking.` }));
    if (drunkDeaths.length) {
      room.drunkDeathsDue = room.drunkDeathsDue
        .filter(d => d.dueNight !== room.nightNumber);
      recordSecret(room, `Night ${room.nightNumber}: The Village Drunk penalty claimed ${drunkDeaths.map(d => room.players.find(p => p.id === d.id)?.name).join(', ')}.`);
    }
    const nightDeaths = [
      ...drunkDeaths,
      ...(room.nightSave ? [] : [
        ...(newlyWounded || protectedFromWolves || cursedTurns || alphaTurns || wolvesSick || !victim ? [] : [{ id: victim.id, cause: 'Werewolf attack' }]),
        ...extraNightDeaths,
      ]),
      ...toughGirlsDue.map(p => ({ id: p.id, cause: 'Delayed Tough Girl death' })),
    ];
    if (room.nightSave && room.knightRevenge?.dueNight === room.nightNumber) {
      // Blanket save postpones the rusty sword, it does not delete it.
      room.knightRevenge.dueNight = room.nightNumber + 1;
      recordSecret(room, `Night ${room.nightNumber}: The Witch's save postponed the Knight's rusty sword.`);
    }
    const guardianWillSaveVictim = !!victim && !room.nightSave &&
      nightDeaths.some(death => death.id === victim.id && death.cause === 'Werewolf attack') &&
      room.players.some(p => p.power === 'guardianangel' &&
        p.guardianWardId === victim.id && !p.guardianHealUsed);
    if (!room.nightSave && room.knightRevenge?.dueNight === room.nightNumber) {
      const target = room.players.find(p => p.id === room.knightRevenge.targetId && p.alive);
      if (target) {
        nightDeaths.push({ id: target.id, cause: 'Shovdog Millionaire',
          message: `${target.name} died from the Shovdog Millionaire's rusty sword.` });
        recordSecret(room, `Night ${room.nightNumber}: The Knight's rusty sword claimed ${target.name}.`);
      }
      room.knightRevenge = null;
    }
    if (!room.nightSave && !protectedFromWolves && !guardianWillSaveVictim && victim?.power === 'knight' &&
        nightDeaths.some(death => death.id === victim.id && death.cause === 'Werewolf attack')) {
      const circle = living(room).sort((a, b) => a.seat - b.seat);
      const index = circle.indexOf(victim);
      let revengeTarget = null;
      for (let distance = 1; distance < circle.length && !revengeTarget; distance++) {
        const left = circle[(index - distance + circle.length) % circle.length];
        const right = circle[(index + distance) % circle.length];
        if (left.allegiance === 'werewolf') revengeTarget = left;
        else if (right.allegiance === 'werewolf') revengeTarget = right;
      }
      if (revengeTarget) {
        room.knightRevenge = { targetId: revengeTarget.id, dueNight: room.nightNumber + 1 };
        recordSecret(room, `Night ${room.nightNumber}: Shovdog Millionaire ${victim.name} was killed by the werewolves; the rusty sword will claim ${revengeTarget.name} after the following night.`);
      }
    }
    if (!room.nightSave && !guardianWillSaveVictim && victim?.power === 'diseased' &&
        nightDeaths.some(death => death.id === victim.id && death.cause === 'Werewolf attack')) {
      room.wolvesSickDue = room.nightNumber + 1;
      recordSecret(room, `Night ${room.nightNumber}: The wolves ate Diseased ${victim.name} and will be too sick to kill the following night.`);
    }
    const uniqueDeaths = [...new Map(nightDeaths.map(death => [death.id, death])).values()];
    await resolveDeaths(room, uniqueDeaths, async (killed, stories) => {
      for (const silencer of room.players.filter(p => p.power === 'silencer')) {
        if (killed.includes(silencer.name) && room.silences?.some(s => s.by === silencer.id)) {
          recordSecret(room, `Night ${room.nightNumber}: The Silencer died in the night, so the silence did not go through.`);
          room.silences = room.silences.filter(s => s.by !== silencer.id);
          room.silencedId = room.silences[0]?.id || null;
        }
      }
      const growl = bearDetectsWolf(room);
      // The Bear is only mentioned at dawn when it was selected in setup;
      // otherwise there is no growl to report either way.
      const bearInGame = !!room.settings.powers.bear;
      if (bearInGame) recordPublicEvent(room, growl
        ? `Day ${room.nightNumber}: The Bear growled.`
        : `Day ${room.nightNumber}: No Bear growl was heard.`);
      const gameOver = checkWin(room);
      if (!gameOver) {
        room.phase = 'day';
        recordPublicEvent(room, `Day ${room.nightNumber} begins.`);
      }
      room.dayEliminations = 0;
      if (bearInGame) pushLog(room, growl
        ? 'The Bear growled. A living werewolf is beside the Bear.'
        : 'No Bear growl was heard today.');
      const markedPlayers = room.players.filter(p => (room.ravenMarks?.includes(p.id) || room.ravenMark === p.id) && p.alive);
      const marked = markedPlayers[0];
      for (const m of markedPlayers) pushLog(room, `The Raven marked ${m.name}. Votes against them count double today.`);
      const silencedPlayers = room.players.filter(p => (room.silences?.some(s => s.id === p.id) || room.silencedId === p.id) && p.alive);
      const silenced = silencedPlayers[0];
      for (const s of silencedPlayers) pushLog(room, `${s.name} is silenced and cannot speak or vote today.`);
      // No update yet: dawn news + death stories announce before the
      // state broadcast so a game-ending dawn queues its narration
      // ahead of the game-over sequence gate (Aman, Dec 20). say()
      // below broadcasts state right after emitting the line.
      const news = killed.length
        ? `${killed.join(' and ')} ${killed.length === 1 ? 'was' : 'were'} killed in the night.`
        : 'No one died in the night.';
      // Publicly known night causes are named aloud at dawn, matching
      // the public log: the Village Drunk penalty and the rusty sword.
      // Anonymous night kills (wolves, Witch, silver bullet, Hunter,
      // explosion, broken heart) stay anonymous; stories follow.
      const causeNews = uniqueDeaths
        .filter(d => d.message && killed.includes(
          room.players.find(p => p.id === d.id)?.name))
        .map(d => d.message).join(' ');
      const guardianNews = (room.lastGuardianSaves || [])
        .map(save => `A guardian angel saved ${save.wardName}.`).join(' ');
      // No dawn transition over the victory theme when the night
      // resolution ended the game.
      if (!gameOver) {
        emitSound(room, 'dawn');
        if (growl) emitSound(room, 'bear');
      }
      const bearNews = bearInGame ? (growl ? 'The Bear growls.' : 'No Bear growl is heard.') : '';
      const silencedNews = silencedPlayers.map(s => `${s.name} is silenced and cannot speak or vote today.`).join(' ');
      const markedNews = markedPlayers.map(m => `The Raven marked ${m.name}. Votes against them count double today.`).join(' ');
      // Dawn news is the TV headline (who died, known causes, saves,
      // Bear, silenced, marked) — set before the death stories queue
      // behind it and overwrite narratorPrompt.
      room.announcement = [news, causeNews, guardianNews, bearNews,
        silencedNews, markedNews].filter(Boolean).join(' ');
      // Zero pause when the game ended: death stories must queue
      // immediately behind dawn news, before the client game-over
      // gate can see speech idle and start the interstitial.
      await say(room, `Everyone, open your eyes. ${news} ${causeNews} ${guardianNews} ${bearNews} ${silencedNews} ${markedNews} ${room.winner || ''}`,
        gameOver ? 0 : promptPause);
      announceDeathStories(room, stories);
      update(room);
    });
  }

  async function resolveVote(room) {
    const n = room.nomination;
    const alive = living(room);
    const eligibleVoters = alive.filter(p => !isSilenced(room, p));
    if (!eligibleVoters.every(p => p.id in n.votes)) return;
    stopVoteReminder(room);
    const target = room.players.find(p => p.id === n.target);
    const yes = alive.filter(p => n.votes[p.id]);
    const no = alive.filter(p => p.id in n.votes && !n.votes[p.id]);
    const ravenBonus = (room.ravenMarks?.includes(target.id) || room.ravenMark === target.id) ? yes.length : 0;
    const bribeBonus = n.bribedBy && n.votes[n.bribedBy] ? 2 : 0;
    const bribeExtra = n.bribedBy ? 2 : 0;
    const passed = yes.length + ravenBonus + bribeBonus >
      (eligibleVoters.length + bribeExtra) / 2;
    recordSecret(room, `Day ${room.nightNumber}: Vote on ${target.name}: Yes — ${yes.map(p => p.name).join(', ') || 'nobody'}; No — ${no.map(p => p.name).join(', ') || 'nobody'}; ${eligibleVoters.length} eligible voters.`);
    recordPublicEvent(room, `Day ${room.nightNumber}: ${target.name} ${passed ? 'was voted out' : 'survived the vote'} (${yes.length} Yes${ravenBonus ? ` + ${ravenBonus} Raven votes` : ''}${bribeBonus ? ' + 2 bribed votes' : ''} of ${eligibleVoters.length + bribeExtra} weighted votes).`);
    // A passed vote's sound is deferred until deaths resolve: if the
    // elimination ends the game, only the end theme plays.
    if (!passed) emitSound(room, 'vote-survived');
    // Tanner exception (Aman, Dec 20): a Tanner holding Prince Naman
    // or Prince that was Promised does NOT survive the first vote —
    // being voted out is their win, so the elimination lands and the
    // Tanner win fires immediately.
    const princeSurvived = passed && target.allegiance !== 'tanner' &&
      ((target.power === 'prince' && !target.princeRevealed) ||
       (target.power === 'promisedprince' && !target.promisedPrinceRevealed));
    const voteRecord = { day: room.nightNumber, target: target.name,
      targetAllegiance: target.allegiance, targetPower: target.power,
      nominatedBy: room.players.find(p => p.id === n.by)?.name,
      secondedBy: room.players.find(p => p.id === n.secondedBy)?.name,
      yes: yes.map(p => p.name), no: no.map(p => p.name),
      weightedYes: yes.length + ravenBonus + bribeBonus,
      weightedTotal: eligibleVoters.length + bribeExtra,
      ravenBonus, bribeBonus, passed, princeSurvived };
    room.voteHistory = [...(room.voteHistory || []), voteRecord];
    room.lastVote = voteRecord;
    // Village log entry carries the revealed ballots so the client can
    // label who voted yes / no with color coding. Bribe weight is in
    // the record; the briber never is.
    pushLog(room, `${target.name} ${passed ? 'was voted out' : 'survived the vote'} (${yes.length}${ravenBonus ? ` + ${ravenBonus} Raven votes` : ''}${bribeBonus ? ' + 2 bribed votes' : ''} of ${eligibleVoters.length + bribeExtra} weighted votes). Yes: ${yes.map(p => p.name).join(', ') || 'nobody'}. No: ${no.map(p => p.name).join(', ') || 'nobody'}.`, voteRecord);
    room.nomination = null;
    room.nominations = [];
    room.phase = 'day';
    if (!passed) {
      announce(room, `${target.name} survived the vote.`);
      update(room); return;
    }
    if (princeSurvived) {
      // No death, but the survival spends an elimination slot.
      room.dayEliminations = (room.dayEliminations || 0) + 1;
      emitSound(room, 'vote-out');
      emitSound(room, 'prince');
      if (target.power === 'promisedprince') {
        // Survival publicly reveals power AND allegiance (unlike Prince Naman).
        // A sleeping wolf learns what they are from the same reveal.
        target.promisedPrinceRevealed = true;
        if (isAsleep(target)) {
          target.asleep = false;
          target.wokeNight = room.nightNumber;
          recordSecret(room, `Day ${room.nightNumber}: Key moment: Sleeping wolf ${target.name} woke when their allegiance was publicly revealed.`, { key: true });
        }
        pushLog(room, `${target.name} is the Prince that was Promised and survives the vote! Their allegiance is ${target.allegiance === 'piedpiper' ? 'Pied Piper' : target.allegiance[0].toUpperCase() + target.allegiance.slice(1)}.`);
        recordPublicEvent(room, `Day ${room.nightNumber}: ${target.name} revealed as the Prince that was Promised (${target.allegiance}) and survived the vote.`);
      } else {
        target.princeRevealed = true;
        pushLog(room, `${target.name} is Prince Naman and survives the vote!`);
        recordPublicEvent(room, `Day ${room.nightNumber}: ${target.name} revealed as Prince Naman and survived the vote.`);
      }
      announce(room, target.power === 'promisedprince'
        ? `${target.name} is the Prince that was Promised and survives the vote!`
        : `${target.name} is Prince Naman and survives the vote!`);
      update(room);
      if (room.dayEliminations >= 2) return night(room);
      return;
    }
    const tannerVotedOut = target.allegiance === 'tanner';
    await resolveDeaths(room, [{ id: target.id, cause: 'Village vote', message: false }], async (killed, stories) => {
      if ((room.lastGuardianSaves || []).some(save => save.wardId === target.id))
        voteRecord.guardianSaved = true;
      // The two-per-day limit caps TOTAL deaths: every chain death
      // (Terrorist, Hunter, lover) counts. A chain may exceed two, but
      // once it completes the day is over — no further deaths allowed.
      room.dayEliminations = (room.dayEliminations || 0) + killed.length;
      let goNight = false;
      if (tannerVotedOut && killed.length && living(room).length) {
        room.winner = `${target.name} the Tanner wins`;
        room.phase = 'over';
        recordPublicEvent(room, `${target.name} was the Tanner and wins by being voted out.`);
        revealGameSummary(room);
      } else if (!checkWin(room)) {
        room.phase = 'day';
        goNight = room.dayEliminations >= 2;
      }
      if (!room.winner) emitSound(room, 'vote-out');
      // Announce BEFORE broadcasting the (possibly 'over') state
      // (Aman, Dec 20): the vote-out narration must queue on clients
      // before the game-over sequence gate checks speech, or the
      // interstitial line jumps ahead of "X was voted out".
      if (stories.length) {
        const chainNews = stories.slice(1).map(story => story.message).filter(Boolean).join(' ');
        announceDeathStories(room, stories,
          `${target.name} was voted out.${chainNews ? ` ${chainNews}` : ''}`,
          { announceWinner: true });
      }
      update(room);
      if (goNight) return night(room);
    });
  }

  return { say, announce, emitSound, checkWin, revealGameSummary, resolveDeaths, announceDeathStories, night, resolveVote, reminderMs, startVoteReminder, stopVoteReminder };
};
