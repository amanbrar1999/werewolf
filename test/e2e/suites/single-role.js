'use strict';
// Single-role (unified role card) mode — Aman, Dec 26. Internally a
// role is a fixed allegiance+power pair; these tests drive the real
// settings/start/draft handlers and assert deal composition, exact
// side weights, validation, sleeping/draft interactions, and a full
// game to a win. Hidden-info invariants scan every emitted state.
process.env.DRAFT_PICK_MS = process.env.DRAFT_PICK_MS || '60000';
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, tick } = require('../harness');
const { deckBalance } = require('../../../server/balance');

function lobby(n, settings) {
  const g = new Game();
  const host = g.connect('P1');
  for (let i = 2; i <= n; i++) g.connect(`P${i}`, host.reply.code);
  g.act('P1', 'settings', { value: {
    cardMode: 'single', roles: {}, roleSides: {},
    sleepingWolves: 0, firstNightKill: true, vanillaNames: false,
    draftMode: 'off', ...settings } });
  return g;
}
const pairsOf = g => g.room.players
  .map(p => `${p.allegiance}/${p.power || '-'}`).sort();

test('single-role', 'deal composition: fixed pairs, villager filler, side toggle', async () => {
  for (let trial = 0; trial < 25; trial++) {
    const g = lobby(8, {
      roles: { werewolf: 1, seer: 1, witch: 1, alphawolf: 1, mason: 2, tanner: 1 },
      roleSides: { witch: 'werewolf' },
    });
    // Derived two-card fields: wolves = plain + Alpha + wolf Witch.
    assert.equal(g.room.settings.werewolves, 3);
    assert.equal(g.room.settings.powers.seer, 1);
    assert.equal(g.room.settings.powers.witch, 1);
    const { reply } = g.act('P1', 'start');
    assert.equal(reply(), undefined);
    assert.equal(g.room.phase, 'reveal');
    assert.deepEqual(pairsOf(g), [
      'mason/-', 'mason/-', 'tanner/-', 'villager/-', 'villager/seer',
      'werewolf/-', 'werewolf/alphawolf', 'werewolf/witch',
    ].sort());
    g.assertNoViolations();
  }
});

test('single-role', 'restricted roles keep classic sides; diseased never wolf', async () => {
  const g = lobby(7, {
    roles: { werewolf: 1, lycan: 1, diseased: 1, kamikazewolf: 1, hunter: 1 },
    // Forged sides for restricted powers must be ignored/sanitized.
    roleSides: { lycan: 'werewolf', diseased: 'werewolf', kamikazewolf: 'villager' },
  });
  assert.deepEqual(g.room.settings.roleSides, {},
    'forged sides for restricted powers are sanitized away');
  g.act('P1', 'start');
  const byPower = Object.fromEntries(g.room.players.filter(p => p.power)
    .map(p => [p.power, p.allegiance]));
  assert.equal(byPower.lycan, 'villager');
  assert.equal(byPower.diseased, 'villager');
  assert.equal(byPower.kamikazewolf, 'werewolf');
  assert.equal(byPower.hunter, 'villager', 'any-side defaults to villager');
  g.assertNoViolations();
});

test('single-role', 'validation: overflow, wolf majority, sleeping needs plain wolf', async () => {
  // More explicit roles than seats.
  let g = lobby(5, { roles: { werewolf: 1, seer: 1, witch: 1, hunter: 1, fox: 1, bear: 1 } });
  assert.match(String(g.act('P1', 'start').reply()), /more role cards than players/);
  assert.equal(g.room.phase, 'lobby');
  // No werewolf role at all.
  g = lobby(6, { roles: { seer: 1, hunter: 1 } });
  assert.match(String(g.act('P1', 'start').reply()), /at least 1 werewolf/);
  // Wolf-side roles making wolves half the table.
  g = lobby(6, { roles: { werewolf: 1, alphawolf: 1, witch: 1 },
    roleSides: { witch: 'werewolf' } });
  assert.match(String(g.act('P1', 'start').reply()), /fewer than half/);
  // Sleeping clamped to plain werewolves at settings time.
  g = lobby(8, { roles: { alphawolf: 1, seer: 1 }, sleepingWolves: 1 });
  assert.equal(g.room.settings.sleepingWolves, 0,
    'no plain Werewolf card, so nobody can start asleep');
  // Special roles capped at one copy; mason pair; piper at most one.
  g = lobby(8, { roles: { werewolf: 1, seer: 4, mason: 1, piedpiper: 3 } });
  assert.equal(g.room.settings.roles.seer, 1);
  assert.equal(g.room.settings.roles.mason, undefined);
  assert.equal(g.room.settings.roles.piedpiper, 1);
  g.assertNoViolations();
});

