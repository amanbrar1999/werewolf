'use strict';
// Deal + lobby/settings permutations, through the REAL start handler.
// The deal is crypto-shuffled (no seed), so restrictions are asserted over
// many deals: a restriction that holds in 300/300 deals with every power in
// the deck is not luck. Exact-assignment behavior lives in other suites.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers, POWERS } = require('../harness');

const ALL_POWERS = Object.keys(POWERS);

function lobbyGame(playerCount) {
  const g = new Game();
  const host = g.connect('P1');
  for (let i = 2; i <= playerCount; i++) g.connect(`P${i}`, host.reply.code);
  return g;
}
function setSettings(g, value) { g.act('P1', 'settings', { value }); }

test('deal', 'restrictions hold over 300 full-deck deals', async () => {
  // 30 powers + allegiance mix needs a big table; use every power once.
  const n = Math.max(ALL_POWERS.length + 2, 34); // +Piper seat (no power) and slack
  let lycanOnMason = 0; let diseasedOnTanner = 0;
  for (let deal = 0; deal < 300; deal++) {
    const g = lobbyGame(n);
    setSettings(g, {
      werewolves: 6, tanners: 2, minions: 2, piedpiper: 1, masons: 2,
      firstNightKill: true,
      powers: Object.fromEntries(ALL_POWERS.map(id => [id, 1])),
    });
    const { reply } = g.act('P1', 'start');
    assert.equal(reply(), undefined, `deal ${deal} rejected: ${reply()}`);
    const players = g.room.players;
    const byPower = id => players.find(p => p.power === id);
    for (const id of ALL_POWERS)
      assert.equal(players.filter(p => p.power === id).length, 1, `${id} dealt != 1 time`);
    for (const id of ['whitewolf', 'kamikazewolf', 'vytlingwolf', 'alphawolf'])
      assert.equal(byPower(id).allegiance, 'werewolf', `${id} not on werewolf`);
    for (const id of ['lycan', 'cursed', 'shyamster', 'guardianangel', 'distractor', 'silversmith', 'villagedrunk', 'medium'])
      assert.ok(['villager', 'mason'].includes(byPower(id).allegiance),
        `${id} on ${byPower(id).allegiance}`);
    assert.notEqual(byPower('diseased').allegiance, 'werewolf', 'diseased on werewolf');
    assert.equal(players.filter(p => p.allegiance === 'werewolf').length, 6);
    assert.equal(players.filter(p => p.allegiance === 'tanner').length, 2);
    assert.equal(players.filter(p => p.allegiance === 'minion').length, 2);
    assert.equal(players.filter(p => p.allegiance === 'piedpiper').length, 1);
    assert.equal(players.find(p => p.allegiance === 'piedpiper').power, null,
      'pied piper dealt an additional power');
    assert.equal(players.filter(p => p.allegiance === 'mason').length, 2);
    if (byPower('lycan').allegiance === 'mason') lycanOnMason++;
    if (byPower('diseased').allegiance === 'tanner') diseasedOnTanner++;
    g.assertNoViolations();
  }
  // Sanity: restricted powers really do land on their allowed edge cases.
  assert.ok(lycanOnMason > 0, 'lycan never landed on mason in 300 deals (suspicious)');
  assert.ok(diseasedOnTanner > 0, 'diseased never landed on tanner in 300 deals (suspicious)');
});

test('deal', 'settings clamping: piper cap 1, masons 0-or-2, counts bounded', async () => {
  const g = lobbyGame(8);
  setSettings(g, { werewolves: 2, tanners: 0, minions: 0, piedpiper: 5, masons: 1,
    firstNightKill: true, powers: {} });
  assert.equal(g.room.settings.piedpiper, 1);
  assert.equal(g.room.settings.masons, 0);
  setSettings(g, { werewolves: 99, tanners: -3, minions: 0, piedpiper: 0, masons: 7,
    firstNightKill: true, powers: {} });
  assert.equal(g.room.settings.werewolves, 20);
  assert.equal(g.room.settings.tanners, 0);
  assert.equal(g.room.settings.masons, 2);
});

test('deal', 'start validation matrix', async () => {
  const cases = [
    ['fewer than 4 players', 3, { werewolves: 1 }, /at least 4/],
    ['zero werewolves', 6, { werewolves: 0 }, /at least 1 werewolf/],
    ['werewolves not minority (3 of 6)', 6, { werewolves: 3 }, /fewer than half/],
    ['allegiance cards exceed players', 6,
      { werewolves: 2, tanners: 2, minions: 2, piedpiper: 1 }, /at least 1 werewolf/],
    ['more wolf-only powers than wolves', 8,
      { werewolves: 1, powers: { whitewolf: 1, kamikazewolf: 1 } }, /wolf-only/],
    ['more power cards than players', 5,
      { werewolves: 1, powers: Object.fromEntries(ALL_POWERS.slice(0, 6).map(id => [id, 1])) },
      /more power cards/],
    ['power cards exceed non-piper players', 5,
      { werewolves: 1, piedpiper: 1,
        powers: Object.fromEntries(ALL_POWERS.slice(0, 5).map(id => [id, 1])) },
      /Pied Piper gets no additional power/],
    ['power cards exactly fit non-piper players', 5,
      { werewolves: 1, piedpiper: 1,
        powers: { seer: 1, witch: 1, hunter: 1, bear: 1 } }, null],
    ['villager-only power with no villager/mason', 6,
      { werewolves: 2, tanners: 2, minions: 2, powers: { lycan: 1 } }, /eligible/],
    ['guardian angel with no ward pool', 6,
      { werewolves: 2, tanners: 1, minions: 1, piedpiper: 1, powers: { guardianangel: 1 } },
      /Guardian Angel needs another/],
    ['diseased with only werewolves eligible', 4,
      { werewolves: 1, tanners: 0, minions: 0, powers: { diseased: 1 } }, null], // legal: villagers exist
  ];
  for (const [label, count, settings, error] of cases) {
    const g = lobbyGame(count);
    setSettings(g, { tanners: 0, minions: 0, piedpiper: 0, masons: 0,
      firstNightKill: true, powers: {}, ...settings });
    const { reply } = g.act('P1', 'start');
    if (error) assert.match(String(reply()), error, label);
    else assert.equal(reply(), undefined, label);
  }
});

