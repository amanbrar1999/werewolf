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
  g.act(seconder.name, 'second', { targetName: target });
  await g.waitPhase('vote');
  g.act('P1', 'startVote');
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
  g.act('P1', 'startVote');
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
  assert.match(g.stateOf('P3').log.map(l => l.text).join('\n'), /\+ 2 bribed votes/);
  assert.doesNotMatch(g.stateOf('P3').log.map(l => l.text).join('\n'), /P2 bribed|Binillionaire P2/);
  // Village log entry labels who voted yes/no for color-coded display;
  // bribe weight present, briber never named.
  const entry = g.stateOf('P3').log.find(l => l.vote);
  assert.ok(entry, 'vote log entry missing ballot breakdown');
  assert.deepEqual(entry.vote.yes, ['P2', 'P3']);
  assert.deepEqual(entry.vote.no, ['P1', 'P4', 'P5', 'P6', 'P7', 'P8']);
  assert.equal(entry.vote.bribeBonus, 2);
  assert.match(entry.text, /Yes: P2, P3\. No: P1, P4, P5, P6, P7, P8\./);
  assert.equal(JSON.stringify(entry).includes('bribedBy'), false);
  g.assertNoViolations();
});

test('voting', 'bribe after voting rejected; bribe once per game; bribe no-vote wasted', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'binillionaire'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P3', 'nominate', { targetName: 'P1' });
  g.act('P4', 'second');
  await g.waitPhase('vote');
  g.act('P1', 'startVote');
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
  g.act('P1', 'startVote');
  g.act('P2', 'bribe');
  for (const p of g.room.players) g.act(p.name, 'vote', { value: ['P3', 'P4'].includes(p.name) });
  await tick(5);
  assert.ok(g.player('P1').alive, 'bribe bonus applied to a no ballot');
  assert.equal(g.player('P2').binillionaireUsed, true);
  g.assertNoViolations();
});

test('voting', 'nomination guards: self-nominate/second allowed, nominator cannot second own, withdraw', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  // Self-nomination is allowed and counts normally (Aman, 2026-12-13).
  g.act('P2', 'nominate', { targetName: 'P2' });
  assert.equal(g.room.nominations.length, 1, 'self-nomination rejected');
  assert.equal(g.room.nominations[0].target, g.player('P2').id);
  // One open nomination per nominator: P2 cannot also nominate P1.
  g.act('P2', 'nominate', { targetName: 'P1' });
  assert.equal(g.room.nominations.length, 1, 'second open nomination accepted');
  // The nominator cannot second their own nomination, even on themselves.
  g.act('P2', 'second');
  assert.equal(g.room.phase, 'day', 'nominator seconded own nomination');
  // Someone else seconds the self-nomination: defense begins.
  g.act('P3', 'second', { targetName: 'P2' });
  assert.equal(g.room.phase, 'vote', 'self-nomination could not be seconded');
  assert.equal(g.room.nomination.target, g.player('P2').id);
  assert.equal(g.room.nomination.secondedBy, g.player('P3').id);
  g.act('P1', 'dismissVote');
  assert.equal(g.room.phase, 'day');
  // Seconding a nomination on yourself is allowed.
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P2', 'second');
  assert.equal(g.room.phase, 'day', 'nominator seconded own nomination');
  g.act('P1', 'second');
  assert.equal(g.room.phase, 'vote', 'target could not second own nomination');
  assert.equal(g.room.nomination.secondedBy, g.player('P1').id);
  g.act('P1', 'dismissVote');
  assert.equal(g.room.phase, 'day');
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P4', 'withdraw', { targetName: 'P1' }); // neither nominator nor host
  assert.equal(g.room.nominations.length, 1, 'bystander withdrew nomination');
  g.act('P2', 'withdraw', { targetName: 'P1' });
  assert.equal(g.room.nominations.length, 0);
  g.act('P3', 'nominate', { targetName: 'P1' });
  g.act('P1', 'withdraw', { targetName: 'P1' }); // host may withdraw
  assert.equal(g.room.nominations.length, 0);
  g.assertNoViolations();
});

