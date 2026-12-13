'use strict';
// Death chains and delayed/conditional deaths, incl. the total-deaths
// day cap (ruling #78: chain may exceed 2, then no more deaths that day).
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers } = require('../harness');

test('deaths', 'terrorist explosion kills both living neighbors, wraps seats', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'terrorist'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  await g.voteOut('P2');
  assert.deepEqual(g.deadNames().sort(), ['P1', 'P2', 'P3']);
  assert.equal(g.room.winner, 'Villagers win');
  g.assertNoViolations();
});

test('deaths', 'terrorist chain: adjacent terrorist explodes too; dead seats skipped', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'terrorist'),
    seat('villager', 'terrorist'), ...villagers(6)], { phase: 'day', nightNumber: 1 });
  await g.voteOut('P2');
  // P2 explodes -> P1,P3 die; P3 explodes -> nearest living neighbors
  // P9 (circle closes over dead P1/P2) and P4. Day must end.
  assert.deepEqual(g.deadNames().sort(), ['P1', 'P2', 'P3', 'P4', 'P9']);
  assert.ok(g.room.dayEliminations >= 2);
  g.assertNoViolations();
});

test('deaths', 'day cap: chain exceeding 2 completes, then night, no more deaths', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'terrorist'),
    seat('villager', 'cutthroat'), seat('werewolf'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  await g.voteOut('P2'); // kills P1,P2,P3 = 3 deaths
  assert.equal(g.deadNames().length, 3);
  assert.equal(g.room.phase, 'night', 'day did not end after cap exceeded');
  g.assertNoViolations();
});

test('deaths', 'hunter: night shot anonymous, day shot named, hunter chain', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'hunter'),
    seat('villager', 'hunter'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P2', hunterTarget: 'P3' });
  // P2 hunter shoots P3, P3 hunter shoots first living (P1) -> villagers win.
  assert.deepEqual(g.deadNames().sort(), ['P1', 'P2', 'P3']);
  assert.ok(!g.stateOf('P4').log.some(l => /taken by the Hunter/.test(l.text)),
    'night hunter shot named the hunter');
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('villager', 'hunter'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g2.room.pendingHunter = null;
  await g2.voteOut('P2');
  assert.ok(g2.stateOf('P4').log.some(l => /taken by the Hunter/.test(l.text)),
    'day hunter shot not named');
  g2.assertNoViolations();
});

test('deaths', 'lovers: broken heart any cause; hunter lover still shoots', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'cupid'),
    seat('villager', 'hunter'), seat('villager'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P4', targets: { cupid: ['P3', 'P4'] },
    hunterTarget: 'P6' });
  assert.deepEqual(g.deadNames().sort(), ['P3', 'P4', 'P6']);
  g.assertNoViolations();
});

test('deaths', 'prince: first vote survived+revealed+slot spent, second kills', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'prince'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  await g.voteOut('P2');
  assert.ok(g.player('P2').alive);
  assert.equal(g.stateOf('P3').players.find(p => p.name === 'P2').prince, true);
  // Public log + play-by-play use the pun name (vanilla conversion is
  // client-side; see client suite).
  assert.ok(g.stateOf('P3').log.some(l => /is Prince Naman and survives/.test(l.text)),
    'Prince Naman survival not in public log');
  assert.equal(g.room.dayEliminations, 1);
  await g.voteOut('P2');
  assert.equal(g.player('P2').alive, false);
  g.assertNoViolations();
});

