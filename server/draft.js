const { randomInt } = require('crypto');
const { POWERS } = require('./powers');
const { parseRoleKey } = require('./roles');
const { shuffle, dealSide } = require('./util');
const { recordSecret } = require('./log');

// Draft mode (Aman + Vyshna, Dec 15): instead of a shuffled deal, the
// configured deck is drafted sequentially in a random, hidden order.
// On your turn you are offered a random choice of 3 cards from the
// remaining pool (offers visible only to you) and have 10 seconds
// before one is auto-selected at random. The lobby chooses what is
// drafted: allegiance, power, or both (two separate passes, allegiance
// first). The other dimension is dealt at random as usual, so deck
// composition — and therefore the balance meter — is unchanged.
//
// Hidden-information rules: nobody sees the pick order, who has picked,
// anyone else's offers, or anyone's cards until the reveal phase (the
// view masks own cards during the draft too, since the non-drafted
// dimension is pre-dealt). Every non-picker sees the identical waiting
// screen; the TV sees only the phase. A picker's own offers are the
// only private signal, and power offers respect eligibility, so an
// asleep wolf is offered powers exactly as a villager would be.
//
// Power offers are feasibility-filtered: a card is only offered if
// taking it still leaves a legal assignment of the remaining power
// cards (and blanks) to the remaining players. Without this, sequential
// choice could strand e.g. a villager-only power with only werewolves
// left to draft. The Pied Piper never receives a power, so in a power
// pass they take a normal-length turn offered only "no power" — skipping
// them would change the draft's length/timing by allegiance.
//
// Single-role mode drafts whole role cards in one 'role' pass (the
// allegiance/power/both setting collapses to it): the pool is the
// fixed-pair deck as role keys ('seer@werewolf', 'villager', …), every
// pick is legal by construction, and sleeping wolves are assigned
// after the pass from the plain-Werewolf holders.

const DRAFT_MODES = ['off', 'allegiance', 'power', 'both'];
const pickMs = () => {
  const v = Number(process.env.DRAFT_PICK_MS);
  return Number.isFinite(v) && v >= 0 ? v : 10000;
};

const eligibleFor = (player, powerId) => {
  if (!powerId) return true; // blank / no power
  const def = POWERS[powerId];
  if (def.allegiance)
    return dealSide(player) === def.allegiance ||
      (def.allegiance === 'villager' && dealSide(player) === 'mason');
  if (def.notWerewolf) return dealSide(player) !== 'werewolf';
  return true;
};

// Can every remaining power card (blanks are always placeable) still be
// assigned to a distinct remaining player? Small bipartite matching.
function feasible(players, cards) {
  const real = cards.filter(Boolean);
  const matchOf = new Map(); // player index -> card index
  const assign = (ci, seen) => {
    for (let pi = 0; pi < players.length; pi++) {
      if (seen.has(pi) || !eligibleFor(players[pi], real[ci])) continue;
      seen.add(pi);
      if (!matchOf.has(pi) || assign(matchOf.get(pi), seen)) {
        matchOf.set(pi, ci);
        return true;
      }
    }
    return false;
  };
  return real.every((_, ci) => assign(ci, new Set()));
}

// Draw up to 3 offers from the pool. Allegiance pool is a multiset
// (duplicates possible in the draw, shown once); power pool cards are
// distinct plus blanks. `allowed` filters power offers for eligibility
// + feasibility; if filtering leaves nothing (should not happen given
// start validation), fall back to any feasible card.
function drawOffers(pool, allowed) {
  const idx = shuffle(pool.map((_, i) => i));
  const offers = [];
  for (const i of idx) {
    if (offers.length >= 3) break;
    if (offers.includes(pool[i])) continue;
    if (allowed && !allowed(pool[i])) continue;
    offers.push(pool[i]);
  }
  if (!offers.length && allowed) {
    const any = pool.find(c => allowed(c));
    if (any !== undefined) offers.push(any);
  }
  return offers;
}

