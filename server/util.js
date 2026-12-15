const { randomInt } = require('crypto');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const promptPause = Number(process.env.PROMPT_PAUSE_MS ?? 4500);
const closePromptPause = Number(process.env.CLOSE_PROMPT_PAUSE_MS ?? 3000);
// Every night role step is held open for a human-like sampled duration,
// whether the holder is alive and acting, dead, spent, drained, or absent
// (role selected but nobody holds it). A fixed or narrow-uniform pause
// (the old 3-5s) lets the table deduce that a step with nobody acting has
// a set timer. The mixture below mimics how long a living player takes:
// mostly a few seconds, sometimes quick, sometimes deliberating, hard
// capped so the night never drags. Mean ~4.2s, comparable to the old
// pause, but spread over 1.5-8s so no single duration reads as "dead".
// ROLE_STEP_PAUSE_MS pins an exact value (tests only).
const roleStepPauseOverride = process.env.ROLE_STEP_PAUSE_MS == null
  ? null : Number(process.env.ROLE_STEP_PAUSE_MS);
function sampleRoleStepPause(random = Math.random) {
  if (roleStepPauseOverride != null) return roleStepPauseOverride;
  const roll = random();
  const [min, max] = roll < 0.2 ? [1500, 2800]      // quick decision
    : roll < 0.8 ? [2800, 5200]                      // typical
    : [5200, 8000];                                  // deliberating
  return Math.round(min + random() * (max - min));
}
// Narrator prompt pauses get proportional jitter too, so the total step
// duration (wake prompt + step + close prompt) is not predictable either.
// Jitter scales with the configured pause, so test overrides of 0 stay 0.
// The Medium step needs a longer window: every dead player may pick a
// gesture and a target. The same sampled distribution runs whether the
// Medium is alive, dead, or drained, so duration leaks nothing about
// their status (only that the Medium is in the deck, which is public).
function sampleMediumStepPause(random = Math.random) {
  if (roleStepPauseOverride != null) return roleStepPauseOverride;
  return Math.round(8000 + random() * 7000);
}
const jitteredPause = (pause, random = Math.random) =>
  pause > 0 ? Math.round(pause * (0.85 + random() * 0.3)) : pause;

const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const living = room => room.players.filter(p => p.alive);
const wolves = room => living(room).filter(p => p.allegiance === 'werewolf');
// Sleeping Wolf (Aman + Naman, Dec 15): some werewolves start asleep,
// believing they are villagers. True allegiance stays 'werewolf' (parity,
// detectors, villager win all count them — Aman's rulings); `asleep`
// only gates what they know and whether they join the pack step. One
// living asleep wolf wakes at the start of each night (engine.js).
const isAsleep = p => !!p && p.allegiance === 'werewolf' && !!p.asleep;
const awakeWolves = room => wolves(room).filter(p => !p.asleep);
// Power-deal/copy eligibility side: an asleep wolf is dealt powers as a
// villager (wolf-only powers would out them on their own card), and
// keeps the power after waking.
const dealSide = p => isAsleep(p) ? 'villager' : p.allegiance;
// Guard the ids: drainedId/player.id both undefined must not read as a
// drain (unit-test fixtures without ids hit exactly that).
const isDrained = (room, player) => !!room && player.id != null &&
  (room.drainedIds?.includes(player.id) ||
    (room.drainedId != null && room.drainedId === player.id));

// Binary detection: werewolf or Lycan reads as werewolf — except the
// Vytlingwolf, a werewolf every detector reads as not a werewolf. The
// Vytlingwolf's camouflage is a power like any other, so a Vampire drain
// switches it off for the night: drained, they read as the werewolf they
// are (Aman, Dec 13). Callers must pass the room so the drain is visible.
const readsWerewolf = (p, room) =>
  (p.power !== 'vytlingwolf' || isDrained(room, p)) &&
  (p.allegiance === 'werewolf' || p.power === 'lycan');

// Adjacency is over the living circle: dead seats are skipped, so when a
// neighbour dies the next living player that side becomes the neighbour
// (same closing-up rule as Bear/Terrorist/Fox).
function areAdjacent(room, a, b) {
  const seats = [...room.players].filter(p => p.alive).sort((x, y) => x.seat - y.seat);
  const index = seats.indexOf(a);
  if (index < 0 || seats.length < 2) return false;
  return seats[(index - 1 + seats.length) % seats.length] === b ||
    seats[(index + 1) % seats.length] === b;
}

function isSilenced(room, player) {
  return (room.silences?.some(s => s.id === player.id) || room.silencedId === player.id) && ['day', 'vote'].includes(room.phase);
}

// Public "From the village" log entries are structured: { text, vote? }.
// Vote entries carry the revealed ballot breakdown so the client can
// render labeled, color-coded Yes/No voter lists.
const pushLog = (room, text, vote) =>
  room.log.unshift(vote ? { text, vote } : { text });

module.exports = { readsWerewolf, isDrained, pushLog, isAsleep, awakeWolves, dealSide,
  sleep, promptPause, closePromptPause, sampleRoleStepPause, sampleMediumStepPause, jitteredPause,
  shuffle, living, wolves, areAdjacent, isSilenced,
};
