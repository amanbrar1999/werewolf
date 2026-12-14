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

const ALLEGIANCE_WEIGHTS = {
  werewolf: -6, villager: 1, mason: 2, minion: -3, tanner: -1, piedpiper: -2,
};

// [on a villager-side card, on a werewolf card]. Minion counts as
// wolf-side at 70% (wins with wolves, no pack kill); Tanner is chaos
// (~0); Mason is villager-side; the Pied Piper never gets a power.
const POWER_WEIGHTS = {
  seer: [6, -4], seedhir: [5, -3], fox: [4, -3], bear: [3, -2],
  soothsayer: [2, -1], nightsoothsayer: [3, -2], witch: [5, -5],
  bodyguard: [4, -1], silencer: [3, -4], hunter: [3, -3], raven: [2, -3],
  cupid: [1, -1], vyshnanator: [3, -3], terrorist: [1, -3],
  binibro: [-1, -1], vishvampire: [3, -4], binillionaire: [2, -3],
  cutthroat: [3, -3], toughgirl: [3, -1], knight: [3, 0],
  prince: [2, -2], promisedprince: [1, 1], // revealing a wolf helps the village
  villageidiot: [-1, 2], // a wolf forced to vote yes can hang a wolf
  pacifist: [-2, 2], // a wolf forced to vote no cannot help hang a villager
  angel: [-1, -1], diseased: [3, 0],
  // Villager-only powers (second number never used).
  distractor: [4, 0], shyamster: [1, 0], lycan: [-2, 0], cursed: [-2, 0],
  medium: [3, 0], guardianangel: [3, 0], silversmith: [3, 0],
  villagedrunk: [-2, 0],
  // Werewolf-only powers (first number never used).
  vytlingwolf: [0, -4], whitewolf: [0, -2], kamikazewolf: [0, -3],
  alphawolf: [0, -5],
};

function allegianceCounts(settings, count) {
  const w = settings.werewolves || 0, t = settings.tanners || 0;
  const m = settings.minions || 0, piper = settings.piedpiper || 0;
  const masons = settings.masons || 0;
  return { werewolf: w, tanner: t, minion: m, piedpiper: piper,
    mason: masons, villager: Math.max(0, count - w - t - m - piper - masons) };
}

// Expected weight of one power card given the allegiance mix it can
// land on (restricted powers only reach their eligible side).
function expectedPowerWeight(id, counts) {
  const [v, w] = POWER_WEIGHTS[id] || [0, 0];
  const def = POWERS[id];
  const seats = [
    ['villager', counts.villager + counts.mason, v],
    ['werewolf', counts.werewolf, w],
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
    .reduce((sum, [side, n]) => sum + n * ALLEGIANCE_WEIGHTS[side], 0);
  const powers = {};
  let powerTotal = 0;
  for (const id of Object.keys(POWERS)) {
    powers[id] = Math.round(expectedPowerWeight(id, counts) * 10) / 10;
    if (settings.powers?.[id]) powerTotal += powers[id];
  }
  const total = Math.round((allegiance + powerTotal) * 10) / 10;
  return { total, allegiance, powers: Math.round(powerTotal * 10) / 10,
    powerWeights: powers,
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

module.exports = { ALLEGIANCE_WEIGHTS, POWER_WEIGHTS, deckBalance, balancedDeck };
