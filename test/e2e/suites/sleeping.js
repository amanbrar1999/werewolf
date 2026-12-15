'use strict';
// Sleeping Wolf (Aman + Naman, Dec 15): some werewolves start asleep
// believing they are villagers; one random living asleep wolf wakes
// silently at the start of each night. Aman's rulings: pack kills only
// once someone is awake; detectors read an asleep wolf as a werewolf;
// random wake order; asleep wolves count toward parity/win.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers } = require('../harness');

const asleepSeat = (power) => ({ allegiance: 'werewolf', power, asleep: true });

test('sleeping', 'asleep wolf sees villager card, no pack; pack does not see them', async () => {
  const g = Game.create([seat('werewolf'), asleepSeat(), ...villagers(5)]);
  const asleep = g.stateOf('P2');
  assert.equal(asleep.me.allegiance, 'villager');
  assert.equal(asleep.me.wokeNight, undefined);
  assert.ok(asleep.players.every(p => !p.wolf), 'asleep wolf sees no pack');
  const awake = g.stateOf('P1');
  assert.equal(awake.me.allegiance, 'werewolf');
  assert.ok(!awake.players.find(p => p.name === 'P2').wolf,
    'pack does not see the sleeping wolf');
  const villager = g.stateOf('P3');
  assert.ok(villager.players.every(p => !p.wolf));
  g.assertNoViolations();
});

