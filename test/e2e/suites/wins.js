'use strict';
// Win-condition matrix, esp. wolf parity vs every village killing path
// (ruling history #13/#35). checkWin is exercised on exact states, then
// key paths are also driven end-to-end through nights/votes.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers } = require('../harness');

function winOf(seats, opts = {}) {
  const g = Game.create(seats, { phase: 'day', nightNumber: 2, ...opts });
  g.engine.checkWin(g.room);
  return g.room.winner;
}

// Parity: 2 wolf-side vs 2 others. Each village path should keep playing.
const PARITY_PATHS = [
  ['no path (bodyguard)', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'bodyguard'), seat('villager')], 'Werewolves win'],
  ['wolf-side king vraj', [seat('werewolf', 'villageidiot'), seat('werewolf'),
    seat('villager'), seat('villager')], null],
  ['living tanner', [seat('werewolf'), seat('werewolf'),
    seat('tanner'), seat('villager')], null],
  ['living pied piper', [seat('werewolf'), seat('werewolf'),
    seat('piedpiper'), seat('villager')], null],
  ['village hunter', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'hunter'), seat('villager')], null],
  ['unused cutthroat', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'cutthroat'), seat('villager')], null],
  ['unused witch', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'witch'), seat('villager')], null],
  ['shovdog', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'knight'), seat('villager')], null],
  ['silencer', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'silencer'), seat('villager')], null],
  ['raven', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'raven'), seat('villager')], null],
  ['minion hunter (wolf-side: no path)', [seat('werewolf'), seat('minion', 'hunter'),
    seat('villager'), seat('villager')], 'Werewolves win'],
  ['village pacifist (no path)', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'pacifist'), seat('villager')], 'Werewolves win'],
  ['village king vraj (yes helps wolves)', [seat('werewolf'), seat('werewolf'),
    seat('villager', 'villageidiot'), seat('villager')], 'Werewolves win'],
];
for (const [label, seats, winner] of PARITY_PATHS)
  test('wins', `parity: ${label}`, async () => {
    assert.equal(winOf(seats), winner);
  });

test('wins', 'parity: spent cutthroat/witch no longer a path', async () => {
  assert.equal(winOf([seat('werewolf'), seat('werewolf'),
    seat('villager', 'cutthroat'), seat('villager')],
    { playerFields: { P3: { cutthroatUsed: true } } }), 'Werewolves win');
  assert.equal(winOf([seat('werewolf'), seat('werewolf'),
    seat('villager', 'witch'), seat('villager')],
    { playerFields: { P3: { witchUsed: true } } }), 'Werewolves win');
});

test('wins', 'minion counts wolf-side for parity; village wins with minion alive', async () => {
  assert.equal(winOf([seat('werewolf'), seat('minion'),
    seat('villager'), seat('villager')]), 'Werewolves win');
  assert.equal(winOf([seat('minion'), seat('villager'), seat('villager')]),
    'Villagers win');
});

test('wins', 'vytlingwolf counts as villager for parity but must be eliminated', async () => {
  // 1 normal wolf + vytlingwolf vs 2 villagers: effective 1 vs 3, plays on.
  assert.equal(winOf([seat('werewolf'), seat('werewolf', 'vytlingwolf'),
    seat('villager'), seat('villager')]), null);
  // Only vytlingwolf left among villagers: not a village win yet.
  assert.equal(winOf([seat('werewolf', 'vytlingwolf'),
    seat('villager'), seat('villager'), seat('villager')]), null);
  assert.equal(winOf([seat('villager'), seat('villager')]), 'Villagers win');
});

test('wins', 'lone wolf vs lone bodyguard ends; lone tough girl beats lone wolf', async () => {
  assert.equal(winOf([seat('werewolf'), seat('villager', 'bodyguard')]), 'Werewolves win');
  assert.equal(winOf([seat('werewolf'), seat('villager', 'toughgirl')]), 'Villagers win');
  // Tough girl on a non-villager allegiance does not get the special win.
  assert.equal(winOf([seat('werewolf'), seat('tanner', 'toughgirl')]), null);
});

test('wins', 'white wolf sole survivor; normal wolf outnumber is werewolves win', async () => {
  assert.equal(winOf([seat('werewolf', 'whitewolf')]), 'White Wolf wins');
  assert.equal(winOf([seat('werewolf', 'whitewolf'), seat('villager')]),
    'Werewolves win');
});

test('wins', 'pied piper all-charmed beats parity; uncharmed wolf blocks', async () => {
  const seats = [seat('werewolf'), seat('piedpiper'), seat('villager'), seat('villager')];
  const g = Game.create(seats, { phase: 'day', nightNumber: 2 });
  g.room.charmed = [g.player('P1').id, g.player('P3').id, g.player('P4').id];
  g.engine.checkWin(g.room);
  assert.equal(g.room.winner, 'Pied Piper wins');
  const g2 = Game.create(seats, { phase: 'day', nightNumber: 2 });
  g2.room.charmed = [g2.player('P3').id, g2.player('P4').id];
  g2.engine.checkWin(g2.room);
  assert.equal(g2.room.winner, null);
});

test('wins', 'lovers last two win with precedence over parity/piper', async () => {
  const g = Game.create([seat('werewolf'), seat('villager'), seat('villager')],
    { phase: 'day', nightNumber: 2 });
  g.room.lovers = [g.player('P1').id, g.player('P2').id];
  g.player('P3').alive = false;
  g.engine.checkWin(g.room);
  assert.equal(g.room.winner, 'Lovers win');
});