test('deal', 'non-host cannot change settings, start, or move seats', async () => {
  const g = lobbyGame(6);
  setSettings(g, { werewolves: 1, tanners: 0, minions: 0, piedpiper: 0, masons: 0,
    firstNightKill: true, powers: { seer: 1 } });
  g.act('P2', 'settings', { value: { werewolves: 2, powers: {} } });
  assert.equal(g.room.settings.werewolves, 1);
  g.act('P2', 'start');
  assert.equal(g.room.phase, 'lobby');
  const seatBefore = g.player('P3').seat;
  g.act('P2', 'moveSeat', { targetName: 'P3', value: 1 });
  assert.equal(g.player('P3').seat, seatBefore);
  g.act('P1', 'moveSeat', { targetName: 'P3', value: 1 });
  assert.notEqual(g.player('P3').seat, seatBefore);
});

test('deal', 'join validation: bad code, taken name, started game, empty name', async () => {
  const g = lobbyGame(4);
  assert.match(g.connect('PX', 'ZZZZ').reply.error, /No lobby/);
  // Same name in lobby = reconnect to that seat (by design), not an error.
  const again = g.connect('p2', g.room.code);
  assert.equal(again.reply.error, undefined);
  setSettings(g, { werewolves: 1, tanners: 0, minions: 0, piedpiper: 0, masons: 0,
    firstNightKill: true, powers: {} });
  g.act('P1', 'start');
  assert.match(g.connect('Newcomer', g.room.code).reply.error, /already started/);
  const g2 = new Game();
  assert.match(g2.connect('').reply.error, /Enter your name/);
});

test('deal', 'every power id is selectable in settings and survives round-trip', async () => {
  const g = lobbyGame(6);
  for (const id of ALL_POWERS) {
    setSettings(g, { werewolves: 1, tanners: 0, minions: 0, piedpiper: 0, masons: 0,
      firstNightKill: false, powers: { [id]: 1 } });
    assert.equal(g.room.settings.powers[id], 1, id);
    assert.equal(Object.values(g.room.settings.powers).filter(Boolean).length, 1, id);
  }
  // Unknown power ids in settings are dropped, not stored.
  setSettings(g, { werewolves: 1, powers: { notapower: 1, seer: 1 } });
  assert.equal(g.room.settings.powers.notapower, undefined);
  assert.equal(g.room.settings.powers.seer, 1);
});

test('deal', 'balance weights: power weight depends on allegiance it can land on', async () => {
  const { deckBalance, POWER_WEIGHTS } = require('../../../server/balance');
  // Every power has a weight entry.
  for (const id of ALL_POWERS) assert.ok(POWER_WEIGHTS[id], `${id} has no balance weight`);
  // Seer expected value drops as more of the table is werewolves.
  const fewWolves = deckBalance({ werewolves: 1, powers: { seer: 1 } }, 10);
  const manyWolves = deckBalance({ werewolves: 4, powers: { seer: 1 } }, 10);
  assert.ok(fewWolves.powerWeights.seer > manyWolves.powerWeights.seer);
  assert.ok(fewWolves.total > manyWolves.total);
  // Villager-only / wolf-only powers use their own side's weight.
  const b = deckBalance({ werewolves: 2, powers: { lycan: 1, alphawolf: 1 } }, 8);
  assert.equal(b.powerWeights.lycan, -2);
  assert.equal(b.powerWeights.alphawolf, -5);
  // Both side weights are exposed for the lobby chips; Knight is
  // +5 villager-side / 0 wolf-side (inert on a wolf), expected +3.8
  // in an 8-player / 2-wolf deck — never displayed as 0.
  assert.deepEqual(b.sideWeights.knight, [5, 0]);
  assert.deepEqual(b.sideWeights.seer, [6, -2]);
  const k = deckBalance({ werewolves: 2, powers: { knight: 1 } }, 8);
  assert.equal(k.powerWeights.knight, 3.8);
  // Balance is in the seated view, never the TV spectator payload.
  const g = lobbyGame(8);
  assert.ok(g.view(g.room, g.player('P1')).balance.total !== undefined);
  g.assertNoViolations();
});

test('deal', 'automatic mode builds a valid near-balanced deck for any table size', async () => {
  const { deckBalance } = require('../../../server/balance');
  for (const n of [4, 5, 6, 7, 8, 10, 12, 15]) {
    for (let roll = 0; roll < 10; roll++) {
      const g = lobbyGame(n);
      g.act('P1', 'autoDeck');
      const s = g.room.settings;
      const { total } = deckBalance(s, n);
      assert.ok(Math.abs(total) <= 4, `${n} players: balance ${total}`);
      assert.ok(s.werewolves >= 1 && s.werewolves < n - s.werewolves);
      // The generated deck actually deals.
      const { reply } = g.act('P1', 'start');
      assert.equal(reply(), undefined, `${n} players auto deck rejected: ${reply()}`);
      g.assertNoViolations();
    }
  }
  // Non-host cannot trigger automatic mode.
  const g = lobbyGame(8);
  const before = JSON.stringify(g.room.settings);
  g.act('P2', 'autoDeck');
  assert.equal(JSON.stringify(g.room.settings), before);
});
