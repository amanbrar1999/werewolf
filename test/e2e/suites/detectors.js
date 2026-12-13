'use strict';
// Binary detector matrix: Seer / Fox / Bear / Soothsayer / Night Soothsayer
// x every allegiance and detector-relevant power. Rule (Aman, #31/#58):
// everything reads werewolf-or-Lycan vs not-werewolf, except Vytlingwolf
// reads not-werewolf. Tanner/Minion/Piper/Mason read not-werewolf.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers } = require('../harness');

// Subject variants: [label, allegiance, power, readsWerewolf]
const SUBJECTS = [
  ['werewolf', 'werewolf', null, true],
  ['villager', 'villager', null, false],
  ['tanner', 'tanner', null, false],
  ['minion', 'minion', null, false],
  ['piedpiper', 'piedpiper', null, false],
  ['mason', 'mason', null, false],
  ['lycan (villager)', 'villager', 'lycan', true],
  ['lycan (mason)', 'mason', 'lycan', true],
  ['vytlingwolf (werewolf)', 'werewolf', 'vytlingwolf', false],
  ['kamikaze (werewolf)', 'werewolf', 'kamikazewolf', true],
  ['cursed (villager)', 'villager', 'cursed', false],
  ['whitewolf (werewolf)', 'werewolf', 'whitewolf', true],
  ['shyamster (villager)', 'villager', 'shyamster', false],
  ['diseased (tanner)', 'tanner', 'diseased', false],
  ['medium (villager)', 'villager', 'medium', false],
  ['guardianangel (villager)', 'villager', 'guardianangel', false],
];

for (const [label, allegiance, power, reads] of SUBJECTS) {
  test('detectors', `seer reads ${label} as ${reads ? 'werewolf' : 'not werewolf'}`, async () => {
    // P1 wolf (keeps game legal), P2 seer, P3 subject, P4 wolf victim.
    const seats = [seat('werewolf'), seat('villager', 'seer'),
      seat(allegiance, power), ...villagers(3)];
    if (allegiance === 'mason') seats.push(seat('mason'));
    const g = Game.create(seats);
    await g.runNight({ wolfTarget: 'P5', targets: { seer: 'P3' } });
    assert.match(g.player('P2').seen,
      reads ? /P3 is a werewolf\./ : /P3 is not a werewolf\./);
    g.assertNoViolations();
  });
}

test('detectors', 'seer checking kamikaze kills both that night', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf', 'kamikazewolf'),
    seat('villager', 'seer'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P5', targets: { seer: 'P2' } });
  assert.deepEqual(g.deadNames().sort(), ['P2', 'P3', 'P5']);
  g.assertNoViolations();
});

test('detectors', 'seer cannot check self; reading history retained', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P4', targets: { seer: 'P2' },
    onStep: async step => {
      if (step !== 'seer') return false;
      g.act('P2', 'power', { targetName: 'P2' }); // self: rejected
      await new Promise(r => setTimeout(r, 10));
      assert.equal(g.player('P2').seen, null);
      g.act('P2', 'power', { targetName: 'P1' });
      g.act('P2', 'done');
      return true;
    } });
  assert.equal(g.player('P2').readings.length, 1);
  assert.equal(g.stateOf('P3').me.readings.length, 0);
  g.assertNoViolations();
});

// Fox: trio = target +/- nearest LIVING neighbors.
for (const [label, seats, target, found] of [
  ['wolf is target', [seat('werewolf'), seat('villager', 'fox'), ...villagers(4)], 'P1', true],
  ['wolf beside target', [seat('werewolf'), seat('villager'), seat('villager', 'fox'), ...villagers(3)], 'P2', true],
  ['lycan beside target', [seat('villager'), seat('villager', 'lycan'), seat('villager', 'fox'), seat('villager'), seat('villager'), seat('werewolf')], 'P2', true],
  ['vytlingwolf trio reads clean', [seat('werewolf', 'vytlingwolf'), seat('villager'), seat('villager', 'fox'), ...villagers(3)], 'P2', false],
  ['minion trio reads clean', [seat('werewolf'), seat('villager'), seat('villager'), seat('minion'), seat('villager', 'fox'), ...villagers(2)], 'P4', false],
  ['no wolf in trio spends fox', [seat('werewolf'), seat('villager', 'fox'), ...villagers(4)], 'P4', false],
]) {
  test('detectors', `fox: ${label}`, async () => {
    const g = Game.create(seats);
    const victim = g.room.players.find(p => p.allegiance !== 'werewolf' &&
      p.power !== 'fox' && p.name !== target).name;
    await g.runNight({ wolfTarget: victim, targets: { fox: target } });
    assert.match(g.room.players.find(p => p.power === 'fox').seen,
      found ? /A werewolf is/ : /No werewolf is/);
    const fox = g.room.players.find(p => p.power === 'fox');
    assert.equal(!!fox.foxLost, !found);
    g.assertNoViolations();
  });
}

test('detectors', 'fox trio wraps around dead seats (nearest living)', async () => {
  // Wolf P1, dead P2, target P3: living circle closes, P1 beside P3.
  const g = Game.create([seat('werewolf'), seat('villager'), seat('villager'),
    seat('villager', 'fox'), ...villagers(3)],
    { playerFields: { P2: { alive: false } } });
  await g.runNight({ wolfTarget: 'P6', targets: { fox: 'P3' } });
  assert.match(g.player('P4').seen, /A werewolf is/);
  g.assertNoViolations();
});