test('deaths', 'promised prince: nothing public until survival, then power+allegiance, second kills', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'promisedprince'),
    seat('villager', 'prince'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  // Pre-survival: identical to Prince Naman — no public allegiance/power flag
  // for anyone, in any player's view.
  for (const viewer of ['P1', 'P3', 'P4']) {
    const row = g.stateOf(viewer).players.find(p => p.name === 'P2');
    assert.equal(row.publicAllegiance, undefined, `${viewer} saw allegiance pre-survival`);
    assert.equal(row.promisedPrince, undefined, `${viewer} saw promised flag pre-survival`);
  }
  await g.voteOut('P2');
  assert.ok(g.player('P2').alive, 'promised prince died to first vote');
  assert.equal(g.room.dayEliminations, 1, 'survival did not spend elimination slot');
  for (const viewer of ['P1', 'P3', 'P4']) {
    const row = g.stateOf(viewer).players.find(p => p.name === 'P2');
    assert.equal(row.promisedPrince, true, `${viewer} did not see promised reveal`);
    assert.equal(row.publicAllegiance, 'villager', `${viewer} did not see public allegiance`);
    // Nobody else's allegiance became public.
    for (const other of g.stateOf(viewer).players.filter(p => p.name !== 'P2'))
      assert.equal(other.publicAllegiance, undefined, `${other.name} allegiance leaked`);
  }
  assert.ok(g.stateOf('P4').log.some(l =>
    /Prince that was Promised and survives/.test(l.text)), 'survival not in public log');
  await g.voteOut('P2');
  assert.equal(g.player('P2').alive, false, 'promised prince survived second vote');
  g.assertNoViolations();
});

test('deaths', 'promised prince on a werewolf: allegiance revealed as werewolf on survival', async () => {
  const g = Game.create([seat('werewolf', 'promisedprince'), seat('werewolf'),
    ...villagers(6)], { phase: 'day', nightNumber: 1 });
  assert.equal(g.stateOf('P3').players.find(p => p.name === 'P1').publicAllegiance,
    undefined);
  await g.voteOut('P1');
  assert.ok(g.player('P1').alive);
  assert.equal(g.stateOf('P3').players.find(p => p.name === 'P1').publicAllegiance,
    'werewolf');
  await g.voteOut('P1');
  assert.equal(g.player('P1').alive, false);
  g.assertNoViolations();
});

test('deaths', 'prince survival reveals power only, never allegiance', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'prince'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  await g.voteOut('P2');
  const row = g.stateOf('P3').players.find(p => p.name === 'P2');
  assert.equal(row.prince, true);
  assert.equal(row.publicAllegiance, undefined);
  g.assertNoViolations();
});

test('deaths', 'angel: first night/day death wins alone; later death does not', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'angel'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P2' });
  assert.match(g.room.winner, /Angel wins/);

  const g2 = Game.create([seat('werewolf'), seat('villager', 'angel'), ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P5' });
  await g2.voteOut('P6'); // day 1 death, not angel; cap 1
  g2.act('P1', 'endDay');
  await g2.runNight({ wolfTarget: 'P2' }); // night 2 angel death
  assert.doesNotMatch(g2.room.winner || '', /Angel wins/);
  g.assertNoViolations(); g2.assertNoViolations();
});

test('deaths', 'tough girl: wound, delayed death ignores witch save + bodyguard', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'toughgirl'),
    seat('villager', 'witch'), seat('villager', 'bodyguard'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P2', witch: 'keep', targets: { bodyguard: 'P5' } });
  assert.ok(g.player('P2').alive, 'tough girl died to first attack');
  assert.equal(g.stateOf('P2').me.toughGirlWounded, undefined, 'wound disclosed');
  await g.runNight({ wolfTarget: 'P6', witch: 'save', targets: { bodyguard: 'P2' } });
  assert.equal(g.player('P2').alive, false, 'witch save stopped delayed death');
  assert.ok(g.player('P6').alive, 'witch save did not stop wolf kill');
  g.assertNoViolations();
});

test('deaths', 'tough girl protected on attack night is not wounded', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'toughgirl'),
    seat('villager', 'bodyguard'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P2', targets: { bodyguard: 'P2' } });
  await g.runNight({ wolfTarget: 'P5', targets: { bodyguard: 'P6' } });
  assert.ok(g.player('P2').alive);
  g.assertNoViolations();
});

