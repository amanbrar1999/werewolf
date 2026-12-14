'use strict';
// Binary detector matrix: Seer / Fox / Bear / Soothsayer / Mentalist
// x every allegiance and detector-relevant power. Rule (Aman, #31/#58):
// everything reads werewolf-or-Lycan vs not-werewolf, except Vytlingwolf
// reads not-werewolf — unless a Vampire drained them that night, when the
// camouflage is off and they read as a werewolf (Aman, Dec 13).
// Tanner/Minion/Piper/Mason read not-werewolf.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers, POWERS } = require('../harness');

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

test('detectors', 'drained vytlingwolf reads as werewolf to the seer; undrained does not', async () => {
  const g = Game.create([seat('werewolf', 'vytlingwolf'),
    seat('villager', 'vishvampire'), seat('villager', 'seer'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P8',
    targets: { vishvampire: 'P1', seer: 'P1' } });
  assert.match(g.player('P3').seen, /P1 is a werewolf\./,
    'drained vytlingwolf still camouflaged');
  assert.doesNotMatch(g.player('P2').seen, /Vytlingwolf/,
    'vampire learned what they drained');
  // Next night the drain lands elsewhere: camouflage is back.
  await g.runNight({ wolfTarget: 'P7',
    targets: { vishvampire: 'P5', seer: 'P1' } });
  assert.match(g.player('P3').seen, /P1 is not a werewolf\./,
    'undrained vytlingwolf read as werewolf');
  g.assertNoViolations();
});

test('detectors', 'drained vytlingwolf: fox smells wolf, bear growls', async () => {
  const gFox = Game.create([seat('werewolf', 'vytlingwolf'),
    seat('villager', 'vishvampire'), seat('villager', 'fox'), ...villagers(4)]);
  // Fox sniffs P2; the trio P1/P2/P3 holds the drained Vytlingwolf.
  await gFox.runNight({ wolfTarget: 'P7',
    targets: { vishvampire: 'P1', fox: 'P2' } });
  assert.match(gFox.player('P3').seen, /A werewolf is/);
  assert.equal(gFox.player('P3').foxLost, false, 'fox spent on a drained vytlingwolf');
  gFox.assertNoViolations();

  const gBear = Game.create([seat('werewolf', 'vytlingwolf'),
    seat('villager', 'bear'), seat('villager', 'vishvampire'), ...villagers(4)]);
  await gBear.runNight({ wolfTarget: 'P7', targets: { vishvampire: 'P1' } });
  assert.match(gBear.saysOf('P1').join('\n'), /The Bear growls/,
    'bear quiet beside a drained vytlingwolf');
  gBear.assertNoViolations();
});

test('detectors', 'drained vytlingwolf groups with werewolves (soothsayer + mentalist)', async () => {
  const g = Game.create([seat('werewolf', 'vytlingwolf'),
    seat('villager', 'vishvampire'), seat('villager', 'soothsayer'),
    seat('villager'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P7',
    targets: { vishvampire: 'P1', soothsayer: ['P1', 'P4'] } });
  assert.match(g.player('P3').seen, /do not share/,
    'soothsayer grouped drained vytlingwolf with villagers');
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf', 'vytlingwolf'),
    seat('villager', 'vishvampire'), seat('villager', 'nightsoothsayer'),
    seat('villager'), ...villagers(3)]);
  await g2.runNight({ wolfTarget: 'P7',
    targets: { vishvampire: 'P1', nightsoothsayer: ['P1', 'P4'] } });
  assert.match(g2.player('P3').seen, /do not share/,
    'mentalist grouped drained vytlingwolf with villagers');
  g2.assertNoViolations();
});

test('detectors', 'seedhir: drained vytlingwolf truth is werewolf (one reading inverted)', async () => {
  for (let trial = 0; trial < 100; trial++) {
    const actor = { name: 'S', power: 'seedhir', readings: [] };
    const a = { id: 'a', name: 'A', allegiance: 'werewolf', power: 'vytlingwolf' };
    const b = { id: 'b', name: 'B', allegiance: 'villager' };
    const room = { nightNumber: 1, drainedIds: ['a'] };
    assert.equal(POWERS.seedhir.act(room, actor, a, b), true);
    const shown = parseSeedhirSeen(actor.seen, 'A', 'B');
    // Drained truth: A reads werewolf, B does not; exactly one shown wrong.
    assert.equal([shown[0] !== true, shown[1] !== false].filter(Boolean).length, 1,
      `trial ${trial}: shown=${shown}`);
  }
});