test('detectors', 'spent fox is still called but cannot sniff again', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'fox'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P5', targets: { fox: 'P4' } });
  assert.equal(g.player('P2').foxLost, true);
  await g.runNight({ wolfTarget: 'P6', targets: { fox: 'P1' } });
  assert.equal(g.player('P2').readings.length, 1, 'spent fox got a second reading');
  assert.ok(g.saysOf('P1').some(s => /Fox, open your eyes/.test(s)),
    'fox step not narrated on night 2');
  g.assertNoViolations();
});

// Bear adjacency matrix.
for (const [label, seats, growl, opts] of [
  ['wolf beside bear', [seat('werewolf'), seat('villager', 'bear'), ...villagers(4)], true, {}],
  ['lycan beside bear', [seat('werewolf'), seat('villager'), seat('villager', 'lycan'),
    seat('villager', 'bear'), ...villagers(3)], true, {}],
  ['vytlingwolf beside bear: quiet', [seat('werewolf', 'vytlingwolf'),
    seat('villager', 'bear'), ...villagers(4)], false, {}],
  ['minion beside bear: quiet', [seat('werewolf'), seat('minion'),
    seat('villager', 'bear'), ...villagers(3)], false, {}],
  ['wolf two seats away: quiet', [seat('werewolf'), seat('villager'),
    seat('villager', 'bear'), ...villagers(3)], false, {}],
  ['dead neighbor closes circle onto wolf', [seat('werewolf'), seat('villager'),
    seat('villager', 'bear'), ...villagers(3)], true,
    { playerFields: { P2: { alive: false } } }],
  ['bear not selected: no dawn mention', [seat('werewolf'), ...villagers(5)], null, {}],
  ['dead bear: quiet signal still reported', [seat('werewolf'), seat('villager', 'bear'),
    ...villagers(4)], false, { playerFields: { P2: { alive: false } } }],
]) {
  test('detectors', `bear: ${label}`, async () => {
    const g = Game.create(seats, opts);
    const victim = [...g.room.players].reverse().find(p => p.alive && p.allegiance !== 'werewolf' &&
      p.power !== 'bear' && p.power !== 'lycan' && p.allegiance !== 'minion').name;
    await g.runNight({ wolfTarget: victim });
    const dawn = g.saysOf('P1').join('\n');
    if (growl === null) assert.doesNotMatch(dawn, /Bear/);
    else if (growl) assert.match(dawn, /The Bear growls/);
    else assert.match(dawn, /No Bear growl/);
    g.assertNoViolations();
  });
}

test('detectors', 'silenced bear does not growl; drained bear does not growl', async () => {
  const g1 = Game.create([seat('werewolf'), seat('villager', 'bear'),
    seat('villager', 'silencer'), ...villagers(3)]);
  await g1.runNight({ wolfTarget: 'P5', targets: { silencer: 'P2' } });
  assert.match(g1.saysOf('P1').join('\n'), /No Bear growl/);
  const g2 = Game.create([seat('werewolf'), seat('villager', 'bear'),
    seat('villager', 'vishvampire'), ...villagers(3)]);
  await g2.runNight({ wolfTarget: 'P5', targets: { vishvampire: 'P2' } });
  assert.match(g2.saysOf('P1').join('\n'), /No Bear growl/);
  g1.assertNoViolations(); g2.assertNoViolations();
});

// Soothsayer / Night Soothsayer pair matrix vs a werewolf and vs a villager.
for (const [label, allegiance, power, reads] of SUBJECTS) {
  test('detectors', `soothsayer groups ${label} with ${reads ? 'werewolves' : 'villagers'}`, async () => {
    const seats = [seat('werewolf'), seat('villager', 'soothsayer'),
      seat(allegiance, power), seat('villager'), ...villagers(3)];
    if (allegiance === 'mason') seats.push(seat('mason'));
    const g = Game.create(seats);
    // Compare subject P3 against plain villager P4.
    await g.runNight({ wolfTarget: 'P6', targets: { soothsayer: ['P3', 'P4'] } });
    assert.match(g.player('P2').seen,
      reads ? /do not share/ : /share an allegiance/);
    g.assertNoViolations();
  });
}

test('detectors', 'night soothsayer: wait, then use once, then spent but still called', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'nightsoothsayer'),
    ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P5', waitNightSoothsayer: true });
  assert.equal(g.player('P2').shyamsterUsed, false);
  await g.runNight({ wolfTarget: 'P6', targets: { nightsoothsayer: ['P1', 'P3'] } });
  assert.match(g.player('P2').seen, /do not share/);
  assert.equal(g.player('P2').shyamsterUsed, true);
  const saysBefore = g.saysOf('P1').filter(s => /Night Soothsayer, open/.test(s)).length;
  await g.runNight({ wolfTarget: 'P7', targets: { nightsoothsayer: ['P1', 'P3'] } });
  assert.equal(g.player('P2').readings.length, 1, 'spent night soothsayer read again');
  assert.ok(g.saysOf('P1').filter(s => /Night Soothsayer, open/.test(s)).length > saysBefore,
    'spent night soothsayer not called (leaks spent status)');
  g.assertNoViolations();
});

test('detectors', 'soothsayer is first-night only; cannot include self or repeat target', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'soothsayer'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P5', targets: { soothsayer: ['P3', 'P4'] } });
  await g.runNight({ wolfTarget: 'P6' });
  assert.equal(g.saysOf('P1').filter(s => /Soothsayer, open/.test(s)).length, 1);
  g.assertNoViolations();
});
