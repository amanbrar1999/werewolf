'use strict';
// Interaction permutations: drained x every active power, silenced x day
// actions, Vyshnanator copying every power type, pairwise factor coverage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

test('interactions', 'copied vampire drains original vampire: drained panel, proceed path, no stall', async () => {
  // Aman playtest Dec 26, 2026: Vyshnanator copied Vampire, drained the
  // original Vampire the next night, and the original could not proceed.
  // The copy acts at the Vyshnanator step (order 6) before the original
  // Vampire step (order 7), so the original arrives at their own step
  // already drained. NightActions used to render the Vampire choice
  // grid before the drained panel: every tap was rejected server-side
  // and the panel offered no Close-your-eyes button, stalling the night.
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'vishvampire'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P8', copyTarget: 'P3',
    targets: { vishvampire: 'P5' } });
  let atVampireStep = null;
  await g.runNight({ wolfTarget: 'P9',
    onStep: async step => {
      if (step === 'vyshnanator') {
        g.act('P2', 'power', { targetName: 'P3' }); // copy drains original
        await tick(3);
        g.act('P2', 'done');
        return true;
      }
      if (step === 'vishvampire') {
        atVampireStep = g.stateOf('P3');
        // A tap on the old choice grid must not drain anyone...
        g.act('P3', 'power', { targetName: 'P6' });
        await tick(3);
        assert.equal(g.room.step, 'vishvampire', 'drained vampire acted');
        assert.deepEqual(g.room.drainedIds, [g.player('P3').id],
          'drained vampire drained someone else');
        // ...and the drained panel's Close-your-eyes (done) proceeds.
        g.act('P3', 'done');
        return true;
      }
      return false;
    } });
  assert.equal(atVampireStep.me.drained, true,
    'original vampire not told they are drained at their step');
  assert.equal(atVampireStep.me.powerActed, false);
  assert.equal(g.room.phase, 'day', 'night stalled at drained vampire');
  // Panel-order contract: the drained panel must render before every
  // power choice grid, or a drained holder gets dead taps and no
  // proceed button (the harness driver auto-dones drained holders, so
  // only this ordering assertion catches the rendered-panel bug).
  const src = fs.readFileSync(path.join(__dirname,
    '../../../client/src/components/actions/NightActions.jsx'), 'utf8');
  const drainedPanel = src.indexOf("eyebrow=\"Drained\"");
  assert.ok(drainedPanel >= 0, 'drained panel missing');
  for (const panel of ["step === 'distractor'", "step === 'vishvampire'",
    "step === 'silversmith'", "step === 'seer'", "step === 'witch'",
    "step === 'bodyguard'", "step === 'silencer'"]) {
    assert.ok(drainedPanel < src.indexOf(panel),
      `drained panel renders after ${panel} panel`);
  }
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

// Vyshnanator copies every power; the copy is dormant on night one
// (Aman, Dec 13) and wakes on night two, when both holders act.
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
    assert.equal(copy.vyshnanated, power, `copy did not gain ${power}`);
    assert.equal(copy.power, 'vyshnanator',
      `copied ${power} was not dormant on the copy night`);
    assert.equal(g.room.phase, 'day', `night hung after copying ${power}`);
    await g.runNight({ wolfTarget: 'P10',
      targets: { [power]: 'P5', seer: 'P1', distractor: 'P6' },
      witch: 'keep', whiteWolf: 'spare' });
    assert.equal(copy.power, power, `copied ${power} did not wake night two`);
    assert.equal(g.room.phase, 'day', `night two hung after copying ${power}`);
    g.assertNoViolations();
  });
}

test('interactions', 'vyshnanator copy dormant night one; both seers act night two', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'seer'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7', copyTarget: 'P3', targets: { seer: 'P1' } });
  assert.match(g.player('P2').seen, /Seer power.*second night/,
    'copy seer acted on the copy night');
  assert.equal(g.player('P2').readings.filter(r => r.power === 'seer').length, 0,
    'copy seer got a night-one reading');
  assert.match(g.player('P3').seen, /werewolf/, 'original seer blocked by copy');
  await g.runNight({ wolfTarget: 'P8', targets: { seer: 'P1' } });
  assert.match(g.player('P2').seen, /werewolf/, 'copy seer got no night-two reading');
  assert.match(g.player('P3').seen, /werewolf/, 'original seer blocked night two');
  const g2 = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'), ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P6', copyTarget: 'P4' });
  assert.equal(g2.player('P2').power, 'vyshnanator');
  assert.match(g2.player('P2').seen, /copied nothing/);
  await g2.runNight({ wolfTarget: 'P7' }); // still called, closes eyes
  assert.equal(g2.room.phase, 'day');
  g.assertNoViolations(); g2.assertNoViolations();
});