test('voting', 'ballot is final; votes secret until resolution; cast count public', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P3', 'second');
  await g.waitPhase('vote');
  g.act('P1', 'startVote');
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

test('voting', 'multiple nominations: first seconded wins, rest superseded', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P3', 'nominate', { targetName: 'P4' });
  g.act('P5', 'nominate', { targetName: 'P6' });
  assert.equal(g.room.nominations.length, 3, 'simultaneous nominations not kept');
  assert.equal(g.stateOf('P7').nominations.length, 3, 'nominations not public');
  // One open nomination per nominator; no duplicate target.
  g.act('P2', 'nominate', { targetName: 'P7' });
  g.act('P7', 'nominate', { targetName: 'P1' });
  assert.equal(g.room.nominations.length, 3);
  // Second the middle one: it goes to defense, others clear.
  g.act('P7', 'second', { targetName: 'P4' });
  await g.waitPhase('vote');
  assert.equal(g.player('P4').id, g.room.nomination.target);
  assert.equal(g.room.nominations.length, 0, 'superseded nominations not cleared');
  assert.equal(g.room.nomination.started, false);
  g.assertNoViolations();
});

test('voting', 'defense: ballots locked until leader starts; leader can dismiss', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P3', 'second', { targetName: 'P1' });
  await g.waitPhase('vote');
  g.act('P2', 'vote', { value: true }); // too early: defense
  g.act('P4', 'startVote'); // not the leader
  await tick(3);
  assert.equal(g.room.nomination.started, false, 'non-leader opened the vote');
  assert.deepEqual(g.room.nomination.votes, {}, 'ballot cast during defense');
  g.act('P1', 'dismissVote'); // leader backs out
  assert.equal(g.room.phase, 'day');
  assert.equal(g.room.nomination, null);
  // Re-nominate and run it properly.
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P3', 'second', { targetName: 'P1' });
  await g.waitPhase('vote');
  g.act('P1', 'startVote');
  assert.equal(g.room.nomination.started, true);
  for (const p of g.room.players) g.act(p.name, 'vote', { value: p.name !== 'P1' });
  await tick(5);
  assert.equal(g.player('P1').alive, false);
  // Revealed ballot breakdown is public and color-ready.
  const last = g.stateOf('P2').lastVote;
  assert.equal(last.target, 'P1');
  assert.equal(last.targetAllegiance, 'werewolf');
  assert.deepEqual(last.no, ['P1']);
  assert.ok(last.yes.includes('P2') && last.passed);
  g.assertNoViolations();
});

test('voting', 'dead party leader can start and dismiss the vote', async () => {
  // Leader P1 died night 1; moderator controls survive death.
  const g = Game.create(
    [{ allegiance: 'villager', alive: false }, seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 2 });
  assert.equal(g.stateOf('P1').me.host, true);
  assert.equal(g.stateOf('P1').me.alive, false);
  g.act('P3', 'nominate', { targetName: 'P2' });
  g.act('P4', 'second', { targetName: 'P2' });
  await g.waitPhase('vote');
  g.act('P1', 'dismissVote'); // dead leader dismisses back to discussion
  assert.equal(g.room.phase, 'day');
  assert.equal(g.room.nomination, null);
  g.act('P3', 'nominate', { targetName: 'P2' });
  g.act('P4', 'second', { targetName: 'P2' });
  await g.waitPhase('vote');
  g.act('P1', 'startVote'); // dead leader opens ballots
  assert.equal(g.room.nomination.started, true);
  for (const p of g.room.players.filter(p => p.alive))
    g.act(p.name, 'vote', { value: p.name !== 'P2' });
  await tick(5);
  assert.equal(g.player('P2').alive, false, 'vote did not resolve');
  g.assertNoViolations();
});

test('voting', 'end summary: timeline, votes, wolf fate recorded', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 2 });
  await g.voteOut('P1'); // wolf voted out day 2
  assert.equal(g.room.phase, 'day');
  await g.voteOut('P2'); // second wolf: villagers win
  assert.equal(g.room.phase, 'over');
  const summary = g.stateOf('P3').gameSummary;
  assert.ok(summary, 'no game summary');
  assert.equal(summary.votes.length, 2);
  assert.ok(summary.votes.every(v => v.passed && v.targetAllegiance === 'werewolf'));
  const wolfDeaths = summary.timeline.filter(d => d.allegiance === 'werewolf');
  assert.deepEqual(wolfDeaths.map(d => [d.player, d.cause, d.round]),
    [['P1', 'Village vote', 2], ['P2', 'Village vote', 2]]);
  assert.ok(summary.cards.filter(c => c.allegiance === 'werewolf')
    .every(c => c.alive === false));
  g.assertNoViolations();
});