function createDraft({ update, finish }) {
  function clearTimer(room) {
    if (room.draft?.timer) clearTimeout(room.draft.timer);
    if (room.draft) room.draft.timer = null;
  }

  // passes: ['allegiance'] | ['power'] | ['allegiance', 'power'].
  // pools built by handlers (it owns deck validation + pre-deal).
  function begin(room, passes, pools) {
    room.draft = { passes, pools, passIndex: 0, order: [], turn: 0,
      offers: [], deadline: null, timer: null };
    startPass(room);
  }

  function startPass(room) {
    const d = room.draft;
    d.order = shuffle(room.players.map(p => p.id));
    d.turn = 0;
    nextTurn(room);
  }

  function currentPicker(room) {
    const d = room.draft;
    if (!d) return null;
    return room.players.find(p => p.id === d.order[d.turn]) || null;
  }

  function nextTurn(room) {
    const d = room.draft;
    clearTimer(room);
    if (d.turn >= d.order.length) {
      d.passIndex += 1;
      if (d.passIndex >= d.passes.length) {
        // Single-role role draft: sleeping wolves are chosen from the
        // plain-Werewolf holders once every role card is picked.
        if (d.passes.includes('role')) assignSleeping(room);
        room.draft = null;
        return finish(room);
      }
      // Between passes (both mode): sleeping wolves are assigned once
      // allegiances are known, before power eligibility is judged.
      if (d.passes[d.passIndex] === 'power') assignSleeping(room);
      return startPass(room);
    }
    const picker = currentPicker(room);
    const pass = d.passes[d.passIndex];
    const pool = d.pools[pass];
    if (pass === 'role') {
      d.offers = drawOffers(pool, null);
    } else if (pass === 'power' && picker.allegiance === 'piedpiper') {
      d.offers = [null];
    } else if (pass === 'power') {
      const remaining = d.order.slice(d.turn + 1)
        .map(id => room.players.find(p => p.id === id))
        .filter(p => p.allegiance !== 'piedpiper');
      d.offers = drawOffers(pool, card => {
        if (!eligibleFor(picker, card)) return false;
        const rest = [...pool];
        rest.splice(rest.indexOf(card), 1);
        return feasible(remaining, rest);
      });
    } else {
      d.offers = drawOffers(pool, null);
    }
    const ms = pickMs();
    d.deadline = Date.now() + ms;
    d.timer = setTimeout(() => {
      if (room.phase === 'draft' && room.draft === d)
        applyPick(room, d.offers[randomInt(d.offers.length)], true);
    }, ms);
    if (d.timer.unref) d.timer.unref();
    update(room);
  }

  function assignSleeping(room) {
    if (room.draft.sleepingAssigned) return;
    room.draft.sleepingAssigned = true;
    const sleeping = Math.min(room.settings.sleepingWolves || 0,
      room.settings.werewolves || 0);
    // Single-role: only plain-Werewolf role holders can start asleep —
    // a wolf-side role card (e.g. a wolf Seer) would tell its holder
    // their side from the public deck composition.
    const eligible = room.players.filter(p => p.allegiance === 'werewolf' &&
      (room.settings.cardMode !== 'single' || !p.power));
    for (const p of shuffle(eligible).slice(0, sleeping)) {
      p.asleep = true; p.startedAsleep = true;
    }
  }

  function applyPick(room, card, auto) {
    const d = room.draft;
    const picker = currentPicker(room);
    if (!picker || !d.offers.includes(card)) return false;
    const pass = d.passes[d.passIndex];
    const pool = d.pools[pass];
    if (!(pass === 'power' && picker.allegiance === 'piedpiper'))
      pool.splice(pool.indexOf(card), 1);
    if (pass === 'allegiance') picker.allegiance = card;
    else if (pass === 'role') Object.assign(picker, parseRoleKey(card));
    else picker.power = card;
    recordSecret(room, `Draft: ${picker.name} drafted ${pass === 'allegiance'
      ? `the ${card} allegiance`
      : pass === 'role' ? `the ${card} role card`
      : card ? `the ${POWERS[card].name} power` : 'no power'}${auto ? ' (auto-selected)' : ''}.`);
    d.turn += 1;
    d.offers = [];
    nextTurn(room);
    return true;
  }

  // Player action: value is the chosen card id (null = no power).
  function pick(room, me, value) {
    if (room.phase !== 'draft' || !room.draft) return false;
    if (currentPicker(room) !== me) return false;
    return applyPick(room, value ?? null, false);
  }

  function cancel(room) {
    clearTimer(room);
    room.draft = null;
  }

  return { begin, pick, cancel, currentPicker, assignSleeping };
}

module.exports = { createDraft, DRAFT_MODES, eligibleFor, feasible };
