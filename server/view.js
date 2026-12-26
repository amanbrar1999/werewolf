const { POWERS } = require('./powers');
const { living, isSilenced, isAsleep } = require('./util');
const { compactEvents } = require('./log');
const { deckBalance } = require('./balance');
const { endSpielAt } = require('./endSequence');

module.exports = function createView(io) {
  // Each player only ever receives what they are allowed to know.
  function view(room, me) {
    const over = room.phase === 'over';
    // Dead players spectate with full information.
    const spectating = !me.alive && !['lobby', 'reveal', 'draft'].includes(room.phase);
    // Sleeping wolf: sees a Villager card and no pack until they wake.
    // Dead players spectate with full information, so the mask lifts
    // on death (and at game over).
    const asleepMask = isAsleep(me) && me.alive && !over;
    // Draft phase: nobody's cards are known yet — the non-drafted
    // dimension is pre-dealt server-side, so mask own allegiance/power
    // and every derived identity (pack, Minion's wolves, Tanner) until
    // the reveal. Only the current picker sees their own offers; order,
    // progress, and other offers never leave the server.
    const drafting = room.phase === 'draft';
    const isWolf = !drafting && me.allegiance === 'werewolf' && !asleepMask;
    // Charms land secretly and are revealed at dawn (Aman, Dec 13):
    // a charm from tonight is absent from the target's view until the
    // phase leaves 'night'; earlier charms stay known through later
    // nights, and a re-charm tonight still shows only the old count.
    const knownCharmNights = (room.charmNights?.[me.id] || [])
      .filter(n => n < (room.nightNumber || 0) || room.phase !== 'night');
  return {
    code: room.code, phase: room.phase, settings: room.settings, log: room.log,
    // Deck balance is setup info, already public to seated players
    // (settings above); it never goes to the TV spectator payload.
    balance: deckBalance(room.settings, room.players.length),
    winner: room.winner,
    // Coordinated ending-spiel start (server epoch ms + server clock
    // for offset): every screen holds the normal view until then and
    // goes black together, narrator on or off (Aman, Dec 20).
    endSequence: over
      ? { spielAt: endSpielAt(room), serverNow: Date.now() } : undefined,
    nomination: room.nomination,
    nominations: room.nominations || [], lastVote: room.lastVote || null,
    ...(over ? { gameSummary: room.gameSummary } : {}),
    spectate: spectating ? {
      cards: room.players.map(p => ({ id: p.id, name: p.name, alive: p.alive,
        allegiance: p.allegiance, asleep: isAsleep(p) || undefined,
        power: p.power ? (POWERS[p.power]?.name || p.power) + (p.isVyshnanator ? ' (Vyshnanator)' : '') : null })),
      events: compactEvents(room.playByPlay),
      wolfChat: room.wolfChat || [],
    } : undefined,
    powers: Object.entries(POWERS).map(([id, p]) => ({ id, name: p.name })),
    draft: drafting && room.draft ? (() => {
      const pickerId = room.draft.order[room.draft.turn];
      const yourTurn = pickerId === me.id;
      return { pass: room.draft.passes[room.draft.passIndex], yourTurn,
        ...(yourTurn ? { offers: room.draft.offers,
          deadline: room.draft.deadline } : {}) };
    })() : undefined,
    step: room.step,
    // Raven mark is public at dawn, hidden during the night.
    ravenMark: room.phase === 'night' ? undefined : room.ravenMark || undefined,
    ravenMarks: room.phase === 'night' ? [] : room.ravenMarks || [],
    dayEliminations: room.dayEliminations || 0,
    nightNumber: room.nightNumber || 0,
    me: { id: me.id, host: me.id === room.players[0].id, alive: me.alive,
      allegiance: drafting ? null : asleepMask ? 'villager' : me.allegiance,
      wokeNight: me.wokeNight || undefined,
      power: drafting ? null : me.power, ready: me.ready, seen: me.seen,
      readings: me.readings || [], powerActed: me.lastPowerActionNight === room.nightNumber,
      silenced: (room.silences?.some(s => s.id === me.id) || room.silencedId === me.id) && ['day', 'vote'].includes(room.phase),
      hunterPending: room.pendingHunter === me.id,
      witchUsed: me.power === 'witch' ? !!me.witchUsed : undefined,
      lastProtected: me.power === 'bodyguard' ? me.lastProtectedId : undefined,
      lastSilenced: me.power === 'silencer' ? me.lastSilencedId : undefined,
      lastDistracted: me.power === 'distractor' ? me.lastDistractedId : undefined,
      cutthroatUsed: me.power === 'cutthroat' ? !!me.cutthroatUsed : undefined,
      binibroUsed: me.power === 'binibro' ? !!me.binibroUsed : undefined,
      binillionaireUsed: me.power === 'binillionaire' ? !!me.binillionaireUsed : undefined,
      bribed: room.nomination?.bribedBy === me.id || undefined,
      masons: !drafting && me.allegiance === 'mason' && room.masonsRevealed ? room.masons.filter(id => id !== me.id) : undefined,
      tannerId: !drafting && me.power === 'shyamster' ? room.players.find(p => p.allegiance === 'tanner')?.id : undefined,
      mediumMessages: me.power === 'medium' ? me.mediumMessages || [] : undefined,
      mediumSignalSeq: me.power === 'medium' ? me.mediumSignalSeq || 0 : undefined,
      mediumSubmission: !me.alive && room.phase === 'night' && room.step === 'medium'
        ? (room.mediumSubmissions || []).find(
            x => x.night === room.nightNumber && x.fromId === me.id) || undefined
        : undefined,
      guardianWardId: !drafting && me.power === 'guardianangel' ? me.guardianWardId || undefined : undefined,
      guardianHealUsed: me.power === 'guardianangel' ? !!me.guardianHealUsed : undefined,
      guardianSavedCount: me.guardianSavedCount || undefined,
      foxLost: me.power === 'fox' ? !!me.foxLost : undefined,
      shyamsterUsed: me.power === 'nightsoothsayer' ? !!me.shyamsterUsed : undefined,
      silversmithGiven: me.power === 'silversmith' ? !!me.silversmithGiven : undefined,
      // A bullet granted tonight is secret until dawn (Aman, Dec 13):
      // the holder's view carries no trace of it during that night, so
      // no toast/panel can leak the Silversmith step's timing. From
      // dawn on (phase leaves 'night', then later nights) it is known.
      silverBulletCount: (() => {
        const known = (room.silverBullets || []).filter(b => b.holderId === me.id &&
          ((b.givenNight ?? 0) < (room.nightNumber || 0) || room.phase !== 'night'));
        return known.length ? known.filter(b => !b.spent).length : undefined;
      })(),
      vyshnanated: me.vyshnanated || undefined,
      charmed: knownCharmNights.length ? true : undefined,
      charmCount: knownCharmNights.length || undefined,
      lastCharmNight: knownCharmNights[knownCharmNights.length - 1] || undefined,
      // Cupid's lovers learn at dawn (Aman, Dec 13): a pair set
      // tonight is absent from both lovers' views until the phase
      // leaves 'night' (no toast/hand leak of the Cupid step's
      // timing). A copied Cupid overwriting the pair on night two
      // still shows the old, already-known pair that night.
      lover: (() => {
        const known = (room.loversSetNight ?? 0) < (room.nightNumber || 0) ||
          room.phase !== 'night' ? room.lovers : room.prevLovers;
        return known?.includes(me.id) ? known.find(id => id !== me.id) : undefined;
      })(),
      // Minion knows the whole pack from the deal, sleeping wolves
      // included (they are werewolves; only the pack itself is blind).
      wolves: !drafting && me.allegiance === 'minion'
        ? room.players.filter(p => p.allegiance === 'werewolf').map(p => p.id) : undefined,
      wolfReady: room.wolfReady?.[me.id] || undefined,
      alphaUsed: me.power === 'alphawolf' ? !!me.alphaUsed : undefined,
      alphaArmed: me.power === 'alphawolf' && room.step === 'wolves' &&
        room.alphaConverts?.includes(me.id) ? true : undefined,
      // Dawn-gated like charms: the result (and the converted player's
      // notice) appears once the phase leaves 'night'.
      alphaResult: room.alphaResult?.byIds?.includes(me.id) &&
        room.phase !== 'night' ? room.alphaResult : undefined,
      convertedNight: me.convertedNight && room.phase !== 'night'
        ? me.convertedNight : undefined,
      // Pack emoji chat: living werewolves during the pack step only
      // (dead spectators get it via spectate below; Minion, villagers
      // and the TV payload never carry it).
      wolfChat: isWolf && me.alive && room.phase === 'night' && room.step === 'wolves'
        ? room.wolfChat || [] : undefined,
      drained: room.phase === 'night' && (room.drainedIds?.includes(me.id) || room.drainedId === me.id) || undefined,
      vote: room.nomination?.votes?.[me.id] },
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, ready: p.ready,
      // Pack visibility is awake-only: asleep wolves are not shown to
      // the pack (and see no pack themselves) until they wake.
      wolf: isWolf && p.allegiance === 'werewolf' && !p.asleep,
      pick: isWolf && room.step === 'wolves' ? room.picks[p.id] : undefined,
      silenced: (room.silences?.some(s => s.id === p.id) || room.silencedId === p.id) && ['day', 'vote'].includes(room.phase),
      // While ballots are open, WHO has voted is public (so the table can
      // see who it is waiting on); the choice, its weight, and any briber
      // stay secret until resolution. Only eligible voters (living, not
      // silenced) carry the flag, and only once voting has started — the
      // defense phase (started=false) shows nothing.
      hasVoted: room.phase === 'vote' && room.nomination?.started &&
        p.alive && !isSilenced(room, p)
        ? p.id in room.nomination.votes : undefined,
      prince: p.princeRevealed || undefined,
      promisedPrince: p.promisedPrinceRevealed || undefined,
      // Public only once the Prince that was Promised survives a vote;
      // nothing about the holder is public before that.
      publicAllegiance: p.promisedPrinceRevealed ? p.allegiance : undefined,
      cards: over ? [p.allegiance, p.power] : undefined,
    })),
  };
}