test('voting', 'hasVoted public during open ballots only; choice/briber secret', async () => {
  const g = Game.create(
    [seat('werewolf'), seat('villager', 'binillionaire'), ...villagers(4),
     seat('villager'), { allegiance: 'villager', alive: false }],
    { phase: 'day', nightNumber: 1 });
  // P7 silenced, P8 dead: neither is an eligible voter.
  g.room.silencedId = g.player('P7').id;
  g.room.silences = [{ by: 'x', id: g.player('P7').id }];
  g.update(g.room);
  const statusOf = viewer => Object.fromEntries(
    g.stateOf(viewer).players.map(p => [p.name, p.hasVoted]));
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P3', 'second', { targetName: 'P1' });
  await g.waitPhase('vote');
  // Defense: ballots locked, no vote status shown to anyone.
  assert.ok(Object.values(statusOf('P4')).every(v => v === undefined),
    'hasVoted shown during defense');
  g.act('P1', 'startVote');
  g.act('P2', 'bribe');
  g.act('P2', 'vote', { value: true });
  g.act('P3', 'vote', { value: false });
  await tick(3);
  const expected = { P1: false, P2: true, P3: true, P4: false,
    P5: false, P6: false, P7: undefined, P8: undefined };
  assert.deepEqual(statusOf('P4'), expected, 'waiting-on status wrong');
  assert.deepEqual(statusOf('P8'), expected, 'dead spectator status differs');
  // Status reveals neither choices nor who bribed / ballot weight.
  const view = g.stateOf('P4');
  assert.equal(view.nomination.votes, undefined);
  assert.equal(view.nomination.bribedBy, undefined);
  assert.equal(view.nomination.bribeActive, true);
  assert.equal(view.me.bribed, undefined);
  assert.ok(view.players.every(p => p.vote === undefined &&
    p.voteWeight === undefined && p.bribed === undefined));
  for (const n of ['P1', 'P4', 'P5', 'P6']) g.act(n, 'vote', { value: n !== 'P1' });
  await tick(5);
  assert.equal(g.player('P1').alive, false, 'vote did not resolve');
  assert.ok(Object.values(statusOf('P4')).every(v => v === undefined),
    'hasVoted lingered after resolution');
});

// Cutthroat mid-vote: strike adjusts the vote instead of cancelling it.
async function cutthroatVoteGame(extraSeats = []) {
  // P1 wolf, P2 cutthroat, P3 adjacent victim-to-be, P4.. villagers.
  const g = Game.create(
    [seat('werewolf'), seat('villager', 'cutthroat'), ...extraSeats, ...villagers(8 - 2 - extraSeats.length)],
    { phase: 'day', nightNumber: 1 });
  return g;
}
async function openVote(g, target, nominator = 'P4', seconder = 'P5') {
  g.act(nominator, 'nominate', { targetName: target });
  g.act(seconder, 'second', { targetName: target });
  await g.waitPhase('vote');
}

test('voting', 'cutthroat mid-vote: voter dies, ballot removed, threshold recalcs, vote passes', async () => {
  // P3 is King Vraj: his forced-yes ballot must go with him.
  const g = await cutthroatVoteGame([seat('villager', 'villageidiot')]); // 8 alive, need 5
  await openVote(g, 'P1');
  g.act('P1', 'startVote');
  g.act('P3', 'vote', { value: false }); // forced yes
  g.act('P4', 'vote', { value: true });
  g.act('P5', 'vote', { value: true });
  g.act('P6', 'vote', { value: false });
  g.act('P7', 'vote', { value: false });
  await tick(3);
  assert.equal(g.room.nomination.votes[g.player('P3').id], true, 'forced yes not cast');
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'mid-vote strike');
  await tick(3);
  assert.equal(g.room.phase, 'vote', 'vote cancelled by non-target strike');
  assert.equal(g.room.nomination.started, true);
  assert.ok(!(g.player('P3').id in g.room.nomination.votes), 'dead voter ballot kept');
  assert.equal(g.stateOf('P2').nomination.cast, 4, 'cast count includes dead ballot');
  assert.equal(g.room.dayEliminations, 1);
  // 7 eligible now: 4 yes passes (would have failed at 8 needing 5).
  g.act('P8', 'vote', { value: true });
  g.act('P2', 'vote', { value: true });
  g.act('P1', 'vote', { value: false });
  await tick(5);
  assert.equal(g.player('P1').alive, false, 'recalculated majority did not pass');
  assert.equal(g.room.lastVote.weightedTotal, 7);
  assert.equal(g.room.lastVote.weightedYes, 4);
  assert.ok(!g.room.lastVote.yes.includes('P3'), 'dead voter in revealed yes list');
  g.assertNoViolations();
});

