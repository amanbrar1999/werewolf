'use strict';
// Deck balance weights (Binil + Naman + Sanchit + Aman, Dec 13/14).
// Positive favors the village, negative favors the werewolves; a deck
// summing near zero is balanced. Because everyone holds TWO cards
// (allegiance + power), a power's weight depends on the allegiance it
// lands on — a Seer dealt to a werewolf helps the pack, not the village
// (Aman: base-game weights assume one card per player, so they do not
// transfer). A power in the deck therefore contributes its EXPECTED
// weight over the eligible allegiance cards it could be dealt to.
// These are house numbers, tuned by feel — adjust freely.
const { POWERS } = require('./powers');
const { powerSide, deriveDeck } = require('./roles');

// Allegiance anchors match Ultimate Werewolf's printed values
// (werewolf -6, villager +1, mason +2); the rest are audited against
// this game's mechanics (Dec 14 audit, Aman: Knight at [3,0] looked
// wrong, so every weight was re-checked). Minion knows the pack and
// counts for parity but has no kill and reads not-wolf: -4, not the
// official -6. Piper charms two a night toward a solo win: -3.
const ALLEGIANCE_WEIGHTS = {
  werewolf: -6, villager: 1, mason: 2, minion: -4, tanner: -1, piedpiper: -3,
};

// [on a villager-side card, on a werewolf card], incremental over a
// plain card of that allegiance. Minion counts as wolf-side at 70%
// (wins with wolves, no pack kill); Tanner is chaos (~0); Mason is
// villager-side; the Pied Piper never gets a power.
//
// Tier guide: 5-6 = game-defining (repeated exact info, guaranteed
// wolf death, conversion); 3-4 = strong (extra kill/save, nightly
// block); 1-2 = modest or conditional; <=0 = handicap/chaos.
// Detector powers are worth far less on a wolf: the pack already
// knows who the wolves are, so a binary reading mostly confirms
// non-wolves. Powers that only trigger off the pack kill (Knight,
// Tough Girl, Bodyguard) are inert on a wolf — the pack won't eat
// its own — hence wolf-side 0, which is correct, not a display bug.
const POWER_WEIGHTS = {
  // Information: Seer +6 matches the official ~+7 total card.
  seer: [6, -2], seedhir: [5, -2],
  fox: [3, -1], // coarse trio, spends itself on a miss
  bear: [2, 1], // growl is public info: helps the village either way
  soothsayer: [2, 0], nightsoothsayer: [2, -1], // one pair reading
  medium: [2, 0], // villager-only; dead gestures are lossy info
  // Kills / saves / blocks.
  witch: [4, -4], // one potion here (blanket save OR kill), not both
  knight: [5, 0], // wolf-killed => nearest wolf certainly dies
  hunter: [3, -3], cutthroat: [3, -3], silversmith: [3, 0],
  bodyguard: [3, 0], guardianangel: [3, 0], diseased: [3, 0],
  silencer: [3, -4], vishvampire: [2, -3], distractor: [3, 0],
  toughgirl: [2, 0], // delays the death a night; she still dies
  // Vote manipulation.
  raven: [2, -2], binillionaire: [2, -3],
  prince: [2, -3], // a wolf surviving the hang wastes the day
  promisedprince: [2, 1], // allegiance reveal: confirmed villager,
  //                          or a publicly outed wolf
  villageidiot: [-1, 2], // a wolf forced to vote yes can hang a wolf
  pacifist: [-2, 2], // a wolf forced to vote no cannot help hang a villager
  // Chaos / conditional / copy.
  vyshnanator: [3, -3], // worth roughly the average power it copies
  cupid: [-1, -2], // blind lovers usually cost the village a body;
  //                   a wolf Cupid can shield a packmate with one
  terrorist: [0, -3], // villager-side neighbours are usually villagers
  binibro: [-1, -1], angel: [-1, -1],
  // Villager-only handicaps (second number never used). Lycan -2 is
  // the official -1 card minus the +1 villager it replaces.
  shyamster: [1, 0], lycan: [-2, 0], cursed: [-3, 0],
  villagedrunk: [-2, 0],
  // Werewolf-only (first number never used). White Wolf is POSITIVE:
  // it kills wolves, so vs a plain wolf it weakens the pack (official
  // Lone Wolf -5 vs Werewolf -6); the solo-win threat only claws
  // part of that back.
  vytlingwolf: [0, -4], whitewolf: [0, 1], kamikazewolf: [0, -2],
  alphawolf: [0, -5],
};

