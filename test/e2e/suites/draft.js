'use strict';
// Draft mode (Aman + Vyshna, Dec 15): sequential hidden-order drafting,
// choice of 3 from the remaining pool, 10s auto-select, lobby option
// allegiance / power / both (two passes). Driven through the real
// start handler and rendered-state payloads (invariants scan every emit).
process.env.DRAFT_PICK_MS = process.env.DRAFT_PICK_MS || '60000';
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game } = require('../harness');
const { feasible } = require('../../../server/draft');

function lobby(n, settings) {
  const g = new Game();
  const host = g.connect('P1');
  for (let i = 2; i <= n; i++) g.connect(`P${i}`, host.reply.code);
  g.act('P1', 'settings', { value: {
    werewolves: 2, sleepingWolves: 0, tanners: 0, minions: 0, piedpiper: 0,
    masons: 0, firstNightKill: false, vanillaNames: false, powers: {},
    ...settings } });
  return g;
}

// Drive the draft to completion; choose(offers, pickerName, pass) -> card.
async function driveDraft(g, choose = offers => offers[0]) {
  const seen = [];
  for (let guard = 0; guard < 100 && g.room.phase === 'draft'; guard++) {
    const picker = g.clients.find(c => g.stateOf(c.name)?.draft?.yourTurn);
    assert.ok(picker, 'exactly one picker has a turn');
    const turners = g.clients.filter(c => g.stateOf(c.name)?.draft?.yourTurn);
    assert.equal(turners.length, 1, 'only one yourTurn at a time');
    const { offers, pass } = g.stateOf(picker.name).draft;
    assert.ok(offers.length >= 1 && offers.length <= 3, `offers 1-3, got ${offers}`);
    assert.equal(new Set(offers).size, offers.length, 'offers distinct');
    for (const c of g.clients.filter(c => !c.spectator)) {
      const s = g.stateOf(c.name);
      assert.equal(s.me.allegiance, null, 'own allegiance masked during draft');
      assert.equal(s.me.power, null, 'own power masked during draft');
      if (c !== picker) assert.equal(s.draft.offers, undefined, 'offers private');
    }
    seen.push({ picker: picker.name, pass, offers: [...offers] });
    g.act(picker.name, 'draftPick', { value: choose(offers, picker.name, pass) });
  }
  assert.equal(g.room.phase, 'reveal', 'draft ends in reveal');
  return seen;
}

test('draft', 'both: two passes, deck composition preserved, cards at reveal', async () => {
  const g = lobby(8, { werewolves: 2, tanners: 1, draftMode: 'both',
    powers: { seer: 1, witch: 1, alphawolf: 1 } });
  g.spectate(g.room.code);
  g.act('P1', 'start');
  assert.equal(g.room.phase, 'draft');
  const seen = await driveDraft(g);
  assert.equal(seen.filter(s => s.pass === 'allegiance').length, 8);
  assert.equal(seen.filter(s => s.pass === 'power').length, 8);
  const sides = g.room.players.map(p => p.allegiance).sort();
  assert.deepEqual(sides, ['tanner', 'villager', 'villager', 'villager',
    'villager', 'villager', 'werewolf', 'werewolf']);
  const powers = g.room.players.map(p => p.power).filter(Boolean).sort();
  assert.deepEqual(powers, ['alphawolf', 'seer', 'witch']);
  const alpha = g.room.players.find(p => p.power === 'alphawolf');
  assert.equal(alpha.allegiance, 'werewolf', 'wolf-only power on a wolf');
  for (const c of g.clients.filter(c => !c.spectator)) {
    const s = g.stateOf(c.name);
    assert.equal(s.me.allegiance, g.player(c.name).allegiance);
    assert.equal(s.draft, undefined);
  }
  g.assertNoViolations();
});

test('draft', 'allegiance only: powers dealt at random after', async () => {
  const g = lobby(6, { werewolves: 1, draftMode: 'allegiance',
    powers: { seer: 1, kamikazewolf: 1 } });
  g.act('P1', 'start');
  const seen = await driveDraft(g, offers =>
    offers.includes('werewolf') ? 'werewolf' : offers[0]);
  assert.ok(seen.every(s => s.pass === 'allegiance'));
  assert.equal(g.room.players.filter(p => p.allegiance === 'werewolf').length, 1);
  assert.equal(g.room.players.find(p => p.power === 'kamikazewolf').allegiance,
    'werewolf');
  assert.ok(g.room.players.some(p => p.power === 'seer'));
  g.assertNoViolations();
});

