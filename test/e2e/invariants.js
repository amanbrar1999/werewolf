'use strict';
// Hidden-information invariants, checked against EVERY state snapshot the
// server emits during every scenario (see harness.js). A violation means a
// player received information the rules say they must not have — the worst
// class of bug in this game, since phones are the only secrecy boundary.
//
// Allowed knowledge (from server/view.js design + AGENTS.md):
//   * own allegiance/power/readings/seen, own usage flags
//   * werewolves: pack identities (wolf flag) and pack picks during wolves step
//   * minion: wolf identities; masons: each other after night-1 reveal
//   * shyamster: tanner identity; lovers: each other; charmed: own charm
//     (dawn-deferred); silver bullet: own count from dawn after the grant
//   * dead players: full spectator information; everyone at game over
//   * public: seats, alive, ready, silenced (day), prince reveal,
//     promised-prince power+allegiance (only after vote survival), raven
//     marks, settings/deck composition, public log, dayEliminations,
//     bribeActive (anonymous), nomination target/by/cast count, and —
//     only while ballots are open — hasVoted for eligible (living,
//     non-silenced) voters: who has voted is public, never the choice,
//     its weight, or the briber
function checkStateInvariants(room, state, violations) {
  const me = room.players.find(p => p.id === state.me?.id);
  if (!me) { violations.push('state emitted for unknown player'); return; }
  const over = state.phase === 'over';
  const spectating = !me.alive && !['lobby', 'reveal', 'draft'].includes(state.phase);
  const drafting = state.phase === 'draft';
  const bad = msg => violations.push(`${me.name} (${me.allegiance}/${me.power || '-'}): ${msg}`);

  if (!over && me.alive && state.gameSummary) bad('gameSummary leaked before game over');
  if (!spectating && state.spectate) bad('spectate payload sent to non-spectator');
  if (state.protectedId !== undefined || state.protectedIds !== undefined)
    bad('bodyguard protection leaked');
  if (state.drainedId !== undefined) bad('drainedId leaked');
  if (state.distractions !== undefined || state.distractedId !== undefined)
    bad('distraction state leaked');
  if (state.charmed !== undefined) bad('charmed list leaked');
  if (state.lovers !== undefined) bad('lovers list leaked');
  if (state.playByPlay !== undefined) bad('playByPlay leaked');

  const n = state.nomination;
  if (n) {
    if (n.votes !== undefined) bad('nomination votes leaked');
    if (n.bribedBy !== undefined) bad('bribedBy identity leaked');
  }

  const m = state.me;
  const gated = [
    ['witchUsed', me.power === 'witch'],
    ['lastProtected', me.power === 'bodyguard'],
    ['lastSilenced', me.power === 'silencer'],
    ['lastDistracted', me.power === 'distractor'],
    ['cutthroatUsed', me.power === 'cutthroat'],
    ['binibroUsed', me.power === 'binibro'],
    ['binillionaireUsed', me.power === 'binillionaire'],
    ['foxLost', me.power === 'fox'],
    ['shyamsterUsed', me.power === 'nightsoothsayer'],
    ['tannerId', !drafting && me.power === 'shyamster'],
    ['mediumMessages', me.power === 'medium'],
    ['mediumSignalSeq', me.power === 'medium'],
    ['mediumSubmission', !me.alive && room.phase === 'night' && room.step === 'medium'],
    ['guardianWardId', !drafting && me.power === 'guardianangel'],
    ['guardianHealUsed', me.power === 'guardianangel'],
    ['silversmithGiven', me.power === 'silversmith'],
    // Dawn-deferred grant: no trace of a bullet received tonight.
    ['silverBulletCount', !!room.silverBullets?.some(b => b.holderId === me.id &&
      ((b.givenNight ?? 0) < (room.nightNumber || 0) || room.phase !== 'night'))],
    ['wolves', !drafting && me.allegiance === 'minion'],
    ['masons', !drafting && me.allegiance === 'mason' && room.masonsRevealed],
    // Dawn-deferred lovers: a pair set tonight must not appear in
    // either lover's view until dawn (old pair still shows).
    ['lover', !!(((room.loversSetNight ?? 0) < (room.nightNumber || 0) ||
      room.phase !== 'night' ? room.lovers : room.prevLovers)?.includes(me.id))],
    // Dawn-deferred charm: tonight's charm (or re-charm count) must
    // not appear in the target's view until dawn.
    ['charmed', (room.charmNights?.[me.id] || []).some(
      n => n < (room.nightNumber || 0) || room.phase !== 'night')],
    ['charmCount', (room.charmNights?.[me.id] || []).some(
      n => n < (room.nightNumber || 0) || room.phase !== 'night')],
    ['lastCharmNight', (room.charmNights?.[me.id] || []).some(
      n => n < (room.nightNumber || 0) || room.phase !== 'night')],
    ['drained', (room.drainedIds?.includes(me.id) || room.drainedId === me.id)],
    ['bribed', room.nomination?.bribedBy === me.id],
  ];
  for (const [field, allowed] of gated)
    if (m[field] !== undefined && !allowed) bad(`me.${field} leaked to ineligible player`);
  if (m.toughGirlWounded !== undefined) bad('own toughGirlWounded disclosed');
  // Sleeping wolf sees a Villager card until they wake (or die / game over).
  // During the draft nobody's cards are known, own included.
  const expectedAllegiance = drafting ? null
    : me.allegiance === 'werewolf' && me.asleep && me.alive && !over
      ? 'villager' : me.allegiance;
  if (m.allegiance !== expectedAllegiance) bad('own allegiance wrong in view');
  if (m.wokeNight !== undefined && !me.wokeNight) bad('wokeNight leaked before waking');
  if (m.asleep !== undefined) bad('own asleep flag disclosed');
  if ((m.power || null) !== (drafting ? null : me.power || null)) bad('own power wrong in view');
  // Draft offers go only to the current picker; order/progress never sent.
  if (state.draft !== undefined) {
    if (!drafting) bad('draft payload outside draft phase');
    const pickerId = room.draft?.order[room.draft.turn];
    if (state.draft.yourTurn !== (pickerId === me.id)) bad('draft yourTurn wrong');
    if (pickerId !== me.id && state.draft.offers !== undefined)
      bad('draft offers leaked to non-picker');
    if (state.draft.order !== undefined || state.draft.turn !== undefined)
      bad('draft order/progress leaked');
  } else if (drafting) bad('draft payload missing during draft');
  if (me.allegiance === 'piedpiper' && me.power) bad('pied piper holds an additional power');

  for (const p of state.players) {
    const truth = room.players.find(x => x.id === p.id);
    if (!truth) { bad('unknown player in roster'); continue; }
    if (!over && !spectating && p.cards !== undefined) bad(`cards of ${p.name} leaked`);
    if (p.allegiance !== undefined && !over) bad(`allegiance of ${p.name} leaked`);
    // Prince that was Promised: allegiance public ONLY after survival.
    if (p.publicAllegiance !== undefined &&
        !(truth.power === 'promisedprince' && truth.promisedPrinceRevealed))
      bad(`publicAllegiance of ${p.name} leaked before promised-prince survival`);
    if (p.publicAllegiance !== undefined && p.publicAllegiance !== truth.allegiance)
      bad(`publicAllegiance of ${p.name} is wrong`);
    if (p.promisedPrince && !(truth.power === 'promisedprince' && truth.promisedPrinceRevealed))
      bad(`promisedPrince flag for ${p.name} leaked before survival`);
    if (p.power !== undefined && !over) bad(`power of ${p.name} leaked`);
    if (p.readings !== undefined || p.seen !== undefined) bad(`readings of ${p.name} leaked`);
    if (p.toughGirlWounded !== undefined) bad(`toughGirlWounded of ${p.name} leaked`);
    if (p.wolf && !(me.allegiance === 'werewolf' && !me.asleep) && !spectating && !over) bad(`wolf flag for ${p.name} leaked to non-awake-wolf`);
    if (p.wolf && !(truth.allegiance === 'werewolf' && !truth.asleep)) bad(`wolf flag wrongly set on ${p.name}`);
    if (p.asleep !== undefined && !spectating && !over) bad(`asleep flag of ${p.name} leaked`);
    if (p.pick !== undefined && !(me.allegiance === 'werewolf' && !me.asleep && state.step === 'wolves'))
      bad(`wolf pick of ${p.name} leaked outside wolves step`);
    if (p.alive !== truth.alive) bad(`alive flag wrong for ${p.name}`);
    // hasVoted: boolean ballot-cast status for eligible voters, only
    // while voting is started; absent in defense/day/night, and never
    // on dead or silenced players. It must match the server ballot box
    // exactly and carry no choice/weight/briber side channel.
    const silencedTruth = (room.silences?.some(s => s.id === truth.id) ||
      room.silencedId === truth.id) && ['day', 'vote'].includes(state.phase);
    const ballotsOpen = state.phase === 'vote' && room.nomination?.started;
    if (p.hasVoted !== undefined) {
      if (!ballotsOpen) bad(`hasVoted for ${p.name} leaked outside open voting`);
      else if (!truth.alive || silencedTruth)
        bad(`hasVoted set on ineligible ${p.name}`);
      else if (p.hasVoted !== (truth.id in room.nomination.votes))
        bad(`hasVoted wrong for ${p.name}`);
    } else if (ballotsOpen && truth.alive && !silencedTruth) {
      bad(`hasVoted missing for eligible ${p.name} during open voting`);
    }
    if (p.vote !== undefined || p.voteWeight !== undefined || p.bribed !== undefined)
      bad(`ballot choice/weight/bribe flag for ${p.name} leaked`);
  }

  // Public log must never name a secret action. (Deaths/votes/marks are
  // public; who protected/checked/drained/charmed whom is not.)
  for (const entry of state.log || []) {
    const line = entry.text ?? entry;
    if (/Bodyguard .* protected|Seer .* checked|drained|charmed|distracted|redirected|(?:Soothsayer|Mentalist) .* checked|Fox .* sniffed|Silencer .* silenced|Vyshnanator .* copied|bribed the village|silver bullet to|fired the silver bullet/i.test(line))
      bad(`secret action in public log: "${line}"`);
  }
}