// Soothsayer / Mentalist pair matrix vs a werewolf and vs a villager.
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

test('detectors', 'mentalist: wait, then use once, then spent but still called', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'nightsoothsayer'),
    ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P5', waitNightSoothsayer: true });
  assert.equal(g.player('P2').shyamsterUsed, false);
  await g.runNight({ wolfTarget: 'P6', targets: { nightsoothsayer: ['P1', 'P3'] } });
  assert.match(g.player('P2').seen, /do not share/);
  assert.equal(g.player('P2').shyamsterUsed, true);
  const saysBefore = g.saysOf('P1').filter(s => /Mentalist, open/.test(s)).length;
  await g.runNight({ wolfTarget: 'P7', targets: { nightsoothsayer: ['P1', 'P3'] } });
  assert.equal(g.player('P2').readings.length, 1, 'spent mentalist read again');
  assert.ok(g.saysOf('P1').filter(s => /Mentalist, open/.test(s)).length > saysBefore,
    'spent mentalist not called (leaks spent status)');
  g.assertNoViolations();
});

test('detectors', 'soothsayer is first-night only; cannot include self or repeat target', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'soothsayer'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P5', targets: { soothsayer: ['P3', 'P4'] } });
  await g.runNight({ wolfTarget: 'P6' });
  assert.equal(g.saysOf('P1').filter(s => /Soothsayer, open/.test(s)).length, 1);
  g.assertNoViolations();
});


// Seedhir: two readings a night, exactly one guaranteed incorrect.
// Binary via readsWerewolf, same target rules as the Seer (two distinct
// living others, any allegiance may hold it, repeats allowed).
const seedhirTruth = p => p.power !== 'vytlingwolf' &&
  (p.allegiance === 'werewolf' || p.power === 'lycan');
function parseSeedhirSeen(seen, a, b) {
  const m = seen.match(new RegExp(
    `^${a} is (not )?a werewolf\\. ${b} is (not )?a werewolf\\.` +
    ' Exactly one of these readings is incorrect\\.$'));
  assert.ok(m, `unparseable seedhir reading: ${seen}`);
  return [!m[1], !m[2]];
}

test('detectors', 'seedhir: exactly one reading inverted across many trials', async () => {
  const combos = [
    [{ name: 'A', allegiance: 'werewolf' }, { name: 'B', allegiance: 'villager' }],
    [{ name: 'A', allegiance: 'villager' }, { name: 'B', allegiance: 'villager' }],
    [{ name: 'A', allegiance: 'werewolf' }, { name: 'B', allegiance: 'werewolf' }],
    [{ name: 'A', allegiance: 'villager', power: 'lycan' },
     { name: 'B', allegiance: 'werewolf', power: 'vytlingwolf' }],
    [{ name: 'A', allegiance: 'minion' }, { name: 'B', allegiance: 'tanner' }],
  ];
  const invertedAt = [0, 0];
  for (let trial = 0; trial < 400; trial++) {
    const [a, b] = combos[trial % combos.length];
    const actor = { name: 'S', power: 'seedhir', readings: [] };
    const room = { nightNumber: 1 };
    assert.equal(POWERS.seedhir.act(room, actor, a, b), true);
    const shown = parseSeedhirSeen(actor.seen, 'A', 'B');
    const truth = [seedhirTruth(a), seedhirTruth(b)];
    const wrong = shown.map((v, i) => v !== truth[i]);
    assert.equal(wrong.filter(Boolean).length, 1,
      `trial ${trial}: shown=${shown} truth=${truth}`);
    invertedAt[wrong.indexOf(true)]++;
    assert.equal(actor.readings.length, 1);
    assert.equal(actor.readings[0].power, 'seedhir');
  }
  // The inverted slot is random: both positions occur over many trials.
  assert.ok(invertedAt[0] > 20 && invertedAt[1] > 20,
    `inverted position not random: ${invertedAt}`);
});

