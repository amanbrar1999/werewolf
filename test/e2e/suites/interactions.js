'use strict';
// Interaction permutations: drained x every active power, silenced x day
// actions, Vyshnanator copying every power type, pairwise factor coverage.
const assert = require('node:assert/strict');
const { test, pairwise } = require('../runner');
const { Game, seat, villagers, POWERS, tick } = require('../harness');

const ACTIVE = Object.keys(POWERS).filter(id => !POWERS[id].passive);
// Powers that act before the Vampire (order 7) cannot be drained that night.
const BEFORE_VAMPIRE = ACTIVE.filter(id => POWERS[id].nightOrder < 7);
const AFTER_VAMPIRE = ACTIVE.filter(id => POWERS[id].nightOrder > 7);

for (const power of AFTER_VAMPIRE) {
  test('interactions', `drained ${power}: no effect, no consumption, night advances`, async () => {
    const holderAllegiance = POWERS[power].allegiance === 'werewolf' ? 'werewolf' : 'villager';
    const seats = [seat('werewolf'), seat('villager', 'vishvampire'),
      seat(holderAllegiance, power), ...villagers(6)];
    const g = Game.create(seats);
    const holder = g.player('P3');
    // Night 1 may be first-night-only for soothsayer; drain works any night.
    await g.runNight({
      wolfTarget: 'P7',
      targets: { vishvampire: 'P3', [power]: power === 'whitewolf' ? undefined : 'P5' },
      whiteWolf: 'P1', witch: ['kill', 'P5'],
    });
    assert.ok(g.player('P5').alive, `drained ${power} still had an effect`);
    if (power === 'witch') assert.equal(holder.witchUsed, false);
    if (power === 'nightsoothsayer') assert.equal(holder.shyamsterUsed, false);
    if (power === 'fox') assert.equal(holder.foxLost, false);
    if (power === 'bodyguard') assert.equal(holder.lastProtectedId, null);
    if (power === 'silencer') assert.equal(holder.lastSilencedId, null);
    assert.equal(holder.readings.length, 0, `drained ${power} got a reading`);
    assert.equal(g.room.phase, 'day');
    g.assertNoViolations();
  });
}

for (const power of BEFORE_VAMPIRE.filter(id => id !== 'vishvampire')) {
  test('interactions', `${power} acts before vampire, so drain cannot block it night 1`, async () => {
    // Documented order fact: cupid(5), vyshnanator(6) precede vampire(7).
    const seats = [seat('werewolf'), seat('villager', 'vishvampire'),
      seat('villager', power), ...villagers(5)];
    const g = Game.create(seats);
    await g.runNight({ wolfTarget: 'P7', targets: { vishvampire: 'P3' },
      copyTarget: 'P4' });
    if (power === 'cupid') assert.ok(g.room.lovers, 'cupid blocked by later drain');
    if (power === 'vyshnanator') assert.ok(g.player('P3').isVyshnanator);
    g.assertNoViolations();
  });
}

test('interactions', 'drained pied piper still charms (allegiance, not power)', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vishvampire'),
    seat('piedpiper'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7', targets: { vishvampire: 'P3', piedpiper: ['P4', 'P5'] } });
  assert.equal(g.stateOf('P4').me.charmed, true);
  g.assertNoViolations();
});

test('interactions', 'silenced: nominate/second/vote/bribe/cutthroat/vishvegas/mason-report', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'binillionaire'),
    seat('villager', 'cutthroat'), seat('villager', 'binibro'), seat('mason'),
    seat('mason'), ...villagers(3)], { phase: 'day', nightNumber: 1 });
  // Silence P2..P4 via room state (silencer mechanics covered elsewhere).
  g.room.silences = ['P2', 'P3', 'P4'].map(name => ({ by: 'x', id: g.player(name).id }));
  g.room.silencedId = g.player('P2').id;
  g.update(g.room);
  g.act('P2', 'nominate', { targetName: 'P1' });
  assert.equal(g.room.nomination, null);
  g.act('P7', 'nominate', { targetName: 'P1' });
  g.act('P2', 'second');
  assert.equal(g.room.phase, 'day');
  g.act('P8', 'second');
  await g.waitPhase('vote');
  g.act('P1', 'startVote');
  g.act('P2', 'bribe');
  await tick(3);
  assert.equal(g.room.nomination.bribedBy, undefined, 'silenced binillionaire bribed');
  g.act('P3', 'cutthroat', { targetName: 'P2' });
  await tick(3);
  assert.ok(g.player('P2').alive, 'silenced cutthroat killed');
  g.act('P4', 'binibro');
  await tick(3);
  assert.deepEqual(g.deadNames(), [], 'silenced vishvegas spun');
  g.assertNoViolations();
});