// Sleeping Wolf weight guess: +2 per sleeping wolf (effective -4 vs a
// plain werewolf's -6). They still count for parity and detectors read
// them as wolves, but they may vote/power against the pack, can be
// hanged or even pack-killed before waking, and the pack starts
// incomplete. Less of a handicap than a Minion (-4, no kill ever)
// because they do wake and join the kill; more than nothing because
// the village gets free information-free days against them.
const SLEEPING_WOLF_WEIGHT = 2;

function allegianceCounts(settings, count) {
  const w = settings.werewolves || 0, t = settings.tanners || 0;
  const m = settings.minions || 0, piper = settings.piedpiper || 0;
  const masons = settings.masons || 0;
  const sleeping = Math.min(w, settings.sleepingWolves || 0);
  return { werewolf: w, sleeping, tanner: t, minion: m, piedpiper: piper,
    mason: masons, villager: Math.max(0, count - w - t - m - piper - masons) };
}

// Expected weight of one power card given the allegiance mix it can
// land on (restricted powers only reach their eligible side).
function expectedPowerWeight(id, counts) {
  const [v, w] = POWER_WEIGHTS[id] || [0, 0];
  const def = POWERS[id];
  // Sleeping wolves are dealt powers as villagers and use them as
  // villagers until they wake, so they take the villager-side weight;
  // wolf-only powers can only land on awake werewolves.
  const seats = [
    ['villager', counts.villager + counts.mason + counts.sleeping, v],
    ['werewolf', counts.werewolf - counts.sleeping, w],
    ['minion', counts.minion, w * 0.7],
    ['tanner', counts.tanner, 0],
  ].filter(([side]) => def.allegiance
    ? side === def.allegiance
    : def.notWerewolf ? side !== 'werewolf' : true);
  const total = seats.reduce((sum, [, n]) => sum + n, 0);
  if (!total) return 0;
  return seats.reduce((sum, [, n, weight]) => sum + n * weight, 0) / total;
}

function deckBalance(settings, count) {
  const counts = allegianceCounts(settings, count);
  const allegiance = Object.entries(counts)
    .reduce((sum, [side, n]) => sum + n * (ALLEGIANCE_WEIGHTS[side] || 0), 0) +
    counts.sleeping * SLEEPING_WOLF_WEIGHT;
  const powers = {};
  let powerTotal = 0;
  // Single-role mode: each role's side is fixed by the leader, so a
  // power contributes its exact side weight — no expected-value
  // averaging over allegiances it could land on.
  const single = settings.cardMode === 'single';
  for (const id of Object.keys(POWERS)) {
    powers[id] = single
      ? (POWER_WEIGHTS[id] || [0, 0])[powerSide(id, settings.roleSides) === 'werewolf' ? 1 : 0]
      : Math.round(expectedPowerWeight(id, counts) * 10) / 10;
    if (settings.powers?.[id]) powerTotal += powers[id];
  }
  const total = Math.round((allegiance + powerTotal) * 10) / 10;
  return { total, allegiance, powers: Math.round(powerTotal * 10) / 10,
    powerWeights: powers, sideWeights: POWER_WEIGHTS,
    label: Math.abs(total) <= 2 ? 'Balanced'
      : total > 0 ? 'Village-favored' : 'Wolf-favored' };
}