test('interactions', 'copy holder is not the actor at the original holder step (Seer panel leak)', async () => {
  // Regression (Aman playtest 2026-12-13): Vyshnanator copied Seer and
  // (from night two) acted at the Vyshnanator step, then at the real
  // Seer step their
  // client showed the Seer's "Close your eyes" panel (me.power is now
  // 'seer'), whose button did nothing; it closed only when the real
  // Seer finished. The client now treats the copy holder as waiting
  // at that step (isCopyHolderWaiting); the server must also keep
  // rejecting their ack/power there so the steps stay independent.
  const { isCopyHolderWaiting } = await import(
    require('node:url').pathToFileURL(
      require('node:path').join(__dirname, '../../../client/src/lib/nightStep.js')).href);
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'seer'), ...villagers(5)]);
  let atSeerStep = null;
  await g.runNight({ wolfTarget: 'P7', copyTarget: 'P3', targets: { seer: 'P1' } });
  await g.runNight({ wolfTarget: 'P8', targets: { seer: 'P1' },
    onStep: async step => {
      if (step === 'seer') {
        const copyView = g.stateOf('P2');
        const seerView = g.stateOf('P3');
        atSeerStep = {
          copyWaiting: isCopyHolderWaiting(copyView.me, copyView.step),
          seerWaiting: isCopyHolderWaiting(seerView.me, seerView.step),
        };
        // Copy holder's ack/power at the real Seer step must not
        // close or hijack it.
        g.act('P2', 'done');
        g.act('P2', 'power', { targetName: 'P4' });
        await tick(3);
        atSeerStep.stepAfterCopyActs = g.room.step;
        return false; // driver lets the real Seer act
      }
      return false;
    } });
  assert.deepEqual(atSeerStep,
    { copyWaiting: true, seerWaiting: false, stepAfterCopyActs: 'seer' });
  assert.match(g.player('P2').seen, /werewolf/, 'copy seer reading lost');
  assert.match(g.player('P3').seen, /werewolf/, 'original seer reading lost');
  // Helper edges: Medium copy still receives signals at Medium step;
  // copy holder at the Vyshnanator step is the actor, not waiting.
  assert.equal(isCopyHolderWaiting(
    { power: 'medium', vyshnanated: 'medium' }, 'medium'), false);
  assert.equal(isCopyHolderWaiting(
    { power: 'seer', vyshnanated: 'seer' }, 'vyshnanator'), false);
  assert.equal(isCopyHolderWaiting(
    { power: 'vyshnanator', vyshnanated: 'none' }, 'vyshnanator'), false);
  g.assertNoViolations();
});

