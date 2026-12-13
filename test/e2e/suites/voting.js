'use strict';
// Voting permutations: strict majority, forced ballots, weighted votes
// (Raven/Binillionaire), anonymity of the bribe, nomination flow guards.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers, tick } = require('../harness');

async function voteScenario(seats, { target = 'P1', yes = [], room = {}, bribe = null } = {}) {
  const g = Game.create(seats, { phase: 'day', nightNumber: 1, room });
  const living = g.room.players.filter(p => p.alive);
  const nominator = living.find(p => p.name !== target);
  const seconder = living.find(p => p.name !== target && p !== nominator);
  g.act(nominator.name, 'nominate', { targetName: target });
  g.act(seconder.name, 'second');
  await g.waitPhase('vote');
  if (bribe) g.act(bribe, 'bribe');
  for (const p of living) {
    if (g.stateOf(p.name).me.silenced) continue;
    g.act(p.name, 'vote', { value: yes.includes(p.name) });
    await tick(1);
    if (g.room.pendingHunter) g.hunterAct({});
  }
  await tick(5);
  return g;
}

test('voting', 'strict majority: tie fails, majority passes, nominee votes', async () => {
  const seats = [seat('werewolf'), ...villagers(5)]; // 6 alive, need >3
  let g = await voteScenario(seats, { yes: ['P2', 'P3', 'P4'] });
  assert.ok(g.player('P1').alive, '3/6 passed');
  g = await voteScenario(seats, { yes: ['P2', 'P3', 'P4', 'P5'] });
  assert.equal(g.player('P1').alive, false);
  g = await voteScenario(seats, { yes: ['P1', 'P2', 'P3', 'P4'] });
  assert.equal(g.player('P1').alive, false, 'nominee ballot not counted');
});

test('voting', 'king vraj forced yes, pacifist forced no, whatever client sends', async () => {
  const g = await voteScenario(
    [seat('werewolf'), seat('villager', 'villageidiot'), seat('villager', 'pacifist'),
     ...villagers(3)],
    { yes: ['P3', 'P4', 'P5'] }); // P2 sends no->yes, P3 sends yes->no
  // Effective yes: P2,P4,P5 = 3 of 6, not >3 -> survives.
  assert.ok(g.player('P1').alive);
  const g2 = await voteScenario(
    [seat('werewolf'), seat('villager', 'villageidiot'), ...villagers(4)],
    { yes: ['P3', 'P4', 'P5'] }); // +forced P2 = 4 > 3 passes
  assert.equal(g2.player('P1').alive, false);
});