// Automatic mode (Sanchit + Aman): sample candidate decks for the
// current table size and keep one whose balance lands near zero.
// A little score jitter keeps rerolls varied instead of always
// returning the single mathematically-best deck.
function balancedDeck(count, rng = Math.random) {
  const ids = Object.keys(POWERS);
  const pick = arr => arr[Math.floor(rng() * arr.length)];
  const chance = p => rng() < p;
  let best = null;
  for (let i = 0; i < 1500; i++) {
    const wolves = count < 7 ? 1
      : Math.max(1, Math.round(count / 4) + pick([-1, 0, 0, 1]));
    if (wolves < 1 || wolves >= count - wolves) continue;
    const settings = {
      werewolves: wolves,
      tanners: count >= 7 && chance(0.3) ? 1 : 0,
      minions: count >= 8 && chance(0.3) ? 1 : 0,
      piedpiper: count >= 9 && chance(0.2) ? 1 : 0,
      masons: count >= 8 && chance(0.35) ? 2 : 0,
      powers: {},
    };
    const special = settings.tanners + settings.minions +
      settings.piedpiper + settings.masons;
    if (wolves + special > count) continue;
    const villagerSide = count - wolves - settings.tanners -
      settings.minions - settings.piedpiper;
    // Roughly half the table holds a power, give or take.
    const wanted = Math.max(1, Math.min(count - settings.piedpiper,
      Math.round(count * (0.35 + rng() * 0.4))));
    const pool = [...ids].sort(() => rng() - 0.5);
    let wolfOnly = 0;
    for (const id of pool) {
      if (Object.keys(settings.powers).length >= wanted) break;
      if (POWERS[id].allegiance === 'werewolf' && wolfOnly >= wolves) continue;
      if (id === 'guardianangel' && villagerSide < 2) continue;
      if (id === 'shyamster' && !settings.tanners) continue;
      if (POWERS[id].allegiance === 'werewolf') wolfOnly++;
      settings.powers[id] = 1;
    }
    for (const id of ids) settings.powers[id] = settings.powers[id] ? 1 : 0;
    const { total } = deckBalance(settings, count);
    const score = Math.abs(total) + rng() * 2;
    if (!best || score < best.score) best = { settings, score, total };
  }
  return best?.settings;
}

// Automatic mode for single-role decks: sample role decks (plain
// Villager fills the rest) and keep a near-zero one under the exact
// side weights. Any-side powers mostly sit on their classic villager
// side, occasionally flipped to the wolves for variety; the plain
// Werewolf count absorbs wolf-side roles so total wolves stay sane.
function balancedSingleDeck(count, rng = Math.random) {
  const ids = Object.keys(POWERS);
  const pick = arr => arr[Math.floor(rng() * arr.length)];
  const chance = p => rng() < p;
  let best = null;
  for (let i = 0; i < 1500; i++) {
    const wolves = count < 7 ? 1
      : Math.max(1, Math.round(count / 4) + pick([-1, 0, 0, 1]));
    if (wolves < 1 || wolves >= count - wolves) continue;
    const roles = {};
    const roleSides = {};
    if (count >= 7 && chance(0.3)) roles.tanner = 1;
    if (count >= 8 && chance(0.3)) roles.minion = 1;
    if (count >= 9 && chance(0.2)) roles.piedpiper = 1;
    if (count >= 8 && chance(0.35)) roles.mason = 2;
    const wanted = Math.max(1, Math.round(count * (0.35 + rng() * 0.4)));
    const pool = [...ids].sort(() => rng() - 0.5);
    let wolfRoles = 0;
    for (const id of pool) {
      if (Object.keys(roles).filter(r => POWERS[r]).length >= wanted) break;
      const def = POWERS[id];
      const side = def.allegiance === 'werewolf' ? 'werewolf'
        : def.allegiance === 'villager' || def.notWerewolf ? 'villager'
        : chance(0.2) ? 'werewolf' : 'villager';
      if (side === 'werewolf' && wolfRoles >= wolves) continue;
      if (id === 'shyamster' && !roles.tanner) continue;
      if (side === 'werewolf') { wolfRoles++; if (side !== def.allegiance) roleSides[id] = 'werewolf'; }
      roles[id] = 1;
    }
    // Plain werewolves fill the wolf count not taken by wolf roles
    // (at least the wolf roles themselves if they exceed the target).
    roles.werewolf = Math.max(0, wolves - wolfRoles);
    if (!roles.werewolf) delete roles.werewolf;
    const derived = deriveDeck(roles, roleSides);
    if (derived.explicitCount > count) continue;
    if (derived.werewolves >= count - derived.werewolves) continue;
    // Guardian Angel needs another villager-side seat to guard.
    if (roles.guardianangel &&
        count - derived.werewolves - derived.tanners - derived.minions -
          derived.piedpiper < 2) continue;
    const settings = { cardMode: 'single', roles, roleSides, ...derived };
    delete settings.plainWerewolves; delete settings.explicitCount;
    const { total } = deckBalance(settings, count);
    const score = Math.abs(total) + rng() * 2;
    if (!best || score < best.score)
      best = { settings: { roles, roleSides }, score, total };
  }
  return best?.settings;
}

module.exports = { ALLEGIANCE_WEIGHTS, POWER_WEIGHTS, SLEEPING_WOLF_WEIGHT, deckBalance, balancedDeck, balancedSingleDeck };