test('deaths', 'cursed turns when unprotected; protection/save prevents turn', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'cursed'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P2' });
  assert.equal(g.player('P2').allegiance, 'werewolf');
  assert.ok(g.player('P2').alive);
  assert.equal(g.stateOf('P1').players.find(p => p.name === 'P2').wolf, true);
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('villager', 'cursed'),
    seat('villager', 'bodyguard'), ...villagers(4)]);
  await g2.runNight({ wolfTarget: 'P2', targets: { bodyguard: 'P2' } });
  assert.equal(g2.player('P2').allegiance, 'villager');
  g2.assertNoViolations();
});

test('deaths', 'shovdog: nearest living wolf dies dawn after following night; witch save blocks', async () => {
  const g = Game.create([seat('werewolf'), seat('villager'), seat('villager', 'knight'),
    seat('werewolf'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P3' });
  assert.ok(g.player('P1').alive && g.player('P4').alive, 'revenge landed same night');
  await g.runNight({ wolfTarget: 'P6' });
  // Nearest living wolf to P3: P4 (distance 1) vs P1 (distance 2 via P2).
  assert.equal(g.player('P4').alive, false);
  assert.ok(g.player('P1').alive);
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('villager', 'knight'),
    seat('villager', 'witch'), ...villagers(4)]);
  await g2.runNight({ wolfTarget: 'P2', witch: 'keep' });
  await g2.runNight({ wolfTarget: 'P5', witch: 'save' });
  assert.ok(g2.player('P1').alive, 'witch save did not block rusty sword');
  g2.assertNoViolations();
});

test('deaths', 'diseased: wolves sick following night only; other deaths still land', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'diseased'),
    seat('villager', 'witch'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P2', witch: 'keep' });
  await g.runNight({ wolfTarget: 'P5', witch: ['kill', 'P6'] });
  assert.ok(g.player('P5').alive, 'sick wolves still killed');
  assert.equal(g.player('P6').alive, false, 'witch kill blocked by wolf sickness');
  await g.runNight({ wolfTarget: 'P7' });
  assert.equal(g.player('P7').alive, false, 'wolves sick for more than one night');
  g.assertNoViolations();
});

test('deaths', 'mason word: mason sayer dooms both, others die alone, counts to cap', async () => {
  const g = Game.create([seat('werewolf'), seat('mason'), seat('mason'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P4', 'saidMason', { targetName: 'P2' }); // non-host report rejected
  assert.ok(g.player('P2').alive);
  g.act('P1', 'saidMason', { targetName: 'P2' });
  await g.waitFor(x => !x.player('P2').alive, 'mason death');
  assert.deepEqual(g.deadNames().sort(), ['P2', 'P3']);
  assert.equal(g.room.phase, 'night', 'cap not reached after 2 mason deaths');
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('mason'), seat('mason'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g2.act('P1', 'saidMason', { targetName: 'P4' });
  await g2.waitFor(x => !x.player('P4').alive, 'sayer death');
  assert.deepEqual(g2.deadNames(), ['P4']);
  assert.equal(g2.room.dayEliminations, 1);
  g2.assertNoViolations();
});

test('deaths', 'cutthroat: adjacent only, once, day only, counts to cap, mid-vote strike keeps vote', async () => {
});

test('deaths', 'village drunk: reported talker dies following night, dawn names them', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'villagedrunk'),
    ...villagers(5)], { phase: 'day', nightNumber: 1 });
  g.act('P3', 'drunkTalked', { targetName: 'P2' }); // non-host report rejected
  assert.deepEqual(g.room.drunkDeathsDue || [], []);
  g.act('P1', 'drunkTalked', { targetName: 'P2' });
  // No immediate death, no interrupted day, identical public log line.
  assert.ok(g.player('P2').alive, 'drunk died immediately on report');
  assert.equal(g.room.phase, 'day');
  assert.ok(g.stateOf('P4').log.some(l => /P2 was reported for talking/.test(l.text)));
  assert.ok(!g.stateOf('P4').log.some(l => /Village Drunk/.test(l.text)),
    'report leaked who the drunk is');
  await g.runNight({ wolfTarget: 'P5' });
  assert.equal(g.player('P2').alive, false, 'drunk survived the following night');
  assert.equal(g.player('P5').alive, false, 'wolf kill did not land alongside');
  assert.ok(g.stateOf('P4').log.some(l =>
    /P2 was the Village Drunk and died for talking/.test(l.text)),
    'dawn did not name the drunk penalty');
  g.assertNoViolations();
});