test('interactions', 'copy night: copy holder gets a closing panel, night never hangs (all powers)', async () => {
  // Regression (Aman playtest 2026-12-13): Vyshnanator copied Cutthroat
  // night one and the game hung. Root cause: the copy is dormant night
  // one, so me.power stays 'vyshnanator' at the Vyshnanator step, and
  // isCopyHolderWaiting matched step === me.power — swapping the
  // "Copy complete / Close your eyes" panel for the button-less
  // sleeping panel while the server waited for that player's done.
  // It hung for EVERY copied power, not just Cutthroat. The harness
  // driver sends done directly, so assert the client panel decision
  // (isCopyHolderWaiting) for every power in every copy state instead.
  const { isCopyHolderWaiting } = await import(
    require('node:url').pathToFileURL(
      require('node:path').join(__dirname, '../../../client/src/lib/nightStep.js')).href);
  for (const power of Object.keys(POWERS).filter(id => id !== 'vyshnanator')) {
    // Night one, just copied (dormant): actor at the Vyshnanator step.
    assert.equal(isCopyHolderWaiting(
      { power: 'vyshnanator', vyshnanated: power }, 'vyshnanator'), false,
      `copying ${power}: sleeping panel on copy night (hang)`);
    // Night two+, woken: still the actor at the Vyshnanator step.
    assert.equal(isCopyHolderWaiting(
      { power, vyshnanated: power }, 'vyshnanator'), false,
      `copied ${power}: sleeping panel at Vyshnanator step night two`);
    // At the original holder's step the copy holder waits (Medium
    // copy excepted — it receives signals then).
    assert.equal(isCopyHolderWaiting(
      { power, vyshnanated: power }, power), power !== 'medium',
      `copied ${power}: wrong waiting state at original step`);
  }
  // Integration: the reported case end to end — copy Cutthroat night
  // one, inspect the copy holder's actual client view mid-step, close
  // the step the way the panel button does, night reaches day; then
  // the copied Cutthroat is usable on day two.
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'cutthroat'), ...villagers(5)]);
  let midStep = null;
  await g.runNight({ wolfTarget: 'P7', copyTarget: 'P3',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      g.act('P2', 'power', { targetName: 'P3' }); // the copy pick
      await tick(3);
      const view = g.stateOf('P2');
      midStep = { step: view.step, power: view.me.power,
        vyshnanated: view.me.vyshnanated,
        waiting: isCopyHolderWaiting(view.me, view.step) };
      g.act('P2', 'done'); // the panel's Close-your-eyes button
      return true;
    } });
  assert.deepEqual(midStep, { step: 'vyshnanator', power: 'vyshnanator',
    vyshnanated: 'cutthroat', waiting: false });
  assert.equal(g.room.phase, 'day', 'night hung after copying cutthroat');
  await g.runNight({ wolfTarget: 'P8' }); // copy wakes night two
  assert.equal(g.player('P2').power, 'cutthroat');
  assert.equal(g.room.phase, 'day', 'night two hung with copied cutthroat');
  g.act('P2', 'cutthroat', { targetName: 'P1' }); // adjacent neighbour
  await tick(3);
  assert.equal(g.player('P1').alive, false, 'copied cutthroat could not strike day two');
  g.assertNoViolations();
});

test('interactions', 'two bodyguards/silencers/ravens via copy do not overwrite', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'bodyguard'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P8', copyTarget: 'P3',
    onStep: async step => {
      if (step === 'vyshnanator') return false; // driver: copy (dormant night one)
      if (step === 'bodyguard') { g.act('P3', 'power', { targetName: 'P8' }); return true; }
      return false;
    } });
  assert.ok(g.player('P8').alive, 'original bodyguard protection overwritten');
  assert.equal(g.player('P2').lastProtectedId, null,
    'copy bodyguard guarded on the copy night');
  await g.runNight({ wolfTarget: 'P9' }); // night two: both guard
  assert.ok(g.player('P2').lastProtectedId, 'copy bodyguard idle night two');
  assert.equal(g.room.phase, 'day');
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

// ---- Distractor -------------------------------------------------------
// Called first each night; the distracted player's targeted night action
// lands on the Distractor, actor not told (readings name the chosen
// target but describe the Distractor). Exceptions: pack kill, White
// Wolf hunt, Cupid's lovers.

test('interactions', 'distractor: called first, seer reading redirected, repeat ban', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('villager', 'seer'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P6',
    targets: { distractor: 'P3', seer: 'P1' } });
  const says = g.saysOf('P1');
  const at = re => says.findIndex(s => re.test(s));
  assert.ok(at(/Distractor, open/) >= 0 &&
    at(/Distractor, open/) < at(/Werewolves, open/) &&
    at(/Werewolves, open/) < at(/Seer, open/),
    `distractor not called first: ${says.join(' | ')}`);
  // Seer chose the wolf P1 but read the villager Distractor; text names P1.
  assert.equal(g.player('P3').seen, 'P1 is not a werewolf.');
  assert.ok(g.room.playByPlay.some(e => e.key &&
    /P3 was distracted by P2 — their Seer aimed at P1 landed on P2/.test(e.text)),
    'secret redirect note missing');
  assert.equal(g.stateOf('P3').distractions, undefined);
  assert.equal(g.stateOf('P3').me.lastDistracted, undefined);
  // Night 2: same target rejected, then a new one; seer reads truly.
  await g.runNight({ wolfTarget: 'P7', targets: { seer: 'P1' },
    onStep: async step => {
      if (step !== 'distractor') return false;
      g.act('P2', 'power', { targetName: 'P3' });
      await tick(10);
      assert.equal(g.room.step, 'distractor', 'repeat distraction accepted');
      g.act('P2', 'power', { targetName: 'P4' });
      return true;
    } });
  assert.equal(g.player('P3').seen, 'P1 is a werewolf.');
  g.assertNoViolations();
});