// Public spectator / TV payloads: deep-scan EVERY key at any depth.
// During play the TV must never carry a card, a private reading, a
// secret ballot, or even a player id/token. At game over ('over') the
// full reveal is deliberate (Aman, 2026-12-13): gameSummary with all
// cards + secret play-by-play, exactly like seated players — but ids,
// tokens and live private state stay forbidden even then.
const SPECTATOR_ALWAYS_FORBIDDEN_KEYS = new Set([
  'me', 'spectate', 'readings', 'seen', 'token', 'id',
  'wolf', 'pick', 'bribedBy',
  'tannerId', 'lover', 'lovers', 'charmed', 'charmCount', 'masons',
  'wolves', 'drained', 'protectedId', 'protectedIds', 'witchUsed',
  'lastProtected', 'lastSilenced', 'cutthroatUsed', 'binibroUsed',
  'binillionaireUsed', 'foxLost', 'shyamsterUsed', 'vyshnanated',
  'toughGirlWounded', 'step', 'picks', 'settings-powers',
]);
const SPECTATOR_PRE_OVER_FORBIDDEN_KEYS = new Set([
  'allegiance', 'power', 'powerName', 'cards',
  'gameSummary', 'playByPlay', 'votes', 'targetAllegiance', 'targetPower',
]);
function checkSpectatorInvariants(room, state, violations) {
  const bad = msg => violations.push(`TV spectator (${state.phase}): ${msg}`);
  if (state.spectator !== true) bad('spectator flag missing');
  // Public dressing only: name style + card mode (needed to render the
  // game-over reveal as unified role cards). Deck composition, roles,
  // and sides must never reach the TV during play.
  if (state.settings && Object.keys(state.settings)
      .some(k => !['vanillaNames', 'cardMode'].includes(k)))
    bad(`settings leaked beyond vanillaNames/cardMode: ${Object.keys(state.settings)}`);
  const walk = (value, path) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (SPECTATOR_ALWAYS_FORBIDDEN_KEYS.has(key) ||
          (state.phase !== 'over' && SPECTATOR_PRE_OVER_FORBIDDEN_KEYS.has(key)))
        bad(`forbidden key ${path}.${key}`);
      walk(child, `${path}.${key}`);
    }
  };
  for (const sp of state.players || []) {
    const truth = room.players.find(p => p.seat === sp.seat);
    if (sp.publicAllegiance !== undefined &&
        (!truth?.promisedPrinceRevealed || sp.publicAllegiance !== truth.allegiance))
      bad(`publicAllegiance leaked for seat ${sp.seat}`);
    if (sp.promisedPrince && !truth?.promisedPrinceRevealed)
      bad(`promisedPrince leaked for seat ${sp.seat}`);
  }
  walk(state, 'state');
  const json = JSON.stringify(state);
  for (const p of room.players) {
    if (p.id && json.includes(p.id)) bad(`player id of ${p.name} leaked`);
    if (p.token && json.includes(p.token)) bad(`token of ${p.name} leaked`);
  }
  if (state.phase !== 'over') {
    if (state.winner) bad('winner leaked before game over');
    if (state.publicSummary) bad('publicSummary leaked before game over');
    if (state.gameSummary) bad('gameSummary reveal leaked before game over');
  }
  if (state.phase === 'night' && state.ravenMarks?.length)
    bad('raven mark leaked during the night');
  for (const entry of state.log || []) {
    const line = entry.text ?? entry;
    if (/Bodyguard .* protected|Seer .* checked|drained|charmed|(?:Soothsayer|Mentalist) .* checked|Fox .* sniffed|Silencer .* silenced|Vyshnanator .* copied|bribed the village/i.test(line))
      bad(`secret action in public log: "${line}"`);
  }
}

module.exports = { checkStateInvariants, checkSpectatorInvariants };