test('deaths', 'village drunk: false report does nothing, same public log', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'villagedrunk'),
    ...villagers(5)], { phase: 'day', nightNumber: 1 });
  g.act('P1', 'drunkTalked', { targetName: 'P4' }); // not the drunk
  assert.ok(g.stateOf('P5').log.some(l => /P4 was reported for talking/.test(l.text)));
  await g.runNight({ wolfTarget: 'P6' });
  assert.ok(g.player('P4').alive, 'false report killed a non-drunk');
  assert.ok(g.player('P2').alive, 'unreported drunk died');
  // Report during the night is rejected too.
  const g2 = Game.create([seat('werewolf'), seat('villager', 'villagedrunk'),
    ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P6', onStep: async step => {
    if (step === 'wolves') g2.act('P1', 'drunkTalked', { targetName: 'P2' });
    return false;
  } });
  assert.ok(g2.player('P2').alive);
  assert.deepEqual(g2.room.drunkDeathsDue || [], []);
  g.assertNoViolations(); g2.assertNoViolations();
});

test('deaths', 'village drunk: witch blanket save does not prevent the penalty', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'villagedrunk'),
    seat('villager', 'witch'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  g.act('P1', 'drunkTalked', { targetName: 'P2' });
  await g.runNight({ wolfTarget: 'P5', witch: 'save' });
  assert.ok(g.player('P5').alive, 'witch save did not block the wolf kill');
  assert.equal(g.player('P2').alive, false, 'witch save prevented drunk penalty');
  g.assertNoViolations();
});

test('deaths', 'cutthroat: adjacent only, once, day only, counts to cap, interrupts vote', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'cutthroat'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'cutthroat', { targetName: 'P5' }); // not adjacent
  assert.ok(g.player('P5').alive);
  g.act('P3', 'nominate', { targetName: 'P6' });
  g.act('P4', 'second');
  await g.waitPhase('vote');
  g.act('P1', 'startVote');
  g.act('P2', 'cutthroat', { targetName: 'P3' }); // adjacent nominator, mid-vote
  await g.waitFor(x => !x.player('P3').alive, 'cutthroat kill');
  // Vote target P6 still lives, so the vote continues without P3.
  assert.equal(g.room.phase, 'vote');
  assert.equal(g.room.nomination.target, g.player('P6').id);
  assert.equal(g.room.nomination.started, true);
  g.act('P2', 'cutthroat', { targetName: 'P1' }); // once per game
  await new Promise(r => setTimeout(r, 20));
  assert.ok(g.player('P1').alive);
  g.assertNoViolations();
});

test('deaths', 'vishvegas: once, day only, random victim incl. possibly self, cap', async () => {
  let selfHits = 0;
  for (let i = 0; i < 40; i++) {
    const g = Game.create([seat('werewolf'), seat('villager', 'binibro'), ...villagers(4)],
      { phase: 'day', nightNumber: 1 });
    g.act('P2', 'binibro');
    await g.waitFor(x => x.deadNames().length >= 1, 'wheel death');
    if (!g.player('P2').alive) selfHits++;
    assert.equal(g.room.dayEliminations, g.deadNames().length);
    g.act('P2', 'binibro'); // second spin rejected (dead or spent)
    await new Promise(r => setTimeout(r, 10));
    g.assertNoViolations();
  }
  assert.ok(selfHits > 0, 'wheel never landed on spinner in 40 spins (suspicious)');
});
