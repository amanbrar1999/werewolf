const { POWERS } = require('./powers');
const { living, isSilenced } = require('./util');
const { compactEvents } = require('./log');

module.exports = function createView(io) {
  // Each player only ever receives what they are allowed to know.
  function view(room, me) {
    const over = room.phase === 'over';
    // Dead players spectate with full information.
    const spectating = !me.alive && !['lobby', 'reveal'].includes(room.phase);
    const isWolf = me.allegiance === 'werewolf';
  return {
    code: room.code, phase: room.phase, settings: room.settings, log: room.log,
    winner: room.winner, nomination: room.nomination,
    nominations: room.nominations || [], lastVote: room.lastVote || null,
    gameSummary: over ? room.gameSummary : undefined,
    spectate: spectating ? {
      cards: room.players.map(p => ({ id: p.id, name: p.name, alive: p.alive,
        allegiance: p.allegiance, power: p.power ? (POWERS[p.power]?.name || p.power) + (p.isVyshnanator ? ' (Vyshnanator)' : '') : null })),
      events: compactEvents(room.playByPlay),
    } : undefined,
    powers: Object.entries(POWERS).map(([id, p]) => ({ id, name: p.name })),
    step: room.step,
    // Raven mark is public at dawn, hidden during the night.
    ravenMark: room.phase === 'night' ? undefined : room.ravenMark || undefined,
    ravenMarks: room.phase === 'night' ? [] : room.ravenMarks || [],
    dayEliminations: room.dayEliminations || 0,
    nightNumber: room.nightNumber || 0,
    me: { id: me.id, host: me.id === room.players[0].id, alive: me.alive,
      allegiance: me.allegiance, power: me.power, ready: me.ready, seen: me.seen,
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
      masons: me.allegiance === 'mason' && room.masonsRevealed ? room.masons.filter(id => id !== me.id) : undefined,
      tannerId: me.power === 'shyamster' ? room.players.find(p => p.allegiance === 'tanner')?.id : undefined,
      mediumMessages: me.power === 'medium' ? me.mediumMessages || [] : undefined,
      mediumSignalSeq: me.power === 'medium' ? me.mediumSignalSeq || 0 : undefined,
      mediumSubmission: !me.alive && room.phase === 'night' && room.step === 'medium'
        ? (room.mediumSubmissions || []).find(
            x => x.night === room.nightNumber && x.fromId === me.id) || undefined
        : undefined,
      guardianWardId: me.power === 'guardianangel' ? me.guardianWardId || undefined : undefined,
      guardianHealUsed: me.power === 'guardianangel' ? !!me.guardianHealUsed : undefined,
      guardianSavedCount: me.guardianSavedCount || undefined,
      foxLost: me.power === 'fox' ? !!me.foxLost : undefined,
      shyamsterUsed: me.power === 'nightsoothsayer' ? !!me.shyamsterUsed : undefined,
      silversmithGiven: me.power === 'silversmith' ? !!me.silversmithGiven : undefined,
      silverBulletCount: room.silverBullets?.some(b => b.holderId === me.id)
        ? room.silverBullets.filter(b => b.holderId === me.id && !b.spent).length : undefined,
      vyshnanated: me.vyshnanated || undefined,
      charmed: room.charmed?.includes(me.id) || undefined,
      charmCount: room.charmCounts?.[me.id] || undefined,
      lastCharmNight: room.lastCharmNight?.[me.id] || undefined,
      lover: room.lovers?.includes(me.id) ? room.lovers.find(id => id !== me.id) : undefined,
      wolves: me.allegiance === 'minion'
        ? room.players.filter(p => p.allegiance === 'werewolf').map(p => p.id) : undefined,
      wolfReady: room.wolfReady?.[me.id] || undefined,
      drained: room.phase === 'night' && (room.drainedIds?.includes(me.id) || room.drainedId === me.id) || undefined,
      vote: room.nomination?.votes?.[me.id] },
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, ready: p.ready,
      wolf: isWolf && p.allegiance === 'werewolf',
      pick: isWolf && room.step === 'wolves' ? room.picks[p.id] : undefined,
      silenced: (room.silences?.some(s => s.id === p.id) || room.silencedId === p.id) && ['day', 'vote'].includes(room.phase),
      prince: p.princeRevealed || undefined,
      cards: over ? [p.allegiance, p.power] : undefined,
    })),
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
}

  return { view, update };
};