// A revealed ballot breakdown with the target's cards stripped out. The
// raw vote record (room.lastVote, log entries, voteHistory) carries
// targetAllegiance/targetPower for the end-game summary; none of that may
// reach a public spectator during play (at game over the full
// gameSummary reveal is sent deliberately, see spectatorView).
function publicVote(vote) {
  if (!vote) return null;
  const { day, target, nominatedBy, secondedBy, yes, no, weightedYes,
    weightedTotal, ravenBonus, bribeBonus, passed, princeSurvived } = vote;
  return { day, target, nominatedBy, secondedBy, yes, no, weightedYes,
    weightedTotal, ravenBonus, bribeBonus, passed, princeSurvived };
}

// Public spectator / TV view: ONLY what the whole room already knows.
// No seat, no cards, no private fields, and no player ids/tokens (players
// are referenced by seat). This is deliberately a separate builder from
// the per-player view above, never a filtered copy of it, so a new
// private field added there cannot leak here by accident. The e2e
// invariants deep-scan every spectator payload for forbidden keys.
function spectatorView(room) {
  const over = room.phase === 'over';
  const seatOf = id => room.players.find(p => p.id === id)?.seat;
  const silenced = p => (room.silences?.some(s => s.id === p.id) ||
    room.silencedId === p.id) && ['day', 'vote'].includes(room.phase);
  const n = room.nomination;
  return {
    spectator: true,
    code: room.code, phase: room.phase,
    // Only public dressing (name style, card mode) — deck composition
    // stays off the TV so the payload carries no power/allegiance-shaped
    // fields. Card mode is needed to render the game-over reveal as
    // unified role cards in single-role mode.
    settings: { vanillaNames: !!room.settings?.vanillaNames,
      cardMode: room.settings?.cardMode === 'single' ? 'single' : 'two' },
    nightNumber: room.nightNumber || 0,
    dayEliminations: room.dayEliminations || 0,
    // The last line the narrator spoke aloud to the whole room.
    narratorPrompt: room.narratorPrompt || null,
    // Latest public announcement (dawn deaths, vote outcome, daytime
    // kill, save, Prince survival) — the TV headline. All of it was
    // spoken to the room and is in the public log, so it leaks nothing.
    announcement: room.announcement || null,
    hunterPending: !!room.pendingHunter,
    winner: over ? room.winner : null,
    endSequence: over
      ? { spielAt: endSpielAt(room), serverNow: Date.now() } : undefined,
    players: [...room.players].sort((a, b) => a.seat - b.seat).map(p => ({
      seat: p.seat, name: p.name, alive: p.alive, ready: !!p.ready,
      leader: p === room.players[0],
      silenced: silenced(p),
      // Who has voted is public while ballots are open (choice secret).
      hasVoted: room.phase === 'vote' && n?.started && p.alive && !silenced(p)
        ? p.id in n.votes : undefined,
      prince: p.princeRevealed || undefined,
      // Revealed only after surviving a vote — public from then on.
      promisedPrince: p.promisedPrinceRevealed || undefined,
      publicAllegiance: p.promisedPrinceRevealed ? p.allegiance : undefined,
    })),
    nominations: (room.nominations || []).map(x => ({
      target: seatOf(x.target), by: seatOf(x.by) })),
    nomination: n ? {
      target: seatOf(n.target), by: seatOf(n.by),
      secondedBy: seatOf(n.secondedBy), started: !!n.started,
      cast: Object.keys(n.votes || {}).length,
      eligible: living(room).filter(p => !silenced(p)).length,
      bribeActive: !!n.bribedBy,
    } : null,
    lastVote: publicVote(room.lastVote),
    // Raven mark is public at dawn, hidden during the night.
    ravenMarks: room.phase === 'night' ? []
      : [...new Set([...(room.ravenMarks || []),
          ...(room.ravenMark ? [room.ravenMark] : [])])].map(seatOf),
    log: (room.log || []).map(entry => typeof entry === 'string'
      ? { text: entry }
      : { text: entry.text,
          ...(entry.vote ? { vote: publicVote(entry.vote) } : {}) }),
    // At game over the TV reveals everything (Aman, 2026-12-13): all
    // cards and the secret play-by-play, same gameSummary seated
    // players get. Strictly gated on phase 'over' — during play the
    // payload above stays public-only.
    ...(over ? { gameSummary: room.gameSummary } : {}),
    publicSummary: over ? {
      winner: room.winner,
      deaths: (room.timeline || []).map(d => ({
        round: d.round, phase: d.phase, player: d.player, cause: d.cause })),
      ballots: (room.voteHistory || []).map(publicVote),
    } : undefined,
  };
}

function update(room) {
  if (room.nomination) room.nomination.cast = Object.keys(room.nomination.votes).length;
  for (const p of room.players) {
    const v = view(room, p);
    // votes stay secret until everyone has voted
    if (v.nomination) v.nomination = { ...v.nomination, votes: undefined,
      bribedBy: undefined, bribeActive: !!room.nomination.bribedBy };
    io.to(p.socket).emit('state', v);
  }
  if (room.spectators?.size) {
    const v = spectatorView(room);
    for (const socketId of room.spectators) io.to(socketId).emit('state', v);
  }
}

  return { view, spectatorView, update };
};