test('draft', 'power only: allegiances pre-dealt but masked; piper gets no-power turn', async () => {
  const g = lobby(7, { werewolves: 2, piedpiper: 1, draftMode: 'power',
    powers: { seer: 1, witch: 1 } });
  g.act('P1', 'start');
  const seen = await driveDraft(g);
  assert.equal(seen.length, 7, 'piper also takes a turn (timing uniform)');
  const piper = g.room.players.find(p => p.allegiance === 'piedpiper');
  assert.equal(piper.power, null);
  const piperTurn = seen.find(s => s.picker === piper.name);
  assert.deepEqual(piperTurn.offers, [null], 'piper offered only no power');
  assert.deepEqual(g.room.players.map(p => p.power).filter(Boolean).sort(),
    ['seer', 'witch']);
  g.assertNoViolations();
});

test('draft', 'restricted powers never stranded: greedy picks stay legal', async () => {
  // Many villager-only powers + wolf-only; always take a real power if
  // offered. Feasibility filtering must keep completion legal.
  for (let trial = 0; trial < 12; trial++) {
    const g = lobby(8, { werewolves: 2, draftMode: 'both',
      powers: { seer: 1, lycan: 1, cursed: 1, shyamster: 1, alphawolf: 1,
        kamikazewolf: 1, witch: 1 } });
    g.act('P1', 'start');
    await driveDraft(g, offers => offers.find(o => o) ?? offers[0]);
    for (const p of g.room.players) {
      if (['lycan', 'cursed', 'shyamster'].includes(p.power))
        assert.notEqual(p.allegiance, 'werewolf', `${p.power} not on wolf`);
      if (['alphawolf', 'kamikazewolf'].includes(p.power))
        assert.equal(p.allegiance, 'werewolf', `${p.power} on wolf`);
    }
    assert.equal(g.room.players.filter(p => p.power).length, 7);
    g.assertNoViolations();
  }
});

test('draft', 'sleeping wolves: power offers as villager, never wolf-only', async () => {
  for (let trial = 0; trial < 8; trial++) {
    const g = lobby(8, { werewolves: 2, sleepingWolves: 1, draftMode: 'both',
      powers: { alphawolf: 1, lycan: 1, seer: 1 } });
    g.act('P1', 'start');
    const seen = await driveDraft(g);
    const asleep = g.room.players.find(p => p.asleep);
    assert.ok(asleep, 'one sleeping wolf assigned');
    assert.equal(asleep.allegiance, 'werewolf');
    assert.notEqual(asleep.power, 'alphawolf');
    const powerTurn = seen.find(s => s.pass === 'power' && s.picker === asleep.name);
    assert.ok(!powerTurn.offers.includes('alphawolf'),
      'asleep wolf never offered wolf-only power');
    g.assertNoViolations();
  }
});

test('draft', 'non-picker cannot pick; invalid card ignored', async () => {
  const g = lobby(6, { werewolves: 1, draftMode: 'both', powers: { seer: 1 } });
  g.act('P1', 'start');
  const picker = g.clients.find(c => g.stateOf(c.name)?.draft?.yourTurn);
  const other = g.clients.find(c => c !== picker);
  const turn = g.room.draft.turn;
  g.act(other.name, 'draftPick', { value: g.stateOf(picker.name).draft.offers[0] });
  assert.equal(g.room.draft.turn, turn, 'non-picker pick ignored');
  g.act(picker.name, 'draftPick', { value: 'not-a-card' });
  assert.equal(g.room.draft.turn, turn, 'invalid card ignored');
  await driveDraft(g);
  g.assertNoViolations();
});

test('draft', 'auto-select after timer; restart cancels draft', async () => {
  process.env.DRAFT_PICK_MS = '30';
  try {
    const g = lobby(5, { werewolves: 1, draftMode: 'allegiance', powers: {} });
    g.act('P1', 'start');
    await g.waitFor(x => x.room.phase === 'reveal', 'auto draft completes', 4000);
    assert.equal(g.room.players.filter(p => p.allegiance === 'werewolf').length, 1);
    assert.ok(g.room.playByPlay.some(e => /auto-selected/.test(e.text)));
    g.assertNoViolations();
  } finally { process.env.DRAFT_PICK_MS = '60000'; }

  const g2 = lobby(5, { werewolves: 1, draftMode: 'both', powers: { seer: 1 } });
  g2.act('P1', 'start');
  assert.equal(g2.room.phase, 'draft');
  g2.act('P1', 'restart');
  assert.equal(g2.room.phase, 'lobby');
  assert.equal(g2.room.draft, null);
  g2.assertNoViolations();
});

test('draft', 'feasibility matching unit checks', async () => {
  const wolf = { allegiance: 'werewolf', asleep: false };
  const vill = { allegiance: 'villager', asleep: false };
  assert.equal(feasible([wolf], ['lycan']), false);
  assert.equal(feasible([wolf, vill], ['lycan', 'alphawolf']), true);
  assert.equal(feasible([wolf, wolf], ['lycan', null]), false);
  assert.equal(feasible([vill], [null, null]), true);
});
