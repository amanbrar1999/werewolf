const { randomUUID, randomInt } = require('crypto');
const { POWERS, MEDIUM_GESTURES, assignGuardianWards } = require('./powers');
const { recordSecret, recordPublicEvent } = require('./log');
const { shuffle, living, wolves, awakeWolves, isAsleep, dealSide, isSilenced, areAdjacent, isDrained, pushLog } = require('./util');
const { balancedDeck, balancedSingleDeck } = require('./balance');
const { createDraft, DRAFT_MODES } = require('./draft');
const { defaultRoles, sanitizeRoles, sanitizeRoleSides, deriveDeck, pairDeck } = require('./roles');

// Socket handlers: joining/reconnecting and every player action.
module.exports = function registerHandlers({ io, rooms, update, engine }) {
  const { night, resolveVote, resolveDeaths, announceDeathStories, checkWin, revealGameSummary, emitSound, startVoteReminder } = engine;

  // Shared end of the deal (shuffled or drafted): random power deal if
  // powers weren't drafted, Guardian wards, Mason roster, reveal phase.
  function finishDeal(room, dealPowers) {
    if (dealPowers) {
      const recipients = shuffle(room.players.filter(p => p.allegiance !== 'piedpiper'));
      const ids = Object.keys(room.settings.powers).filter(id => room.settings.powers[id])
        .sort((a, b) => Number(!!(POWERS[b].allegiance || POWERS[b].notWerewolf)) - Number(!!(POWERS[a].allegiance || POWERS[a].notWerewolf)));
      for (const id of ids) {
        const eligible = POWERS[id].allegiance
          ? recipients.filter(p => dealSide(p) === POWERS[id].allegiance ||
              (POWERS[id].allegiance === 'villager' && dealSide(p) === 'mason'))
          : POWERS[id].notWerewolf
            ? recipients.filter(p => dealSide(p) !== 'werewolf')
            : [...recipients];
        const recipient = eligible.pop();
        recipient.power = id;
        recipients.splice(recipients.indexOf(recipient), 1);
      }
    }
    assignGuardianWards(room);
    room.masons = room.players.filter(p => p.allegiance === 'mason').map(p => p.id);
    emitSound(room, 'deal');
    Object.assign(room, { phase: 'reveal', winner: null, narratorPrompt: null, announcement: null, nightNumber: 0, nomination: null, nominations: [], lastVote: null, voteHistory: [], timeline: [],
      dayEliminations: 0, masonsRevealed: false, pendingHunter: null, silencedId: null, silverBullets: [],
      protectedId: null, protectedIds: [], silences: [], distractions: [], lastProtectedId: null, lovers: null, prevLovers: null, loversSetNight: null, knightRevenge: null, charmed: [], charmCounts: {}, lastCharmNight: {}, charmHistory: [], charmNights: {}, ravenMark: null, ravenMarks: [], wolvesSickDue: null, drunkDeathsDue: [], mediumSubmissions: [], wolfChat: [], alphaConverts: [], alphaResult: null, lastDeathStoryIndex: null });
    update(room);
  }
  const draft = createDraft({ update,
    // Single-role role draft assigns whole pairs; allegiance-only
    // two-card draft still needs its random power deal.
    finish: room => finishDeal(room,
      room.settings.cardMode !== 'single' && room.settings.draftMode === 'allegiance') });

  // Distractor redirect, resolved generically at action-target
  // resolution: a distracted actor's chosen target(s) land on the
  // Distractor instead. Applies to every targeted night action — Seer,
  // Fox, Soothsayer/Mentalist (both picks), Vampire drain,
  // Bodyguard, Silencer, Raven, Witch kill, Pied Piper charm (both
  // picks, de-duplicated), Vyshnanator copy, and another Distractor.
  // Documented exceptions, never redirected:
  //   * the werewolf pack kill (a pack action, not one player's);
  //   * the White Wolf hunt (a werewolf kill, like the pack's — and
  //     the villager-only Distractor could never be a legal target);
  //   * Cupid's lovers (a pair bond, not an action on one player;
  //     collapsing both picks onto the Distractor would be meaningless).
  // Untargeted actions (Witch save), daytime powers, and the Hunter's
  // death-triggered shot are likewise unaffected. If two Distractors
  // (original + Vyshnanator copy) distract the same player, the first
  // distraction wins. The actor is never told: seen/readings name the
  // chosen target (see ctx.display in powers.js); only the secret
  // play-by-play notes the redirect.
  const NO_REDIRECT = new Set(['whitewolf', 'cupid']);
  function redirectTarget(room, actor, chosen) {
    if (!chosen) return { effective: chosen, redirected: false };
    const distraction = (room.distractions || []).find(d => d.id === actor.id);
    const distractor = distraction &&
      room.players.find(p => p.id === distraction.by);
    if (!distractor || distractor === chosen)
      return { effective: chosen, redirected: false };
    return { effective: distractor, redirected: true, distractor, chosen };
  }
  function logRedirects(room, actor, label, infos) {
    const hits = infos.filter(i => i?.redirected);
    if (!hits.length) return;
    const distractor = hits[0].distractor;
    const chosenNames = hits.map(i => i.chosen.name).join(' and ');
    recordSecret(room, `Night ${room.nightNumber}: Key moment: ${actor.name} was distracted by ${distractor.name} — their ${label} aimed at ${chosenNames} landed on ${distractor.name} instead.`, { key: true });
  }
  function logRedirectException(room, actor, label) {
    const distraction = (room.distractions || []).find(d => d.id === actor.id);
    const distractor = distraction &&
      room.players.find(p => p.id === distraction.by);
    if (distractor)
      recordSecret(room, `Night ${room.nightNumber}: ${actor.name} was distracted by ${distractor.name}, but the ${label} cannot be distracted.`);
  }
  io.on('connection', socket => {
    let room, me, spectatorRoom;

    const leaveSpectator = () => {
      spectatorRoom?.spectators?.delete(socket.id);
      spectatorRoom = null;
    };
    socket.on('disconnect', leaveSpectator);

    // Open lobbies for the home screen (Aman, Dec 20): a friends-group
    // convenience so joining doesn't require sharing the code. Only
    // setup-phase lobbies, only host name + player count (+ the code as
    // the join handle) — no deck, roles, or game state. Rooms are never
    // expired by the server (code join/reconnect keep working), so a
    // lobby idle for over two hours is treated as abandoned and hidden
    // from the list; any join/action refreshes its activity.
    socket.on('listLobbies', (...args) => {
      const reply = args.find(a => typeof a === 'function') || (() => {});
      const maxIdle = Number(process.env.LOBBY_LIST_IDLE_MS) || 2 * 60 * 60 * 1000;
      const now = Date.now();
      reply([...rooms.values()]
        .filter(r => r.phase === 'lobby' && r.players.length &&
          now - (r.lastActivity || 0) <= maxIdle)
        .sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))
        .map(r => ({ code: r.code, host: r.players[0].name,
          players: r.players.length })));
    });

    // Public spectator / TV display: watch a lobby by code with no seat
    // and no cards, in any phase. Spectators receive only the public
    // view (server/view.js spectatorView) and can never act.
    socket.on('spectate', ({ code } = {}, reply = () => {}) => {
      code = String(code || '').trim().toUpperCase();
      if (!code) return reply({ error: 'Enter the lobby code to watch.' });
      const target = rooms.get(code);
      if (!target) return reply({ error: 'No lobby has that code.' });
      if (me && me.socket === socket.id)
        return reply({ error: 'You already have a seat in this game. Open the TV view in a separate tab or device.' });
      leaveSpectator();
      target.spectators = target.spectators || new Set();
      target.spectators.add(socket.id);
      spectatorRoom = target;
      reply({ code: target.code, spectator: true });
      update(target);
    });

    socket.on('join', ({ name, code, token } = {}, reply = () => {}) => {
      name = String(name || '').trim().slice(0, 20);
      code = String(code || '').trim().toUpperCase();
      if (code) {
        room = rooms.get(code);
        if (!room) return reply({ error: 'No lobby has that code.' });
      }
      me = room?.players.find(p => p.token === token);
      // Reconnect by name: joining an existing lobby with the same name
      // reattaches to that player's seat, even mid-game and without the
      // session token (closed tab, new browser, different phone).
      if (!me && room && name)
        me = room.players.find(p => p.name.toLowerCase() === name.toLowerCase());
      if (!me) {
        if (!name) return reply({ error: 'Enter your name.' });
        if (room && room.phase !== 'lobby') return reply({ error: 'That game already started.' });
        if (room?.players.some(p => p.name.toLowerCase() === name.toLowerCase()))
          return reply({ error: 'That name is taken.' });
        if (!room) {
          do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[randomInt(23)]).join('');
          while (rooms.has(code));
          room = { code, players: [], spectators: new Set(), narratorPrompt: null, announcement: null, phase: 'lobby', log: [], picks: {}, lastActivity: Date.now(),
            settings: { cardMode: 'two', roles: defaultRoles(), roleSides: {},
              werewolves: 1, sleepingWolves: 0, tanners: 0, minions: 0, piedpiper: 0, masons: 0, firstNightKill: false, vanillaNames: false, draftMode: 'off', powers: {
              seer: 1, seedhir: 0, bear: 0, soothsayer: 0, nightsoothsayer: 0, witch: 0, bodyguard: 0, cupid: 0, fox: 0, whitewolf: 0, knight: 0, villageidiot: 0, pacifist: 0, lycan: 0, prince: 0, promisedprince: 0, cursed: 0, raven: 0, angel: 0, diseased: 0,
              silencer: 0, hunter: 0, distractor: 0, silversmith: 0, vyshnanator: 0, terrorist: 0, binibro: 0, vishvampire: 0, vytlingwolf: 0, binillionaire: 0, shyamster: 0, cutthroat: 0, toughgirl: 0, kamikazewolf: 0, alphawolf: 0, villagedrunk: 0, guardianangel: 0, medium: 0,
            } } };
          rooms.set(code, room);
        }
        me = { id: randomUUID(), token: randomUUID(), name, seat: room.players.length, alive: true };
        room.players.push(me);
      }
      leaveSpectator();
      me.socket = socket.id;
      room.lastActivity = Date.now();
      reply({ code: room.code, token: me.token });
      update(room);
    });

    socket.on('act', async ({ type, target, target2, value } = {}, reply = () => {}) => {
      // Spectators have no seat and cannot act, whatever they send.
      if (!me) return reply({ error: 'Spectators cannot act.' });
      // A token can reconnect on a new socket. The old connection must lose control.
      if (me.socket !== socket.id) return;
      // Removed by the leader during setup: this socket's seat is gone.
      if (!room.players.includes(me))
        return reply({ error: 'You were removed from that lobby.' });
      room.lastActivity = Date.now();
      const host = me === room.players[0];
      // Leader remove-player (setup only, Aman Dec 20): the safeguard
      // for random/duplicate joiners now that open lobbies are listed
      // on the home screen. No ban — a removed player may rejoin.
      if (type === 'removePlayer') {
        if (room.phase !== 'lobby')
          return reply({ error: 'You can only remove players during setup.' });
        if (!host)
          return reply({ error: 'Only the party leader can remove players.' });
        const victim = room.players.find(p => p.id === target);
        if (!victim || victim === me)
          return reply({ error: 'That player is not in this lobby.' });
        room.players = room.players.filter(p => p !== victim);
        room.players.forEach((p, i) => { p.seat = i; });
        if (victim.socket) io.to(victim.socket).emit('removed', { code: room.code });
        update(room);
        return;
      }
      // Leave lobby (setup phase only, Aman Dec 13): seat is removed,
      // seats close up, leadership passes to the next player (leader is
      // players[0]); last player out closes the lobby. Mid-game leave
      // is not offered — reconnect-by-name covers dropped tabs.
      if (type === 'leave') {
        if (room.phase !== 'lobby')
          return reply({ error: 'You can only leave during setup.' });
        room.players = room.players.filter(p => p !== me);
        room.players.forEach((p, i) => { p.seat = i; });
        const leftRoom = room;
        me = null; room = null;
        // Remaining players (and TV) see the seat close up; an empty
        // lobby closes — spectators get the empty state, then detach.
        update(leftRoom);
        if (!leftRoom.players.length) {
          rooms.delete(leftRoom.code);
          leftRoom.spectators?.clear();
        }
        return reply({ left: true });
      }
      const t = room.players.find(p => p.id === target && p.alive);
      const n = room.nomination;

      if (type === 'wolfReady' && room.phase === 'night' && room.step === 'wolves' &&
          room.nightNumber === 1 && room.settings.firstNightKill === false &&
          me.allegiance === 'werewolf' && !me.asleep && me.alive) {
        room.wolfReady = room.wolfReady || {};
        room.wolfReady[me.id] = true;
        if (awakeWolves(room).every(p => room.wolfReady[p.id])) room.done?.();
        update(room);
        return;
      }

      if (type === 'wolfChat') {
        // Pack chat (Sanchit + Aman, Dec 13): living werewolves only
        // (Minion excluded — they are not pack), only while the pack
        // step is open, emoji only. Server-enforced: text, digits and
        // punctuation are rejected; cap length and per-night volume.
        const text = typeof value === 'string' ? value.trim() : '';
        const emojiOnly = text && [...text].length <= 16 &&
          /^[\p{Extended_Pictographic}\p{Regional_Indicator}\u200D\uFE0F\u20E3\p{Emoji_Modifier}\s]+$/u.test(text) &&
          /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text);
        if (room.phase === 'night' && room.step === 'wolves' &&
            me.allegiance === 'werewolf' && !me.asleep && me.alive && emojiOnly &&
            (room.wolfChat || []).length < 60) {
          room.wolfChat = room.wolfChat || [];
          room.wolfChat.push({ night: room.nightNumber, fromId: me.id,
            fromName: me.name, text });
          recordSecret(room, `Night ${room.nightNumber}: Wolf chat — ${me.name}: ${text}`);
        }
        update(room);
        return;
      }

      // Leader actions work in EVERY phase (mid-night, Hunter pending):
      // they are the escape hatch for a stuck game.
      if (host && (type === 'restart' && room.phase !== 'lobby' ||
          type === 'again' && room.phase === 'over' ||
          type === 'endGame' && !['lobby', 'over'].includes(room.phase) ||
          type === 'shyamsterReveal' && !['lobby', 'over'].includes(room.phase) &&
            room.settings.powers.shyamster && room.settings.tanners > 0)) {
        room.gen = (room.gen || 0) + 1;
        draft.cancel(room);
        room.done?.();
        if (type === 'shyamsterReveal') {
          const tanner = room.players.find(p => p.allegiance === 'tanner');
          room.winner = tanner ? `${tanner.name} the Tanner wins` : 'Tanner wins';
          room.phase = 'over'; room.step = null; room.pendingHunter = null;
          recordPublicEvent(room, 'Key moment: The Shyamster explicitly revealed the Tanner. The Tanner wins.', { key: true });
          revealGameSummary(room);
          // Last-action narration first (Aman, Dec 20): queued before
          // the 'over' state below, theme/scene wait for it client-side.
          engine.announce(room, 'The Shyamster revealed the Tanner.');
        } else if (type === 'endGame') {
          room.winner = 'Game ended by the party leader';
          room.phase = 'over'; room.step = null; room.pendingHunter = null;
          recordPublicEvent(room, 'The party leader ended the game.');
          revealGameSummary(room);
          engine.announce(room, 'The party leader ended the game.');
        } else {
          Object.assign(room, { phase: 'lobby', winner: null, nomination: null, nominations: [], lastVote: null, voteHistory: [], timeline: [], log: [],
            dayEliminations: 0, pendingHunter: null, silencedId: null, nightDeaths: [], nightSave: false,
            protectedId: null, protectedIds: [], silences: [], drainedId: null, drainedIds: [], distractions: [], lastProtectedId: null, lovers: null, prevLovers: null, loversSetNight: null, knightRevenge: null,
            playByPlay: [], gameSummary: null, narratorPrompt: null, announcement: null, silverBullets: [], charmed: [], charmCounts: {}, lastCharmNight: {}, charmHistory: [], charmNights: {}, ravenMark: null, ravenMarks: [], wolvesSickDue: null, drunkDeathsDue: [], lastSilencedId: null, masonsRevealed: false, step: null, nightNumber: 0, mediumSubmissions: [], wolfChat: [], alphaConverts: [], alphaResult: null, lastDeathStoryIndex: null });
          room.players.forEach(p => Object.assign(p, { alive: true, allegiance: null, power: null,
            witchUsed: false, cutthroatUsed: false, binibroUsed: false, binillionaireUsed: false, toughGirlWounded: false,
            foxLost: false, princeRevealed: false, promisedPrinceRevealed: false, shyamsterUsed: false, silversmithGiven: false, isVyshnanator: false, vyshnanated: null,
            seen: null, readings: [], lastPowerActionNight: null, lastProtectedId: null, lastSilencedId: null, lastDistractedId: null, lastPiperNight: null,
            guardianWardId: null, guardianHealUsed: false, guardianSavedCount: 0, mediumMessages: [], mediumSignalSeq: 0, alphaUsed: false, convertedNight: null, asleep: false, wokeNight: null, startedAsleep: false }));
        }
        update(room);
        return;
      }
      if (type === 'mediumSignal') {
        // Only during the Medium step, only dead players, one signal per
        // dead player per night (revisable until the step ends): a gesture
        // plus an optional point at a living player. The Medium sees each
        // signal live with the dead player's name; there is no reply.
        if (room.phase === 'night' && room.step === 'medium' && !me.alive &&
            MEDIUM_GESTURES.includes(value) && (!target || t)) {
          room.mediumSubmissions = room.mediumSubmissions || [];
          const existing = room.mediumSubmissions.find(
            x => x.night === room.nightNumber && x.fromId === me.id);
          const signal = { night: room.nightNumber, fromId: me.id, fromName: me.name,
            gesture: value, targetId: t?.id || null, targetName: t?.name || null };
          if (existing) Object.assign(existing, signal);
          else room.mediumSubmissions.push(signal);
          recordSecret(room,
            `Night ${room.nightNumber}: Dead player ${me.name} signaled ${value}${t ? ` toward ${t.name}` : ''} to the Medium${existing ? ' (updated)' : ''}.`);
          // Deliver live to every Medium holder who is not drained tonight
          // (a drained Medium receives nothing that night, ever). Dead
          // Mediums still receive — they spectate with full info anyway —
          // and the step runs whether the Medium is alive or dead, so
          // timing never leaks their status.
          for (const receiver of room.players.filter(p =>
              p.power === 'medium' && !isDrained(room, p))) {
            receiver.mediumMessages = receiver.mediumMessages || [];
            const inbox = receiver.mediumMessages.find(
              x => x.night === signal.night && x.fromId === signal.fromId);
            if (inbox) Object.assign(inbox, signal);
            else receiver.mediumMessages.push({ ...signal });
            receiver.mediumSignalSeq = (receiver.mediumSignalSeq || 0) + 1;
          }
        }
        update(room);
        return;
      }
      if (room.pendingHunter) {
        if (type === 'hunter' && room.pendingHunter === me.id && t && typeof room.done === 'function')
          room.done(t.id);
        return;
      }

      if (type === 'binibro') {
        if (me.alive && !isSilenced(room, me) && me.power === 'binibro' && !me.binibroUsed &&
            ['day', 'vote'].includes(room.phase) && room.step !== 'hunter' && (room.dayEliminations || 0) < 2) {
          me.binibroUsed = true;
          const pool = room.players.filter(p => p.alive);
          const victim = pool[randomInt(pool.length)];
          recordPublicEvent(room, `Day ${room.nightNumber}: Key moment: The Vishvegas spun the wheel and it landed on ${victim.name}.`, { key: true });
          pushLog(room, `🎰 The Vishvegas spun the wheel… it landed on ${victim.name}.`);
          room.nomination = null; room.nominations = [];
          room.phase = 'day';
          await resolveDeaths(room, [{ id: victim.id, cause: 'Vishvegas roulette',
            message: `${victim.name} was taken by the Vishvegas's wheel.` }], async (killed, stories) => {
            room.dayEliminations = (room.dayEliminations || 0) + killed.length;
            let goNight = false;
            if (!checkWin(room)) {
              room.phase = 'day';
              goNight = room.dayEliminations >= 2;
            }
            if (!room.winner) emitSound(room, 'vote-out');
            // Announce before the state broadcast: last-action
            // narration queues ahead of the game-over gate.
            announceDeathStories(room, stories,
              stories.map(story => story.message).filter(Boolean).join(' '),
              { announceWinner: true });
            update(room);
            if (goNight) return night(room);
          });
        }
        update(room);
        return;
      }
      if (type === 'cutthroat') {
        // Usable in discussion, during a defense, and mid-vote. Unlike
        // Vishvegas (which cancels the vote), a strike only interrupts
        // play for its death chains — the defense/vote then continues
        // with the dead removed, unless the vote target died (moot) or
        // the day's death cap / a win ends things first.
        if (me.alive && !isSilenced(room, me) && me.power === 'cutthroat' && !me.cutthroatUsed && t && t !== me &&
            ['day', 'vote'].includes(room.phase) && room.step !== 'hunter' &&
            areAdjacent(room, me, t) && (room.dayEliminations || 0) < 2) {
          me.cutthroatUsed = true;
          recordSecret(room, `Day ${room.nightNumber}: Key moment: Cutthroat ${me.name} killed adjacent player ${t.name}.`, { key: true });
          const nomination = room.nomination;
          const wasDefense = room.phase === 'vote' && nomination && !nomination.started;
          const aliveBefore = new Set(living(room).map(p => p.id));
          await resolveDeaths(room, [{ id: t.id, cause: 'Cutthroat', message: `${t.name} was killed by the Cutthroat.` }], async (killed, stories) => {
            // Daytime deaths count toward the two-deaths-per-day total
            // cap, including Hunter/Terrorist/lover chains. A chain may
            // exceed two and completes; then night falls.
            room.dayEliminations = (room.dayEliminations || 0) + killed.length;
            const announce = () => announceDeathStories(room, stories,
              stories.map(story => story.message).filter(Boolean).join(' '),
              { announceWinner: true });
            const deadIds = new Set([...aliveBefore].filter(id =>
              !room.players.find(p => p.id === id)?.alive));
            // Open (unseconded) nominations by or against the dead lapse;
            // the rest stay open for discussion.
            room.nominations = (room.nominations || []).filter(x =>
              !deadIds.has(x.by) && !deadIds.has(x.target));
            // A Raven mark on a dead player is moot.
            if (room.ravenMarks) room.ravenMarks = room.ravenMarks.filter(id => !deadIds.has(id));
            if (room.ravenMark && deadIds.has(room.ravenMark)) room.ravenMark = null;
            if (checkWin(room)) {
              room.nomination = null; room.nominations = [];
              announce();
              update(room);
              return;
            }
            if (room.dayEliminations >= 2) {
              room.nomination = null; room.nominations = [];
              announce();
              update(room);
              return night(room);
            }
            if (nomination && deadIds.has(nomination.target)) {
              // The defender / vote target died: the vote is moot.
              // Cancel it, clear nominations, back to discussion.
              const targetName = room.players.find(p => p.id === nomination.target)?.name;
              recordPublicEvent(room, `Day ${room.nightNumber}: ${targetName} died, so the ${wasDefense ? 'defense' : 'vote'} on them is cancelled and the village returns to discussion.`);
              pushLog(room, `${targetName} died — the ${wasDefense ? 'defense' : 'vote'} on them is cancelled. Back to discussion.`);
              room.nomination = null;
              room.nominations = [];
              room.phase = 'day';
              announce();
              update(room);
              return;
            }
            if (nomination) {
              // Defense/vote continues. Dead voters' ballots are removed
              // (forced King Vraj/Pacifist ballots included); a dead
              // briber's bribe goes with their ballot, cast or not, so
              // the weighted threshold recomputes over the living,
              // non-silenced voters only. A dead nominator/seconder does
              // not cancel anything — they are history; the leader can
              // still start/dismiss a defense or let the vote finish.
              for (const id of deadIds) delete nomination.votes[id];
              if (nomination.bribedBy && deadIds.has(nomination.bribedBy))
                delete nomination.bribedBy;
              room.nomination = nomination;
              room.phase = 'vote';
              announce();
              update(room);
              // If everyone still eligible has already voted, the strike
              // completes the ballot box: resolve now at the new threshold.
              if (nomination.started) await resolveVote(room);
              return;
            }
            room.phase = 'day';
            announce();
            update(room);
          });
        }
        update(room);
        return;
      }

      if (type === 'saidMason') {
        // The forbidden word, reported by the party leader: a Mason who
        // says "Mason" dooms all Masons; anyone else dies alone.
        const sayer = t;
        if (host && sayer?.alive && room.settings.masons &&
            ['day', 'vote'].includes(room.phase) && room.step !== 'hunter' && (room.dayEliminations || 0) < 2) {
          const masons = room.players.filter(p => p.allegiance === 'mason' && p.alive);
          const isMason = sayer.allegiance === 'mason';
          const doomed = isMason ? masons : [sayer];
          const me2 = sayer;
          recordPublicEvent(room, isMason
            ? `Day ${room.nightNumber}: Key moment: ${me2.name} said "Mason" — both Masons die.`
            : `Day ${room.nightNumber}: Key moment: ${me2.name} said "Mason" and died.`, { key: true });
          pushLog(room, isMason
            ? `${me2.name} said "Mason" — both Masons die.`
            : `${me2.name} said "Mason" and died.`);
          room.nomination = null; room.nominations = [];
          room.phase = 'day';
          await resolveDeaths(room, doomed.map(p => ({
            id: p.id, cause: 'Said "Mason"',
            message: `${p.name} died for saying "Mason".`,
          })), async (killed, stories) => {
            room.dayEliminations = (room.dayEliminations || 0) + killed.length;
            let goNight = false;
            if (!checkWin(room)) {
              room.phase = 'day';
              goNight = room.dayEliminations >= 2;
            }
            if (!room.winner) emitSound(room, 'vote-out');
            // Announce before the state broadcast: last-action
            // narration queues ahead of the game-over gate.
            announceDeathStories(room, stories,
              stories.map(story => story.message).filter(Boolean).join(' '),
              { announceWinner: true });
            update(room);
            if (goNight) return night(room);
          });
        }
        update(room);
        return;
      }

      if (type === 'drunkTalked') {
        // The Village Drunk may only gesture and make noises during the
        // day. The party leader reports whoever talked (two taps in the
        // client, leader picks the player). If that player holds the
        // Village Drunk power — original or a Vyshnanator copy — their
        // death is scheduled for the following night and announced at
        // dawn. A report on anyone else does nothing. The public log line
        // is identical either way, so the report itself never reveals who
        // the Drunk is; only the dawn death does. Unlike the Mason word,
        // a report interrupts nothing: nominations and votes proceed.
        const talker = t;
        if (host && talker?.alive && room.settings.powers.villagedrunk &&
            ['day', 'vote'].includes(room.phase) && room.step !== 'hunter') {
          const isDrunk = talker.power === 'villagedrunk';
          if (isDrunk) {
            room.drunkDeathsDue = room.drunkDeathsDue || [];
            if (!room.drunkDeathsDue.some(d => d.id === talker.id))
              room.drunkDeathsDue.push({ id: talker.id, dueNight: room.nightNumber + 1 });
          }
          recordPublicEvent(room,
            `Day ${room.nightNumber}: ${talker.name} was reported for talking.`);
          pushLog(room, `${talker.name} was reported for talking.`);
          recordSecret(room, isDrunk
            ? `Day ${room.nightNumber}: Key moment: Village Drunk ${talker.name} talked and was reported — they will die tonight.`
            : `Day ${room.nightNumber}: ${talker.name} was reported for talking but is not the Village Drunk — nothing happens.`,
            isDrunk ? { key: true } : {});
        }
        update(room);
        return;
      }

      if (type === 'autoDeck' && host && room.phase === 'lobby') {
        // Automatic mode (Sanchit + Aman, Dec 13/14): build a deck
        // whose balance weights sum near zero for the current table
        // size. The leader can reroll, tweak it manually, or deal.
        // Sleeping Wolf choice is kept (clamped to the new deck: in
        // single-role mode only plain-Werewolf roles can sleep).
        if (room.settings.cardMode === 'single') {
          const deck = balancedSingleDeck(room.players.length);
          if (deck) {
            const derived = deriveDeck(deck.roles, deck.roleSides);
            room.settings = { ...room.settings, ...deck,
              werewolves: derived.werewolves, tanners: derived.tanners,
              minions: derived.minions, piedpiper: derived.piedpiper,
              masons: derived.masons, powers: derived.powers,
              sleepingWolves: Math.min(room.settings.sleepingWolves || 0,
                derived.plainWerewolves) };
          }
        } else {
          const deck = balancedDeck(room.players.length);
          if (deck) room.settings = { ...room.settings, ...deck,
            sleepingWolves: Math.min(room.settings.sleepingWolves || 0, deck.werewolves) };
        }
      } else if (type === 'settings' && host && room.phase === 'lobby') {
        const num = x => Math.max(0, Math.min(20, parseInt(x, 10) || 0));
        // Card mode (Aman, Dec 26): 'two' = allegiance + power cards
        // (default, unchanged); 'single' = one unified role card per
        // player. Both decks are kept side by side so toggling modes
        // never loses either build; in single mode the two-card fields
        // are derived from the role deck (server/roles.js) and the
        // client-sent counts/powers are ignored.
        const cardMode = value.cardMode === 'single' ? 'single' : 'two';
        const roles = sanitizeRoles(value.roles ?? room.settings.roles);
        const roleSides = sanitizeRoleSides(value.roleSides ?? room.settings.roleSides);
        const base = { cardMode, roles, roleSides,
          firstNightKill: value.firstNightKill === true, vanillaNames: value.vanillaNames === true,
          draftMode: DRAFT_MODES.includes(value.draftMode) ? value.draftMode : 'off' };
        if (cardMode === 'single') {
          const derived = deriveDeck(roles, roleSides);
          room.settings = { ...base,
            werewolves: derived.werewolves, tanners: derived.tanners,
            minions: derived.minions, piedpiper: derived.piedpiper,
            masons: derived.masons, powers: derived.powers,
            sleepingWolves: Math.min(derived.plainWerewolves, num(value.sleepingWolves)) };
        } else {
          room.settings = { ...base, werewolves: num(value.werewolves),
            sleepingWolves: Math.min(num(value.werewolves), num(value.sleepingWolves)),
            tanners: num(value.tanners),
            minions: num(value.minions), piedpiper: Math.min(1, num(value.piedpiper)), masons: num(value.masons) >= 2 ? 2 : 0,
            powers: Object.fromEntries(Object.keys(POWERS).map(id => [id, value.powers?.[id] ? 1 : 0])) };
        }
      } else if (type === 'moveSeat' && host && room.phase === 'lobby') {
        const player = room.players.find(p => p.id === target);
        const direction = Number(value);
        if (player && (direction === -1 || direction === 1) && room.players.length > 1) {
          const seats = [...room.players].sort((a, b) => a.seat - b.seat);
          const index = seats.indexOf(player);
          const neighbor = seats[(index + direction + seats.length) % seats.length];
          [player.seat, neighbor.seat] = [neighbor.seat, player.seat];
        }
      } else if (type === 'start' && host && room.phase === 'lobby') {
        const { werewolves: w, sleepingWolves = 0, tanners, minions = 0, piedpiper = 0, masons = 0, powers } = room.settings;
        const single = room.settings.cardMode === 'single';
        const sleeping = Math.min(sleepingWolves, w);
        const count = room.players.length;
        if (count < 4) return reply('You need at least 4 players.');
        if (w < 1 || w + tanners + minions + piedpiper + masons > count || w >= count - w)
          return reply('Use at least 1 werewolf, fewer than half the players.');
        // Single-role: explicit roles must fit the seats (plain
        // Villagers fill the rest), and only plain-Werewolf role
        // holders can start asleep (a wolf-side role card would give
        // its holder's side away from the public deck composition).
        const pairs = single
          ? pairDeck(room.settings.roles, room.settings.roleSides, count) : null;
        if (single && !pairs)
          return reply('There are more role cards than players — remove a role or add a player.');
        if (single && sleeping > (room.settings.roles.werewolf || 0))
          return reply('Sleeping wolves need plain Werewolf cards — add one or reduce sleeping wolves.');

        const wolfPowerCount = Object.entries(powers).reduce((total, [id, enabled]) =>
          total + (enabled && POWERS[id].allegiance === 'werewolf' ? 1 : 0), 0);
        // Wolf-only powers go to AWAKE werewolves only — a wolf-only
        // card would tell a sleeping wolf what they are.
        if (wolfPowerCount > w - sleeping)
          return reply(sleeping
            ? 'Wolf-only powers need awake werewolves — add a werewolf or reduce sleeping wolves.'
            : 'There must be at least one Werewolf for every wolf-only power.');
        // A Guardian Angel needs another villager-side player to guard:
        // at least two Villager/Mason allegiance cards in the deck.
        if (powers.guardianangel && count - w - tanners - minions - piedpiper < 2)
          return reply('The Guardian Angel needs another Villager or Mason to guard — add a villager-side card.');
        const powerCardCount = Object.entries(powers).reduce((total, [id, enabled]) =>
          total + (enabled ? 1 : 0), 0);
        // The Pied Piper never receives an additional power card, so the
        // power deck must fit on everyone else.
        if (powerCardCount > count - piedpiper)
          return reply(piedpiper
            ? 'The Pied Piper gets no additional power — there are more power cards than other players.'
            : 'There are more power cards than players.');
        // Validate power eligibility against a simulated deal first, so a
        // failed start never partially deals cards into the lobby (KI-5).
        // Single-role pairs are legal by construction, so no sim needed.
        if (!single) {
          const simSides = room.players.map((_, i) =>
            i < sleeping ? 'villager' : i < w ? 'werewolf' : i < w + tanners ? 'tanner' :
            i < w + tanners + minions ? 'minion' :
            i < w + tanners + minions + piedpiper ? 'piedpiper' :
            i < w + tanners + minions + piedpiper + masons ? 'mason' : 'villager');
          const simPool = simSides.filter(side => side !== 'piedpiper');
          const simPowers = Object.keys(powers).filter(id => powers[id])
            .sort((a, b) => Number(!!(POWERS[b].allegiance || POWERS[b].notWerewolf)) - Number(!!(POWERS[a].allegiance || POWERS[a].notWerewolf)));
          for (const id of simPowers) {
            const idx = simPool.findIndex(side => POWERS[id].allegiance
              ? side === POWERS[id].allegiance ||
                (POWERS[id].allegiance === 'villager' && side === 'mason')
              : POWERS[id].notWerewolf ? side !== 'werewolf' : true);
            if (idx < 0) return reply(`${POWERS[id].name} needs an eligible allegiance card.`);
            simPool.splice(idx, 1);
          }
        }
        const sideDeck = room.players.map((_, i) =>
          i < w ? 'werewolf' : i < w + tanners ? 'tanner' :
          i < w + tanners + minions ? 'minion' :
          i < w + tanners + minions + piedpiper ? 'piedpiper' :
          i < w + tanners + minions + piedpiper + masons ? 'mason' : 'villager');
        const draftMode = room.settings.draftMode || 'off';
        const draftAllegiance = !single && (draftMode === 'allegiance' || draftMode === 'both');
        const draftPower = !single && (draftMode === 'power' || draftMode === 'both');
        const sides = draftAllegiance ? sideDeck.map(() => null) : shuffle([...sideDeck]);
        // Single-role shuffled deal: fixed pairs dealt together.
        const dealtPairs = single && draftMode === 'off' ? shuffle([...pairs]) : null;
        room.players.forEach((p, i) => Object.assign(p,
          { allegiance: single ? (dealtPairs ? dealtPairs[i].allegiance : null) : sides[i],
            power: dealtPairs ? dealtPairs[i].power : null, alive: true, ready: false, seen: null,
            readings: [], lastPowerActionNight: null,
            witchUsed: false, cutthroatUsed: false, binibroUsed: false, binillionaireUsed: false, toughGirlWounded: false, foxLost: false, princeRevealed: false, promisedPrinceRevealed: false, shyamsterUsed: false, silversmithGiven: false,
            isVyshnanator: false, vyshnanated: null, lastProtectedId: null, lastSilencedId: null, lastDistractedId: null, lastPiperNight: null,
            guardianWardId: null, guardianHealUsed: false, guardianSavedCount: 0, mediumMessages: [], mediumSignalSeq: 0, alphaUsed: false, convertedNight: null, asleep: false, wokeNight: null, startedAsleep: false }));
        Object.assign(room, { log: [], playByPlay: [], gameSummary: null, step: null });
        if (draftMode === 'off') {
          // Sleeping wolves: a random subset of the werewolves starts
          // asleep, believing they are villagers (Aman + Naman, Dec 15).
          // Single-role: plain-Werewolf holders only (see above).
          for (const p of shuffle(room.players.filter(p =>
            p.allegiance === 'werewolf' && (!single || !p.power))).slice(0, sleeping)) {
            p.asleep = true; p.startedAsleep = true;
          }
          finishDeal(room, !single);
          return;
        }
        if (single) {
          // Draft in single-role mode drafts whole role cards in one
          // pass, whatever allegiance/power/both was selected.
          room.phase = 'draft';
          draft.begin(room, ['role'], { role: pairs.map(pair => pair.key) });
          return;
        }
        // Draft mode: the non-drafted dimension is dealt now but masked
        // in every view until the reveal (server/view.js).
        if (!draftAllegiance) {
          for (const p of shuffle(room.players.filter(p => p.allegiance === 'werewolf')).slice(0, sleeping)) {
            p.asleep = true; p.startedAsleep = true;
          }
        }
        room.phase = 'draft';
        const powerIds = Object.keys(powers).filter(id => powers[id]);
        draft.begin(room,
          [...(draftAllegiance ? ['allegiance'] : []), ...(draftPower ? ['power'] : [])],
          { allegiance: [...sideDeck],
            // Power pool: selected powers plus a blank for every other
            // power-eligible seat (the Piper never receives one).
            power: [...powerIds,
              ...Array(Math.max(0, count - piedpiper - powerIds.length)).fill(null)] });
        return;
      } else if (type === 'draftPick' && room.phase === 'draft') {
        draft.pick(room, me, value);
        return;
      } else if (type === 'ready' && room.phase === 'reveal') {
        me.ready = true;
        if (room.players.every(p => p.ready)) return night(room);
      } else if (room.phase === 'night' && me.alive) {
        if (type === 'alphaConvert' && room.step === 'wolves' &&
            !(room.nightNumber === 1 && room.settings.firstNightKill === false) &&
            me.allegiance === 'werewolf' && !me.asleep && me.power === 'alphawolf' && !me.alphaUsed) {
          // Private toggle: only the Alpha's own view carries it, so the
          // rest of the pack cannot tell who the Alpha is from the UI.
          room.alphaConverts = (room.alphaConverts || []).filter(id => id !== me.id);
          if (value) {
            room.alphaConverts.push(me.id);
            recordSecret(room, `Night ${room.nightNumber}: Alpha Wolf ${me.name} armed the conversion — tonight's victim will be turned instead of killed, unless protected.`);
          }
        } else if (type === 'pick' && room.step === 'wolves' && !(room.nightNumber === 1 && room.settings.firstNightKill === false) && me.allegiance === 'werewolf' && !me.asleep && t && t !== me) {
          room.picks[me.id] = t.id;
          recordSecret(room, `Night ${room.nightNumber}: Werewolf ${me.name} chose ${t.name}.`);
          if (awakeWolves(room).every(p => room.picks[p.id] === t.id)) room.done?.();
        } else if (type === 'power' && typeof POWERS[me.power]?.act === 'function' && t && me.lastPowerActionNight !== room.nightNumber && !isDrained(room, me) &&
            // The Vyshnanator acts at the Vyshnanator step with the stolen
            // power; the original holder acts at their own step. Both act.
            (me.isVyshnanator ? room.step === 'vyshnanator'
              : room.step === me.power)) {
          const second = room.players.find(p => p.id === target2 && p.alive);
          const actingPower = me.power;
          const exempt = NO_REDIRECT.has(me.power);
          const r1 = exempt ? { effective: t, redirected: false }
            : redirectTarget(room, me, t);
          const r2 = !second || exempt ? { effective: second, redirected: false }
            : redirectTarget(room, me, second);
          const ctx = { display: [t, second],
            redirected: r1.redirected || r2.redirected };
          if (POWERS[me.power].act(room, me, r1.effective, r2.effective, ctx)) {
            logRedirects(room, me, POWERS[actingPower].name, [r1, r2]);
            if (exempt) logRedirectException(room, me, POWERS[actingPower].name);
            // Copying is the Vyshnanator's whole night-one action: the
            // stolen power is dormant until night two (Aman, Dec 13).
            me.lastPowerActionNight = room.nightNumber;
            if (['silencer', 'bodyguard', 'cupid', 'raven', 'distractor'].includes(actingPower)) room.done?.();
          }
        } else if (type === 'power' && room.step === 'piedpiper' && me.allegiance === 'piedpiper' && t && me.lastPiperNight !== room.nightNumber) {
          const second = room.players.find(p => p.id === target2 && p.alive);
          const others = living(room).filter(p => p !== me);
          if (t !== me && (others.length === 1 && t === others[0] ||
              second && second !== t && second !== me)) {
            // A distracted Piper charms the Distractor instead of each
            // chosen target; both picks collapse to one charm.
            const chosenTargets = [t, ...(second && second !== t ? [second] : [])];
            const redirects = chosenTargets.map(c => redirectTarget(room, me, c));
            const targets = [...new Set(redirects.map(r => r.effective))];
            room.charmed = [...new Set([...(room.charmed || []), ...targets.map(p => p.id)])];
            // Re-charming someone already charmed is allowed; count every
            // charm so the target's notice can say they were charmed AGAIN.
            // The target is NOT told that night (Aman, Dec 13): charmNights
            // records when each charm landed and view.js only reveals
            // charms from earlier nights (or once dawn breaks), so no
            // toast/hand notice leaks the Piper step's timing.
            room.charmCounts = room.charmCounts || {};
            room.lastCharmNight = room.lastCharmNight || {};
            room.charmNights = room.charmNights || {};
            const recharm = targets.filter(p => room.charmCounts[p.id]);
            for (const p of targets) {
              room.charmCounts[p.id] = (room.charmCounts[p.id] || 0) + 1;
              room.lastCharmNight[p.id] = room.nightNumber;
              (room.charmNights[p.id] = room.charmNights[p.id] || [])
                .push(room.nightNumber);
            }
            room.charmHistory = room.charmHistory || [];
            room.charmHistory.push({ night: room.nightNumber, piper: me.name,
              targets: targets.map(p => p.name),
              again: targets.filter(p => recharm.includes(p)).map(p => p.name) });
            recordSecret(room, `Night ${room.nightNumber}: Pied Piper ${me.name} charmed ${targets.map(p => p.name + (recharm.includes(p) ? ' (again)' : '')).join(' and ')}.`);
            logRedirects(room, me, 'Pied Piper charm', redirects);
            me.lastPiperNight = room.nightNumber;
            room.done?.();
          }
        } else if (type === 'silverbullet' && room.step === 'silverbullet' && t && t !== me &&
            !isDrained(room, me) &&
            // No same-night shot: a bullet received tonight is usable
            // from the next night on (Aman, Dec 13).
            room.silverBullets?.some(b => !b.spent && b.holderId === me.id &&
              (b.givenNight ?? 0) < room.nightNumber)) {
          // One shot per night: spending closes the step even if the
          // holder somehow holds a second bullet (copied Silversmith).
          // A distracted holder's shot lands on the Distractor, like
          // every other targeted night action.
          const r = redirectTarget(room, me, t);
          room.silverBullets.find(b => !b.spent && b.holderId === me.id &&
            (b.givenNight ?? 0) < room.nightNumber).spent = true;
          room.nightDeaths.push({ id: r.effective.id, cause: 'Silver bullet' });
          recordSecret(room, `Night ${room.nightNumber}: Key moment: ${me.name} fired the silver bullet at ${r.effective.name}.`, { key: true });
          logRedirects(room, me, 'silver bullet shot', [r]);
          room.done?.();
        } else if (type === 'done' && room.step === 'silverbullet' &&
            room.silverBullets?.some(b => !b.spent && b.holderId === me.id &&
              (b.givenNight ?? 0) < room.nightNumber)) {
          recordSecret(room, `Night ${room.nightNumber}: ${me.name} held the silver bullet.`);
          room.done?.();
        } else if (type === 'witch' && me.power === 'witch' && !me.witchUsed && !isDrained(room, me) &&
            (me.isVyshnanator ? room.step === 'vyshnanator' : room.step === 'witch')) {
          if (value === 'save') {
            me.witchUsed = true;
            room.nightSave = true;
            room.witchSaverId = me.id;
            recordSecret(room, `Night ${room.nightNumber}: Witch ${me.name} used the blanket save.`, { key: true });
            room.done?.();
          } else if (value === 'kill' && t && t !== me) {
            // A distracted Witch's kill potion lands on the Distractor.
            // The blanket save is untargeted and never redirected.
            const r = redirectTarget(room, me, t);
            me.witchUsed = true;
            room.nightDeaths.push({ id: r.effective.id, cause: 'Witch' });
            recordSecret(room, `Night ${room.nightNumber}: Key moment: Witch ${me.name} killed ${r.effective.name} with the potion.`, { key: true });
            logRedirects(room, me, 'Witch kill', [r]);
            room.done?.();
          }
        } else if (type === 'done' &&
            (me.isVyshnanator || me.power === 'vyshnanator'
              ? room.step === 'vyshnanator'
              : room.step === me.power) &&
            (room.step === 'vyshnanator' || me.lastPowerActionNight === room.nightNumber || me.power === 'witch' || me.power === 'silencer' || me.power === 'nightsoothsayer' || me.power === 'silversmith' || me.power === 'medium' || isDrained(room, me) ||
            (me.power === 'fox' && me.foxLost) ||
            // Seedhir needs two distinct other living players; with
            // fewer than that left there is no reading to take, so the
            // step can be closed (it is still called every night).
            (me.power === 'seedhir' && living(room).length < 3) ||
            // Distractor with nobody new to distract (only last night's
            // target remains) may close their eyes instead of stalling.
            (me.power === 'distractor' && !living(room).some(p =>
              p !== me && p.id !== me.lastDistractedId)) ||
            me.power === 'whitewolf')) {
          if (me.power === 'witch' && !me.witchUsed)
            recordSecret(room, `Night ${room.nightNumber}: Witch ${me.name} kept the potion.`);
          room.done?.();
        }
      } else if (type === 'nominate' && room.phase === 'day' && (room.dayEliminations || 0) < 2 && me.alive && !isSilenced(room, me) && t) {
        // Multiple nominations can be open at once; the first one to be
        // seconded goes to a vote and supersedes the rest. One open
        // nomination per nominator, and a target is nominated once
        // (second the existing nomination instead of duplicating it).
        // Self-nomination is allowed (Aman, 2026-12-13) and counts
        // normally toward both limits.
        room.nominations = room.nominations || [];
        if (!room.nominations.some(x => x.by === me.id || x.target === t.id)) {
          room.nominations.push({ target: t.id, by: me.id });
          emitSound(room, 'nominate');
          recordPublicEvent(room, `Day ${room.nightNumber}: ${me.name} nominated ${t.name}.`);
        }
      } else if (type === 'second' && room.phase === 'day' && me.alive && !isSilenced(room, me)) {
        // The nominated player may second their own nomination (Aman,
        // 2026-12-13); the nominator still cannot second their own
        // nomination, so a vote always needs two distinct players.
        const open = room.nominations || [];
        const chosen = t ? open.find(x => x.target === t.id)
          : open.length === 1 ? open[0] : null;
        if (chosen && me.id !== chosen.by) {
          // Defense phase: phase 'vote' with started=false. Ballots stay
          // locked until the party leader starts the vote, so the
          // nominated player has time to defend themselves.
          room.nomination = { target: chosen.target, by: chosen.by, secondedBy: me.id, votes: {}, started: false };
          room.nominations = [];
          room.phase = 'vote';
          emitSound(room, 'nominate');
          recordPublicEvent(room, `Day ${room.nightNumber}: ${me.name} seconded the nomination of ${room.players.find(p => p.id === chosen.target)?.name}. The village hears their defense before voting.`);
        }
      } else if (type === 'startVote' && host && room.phase === 'vote' && n && !n.started) {
        n.started = true;
        startVoteReminder(room);
        emitSound(room, 'vote-start');
        recordPublicEvent(room, `Day ${room.nightNumber}: The party leader opened the vote on ${room.players.find(p => p.id === n.target)?.name}.`);
      } else if (type === 'dismissVote' && host && room.phase === 'vote' && n && !n.started) {
        // Leader backs out before ballots open: back to discussion with
        // a clean nominations slate.
        recordPublicEvent(room, `Day ${room.nightNumber}: The party leader dismissed the nomination of ${room.players.find(p => p.id === n.target)?.name} and returned the village to discussion.`);
        room.nomination = null;
        room.nominations = [];
        room.phase = 'day';
      } else if (type === 'withdraw' && room.phase === 'day' && !isSilenced(room, me)) {
        const open = room.nominations || [];
        const chosen = t ? open.find(x => x.target === t.id)
          : open.find(x => x.by === me.id) || (host && open.length === 1 ? open[0] : null);
        if (chosen && (me.id === chosen.by || host)) {
          recordPublicEvent(room, `Day ${room.nightNumber}: ${me.name} withdrew the nomination of ${room.players.find(p => p.id === chosen.target)?.name}.`);
          room.nominations = open.filter(x => x !== chosen);
        }
      } else if (type === 'bribe' && room.phase === 'vote' && n?.started && me.alive &&
          me.power === 'binillionaire' && !isSilenced(room, me) && !me.binillionaireUsed && !n.bribedBy && !(me.id in n.votes)) {
        me.binillionaireUsed = true;
        n.bribedBy = me.id;
        recordSecret(room, `Day ${room.nightNumber}: Key moment: Binillionaire ${me.name} bribed the village; their ballot counts as three votes.`, { key: true });
      } else if (type === 'vote' && room.phase === 'vote' && n?.started && me.alive && !isSilenced(room, me)) {
        // A ballot is final once cast, even if a client sends another event.
        if (me.id in n.votes) return;
        // The Village Idiot always votes yes and the Pacifist always votes no,
        // whatever their clients send.
        const ballot = me.power === 'villageidiot' ? true : me.power === 'pacifist' ? false : !!value;
        n.votes[me.id] = ballot;
        recordSecret(room, `Day ${room.nightNumber}: ${me.name} voted ${ballot ? 'Yes' : 'No'} on ${room.players.find(p => p.id === n.target)?.name}.`);
        await resolveVote(room);
      } else if (type === 'endDay' && host && (room.phase === 'day' || (room.phase === 'vote' && n && !n.started))) {
        recordPublicEvent(room, `Day ${room.nightNumber} ended.`);
        return night(room);
      }
      update(room);
    });
  });

};