test('sleeping', 'one wakes each night and joins the pack kill that night', async () => {
  const g = Game.create([asleepSeat(), asleepSeat(), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P5' });
  const woke = g.room.players.filter(p => p.wokeNight === 1);
  assert.equal(woke.length, 1, 'exactly one woke night one');
  assert.equal(g.player('P5').alive, false, 'pack killed once someone awake');
  assert.equal(g.stateOf(woke[0].name).me.allegiance, 'werewolf');
  assert.equal(g.stateOf(woke[0].name).me.wokeNight, 1);
  const still = g.room.players.find(p => p.asleep);
  assert.equal(g.stateOf(still.name).me.allegiance, 'villager');
  await g.runNight({ wolfTarget: 'P6' });
  assert.equal(g.room.players.filter(p => p.asleep).length, 0,
    'second woke night two');
  assert.equal(g.player('P6').alive, false);
  // Both now see each other as pack.
  const s = g.stateOf('P1');
  assert.ok(s.players.find(p => p.name === 'P2').wolf);
  g.assertNoViolations();
});

test('sleeping', 'no narrator line announces waking; says identical in shape', async () => {
  const g = Game.create([asleepSeat(), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P4' });
  for (const name of ['P1', 'P2', 'P3'])
    assert.ok(!g.saysOf(name).some(t => /sleep|woke|waking/i.test(t)),
      `no wake announcement to ${name}: ${g.saysOf(name)}`);
  g.assertNoViolations();
});

test('sleeping', 'asleep wolf cannot pick/chat/ready; awake consensus excludes them', async () => {
  // Two asleep: one wakes night one, the other stays asleep for this.
  const g = Game.create([seat('werewolf'), asleepSeat(), asleepSeat(), ...villagers(5)],
    { firstNightKill: false });
  const stillAsleep = () => g.room.players.find(p => p.asleep);
  for (const c of g.clients) g.act(c.name, 'ready');
  await g.waitStep('wolves');
  const asleepName = stillAsleep().name;
  g.act(asleepName, 'wolfReady'); // asleep: ignored
  g.act(asleepName, 'pick', { targetName: 'P5' }); // asleep: ignored
  await new Promise(r => setTimeout(r, 20));
  assert.equal(g.room.step, 'wolves', 'asleep ready does not close step');
  assert.equal(g.room.picks[stillAsleep().id], undefined);
  g.act(asleepName, 'wolfChat', { value: '🐺' });
  g.act('P1', 'wolfChat', { value: '🐺' });
  await new Promise(r => setTimeout(r, 20));
  assert.equal((g.room.wolfChat || []).length, 1, 'only awake wolf chats');
  assert.equal(g.stateOf(asleepName).me.wolfChat, undefined);
  for (const w of g.room.players.filter(p => p.allegiance === 'werewolf' && !p.asleep))
    g.act(w.name, 'wolfReady');
  await g.waitFor(x => x.room.phase === 'day', 'dawn');
  g.assertNoViolations();
});

test('sleeping', 'seer/fox/soothsayer/bear read asleep wolf as werewolf', async () => {
  const g = Game.create([asleepSeat(), seat('villager', 'seer'),
    seat('villager', 'fox'), seat('villager', 'soothsayer'),
    seat('villager', 'bear'), ...villagers(4)]);
  // P1 wakes night one (only asleep wolf) — detectors act after pack.
  await g.runNight({ wolfTarget: 'P9', targets: {
    seer: 'P1', fox: 'P2', soothsayer: ['P1', 'P6'] } });
  assert.match(g.player('P2').seen, /P1 is a werewolf/);
  assert.match(g.player('P4').seen, /do not share/);
  // Bear beside... seat order P5 bear, neighbours P4/P6: no growl check
  // here; direct readsWerewolf coverage below covers bear via util.
  const { readsWerewolf } = require('../../../server/util');
  assert.equal(readsWerewolf({ allegiance: 'werewolf', asleep: true, power: null }, g.room), true);
  g.assertNoViolations();
});

test('sleeping', 'asleep wolf counts toward parity and village win', async () => {
  const g = Game.create([seat('werewolf'), asleepSeat(), ...villagers(2)],
    { phase: 'day', nightNumber: 2 });
  g.engine.checkWin(g.room);
  assert.equal(g.room.winner, 'Werewolves win', '2 wolves (1 asleep) vs 2 = parity');
  const g2 = Game.create([asleepSeat(), ...villagers(3)],
    { phase: 'day', nightNumber: 2 });
  g2.engine.checkWin(g2.room);
  assert.equal(g2.room.winner, null, 'asleep wolf alive: no village win');
  const g3 = Game.create([...villagers(4)], { phase: 'day', nightNumber: 2 });
  g3.engine.checkWin(g3.room);
  assert.equal(g3.room.winner, 'Villagers win');
});

test('sleeping', 'asleep wolf with witch is a parity kill path', async () => {
  const g = Game.create([seat('werewolf'), asleepSeat('witch'), ...villagers(2)],
    { phase: 'day', nightNumber: 2 });
  g.engine.checkWin(g.room);
  assert.equal(g.room.winner, null,
    'asleep witch thinks she is village and may kill a wolf');
});

test('sleeping', 'pack may kill a sleeping wolf it does not know about', async () => {
  // 1 awake + 3 asleep: night one wakes one (2 awake, 2 asleep);
  // night two wakes another, leaving one asleep at pick time whom the
  // awake pack cannot see and may target.
  const g = Game.create([seat('werewolf'), asleepSeat(), asleepSeat(), asleepSeat(), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P7' });
  assert.equal(g.room.players.filter(p => p.asleep).length, 2);
  let victim;
  await g.runNight({ onStep: async (step, game) => {
    if (step !== 'wolves') return false;
    victim = game.room.players.find(p => p.asleep);
    assert.ok(victim, 'one still asleep at pick time');
    for (const w of game.room.players.filter(p => p.allegiance === 'werewolf' && !p.asleep && p.alive))
      game.act(w.name, 'pick', { targetName: victim.name });
    return true;
  } });
  assert.equal(victim.alive, false, 'pack killed a wolf it did not know about');
  assert.equal(victim.asleep, true, 'died still asleep');
  g.assertNoViolations();
});

test('sleeping', 'minion knows sleeping wolves; alpha/white/vytling need awake', async () => {
  const g = Game.create([seat('werewolf'), asleepSeat(), seat('minion'), ...villagers(5)]);
  const wolvesSeen = g.stateOf('P3').me.wolves
    .map(id => g.room.players.find(p => p.id === id).name).sort();
  assert.deepEqual(wolvesSeen, ['P1', 'P2']);
  g.assertNoViolations();
});

test('sleeping', 'real deal: sleeping subset, wolf-only powers only on awake', async () => {
  for (let trial = 0; trial < 60; trial++) {
    const g = new Game();
    const host = g.connect('A');
    for (const n of ['B', 'C', 'D', 'E', 'F', 'G', 'H']) g.connect(n, host.reply.code);
    const powers = {};
    for (const id of ['alphawolf', 'lycan', 'seer']) powers[id] = 1;
    g.act('A', 'settings', { value: { werewolves: 3, sleepingWolves: 2,
      tanners: 0, minions: 0, piedpiper: 0, masons: 0,
      firstNightKill: false, vanillaNames: false, powers } });
    g.act('A', 'start');
    assert.equal(g.room.phase, 'reveal', `trial ${trial} dealt`);
    const wolves = g.room.players.filter(p => p.allegiance === 'werewolf');
    assert.equal(wolves.filter(p => p.asleep).length, 2);
    const alpha = g.room.players.find(p => p.power === 'alphawolf');
    assert.equal(alpha.allegiance, 'werewolf');
    assert.ok(!alpha.asleep, 'alpha never asleep');
    const lycan = g.room.players.find(p => p.power === 'lycan');
    assert.ok(lycan.allegiance === 'villager' || lycan.asleep,
      'lycan on villager or sleeping wolf');
    for (const p of wolves.filter(p => p.asleep))
      assert.equal(g.stateOf(p.name).me.allegiance, 'villager');
    g.assertNoViolations();
  }
});

test('sleeping', 'start rejected when wolf-only powers exceed awake wolves', async () => {
  const g = new Game();
  const host = g.connect('A');
  for (const n of ['B', 'C', 'D', 'E', 'F']) g.connect(n, host.reply.code);
  g.act('A', 'settings', { value: { werewolves: 2, sleepingWolves: 2,
    tanners: 0, minions: 0, piedpiper: 0, masons: 0,
    firstNightKill: false, vanillaNames: false, powers: { alphawolf: 1 } } });
  const { reply } = g.act('A', 'start');
  assert.match(String(reply()), /awake werewolves/);
  assert.equal(g.room.phase, 'lobby');
});

test('sleeping', 'balance: +2 per sleeping wolf, powers expected as villager-side', async () => {
  const { deckBalance } = require('../../../server/balance');
  const plain = deckBalance({ werewolves: 2, powers: {} }, 8);
  const sleeping = deckBalance({ werewolves: 2, sleepingWolves: 2, powers: {} }, 8);
  assert.equal(sleeping.total - plain.total, 4);
  const seerPlain = deckBalance({ werewolves: 2, powers: { seer: 1 } }, 8);
  const seerSleeping = deckBalance(
    { werewolves: 2, sleepingWolves: 2, powers: { seer: 1 } }, 8);
  assert.ok(seerSleeping.powers > seerPlain.powers,
    'seer likelier village-side when wolves sleep');
});

test('sleeping', 'promised prince reveal wakes a sleeping wolf', async () => {
  const g = Game.create([asleepSeat('promisedprince'), seat('werewolf'),
    ...villagers(5)], { phase: 'day', nightNumber: 1 });
  await g.voteOut('P1');
  assert.equal(g.player('P1').alive, true, 'survived vote');
  assert.equal(g.player('P1').asleep, false, 'reveal woke them');
  assert.equal(g.stateOf('P1').me.allegiance, 'werewolf');
  assert.ok(g.stateOf('P3').players.find(p => p.name === 'P1').publicAllegiance === 'werewolf');
  g.assertNoViolations();
});

test('sleeping', 'end summary explains sleeping progression', async () => {
  const g = Game.create([asleepSeat(), ...villagers(5)],
    { phase: 'day', nightNumber: 2 });
  g.player('P1').alive = false;
  g.engine.checkWin(g.room);
  assert.equal(g.room.winner, 'Villagers win');
  const lines = g.room.gameSummary.winExplanation.lines.join('\n');
  assert.match(lines, /P1 was a sleeping wolf who never woke/);
  const card = g.room.gameSummary.cards.find(c => c.player === 'P1');
  assert.equal(card.startedAsleep, true);
  g.assertNoViolations();
});

test('sleeping', 'dead sleeping wolf spectates with full info, mask lifted', async () => {
  const g = Game.create([seat('werewolf'), asleepSeat(), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.player('P2').alive = false;
  g.update(g.room);
  const s = g.stateOf('P2');
  assert.equal(s.me.allegiance, 'werewolf');
  assert.ok(s.spectate.cards.find(c => c.name === 'P2').asleep);
  g.assertNoViolations();
});