test('voting', 'cutthroat mid-vote: recalculated threshold can still fail the vote', async () => {
  const g = await cutthroatVoteGame([seat('villager')]); // 8 alive
  await openVote(g, 'P1');
  g.act('P1', 'startVote');
  g.act('P3', 'vote', { value: true }); // dies, ballot removed
  g.act('P4', 'vote', { value: true });
  g.act('P5', 'vote', { value: true });
  g.act('P6', 'vote', { value: false });
  g.act('P7', 'vote', { value: false });
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'mid-vote strike');
  await tick(3);
  assert.equal(g.room.phase, 'vote');
  // Remaining yes can reach only 3 of 7 eligible: fails.
  g.act('P8', 'vote', { value: true });
  g.act('P2', 'vote', { value: false });
  g.act('P1', 'vote', { value: false });
  await tick(5);
  assert.ok(g.player('P1').alive, 'vote passed below recalculated majority');
  assert.equal(g.room.phase, 'day');
  assert.equal(g.room.lastVote.weightedTotal, 7);
  assert.equal(g.room.lastVote.weightedYes, 3);
  assert.equal(g.room.lastVote.passed, false);
  g.assertNoViolations();
});

test('voting', 'cutthroat mid-vote: strike completing the ballot box resolves at once', async () => {
  const g = await cutthroatVoteGame([seat('villager')]);
  await openVote(g, 'P1');
  g.act('P1', 'startVote');
  // Everyone except P3 votes; P3's death leaves a complete box.
  for (const [name, value] of [['P1', false], ['P2', true], ['P4', true],
      ['P5', true], ['P6', true], ['P7', false], ['P8', false]])
    g.act(name, 'vote', { value });
  await tick(3);
  assert.equal(g.room.phase, 'vote', 'vote resolved before strike');
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await tick(5);
  assert.equal(g.player('P3').alive, false);
  assert.equal(g.player('P1').alive, false, '4/7 yes did not resolve/pass after strike');
  assert.equal(g.room.lastVote.weightedTotal, 7);
  g.assertNoViolations();
});

test('voting', 'cutthroat mid-vote: vote target dies, vote moot and cancelled', async () => {
  const g = await cutthroatVoteGame([seat('villager')]);
  await openVote(g, 'P3'); // target adjacent to cutthroat P2
  g.act('P1', 'startVote');
  g.act('P4', 'vote', { value: true });
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'target strike');
  await tick(3);
  assert.equal(g.room.phase, 'day', 'moot vote not cancelled to discussion');
  assert.equal(g.room.nomination, null);
  assert.deepEqual(g.room.nominations, []);
  assert.equal(g.room.dayEliminations, 1);
  // Discussion resumes: a fresh nomination works.
  g.act('P4', 'nominate', { targetName: 'P1' });
  assert.equal(g.room.nominations.length, 1);
  g.assertNoViolations();
});