test('single-role', 'balance: exact side weights, no expected-value averaging', async () => {
  const g = lobby(8, { roles: { werewolf: 2, seer: 1, witch: 1 },
    roleSides: { witch: 'werewolf' } });
  const balance = g.stateOf('P1').balance;
  // Allegiances: 3 wolves (-18) + 5 villagers (+5) = -13.
  // Seer villager-side +6, Witch wolf-side -4 => total -11.
  assert.equal(balance.total, -11);
  assert.equal(balance.powerWeights.seer, 6);
  assert.equal(balance.powerWeights.witch, -4);
  // Same deck two-card would average the Witch; single must not.
  const twoCard = deckBalance({ ...g.room.settings, cardMode: 'two' }, 8);
  assert.notEqual(twoCard.powerWeights.witch, -4);
  g.assertNoViolations();
});

test('single-role', 'automatic builds a legal near-balanced single deck', async () => {
  for (const n of [5, 8, 12]) {
    const g = lobby(n, { roles: { werewolf: 1, seer: 1 }, sleepingWolves: 1 });
    g.act('P1', 'autoDeck');
    assert.equal(g.room.settings.cardMode, 'single');
    const { reply } = g.act('P1', 'start');
    assert.equal(reply(), undefined, `auto deck deals at ${n}p`);
    assert.equal(g.room.phase, 'reveal');
    assert.ok(Math.abs(g.stateOf('P1').balance.total) <= 6,
      `auto deck near zero at ${n}p, got ${g.stateOf('P1').balance.total}`);
    g.assertNoViolations();
  }
});

test('single-role', 'sleeping wolf is a plain Werewolf who sees Villager', async () => {
  for (let trial = 0; trial < 10; trial++) {
    const g = lobby(8, {
      roles: { werewolf: 2, alphawolf: 1, seer: 1, hunter: 1 },
      sleepingWolves: 1,
    });
    g.act('P1', 'start');
    const asleep = g.room.players.find(p => p.asleep);
    assert.ok(asleep, 'one sleeping wolf');
    assert.equal(asleep.allegiance, 'werewolf');
    assert.equal(asleep.power, null, 'only plain Werewolf holders sleep');
    const view = g.stateOf(asleep.name);
    assert.equal(view.me.allegiance, 'villager', 'sees the Villager card');
    assert.equal(view.me.power, null);
    assert.equal(view.settings.cardMode, 'single');
    g.assertNoViolations();
  }
});

test('single-role', 'draft drafts whole role cards in one pass', async () => {
  const g = lobby(7, {
    roles: { werewolf: 1, seer: 1, witch: 1, mason: 2, tanner: 1 },
    roleSides: { witch: 'werewolf' },
    draftMode: 'both', // collapses to one role pass in single mode
    sleepingWolves: 1,
  });
  g.spectate(g.room.code);
  g.act('P1', 'start');
  assert.equal(g.room.phase, 'draft');
  const passes = new Set();
  for (let guard = 0; guard < 50 && g.room.phase === 'draft'; guard++) {
    const picker = g.clients.find(c => !c.spectator && g.stateOf(c.name)?.draft?.yourTurn);
    assert.ok(picker, 'one picker at a time');
    const { offers, pass } = g.stateOf(picker.name).draft;
    passes.add(pass);
    assert.ok(offers.every(o => typeof o === 'string'), 'role-key offers');
    for (const c of g.clients.filter(c => !c.spectator && c !== picker))
      assert.equal(g.stateOf(c.name).draft.offers, undefined, 'offers private');
    g.act(picker.name, 'draftPick', { value: offers[0] });
  }
  assert.deepEqual([...passes], ['role'], 'single role pass only');
  assert.equal(g.room.phase, 'reveal');
  assert.deepEqual(pairsOf(g), [
    'mason/-', 'mason/-', 'tanner/-', 'villager/-', 'villager/seer',
    'werewolf/-', 'werewolf/witch',
  ].sort());
  const asleep = g.room.players.find(p => p.asleep);
  assert.ok(asleep && !asleep.power, 'sleeping assigned to plain wolf after draft');
  g.assertNoViolations();
});