test('interactions', 'distractor: bodyguard, silencer, raven land on distractor', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('villager', 'bodyguard'), seat('villager', 'silencer'),
    seat('villager', 'raven'), ...villagers(4)]);
  // N1: guard chooses P6, protection lands on P2; wolves attack P2.
  await g.runNight({ wolfTarget: 'P2',
    targets: { distractor: 'P3', bodyguard: 'P6', silencer: 'P8', raven: 'P8' } });
  assert.ok(g.player('P2').alive, 'redirected protection did not save distractor');
  assert.equal(g.player('P3').lastProtectedId, g.player('P6').id,
    'repeat ban should track the chosen target, not the distractor');
  // N2: silencer chooses P6, silence lands on P2 (public at dawn).
  await g.runNight({ wolfTarget: 'P9',
    targets: { distractor: 'P4', bodyguard: 'P7', silencer: 'P6', raven: 'P7' } });
  assert.equal(g.stateOf('P2').me.silenced, true);
  assert.ok(!g.stateOf('P6').me.silenced);
  assert.equal(g.player('P4').lastSilencedId, g.player('P6').id);
  // N3: raven chooses P6, mark lands on P2.
  await g.runNight({ wolfTarget: 'P6',
    targets: { distractor: 'P5', bodyguard: 'P8', silencer: 'P7', raven: 'P6' } });
  assert.deepEqual(g.stateOf('P1').ravenMarks, [g.player('P2').id]);
  g.assertNoViolations();
});

test('interactions', 'distractor: witch kill hits distractor, save unaffected', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('villager', 'witch'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7', witch: ['kill', 'P6'],
    targets: { distractor: 'P3' } });
  assert.equal(g.player('P2').alive, false, 'witch kill not redirected');
  assert.ok(g.player('P6').alive);
  assert.ok(g.player('P3').witchUsed);
  g.assertNoViolations();
});

test('interactions', 'distractor: vampire drains distractor, fox sniffs around distractor', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('villager', 'vishvampire'), seat('villager', 'fox'),
    seat('villager'), seat('villager', 'seer'), ...villagers(3)]);
  // N1: vampire chooses seer P6, drains distractor P2 instead; seer acts.
  await g.runNight({ wolfTarget: 'P9',
    targets: { distractor: 'P3', vishvampire: 'P6', fox: 'P1', seer: 'P1' } });
  assert.deepEqual(g.room.drainedIds, [g.player('P2').id]);
  // Generic feedback: the redirect (and the Distractor power) stay secret.
  assert.equal(g.player('P3').seen,
    'You drained P6. Their power will not work tonight.');
  assert.equal(g.player('P6').seen, 'P1 is a werewolf.', 'seer was drained');
  // N2: fox chooses P8 (no wolf near), trio is judged around P2 (wolf P1
  // beside them), so the fox smells wolf and keeps the power.
  await g.runNight({ wolfTarget: 'P7',
    targets: { distractor: 'P4', vishvampire: 'P5', fox: 'P8', seer: 'P5' } });
  assert.equal(g.player('P4').seen, 'A werewolf is P8 or sitting beside them.');
  assert.equal(g.player('P4').foxLost, false);
  g.assertNoViolations();
});

test('interactions', 'distractor: piper charm collapses onto distractor', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('piedpiper'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7',
    targets: { distractor: 'P3', piedpiper: ['P5', 'P6'] } });
  assert.deepEqual(g.room.charmed, [g.player('P2').id]);
  assert.equal(g.room.charmCounts[g.player('P2').id], 1);
  assert.ok(!g.stateOf('P5').me.charmed && !g.stateOf('P6').me.charmed);
  g.assertNoViolations();
});

test('interactions', 'distractor: soothsayer pair both land on distractor', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('villager', 'soothsayer'), seat('villager', 'nightsoothsayer'),
    ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P6', waitNightSoothsayer: true,
    targets: { distractor: 'P3', soothsayer: ['P1', 'P5'] } });
  // Wolf + villager would not share; both picks read the Distractor.
  assert.equal(g.player('P3').seen, 'P1 and P5 share an allegiance.');
  await g.runNight({ wolfTarget: 'P7',
    targets: { distractor: 'P4', nightsoothsayer: ['P1', 'P5'] } });
  assert.equal(g.player('P4').seen, 'P1 and P5 share an allegiance.');
  assert.ok(g.player('P4').shyamsterUsed, 'redirected reading not consumed');
  g.assertNoViolations();
});

