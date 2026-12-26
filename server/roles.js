'use strict';
// Single-role (unified role card) mode — Aman, Dec 26.
//
// Design: the engine, night sequence, win checks, and every power keep
// working on the existing internal model — each player holds an
// allegiance plus an optional power. Single-role mode is a deck +
// presentation layer on top: a "role" is a FIXED (allegiance, power)
// pair dealt together, so the Seer is always on the side the leader
// chose, a Hunter is one card, and plain Villager/Werewolf are filler
// roles. room.settings always carries the derived two-card fields
// (werewolves/tanners/minions/piedpiper/masons/powers) alongside
// cardMode/roles/roleSides, so balance, draft, leader actions, and the
// night-call list need no single-mode branches of their own.
//
// Role ids: every power id, plus the plain allegiance roles
// werewolf/villager/tanner/minion/piedpiper/mason. Plain Villager is
// the filler (auto-counted from remaining seats, like two-card mode),
// so roles.villager is never stored. Special roles are capped at one
// copy: night steps, usage flags, and detectors all assume a power is
// held by at most one original holder (a Vyshnanator copy is the only
// duplicate). Plain Werewolf/Minion/Tanner may repeat; Mason is the
// pair (0 or 2); Pied Piper at most one.
//
// Sides: villager-only powers (and the Diseased, never a werewolf) are
// villager roles; werewolf-only powers are werewolf roles; every other
// power gets a leader-chosen side via roleSides, defaulting to
// villager (the classic single-card side). There is no Tanner/Minion/
// Mason-side power in single-role mode — those are plain roles here,
// unlike two-card mode where they can hold powers.
const { POWERS } = require('./powers');

const PLAIN_ROLES = ['werewolf', 'villager', 'tanner', 'minion', 'piedpiper', 'mason'];
const ROLE_IDS = [...PLAIN_ROLES, ...Object.keys(POWERS)];

const defaultRoles = () => ({ werewolf: 1, seer: 1 });
const defaultRoleSides = () => ({});

// Which side a power role sits on. Restricted powers are fixed; the
// rest follow the leader's toggle (default villager).
function powerSide(id, roleSides) {
  const def = POWERS[id];
  if (!def) return 'villager';
  if (def.allegiance === 'werewolf') return 'werewolf';
  if (def.allegiance === 'villager' || def.notWerewolf) return 'villager';
  return roleSides?.[id] === 'werewolf' ? 'werewolf' : 'villager';
}
const isSideToggleable = id => {
  const def = POWERS[id];
  return !!def && !def.allegiance && !def.notWerewolf;
};

const num = x => Math.max(0, Math.min(20, parseInt(x, 10) || 0));

// Clamp a client-supplied roles map to legal counts. Unknown ids drop.
function sanitizeRoles(input) {
  const roles = {};
  for (const id of ROLE_IDS) {
    if (id === 'villager') continue; // filler, never stored
    let n = num(input?.[id]);
    if (id === 'mason') n = n >= 2 ? 2 : 0;
    else if (id === 'piedpiper') n = Math.min(1, n);
    else if (POWERS[id]) n = Math.min(1, n);
    if (n) roles[id] = n;
  }
  return roles;
}
function sanitizeRoleSides(input) {
  const sides = {};
  for (const id of Object.keys(POWERS))
    if (isSideToggleable(id) && input?.[id] === 'werewolf') sides[id] = 'werewolf';
  return sides;
}

// Derive the two-card settings fields from a single-role deck, plus
// the counts the deal/validation need. Villager filler depends on the
// seat count, so it is computed where seats are known.
function deriveDeck(roles, roleSides) {
  const derived = {
    werewolves: roles.werewolf || 0,
    tanners: roles.tanner || 0,
    minions: roles.minion || 0,
    piedpiper: roles.piedpiper || 0,
    masons: roles.mason || 0,
    powers: Object.fromEntries(Object.keys(POWERS).map(id => [id, roles[id] ? 1 : 0])),
    plainWerewolves: roles.werewolf || 0,
    // Seats taken by explicit roles; the rest are plain Villagers.
    explicitCount: 0,
  };
  for (const [id, n] of Object.entries(roles)) {
    derived.explicitCount += n;
    if (POWERS[id] && powerSide(id, roleSides) === 'werewolf')
      derived.werewolves += n;
  }
  return derived;
}

// The fixed-pair deck for `count` seats: [{allegiance, power, key}].
// key is the draft-offer identity ('seer@werewolf', 'villager', …) —
// distinct role cards, duplicates sharing a key like the allegiance
// draft multiset. Returns null when explicit roles exceed the seats.
function pairDeck(roles, roleSides, count) {
  const derived = deriveDeck(roles, roleSides);
  const filler = count - derived.explicitCount;
  if (filler < 0) return null;
  const deck = [];
  for (const [id, n] of Object.entries(roles)) {
    for (let i = 0; i < n; i++) {
      if (POWERS[id]) {
        const side = powerSide(id, roleSides);
        deck.push({ allegiance: side, power: id, key: `${id}@${side}` });
      } else {
        deck.push({ allegiance: id, power: null, key: id });
      }
    }
  }
  for (let i = 0; i < filler; i++)
    deck.push({ allegiance: 'villager', power: null, key: 'villager' });
  return deck;
}

const parseRoleKey = key => {
  const [id, side] = String(key).split('@');
  return POWERS[id]
    ? { allegiance: side === 'werewolf' ? 'werewolf' : 'villager', power: id }
    : { allegiance: id, power: null };
};

module.exports = {
  PLAIN_ROLES, ROLE_IDS, defaultRoles, defaultRoleSides,
  powerSide, isSideToggleable, sanitizeRoles, sanitizeRoleSides,
  deriveDeck, pairDeck, parseRoleKey,
};