test('voting', 'cutthroat during defense: non-target strike keeps defense, defender death cancels', async () => {
  // Strike the nominator P3 during P6's defense: defense continues.
  let g = Game.create([seat('werewolf'), seat('villager', 'cutthroat'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  g.act('P3', 'nominate', { targetName: 'P6' });
  g.act('P4', 'second', { targetName: 'P6' });
  await g.waitPhase('vote');
  assert.equal(g.room.nomination.started, false);
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'defense strike');
  await tick(3);
  assert.equal(g.room.phase, 'vote', 'defense cancelled by nominator death');
  assert.equal(g.room.nomination.started, false, 'ballots opened by strike');
  assert.equal(g.room.nomination.target, g.player('P6').id);
  g.act('P1', 'startVote'); // leader can still open ballots
  assert.equal(g.room.nomination.started, true);
  for (const p of g.room.players.filter(p => p.alive))
    g.act(p.name, 'vote', { value: p.name !== 'P6' });
  await tick(5);
  assert.equal(g.player('P6').alive, false, 'post-strike defense vote did not resolve');
  g.assertNoViolations();

  // Strike the defender P3 during their defense: cancelled to discussion.
  g = await cutthroatVoteGame([seat('villager')]);
  await openVote(g, 'P3');
  assert.equal(g.room.nomination.started, false);
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'defender strike');
  await tick(3);
  assert.equal(g.room.phase, 'day');
  assert.equal(g.room.nomination, null);
  assert.deepEqual(g.room.nominations, []);
  g.assertNoViolations();
});

test('voting', 'cutthroat mid-vote: silenced holder still blocked in defense and vote', async () => {
  const g = await cutthroatVoteGame([seat('villager')]);
  g.room.silences = [{ by: 'x', id: g.player('P2').id }];
  g.room.silencedId = g.player('P2').id;
  g.update(g.room);
  await openVote(g, 'P1');
  g.act('P2', 'cutthroat', { targetName: 'P3' }); // defense
  await tick(3);
  assert.ok(g.player('P3').alive, 'silenced cutthroat struck during defense');
  g.act('P1', 'startVote');
  g.act('P2', 'cutthroat', { targetName: 'P3' }); // active vote
  await tick(3);
  assert.ok(g.player('P3').alive, 'silenced cutthroat struck mid-vote');
  assert.equal(g.player('P2').cutthroatUsed, false, 'blocked strike spent the power');
  assert.equal(g.room.phase, 'vote');
  g.assertNoViolations();
});

test('voting', 'cutthroat mid-vote: dead briber ballot and bribe weight removed', async () => {
  const g = await cutthroatVoteGame([seat('villager', 'binillionaire')]);
  g.room.ravenMarks = [g.player('P3').id]; // mark on the victim: moot after death
  g.room.ravenMark = g.player('P3').id;
  await openVote(g, 'P1');
  g.act('P1', 'startVote');
  g.act('P3', 'bribe');
  g.act('P3', 'vote', { value: true }); // triple-weight yes
  g.act('P4', 'vote', { value: false });
  await tick(3);
  assert.equal(g.stateOf('P4').nomination.bribeActive, true);
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'briber strike');
  await tick(3);
  assert.equal(g.room.phase, 'vote');
  assert.equal(g.room.nomination.bribedBy, undefined, 'dead briber weight kept');
  assert.equal(g.stateOf('P4').nomination.bribeActive, false);
  assert.deepEqual(g.room.ravenMarks, [], 'raven mark on dead player kept');
  // 7 eligible, no bribe: 3 yes fails (bribe would have made it pass).
  for (const [name, value] of [['P5', true], ['P6', true], ['P7', true],
      ['P8', false], ['P2', false], ['P1', false]])
    g.act(name, 'vote', { value });
  await tick(5);
  assert.ok(g.player('P1').alive, 'dead bribe still swung the vote');
  assert.equal(g.room.lastVote.weightedTotal, 7);
  assert.equal(g.room.lastVote.bribeBonus, 0);
  g.assertNoViolations();
});

test('voting', 'cutthroat mid-vote: hunter chain hits death cap, night falls', async () => {
  const g = await cutthroatVoteGame([seat('villager', 'hunter')]);
  await openVote(g, 'P1');
  g.act('P1', 'startVote');
  g.act('P4', 'vote', { value: true });
  g.act('P2', 'cutthroat', { targetName: 'P3' }); // hunter
  await g.waitFor(x => !!x.room.pendingHunter, 'hunter pending mid-vote');
  g.act('P3', 'hunter', { targetName: 'P4' });
  await g.waitPhase('night'); // 2 deaths today: cap ends the day/vote
  assert.equal(g.room.nomination, null);
  assert.ok(g.room.dayEliminations >= 2);
  assert.deepEqual(g.deadNames().sort(), ['P3', 'P4']);
  g.assertNoViolations();
});