test('single-role', 'full game to a village win through real handlers', async () => {
  // Exact deal via harness seats, single-mode settings: wolf + Alpha,
  // Seer, Hunter, villagers. Night 1 pack kills a villager, Seer
  // checks a wolf; day votes out both wolves over two days.
  const seats = [
    { allegiance: 'werewolf', power: 'alphawolf' },
    { allegiance: 'werewolf' },
    { allegiance: 'villager', power: 'seer' },
    { allegiance: 'villager', power: 'hunter' },
    { allegiance: 'villager' }, { allegiance: 'villager' },
    { allegiance: 'villager' }, { allegiance: 'villager' },
  ];
  const g = Game.create(seats, {
    settings: { cardMode: 'single',
      roles: { werewolf: 1, alphawolf: 1, seer: 1, hunter: 1 }, roleSides: {} },
  });
  assert.equal(g.room.settings.cardMode, 'single');
  await g.runNight({ wolfTarget: 'P8', targets: { seer: 'P1' } });
  assert.equal(g.room.phase, 'day');
  assert.equal(g.player('P8').alive, false);
  assert.match(g.stateOf('P3').me.readings.at(-1).text, /P1 is a werewolf/);
  await g.voteOut('P1');
  assert.equal(g.room.phase, 'day');
  assert.equal(g.player('P1').alive, false);
  // Second day: vote out the last wolf (leader ends day first if needed).
  if (g.room.phase === 'day' && !g.room.winner) {
    // One elimination used; second vote same day is allowed (cap 2).
    await g.voteOut('P2');
  }
  await tick(10);
  assert.equal(g.room.phase, 'over');
  assert.match(g.room.winner, /Villagers win/);
  const summary = g.stateOf('P3').gameSummary;
  assert.ok(summary.cards.some(c => c.power === 'alphawolf' && c.allegiance === 'werewolf'));
  g.assertNoViolations();
});

test('single-role', 'two-card default untouched; toggling keeps both decks', async () => {
  const g = new Game();
  const host = g.connect('P1');
  for (let i = 2; i <= 6; i++) g.connect(`P${i}`, host.reply.code);
  assert.equal(g.room.settings.cardMode, 'two', 'default is two-card');
  assert.deepEqual(g.room.settings.roles, { werewolf: 1, seer: 1 });
  g.act('P1', 'settings', { value: { ...g.room.settings,
    werewolves: 2, powers: { ...g.room.settings.powers, witch: 1 } } });
  g.act('P1', 'settings', { value: { ...g.room.settings, cardMode: 'single',
    roles: { werewolf: 1, hunter: 1 } } });
  assert.equal(g.room.settings.werewolves, 1, 'derived from roles');
  g.act('P1', 'settings', { value: { ...g.room.settings, cardMode: 'two',
    werewolves: 2, powers: { ...g.room.settings.powers, witch: 1 } } });
  assert.equal(g.room.settings.werewolves, 2);
  assert.deepEqual(g.room.settings.roles, { werewolf: 1, hunter: 1 },
    'single deck preserved across toggle');
  g.act('P1', 'start');
  assert.equal(g.room.phase, 'reveal');
  assert.equal(g.room.players.filter(p => p.allegiance === 'werewolf').length, 2);
  g.assertNoViolations();
});