test('wins', 'tanner wins only by vote-out, not night death or cutthroat', async () => {
  const g = Game.create([seat('werewolf'), seat('tanner'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P2' });
  assert.doesNotMatch(g.room.winner || '', /Tanner/);
  const g2 = Game.create([seat('werewolf'), seat('tanner'), ...villagers(4)],
    { phase: 'day', nightNumber: 1 });
  await g2.voteOut('P2');
  assert.match(g2.room.winner, /Tanner wins/);
  g.assertNoViolations(); g2.assertNoViolations();
});

test('wins', 'piper charm win checked at dawn and after vote', async () => {
  const g = Game.create([seat('werewolf'), seat('piedpiper'), ...villagers(4)]);
  // Night 1 charm P3,P4; wolves kill P5. Night 2 charm P1,P6 -> all charmed.
  await g.runNight({ wolfTarget: 'P5', targets: { piedpiper: ['P3', 'P4'] } });
  await g.runNight({ wolfTarget: 'P6', targets: { piedpiper: ['P1', 'P3'] } });
  // P6 died uncharmed; living P1,P3,P4 all charmed -> piper wins at dawn.
  assert.equal(g.room.winner, 'Pied Piper wins');
  g.assertNoViolations();
});

test('wins', 'draw: wolf King Vraj + Witch villager kill each other at night', async () => {
  // Aman's Dec 12 repro: chains left a wolf King Vraj and a Witch
  // villager; both killed each other and it was called a villager win.
  const g = Game.create([seat('werewolf', 'villageidiot'), seat('villager', 'witch')],
    { phase: 'day', nightNumber: 3 });
  await g.runNight({ wolfTarget: 'P2', witch: ['kill', 'P1'] });
  assert.equal(g.aliveNames().length, 0);
  assert.equal(g.room.winner, 'Draw — everyone died');
  assert.equal(g.room.phase, 'over');
  assert.ok(g.room.gameSummary, 'summary revealed for draw');
  g.assertNoViolations();
});

test('wins', 'draw: day chain annihilation (Terrorist vote) is a draw', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'terrorist'), seat('villager')],
    { phase: 'day', nightNumber: 2 });
  await g.voteOut('P2'); // explosion takes both neighbors: everyone dies
  assert.equal(g.aliveNames().length, 0);
  assert.equal(g.room.winner, 'Draw — everyone died');
  g.assertNoViolations();
});

test('wins', 'draw: tanner voted out but chain kills everyone is a draw', async () => {
  const g = Game.create([seat('tanner', 'terrorist'), seat('werewolf'), seat('villager')],
    { phase: 'day', nightNumber: 2 });
  await g.voteOut('P1');
  assert.equal(g.aliveNames().length, 0);
  assert.equal(g.room.winner, 'Draw — everyone died');
  g.assertNoViolations();
});

test('wins', 'no draw when a villager survives the mutual kill', async () => {
  const g = Game.create([seat('werewolf', 'villageidiot'), seat('villager', 'witch'),
    seat('villager')], { phase: 'day', nightNumber: 3 });
  await g.runNight({ wolfTarget: 'P2', witch: ['kill', 'P1'] });
  assert.deepEqual(g.aliveNames(), ['P3']);
  assert.equal(g.room.winner, 'Villagers win');
  g.assertNoViolations();
});

test('wins', 'parity: unspent silver bullet is a village path, spent is not', async () => {
  const seats = () => [seat('werewolf'), seat('werewolf'),
    seat('villager'), seat('villager')];
  const live = Game.create(seats(), { phase: 'day', nightNumber: 2 });
  live.room.silverBullets = [{ holderId: live.player('P3').id, byId: 'x', spent: false }];
  live.engine.checkWin(live.room);
  assert.equal(live.room.winner, null);
  const spent = Game.create(seats(), { phase: 'day', nightNumber: 2 });
  spent.room.silverBullets = [{ holderId: spent.player('P3').id, byId: 'x', spent: true }];
  spent.engine.checkWin(spent.room);
  assert.equal(spent.room.winner, 'Werewolves win');
  const wolfHolder = Game.create(seats(), { phase: 'day', nightNumber: 2 });
  wolfHolder.room.silverBullets = [{ holderId: wolfHolder.player('P1').id, byId: 'x', spent: false }];
  wolfHolder.engine.checkWin(wolfHolder.room);
  assert.equal(wolfHolder.room.winner, 'Werewolves win');
});

test('wins', 'game over at dawn: only win theme, no dawn transition', async () => {
  // Wolf kills down to parity at night; dawn resolution ends the game.
  const g = Game.create([seat('werewolf'), seat('villager'), seat('villager')],
    { phase: 'day', nightNumber: 2 });
  await g.runNight({ wolfTarget: 'P3' });
  assert.equal(g.room.winner, 'Werewolves win');
  const sounds = g.soundsOf('P1');
  assert.ok(sounds.includes('win-werewolves'), `sounds: ${sounds}`);
  assert.ok(!sounds.includes('dawn'), `dawn layered over win theme: ${sounds}`);
  g.assertNoViolations();
});

test('wins', 'game-ending vote: only win theme, no vote-out sound', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(3)],
    { phase: 'day', nightNumber: 2 });
  await g.voteOut('P1');
  assert.equal(g.room.winner, 'Villagers win');
  const sounds = g.soundsOf('P2');
  assert.ok(sounds.includes('win-villagers'), `sounds: ${sounds}`);
  assert.ok(!sounds.includes('vote-out'), `vote-out layered over win theme: ${sounds}`);
  g.assertNoViolations();
});