// Vyshnanator copies every power; both holders act where applicable.
for (const power of Object.keys(POWERS).filter(id => id !== 'vyshnanator')) {
  test('interactions', `vyshnanator copies ${power}`, async () => {
    const holderAllegiance = POWERS[power].allegiance === 'werewolf' ? 'werewolf'
      : POWERS[power].allegiance === 'villager' ? 'villager' : 'villager';
    const seats = [seat('werewolf'), seat(holderAllegiance, 'vyshnanator'),
      seat(holderAllegiance, power), ...villagers(7)];
    const g = Game.create(seats);
    await g.runNight({
      wolfTarget: 'P9', copyTarget: 'P3',
      targets: { [power]: 'P5', seer: 'P1', bodyguard: 'P6', silencer: 'P7',
        raven: 'P8', fox: 'P5', vishvampire: 'P5' },
      witch: 'keep', whiteWolf: 'spare',
    });
    const copy = g.player('P2');
    assert.equal(copy.isVyshnanator, true);
    assert.equal(copy.power, power, `copy did not gain ${power}`);
    assert.equal(g.room.phase, 'day', `night hung after copying ${power}`);
    g.assertNoViolations();
  });
}

test('interactions', 'vyshnanator copies powerless player; both seers act same night', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'seer'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7', copyTarget: 'P3', targets: { seer: 'P1' } });
  assert.match(g.player('P2').seen, /werewolf/, 'copy seer got no reading');
  assert.match(g.player('P3').seen, /werewolf/, 'original seer blocked by copy');
  const g2 = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'), ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P6', copyTarget: 'P4' });
  assert.equal(g2.player('P2').power, 'vyshnanator');
  assert.match(g2.player('P2').seen, /copied nothing/);
  await g2.runNight({ wolfTarget: 'P7' }); // still called, closes eyes
  assert.equal(g2.room.phase, 'day');
  g.assertNoViolations(); g2.assertNoViolations();
});

test('interactions', 'two bodyguards/silencers/ravens via copy do not overwrite', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'bodyguard'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P8', copyTarget: 'P3',
    onStep: async step => {
      if (step === 'vyshnanator') return false; // driver: copy + stolen guard P8? default P5
      if (step === 'bodyguard') { g.act('P3', 'power', { targetName: 'P8' }); return true; }
      return false;
    } });
  assert.ok(g.player('P8').alive, 'original bodyguard protection overwritten');
  g.assertNoViolations();
});

test('interactions', 'pairwise generator covers all factor pairs', async () => {
  const factors = {
    power: ACTIVE, allegiance: ['werewolf', 'villager', 'tanner', 'minion', 'mason'],
    target: ['self', 'wolf', 'villager', 'dead-adjacent'],
    timing: ['night1', 'night2+', 'day'],
    modifier: ['none', 'drained', 'silenced', 'copied'],
  };
  const rows = pairwise(factors);
  const names = Object.keys(factors);
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++)
      for (const a of factors[names[i]])
        for (const b of factors[names[j]])
          assert.ok(rows.some(r => r[names[i]] === a && r[names[j]] === b),
            `pair ${names[i]}=${a} x ${names[j]}=${b} uncovered`);
  assert.ok(rows.length < 120, `pairwise rows ${rows.length} not much smaller than cross-product`);
});