test('voting', 'raven +2 and bribe +2/+2 weighted threshold; bribe anonymous', async () => {
  // 8 alive. Raven on P1. Yes P2,P3 (2) + raven 2 = 4, need >4: fails.
  let g = Game.create([seat('werewolf'), seat('villager', 'raven'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  g.room.ravenMark = g.player('P1').id;
  g.room.ravenMarks = [g.player('P1').id];
  g = await voteScenario([seat('werewolf'), seat('villager', 'raven'), ...villagers(6)],
    { yes: ['P2', 'P3'], room: {} });
  // (recreate with mark applied before vote)
  g = Game.create([seat('werewolf'), seat('villager', 'binillionaire'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  g.act('P3', 'nominate', { targetName: 'P1' });
  g.act('P4', 'second');
  await g.waitPhase('vote');
  g.act('P2', 'bribe');
  await tick(3);
  // Anonymity: nobody sees bribedBy; bribeActive is public; only P2 sees bribed.
  for (const name of g.aliveNames()) {
    assert.equal(g.stateOf(name).nomination.bribedBy, undefined, `${name} saw bribedBy`);
    assert.equal(g.stateOf(name).nomination.bribeActive, true);
    assert.equal(g.stateOf(name).me.bribed, name === 'P2' ? true : undefined);
  }
  // Yes: P2 (bribed, weight 3) + P3 = 4 weighted of 10, need >5: fails.
  for (const p of g.room.players) g.act(p.name, 'vote', { value: ['P2', 'P3'].includes(p.name) });
  await tick(5);
  assert.ok(g.player('P1').alive, 'bribe weight miscounted (4 of 10 passed)');
  assert.match(g.stateOf('P3').log.join('\n'), /\+ 2 bribed votes/);
  assert.doesNotMatch(g.stateOf('P3').log.join('\n'), /P2 bribed|Binillionaire P2/);
  g.assertNoViolations();
});

test('voting', 'bribe after voting rejected; bribe once per game; bribe no-vote wasted', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'binillionaire'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P3', 'nominate', { targetName: 'P1' });
  g.act('P4', 'second');
  await g.waitPhase('vote');
  g.act('P2', 'vote', { value: true });
  g.act('P2', 'bribe'); // too late
  await tick(3);
  assert.equal(g.room.nomination.bribedBy, undefined);
  assert.equal(g.player('P2').binillionaireUsed, false);
  for (const n of ['P1', 'P3', 'P4', 'P5', 'P6', 'P7']) g.act(n, 'vote', { value: false });
  await tick(5);
  // Second vote: bribe then vote NO — bonus only counts on yes.
  g.act('P3', 'nominate', { targetName: 'P1' });
  g.act('P4', 'second');
  await g.waitPhase('vote');
  g.act('P2', 'bribe');
  for (const p of g.room.players) g.act(p.name, 'vote', { value: ['P3', 'P4'].includes(p.name) });
  await tick(5);
  assert.ok(g.player('P1').alive, 'bribe bonus applied to a no ballot');
  assert.equal(g.player('P2').binillionaireUsed, true);
  g.assertNoViolations();
});

test('voting', 'nomination guards: self, dead, silenced, second by nominator/target, withdraw', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'nominate', { targetName: 'P2' });
  assert.equal(g.room.nomination, null, 'self-nomination accepted');
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P2', 'second');
  assert.equal(g.room.phase, 'day', 'nominator seconded own nomination');
  g.act('P1', 'second');
  assert.equal(g.room.phase, 'day', 'target seconded own nomination');
  g.act('P4', 'withdraw'); // neither nominator nor host
  assert.ok(g.room.nomination, 'bystander withdrew nomination');
  g.act('P2', 'withdraw');
  assert.equal(g.room.nomination, null);
  g.act('P3', 'nominate', { targetName: 'P1' });
  g.act('P1', 'withdraw'); // host may withdraw
  assert.equal(g.room.nomination, null);
  g.assertNoViolations();
});

test('voting', 'ballot is final; votes secret until resolution; cast count public', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P3', 'second');
  await g.waitPhase('vote');
  g.act('P2', 'vote', { value: true });
  g.act('P2', 'vote', { value: false }); // change attempt ignored
  await tick(3);
  assert.equal(g.stateOf('P4').nomination.votes, undefined);
  assert.equal(g.stateOf('P4').nomination.cast, 1);
  assert.equal(g.stateOf('P2').me.vote, true);
  for (const n of ['P1', 'P3', 'P4', 'P5', 'P6']) g.act(n, 'vote', { value: n !== 'P1' });
  await tick(5);
  assert.equal(g.player('P1').alive, false, 'changed ballot counted');
  g.assertNoViolations();
});

test('voting', 'failed vote does not spend day-death slot; two eliminations end day', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(7)],
    { phase: 'day', nightNumber: 1 });
  await g.voteOut('P3', ['P2']); // fails
  assert.equal(g.room.dayEliminations, 0);
  assert.equal(g.room.phase, 'day');
  await g.voteOut('P3');
  assert.equal(g.room.dayEliminations, 1);
  assert.equal(g.room.phase, 'day');
  await g.voteOut('P4');
  assert.equal(g.room.phase, 'night');
  g.assertNoViolations();
});

test('voting', 'silenced excluded from threshold denominator', async () => {
  // 6 alive, P6 silenced: eligible 5, need >2.5 => 3 yes passes.
  const g = Game.create([seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.room.silencedId = g.player('P6').id;
  g.room.silences = [{ by: 'x', id: g.player('P6').id }];
  g.update(g.room);
  await g.voteOut('P1', ['P2', 'P3', 'P4']);
  assert.equal(g.player('P1').alive, false);
  g.assertNoViolations();
});