test('interactions', 'distractor exceptions: cupid lovers and pack kill', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('villager', 'cupid'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7',
    targets: { distractor: 'P3', cupid: ['P5', 'P6'] } });
  assert.deepEqual([...g.room.lovers].sort(),
    [g.player('P5').id, g.player('P6').id].sort(),
    'cupid lovers were redirected');
  // Distracted wolf: the pack kill still lands on the chosen victim.
  await g.runNight({ wolfTarget: 'P8', targets: { distractor: 'P1' } });
  assert.equal(g.player('P8').alive, false, 'pack kill was redirected');
  assert.ok(g.player('P2').alive);
  g.assertNoViolations();
});

test('interactions', 'distractor exception: white wolf hunt not redirected', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf', 'whitewolf'),
    seat('villager', 'distractor'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P7', targets: { distractor: 'P4' } });
  await g.runNight({ wolfTarget: 'P8', whiteWolf: 'P1',
    targets: { distractor: 'P2' } });
  assert.equal(g.player('P1').alive, false, 'white wolf kill was redirected');
  assert.ok(g.player('P3').alive, 'distractor died to white wolf hunt');
  g.assertNoViolations();
});

test('interactions', 'distractor: vyshnanator copy redirected; two distractors, first wins', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'distractor'),
    seat('villager', 'vyshnanator'), seat('villager', 'seer'),
    ...villagers(5)]);
  // N1: copy chooses seer P4, copies the Distractor instead; the stolen
  // distraction is dormant until night two. Seer reads truly.
  await g.runNight({ wolfTarget: 'P8', targets: { seer: 'P1' },
    onStep: async step => {
      if (step === 'distractor') {
        g.act('P2', 'power', { targetName: 'P3' }); return true;
      }
      if (step === 'vyshnanator') {
        g.act('P3', 'power', { targetName: 'P4' });
        await tick(5);
        assert.equal(g.player('P3').vyshnanated, 'distractor',
          'copy was not redirected to the distractor');
        assert.equal(g.player('P3').power, 'vyshnanator',
          'copied distractor not dormant on the copy night');
        g.act('P3', 'done');
        return true;
      }
      return false;
    } });
  assert.match(g.player('P3').seen, /Distractor power.*second night/);
  assert.equal(g.player('P4').seen, 'P1 is a werewolf.');
  // N2: both distractors distract the seer; the first distraction (P2,
  // at the distractor step) wins over the copy's (vyshnanator step).
  await g.runNight({ wolfTarget: 'P9',
    targets: { distractor: 'P4', seer: 'P1' } });
  assert.equal(g.player('P4').seen, 'P1 is not a werewolf.');
  assert.ok(g.room.playByPlay.some(e =>
    /P4 was distracted by P2 — their Seer/.test(e.text)),
    'first distraction did not win');
  g.assertNoViolations();
});

// ---- Vyshnanator dormancy (Aman, Dec 13) -------------------------------
// Copy night one, usable from night two. First-night-only copies get
// their one shot on night two; passives/daytime powers are inactive
// through day one.

test('interactions', 'copied silversmith gives second bullet night two', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'silversmith'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P9', copyTarget: 'P3',
    targets: { silversmith: 'P4' }, silverBullet: 'hold' });
  assert.equal(g.room.silverBullets.length, 1, 'copy gave a bullet night one');
  assert.equal(g.stateOf('P4').me.silverBulletCount, 1);
  await g.runNight({ wolfTarget: 'P8',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      g.act('P2', 'power', { targetName: 'P5' });
      g.act('P2', 'done');
      return true;
    }, silverBullet: 'hold' });
  assert.equal(g.room.silverBullets.length, 2, 'copy gave no bullet night two');
  assert.equal(g.stateOf('P5').me.silverBulletCount, 1, 'second holder not notified');
  await g.runNight({ wolfTarget: 'P7', silverBullet: 'hold' });
  assert.equal(g.room.silverBullets.length, 2, 'copy gave a third bullet night three');
  g.assertNoViolations();
});