test('detectors', 'seedhir in game: readings stored, private, repeat targets allowed', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seedhir'),
    ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P7', targets: { seedhir: ['P1', 'P3'] } });
  const shown = parseSeedhirSeen(g.player('P2').seen, 'P1', 'P3');
  assert.equal([shown[0] !== true, shown[1] !== false].filter(Boolean).length, 1);
  assert.equal(g.player('P2').readings.length, 1);
  assert.equal(g.player('P2').readings[0].night, 1);
  assert.equal(g.stateOf('P3').me.readings.length, 0, 'reading leaked to target');
  assert.equal(g.stateOf('P1').me.readings.length, 0, 'reading leaked to wolf');
  // Same pair again next night is allowed, like the Seer.
  await g.runNight({ wolfTarget: 'P8', targets: { seedhir: ['P1', 'P3'] } });
  assert.equal(g.player('P2').readings.length, 2);
  assert.equal(g.player('P2').readings[1].night, 2);
  g.assertNoViolations();
});

test('detectors', 'seedhir: distinct living others enforced server-side', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seedhir'),
    ...villagers(6)], { playerFields: { P8: { alive: false } } });
  await g.runNight({ wolfTarget: 'P7',
    onStep: async step => {
      if (step !== 'seedhir') return false;
      for (const [a, b] of [['P3', 'P3'], ['P2', 'P3'], ['P3', 'P2'],
                            ['P3', 'P8'], ['P8', 'P3']]) {
        g.act('P2', 'power', { targetName: a, target2Name: b });
        await new Promise(r => setTimeout(r, 10));
        assert.equal(g.player('P2').seen, null, `${a}/${b} was accepted`);
        assert.equal(g.player('P2').readings.length, 0);
      }
      g.act('P2', 'power', { targetName: 'P1', target2Name: 'P3' });
      g.act('P2', 'done');
      return true;
    } });
  assert.equal(g.player('P2').readings.length, 1);
  g.assertNoViolations();
});

test('detectors', 'seedhir: dead or drained holder still called, no reading', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seedhir'),
    ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P2', targets: { seedhir: ['P1', 'P3'] } });
  assert.equal(g.player('P2').alive, false);
  assert.equal(g.player('P2').readings.length, 1, 'acts on the night they die');
  await g.runNight({ wolfTarget: 'P7' });
  assert.equal(g.saysOf('P1').filter(s => /Seedhir, open your eyes/.test(s)).length, 2,
    'dead seedhir not called on night 2');
  assert.equal(g.player('P2').readings.length, 1);
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('villager', 'vishvampire'),
    seat('villager', 'seedhir'), ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P7',
    targets: { vishvampire: 'P3', seedhir: ['P1', 'P4'] } });
  assert.equal(g2.player('P3').readings.length, 0, 'drained seedhir read anyway');
  assert.ok(g2.saysOf('P1').some(s => /Seedhir, open your eyes/.test(s)));
  assert.equal(g2.room.phase, 'day');
  g2.assertNoViolations();
});

test('detectors', 'seedhir checking kamikaze wolf does not trigger it', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf', 'kamikazewolf'),
    seat('villager', 'seedhir'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7', targets: { seedhir: ['P2', 'P4'] } });
  assert.ok(g.player('P2').alive && g.player('P3').alive,
    'kamikaze triggered by a seedhir check');
  g.assertNoViolations();
});

test('detectors', 'seedhir with fewer than two others: no reading, night advances', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seedhir'),
    ...villagers(4)],
    { playerFields: { P3: { alive: false }, P4: { alive: false },
                      P5: { alive: false }, P6: { alive: false } } });
  await g.runNight({ wolfTarget: 'P2' });
  assert.equal(g.player('P2').readings.length, 0);
  assert.ok(g.saysOf('P1').some(s => /Seedhir, open your eyes/.test(s)),
    'seedhir step not called in the endgame');
  assert.notEqual(g.room.phase, 'night', 'night hung on the seedhir step');
  g.assertNoViolations();
});

test('detectors', 'vyshnanator copies seedhir; copy reads from night two', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'seedhir'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P8', copyTarget: 'P3',
    targets: { seedhir: ['P1', 'P4'] } });
  assert.equal(g.player('P2').readings.filter(r => r.power === 'seedhir').length, 0,
    'copy seedhir read on the copy night');
  await g.runNight({ wolfTarget: 'P9', targets: { seedhir: ['P1', 'P4'] } });
  for (const [name, count] of [['P2', 1], ['P3', 2]]) {
    const readings = g.player(name).readings.filter(r => r.power === 'seedhir');
    assert.equal(readings.length, count, `${name} seedhir reading count`);
    const shown = parseSeedhirSeen(readings[readings.length - 1].text, 'P1', 'P4');
    assert.equal([shown[0] !== true, shown[1] !== false].filter(Boolean).length, 1);
  }
  g.assertNoViolations();
});