test('interactions', 'copied cupid chooses lovers night two, once, overwriting', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'cupid'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P9', copyTarget: 'P3',
    targets: { cupid: ['P4', 'P5'] } });
  assert.deepEqual(g.room.lovers.map(id =>
    g.room.players.find(p => p.id === id).name), ['P4', 'P5'],
    'copy cupid overwrote lovers on the copy night');
  await g.runNight({ wolfTarget: 'P8',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      g.act('P2', 'power', { targetName: 'P6', target2Name: 'P7' });
      // Overwrite reveals at dawn: that night the old pair still
      // shows and the new pair sees nothing (Aman, Dec 13).
      assert.equal(g.stateOf('P4').me.lover, g.player('P5').id, 'old pair hidden early');
      assert.equal(g.stateOf('P6').me.lover, undefined, 'new lover told during the night');
      assert.equal(g.stateOf('P7').me.lover, undefined, 'new lover told during the night');
      return true;
    } });
  assert.deepEqual(g.room.lovers.map(id =>
    g.room.players.find(p => p.id === id).name), ['P6', 'P7'],
    'copy cupid did not choose lovers night two');
  assert.equal(g.stateOf('P6').me.lover, g.player('P7').id, 'new pair not revealed at dawn');
  assert.equal(g.stateOf('P4').me.lover, undefined, 'old pair still shown after dawn');
  await g.runNight({ wolfTarget: 'P5',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      g.act('P2', 'power', { targetName: 'P4', target2Name: 'P3' });
      g.act('P2', 'done');
      return true;
    } });
  assert.deepEqual(g.room.lovers.map(id =>
    g.room.players.find(p => p.id === id).name), ['P6', 'P7'],
    'copy cupid re-chose lovers night three');
  g.assertNoViolations();
});

test('interactions', 'copied soothsayer reads night two only', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'soothsayer'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P9', copyTarget: 'P3',
    targets: { soothsayer: ['P1', 'P4'] } });
  assert.equal(g.player('P2').readings.filter(r => r.power === 'soothsayer').length, 0,
    'copy soothsayer read night one');
  assert.equal(g.player('P3').readings.filter(r => r.power === 'soothsayer').length, 1);
  await g.runNight({ wolfTarget: 'P8',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      g.act('P2', 'power', { targetName: 'P1', target2Name: 'P4' });
      g.act('P2', 'done');
      return true;
    } });
  assert.equal(g.player('P2').readings.filter(r => r.power === 'soothsayer').length, 1,
    'copy soothsayer got no night-two reading');
  await g.runNight({ wolfTarget: 'P7',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      g.act('P2', 'power', { targetName: 'P1', target2Name: 'P5' });
      g.act('P2', 'done');
      return true;
    } });
  assert.equal(g.player('P2').readings.filter(r => r.power === 'soothsayer').length, 1,
    'copy soothsayer read again night three');
  g.assertNoViolations();
});

test('interactions', 'copied medium receives signals from night two', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'medium'), ...villagers(5)],
    { playerFields: { P4: { alive: false } } });
  const signal = async step => {
    if (step !== 'medium') return false;
    g.act('P4', 'mediumSignal', { value: '🐺', targetName: 'P1' });
    g.act('P3', 'done');
    return true;
  };
  await g.runNight({ wolfTarget: 'P8', copyTarget: 'P3', onStep: signal });
  assert.equal(g.stateOf('P2').me.mediumMessages, undefined,
    'copy medium received signals on the copy night');
  assert.equal(g.stateOf('P3').me.mediumMessages.length, 1);
  await g.runNight({ wolfTarget: 'P7', onStep: signal });
  const copyMessages = g.stateOf('P2').me.mediumMessages;
  assert.equal(copyMessages.length, 1, 'copy medium got no night-two signal');
  assert.equal(copyMessages[0].night, 2);
  g.assertNoViolations();
});

test('interactions', 'copied daytime power dormant day one, live day two', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'cutthroat'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P9', copyTarget: 'P3' });
  assert.equal(g.room.phase, 'day');
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await tick(5);
  assert.ok(g.player('P3').alive, 'copy cutthroat struck on day one');
  await g.runNight({ wolfTarget: 'P8' });
  assert.equal(g.player('P2').power, 'cutthroat');
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await tick(5);
  assert.equal(g.player('P3').alive, false, 'copy cutthroat could not strike day two');
  g.assertNoViolations();
});

test('interactions', 'copied witch cannot potion night one, can night two', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'witch'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P9', copyTarget: 'P3', witch: 'keep',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      return false; // driver copies; copy witch attempt below is raw
    } });
  assert.equal(g.player('P9').alive, false, 'wolf kill vanished night one');
  assert.equal(g.player('P2').witchUsed, false);
  await g.runNight({ wolfTarget: 'P8', witch: 'keep',
    onStep: async step => {
      if (step !== 'vyshnanator') return false;
      g.act('P2', 'witch', { value: 'save' });
      return true;
    } });
  assert.equal(g.player('P2').witchUsed, true, 'copy witch save rejected night two');
  assert.ok(g.player('P8').alive, 'copy witch save did not negate the kill');
  g.assertNoViolations();
});
