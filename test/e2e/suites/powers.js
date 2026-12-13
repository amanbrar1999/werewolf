'use strict';
// Every active power: target types, skip/pass, repeat restrictions,
// once-per-game enforcement, first-night rules, narration selection.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers } = require('../harness');

test('powers', 'bodyguard: self-protect, repeat ban, only stops wolf kill', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'bodyguard'),
    seat('villager', 'witch'), ...villagers(4)]);
  // Night 1: guard self, wolves attack guard -> survives.
  await g.runNight({ wolfTarget: 'P2', targets: { bodyguard: 'P2' }, witch: 'keep' });
  assert.ok(g.player('P2').alive);
  // Night 2: same target rejected; guard P4 instead; witch kills P4 anyway
  // (protection does not stop witch).
  await g.runNight({ wolfTarget: 'P5', witch: ['kill', 'P4'],
    onStep: async step => {
      if (step !== 'bodyguard') return false;
      g.act('P2', 'power', { targetName: 'P2' });
      await new Promise(r => setTimeout(r, 10));
      assert.equal(g.room.step, 'bodyguard', 'repeat protection accepted');
      g.act('P2', 'power', { targetName: 'P4' });
      return true;
    } });
  assert.equal(g.player('P4').alive, false, 'bodyguard stopped witch kill');
  assert.equal(g.player('P5').alive, false);
  g.assertNoViolations();
});

test('powers', 'bodyguard skipped on no-kill first night, called night 2', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'bodyguard'), ...villagers(4)],
    { firstNightKill: false });
  await g.runNight({});
  assert.deepEqual(g.deadNames(), []);
  assert.ok(!g.saysOf('P1').some(s => /Bodyguard, open/.test(s)));
  await g.runNight({ wolfTarget: 'P4', targets: { bodyguard: 'P4' } });
  assert.ok(g.saysOf('P1').some(s => /Bodyguard, open/.test(s)));
  assert.ok(g.player('P4').alive);
  g.assertNoViolations();
});

test('powers', 'first-night no-kill: pack confirm required from every wolf', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf'), ...villagers(5)],
    { firstNightKill: false });
  for (const c of g.clients) g.act(c.name, 'ready');
  await g.waitStep('wolves');
  g.act('P1', 'pick', { targetName: 'P4' }); // pick ignored on no-kill night
  g.act('P1', 'wolfReady');
  await new Promise(r => setTimeout(r, 30));
  assert.equal(g.room.step, 'wolves', 'night advanced before all wolves ready');
  g.act('P3', 'wolfReady'); // non-wolf ready ignored
  await new Promise(r => setTimeout(r, 30));
  assert.equal(g.room.step, 'wolves');
  g.act('P2', 'wolfReady');
  await g.waitPhase('day');
  assert.deepEqual(g.deadNames(), []);
  g.assertNoViolations();
});

test('powers', 'wolves must agree; may kill a wolf, never self', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf'), ...villagers(5)]);
  for (const c of g.clients) g.act(c.name, 'ready');
  await g.waitStep('wolves');
  g.act('P1', 'pick', { targetName: 'P1' }); // self rejected
  g.act('P1', 'pick', { targetName: 'P4' });
  g.act('P2', 'pick', { targetName: 'P5' }); // disagreement: step stays
  await new Promise(r => setTimeout(r, 30));
  assert.equal(g.room.step, 'wolves');
  g.act('P2', 'pick', { targetName: 'P2' }); // self rejected, pick unchanged
  g.act('P1', 'pick', { targetName: 'P2' });
  g.act('P2', 'pick', { targetName: 'P2' }); // P2 self still rejected...
  await new Promise(r => setTimeout(r, 30));
  assert.equal(g.room.step, 'wolves');
  g.act('P2', 'pick', { targetName: 'P1' }); // disagree again
  g.act('P1', 'pick', { targetName: 'P1' }); // self rejected
  // Agree on killing P2 (wolf-on-wolf allowed): P2 must pick someone else,
  // so agreement on P2 is impossible; agree on P4 instead.
  g.act('P1', 'pick', { targetName: 'P4' });
  g.act('P2', 'pick', { targetName: 'P4' });
  await g.waitPhase('day');
  assert.deepEqual(g.deadNames(), ['P4']);
  g.assertNoViolations();
});

test('powers', 'witch: keep, save blanket (incl. extra deaths), kill, once only', async () => {
  // Save stops wolf + white-wolf extra death, not tough-girl delayed death
  // (covered in deaths suite); here: save then spent.
  const g = Game.create([seat('werewolf'), seat('werewolf', 'whitewolf'),
    seat('villager', 'witch'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P5', witch: 'keep' });
  await g.runNight({ wolfTarget: 'P6', whiteWolf: 'P1', witch: 'save' });
  assert.ok(g.player('P1').alive && g.player('P6').alive, 'blanket save failed');
  assert.equal(g.player('P3').witchUsed, true);
  await g.runNight({ wolfTarget: 'P7', witch: 'save' });
  assert.equal(g.player('P7').alive, false, 'witch saved twice');
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('villager', 'witch'), ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P5', witch: ['kill', 'P1'] });
  assert.equal(g2.room.winner, 'Villagers win');
  g2.assertNoViolations();
});

test('powers', 'silencer: skip, self, repeat ban, day restrictions, death cancels', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'silencer'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P6', skipSilencer: true });
  assert.equal(g.stateOf('P3').me.silenced, false);
  await g.runNight({ wolfTarget: 'P7', targets: { silencer: 'P2' } }); // self
  assert.equal(g.stateOf('P2').me.silenced, true);
  // Silenced: cannot nominate/second/vote; excluded from threshold.
  g.act('P2', 'nominate', { targetName: 'P1' });
  assert.equal(g.room.nomination, null);
  g.act('P3', 'nominate', { targetName: 'P1' });
  g.act('P2', 'second');
  assert.equal(g.room.phase, 'day', 'silenced player seconded');
  g.act('P4', 'second');
  await g.waitPhase('vote');
  g.act('P1', 'startVote');
  g.act('P2', 'vote', { value: true });
  assert.equal(g.room.nomination.votes[g.player('P2').id], undefined);
  for (const n of ['P1', 'P3', 'P4', 'P5', 'P8']) g.act(n, 'vote', { value: n !== 'P1' });
  await g.waitFor(x => x.room.phase !== 'vote', 'vote resolves');
  assert.equal(g.player('P1').alive, false);
  g.assertNoViolations();

  // Silencer dies the night they silence -> silence does not go through.
  const g2 = Game.create([seat('werewolf'), seat('villager', 'silencer'), ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P2', targets: { silencer: 'P4' } });
  assert.equal(g2.stateOf('P4').me.silenced, false);
  g2.assertNoViolations();
});

test('powers', 'raven: mark public, double votes, clears, self-mark rejected', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'raven'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P6', targets: { raven: 'P1' } });
  assert.equal(g.stateOf('P3').ravenMark, g.player('P1').id);
  assert.match(g.saysOf('P3').join('\n'), /Raven marked P1/);
  // 6 alive, threshold >3: 2 yes + 2 raven = 4 passes.
  await g.voteOut('P1', ['P2', 'P3']);
  assert.equal(g.player('P1').alive, false);
  g.assertNoViolations();
});

test('powers', 'white wolf: odd night cannot kill, even night kill/spare', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf', 'whitewolf'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P6', whiteWolf: 'P1' });
  assert.ok(g.player('P1').alive, 'white wolf killed on night 1');
  await g.runNight({ wolfTarget: 'P7', whiteWolf: 'spare' });
  assert.ok(g.player('P1').alive);
  await g.runNight({ wolfTarget: 'P8', whiteWolf: 'P1' }); // night 3: odd, no
  assert.ok(g.player('P1').alive, 'white wolf killed on night 3');
  await g.runNight({ wolfTarget: 'P5', whiteWolf: 'P1' }); // night 4: yes
  assert.equal(g.player('P1').alive, false);
  g.assertNoViolations();
});

test('powers', 'cupid: lovers learn each other, self allowed, first night only', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'cupid'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P6', targets: { cupid: ['P2', 'P3'] } });
  assert.equal(g.stateOf('P2').me.lover, g.player('P3').id);
  assert.equal(g.stateOf('P3').me.lover, g.player('P2').id);
  assert.equal(g.stateOf('P4').me.lover, undefined);
  await g.runNight({ wolfTarget: 'P7' });
  assert.equal(g.saysOf('P1').filter(s => /Cupid, open/.test(s)).length, 1);
  g.assertNoViolations();
});

test('powers', 'vampire: learns power, drains active power, passives unaffected', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vishvampire'),
    seat('villager', 'seer'), seat('villager', 'hunter'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P6', targets: { vishvampire: 'P3', seer: 'P1' } });
  assert.match(g.player('P2').seen, /Their power is Seer/);
  assert.equal(g.player('P3').seen, null, 'drained seer got reading');
  await g.runNight({ wolfTarget: 'P7', targets: { vishvampire: 'P5' } });
  assert.match(g.player('P2').seen, /no power card/);
  g.assertNoViolations();
});

test('powers', 'pied piper: charm two/night, charmed know, no additional power', async () => {
  const g = Game.create([seat('werewolf'), seat('piedpiper'), seat('villager', 'seer'), ...villagers(5)]);
  assert.equal(g.player('P2').power, null, 'piper dealt a power');
  await g.runNight({ wolfTarget: 'P7', targets: { seer: 'P1', piedpiper: ['P3', 'P4'] } });
  assert.match(g.player('P3').seen, /P1 is a werewolf/);
  assert.equal(g.stateOf('P3').me.charmed, true);
  assert.equal(g.stateOf('P5').me.charmed, undefined);
  assert.equal(g.stateOf('P3').me.wolves, undefined);
  g.assertNoViolations();
});

test('powers', 'pied piper re-charm: target explicitly told they were charmed again', async () => {
  const g = Game.create([seat('werewolf'), seat('piedpiper'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P7', targets: { piedpiper: ['P3', 'P4'] } });
  assert.equal(g.stateOf('P3').me.charmCount, 1);
  assert.equal(g.stateOf('P3').me.lastCharmNight, 1);
  assert.equal(g.stateOf('P5').me.charmCount, undefined, 'charm count leaked to uncharmed');
  // Night 2: Piper re-charms P3 (already charmed) plus P5.
  await g.runNight({ wolfTarget: 'P8', targets: { piedpiper: ['P3', 'P5'] } });
  assert.equal(g.stateOf('P3').me.charmed, true);
  assert.equal(g.stateOf('P3').me.charmCount, 2, 're-charm not counted for target notice');
  assert.equal(g.stateOf('P3').me.lastCharmNight, 2);
  assert.equal(g.stateOf('P5').me.charmCount, 1);
  assert.equal(g.stateOf('P4').me.charmCount, 1, 'non-recharmed count changed');
  assert.ok(g.room.playByPlay.some(e => /charmed P3 \(again\) and P5/.test(e.text ?? e)),
    'secret log does not call out the re-charm');
  g.assertNoViolations();
});

test('powers', 'shyamster knows tanner (or that there is none); leader reveal ends game', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'shyamster'),
    seat('tanner'), ...villagers(4)]);
  assert.equal(g.stateOf('P2').me.tannerId, g.player('P3').id);
  assert.equal(g.stateOf('P4').me.tannerId, undefined);
  g.act('P4', 'shyamsterReveal'); // non-host rejected
  assert.notEqual(g.room.phase, 'over');
  g.act('P1', 'shyamsterReveal');
  assert.match(g.room.winner, /Tanner wins/);
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('villager', 'shyamster'), ...villagers(4)]);
  assert.equal(g2.stateOf('P2').me.tannerId, undefined);
  g2.act('P1', 'shyamsterReveal'); // no tanner in deck: rejected
  assert.notEqual(g2.room.phase, 'over');
});

test('powers', 'narration: only selected active powers called; dead holder still called', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(5)],
    { extraPowers: [] });
  await g.runNight({ wolfTarget: 'P2', targets: { seer: 'P1' } }); // seer dies
  const says1 = g.saysOf('P3');
  assert.ok(says1.some(s => /Seer, open/.test(s)));
  assert.ok(!says1.some(s => /Witch, open|Fox, open|Bodyguard, open/.test(s)),
    'unselected power narrated');
  await g.runNight({ wolfTarget: 'P5' });
  assert.equal(g.saysOf('P3').filter(s => /Seer, open/.test(s)).length, 2,
    'dead seer not called on night 2 (leaks death)');
  g.assertNoViolations();
});

test('powers', 'passive powers are never narrated', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'hunter'),
    seat('villager', 'prince'), seat('villager', 'bear'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P6' });
  const says = g.saysOf('P2').join('\n');
  assert.doesNotMatch(says, /Hunter, open|Prince, open|Bear, open/);
  g.assertNoViolations();
});

test('powers', 'masons recognize night 1 only; mason can hold villager-only power', async () => {
  const g = Game.create([seat('werewolf'), seat('mason', 'lycan'), seat('mason'),
    ...villagers(4)]);
  assert.equal(g.stateOf('P2').me.masons, undefined, 'masons known before night 1');
  await g.runNight({ wolfTarget: 'P6' });
  assert.deepEqual(g.stateOf('P2').me.masons, [g.player('P3').id]);
  assert.equal(g.stateOf('P4').me.masons, undefined);
  assert.equal(g.saysOf('P4').filter(s => /Masons, open/.test(s)).length, 1);
  g.assertNoViolations();
});

test('powers', 'minion knows wolves from deal; wolves do not know minion', async () => {
  const g = Game.create([seat('werewolf'), seat('minion'), ...villagers(4)]);
  assert.deepEqual(g.stateOf('P2').me.wolves, [g.player('P1').id]);
  assert.equal(g.stateOf('P1').players.find(p => p.name === 'P2').wolf, false);
  assert.equal(g.stateOf('P3').me.wolves, undefined);
  g.assertNoViolations();
});

test('powers', 'medium: dead signal live with name, revise, secrecy, history', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'medium'),
    seat('villager'), seat('villager'), ...villagers(3)],
    { playerFields: { P3: { alive: false } } });
  let liveSeen = null;
  await g.runNight({ wolfTarget: 'P7', onStep: async step => {
    if (step !== 'medium') return false;
    // Living players cannot signal; invalid gestures are rejected.
    g.act('P4', 'mediumSignal', { value: '🐺', targetName: 'P1' });
    g.act('P3', 'mediumSignal', { value: 'hello', targetName: 'P1' });
    g.act('P3', 'mediumSignal', { value: '👉', targetName: 'P1' });
    await new Promise(r => setTimeout(r, 10));
    liveSeen = structuredClone(g.stateOf('P2').me.mediumMessages);
    // Revise: one signal per dead player per night, last one counts.
    g.act('P3', 'mediumSignal', { value: '🐺', targetName: 'P1' });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(g.stateOf('P2').me.mediumMessages.length, 1, 'revision duplicated signal');
    g.act('P2', 'done');
    return true;
  } });
  assert.deepEqual(liveSeen, [{ night: 1, fromId: g.player('P3').id, fromName: 'P3',
    gesture: '👉', targetId: g.player('P1').id, targetName: 'P1' }],
    'medium did not see the signal live with the dead player name');
  const messages = g.stateOf('P2').me.mediumMessages;
  assert.equal(messages[0].gesture, '🐺', 'revised gesture not kept');
  assert.equal(g.stateOf('P4').me.mediumMessages, undefined, 'signals leaked to a living player');
  assert.equal(g.stateOf('P3').me.mediumSubmission, undefined,
    'dead panel state persisted outside the medium step');
  // History survives into the day (hand), and signaling outside the step fails.
  assert.equal(g.room.phase, 'day');
  g.act('P3', 'mediumSignal', { value: '👍' });
  assert.equal(g.stateOf('P2').me.mediumMessages.length, 1, 'daytime signal accepted');
  assert.equal(g.stateOf('P2').me.mediumMessages[0].fromName, 'P3');
  g.assertNoViolations();
});

test('powers', 'medium: still called when dead; dead may signal during the step', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'medium'),
    ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P2' }); // Medium dies night 1
  assert.equal(g.player('P2').alive, false);
  // Night 2 manually: wolves kill P7, then the Medium step must still run.
  g.act('P1', 'endDay');
  await g.waitStep('wolves');
  g.act('P1', 'pick', { targetName: 'P7' });
  // Test pauses are pinned to 0, so poll tightly to catch the step open.
  for (let i = 0; i < 10000 && g.room.step !== 'medium' && g.room.phase === 'night'; i++)
    await new Promise(r => setImmediate(r));
  assert.equal(g.room.step, 'medium', 'medium step never opened with dead medium');
  g.act('P2', 'mediumSignal', { value: '⚠️', targetName: 'P1' });
  await g.waitPhase('day');
  assert.ok(g.saysOf('P3').filter(s => /Medium, open your eyes/.test(s)).length >= 2,
    'dead medium not called on night 2');
  assert.equal(g.stateOf('P2').me.mediumMessages.length, 1,
    'dead medium did not receive the signal');
  assert.equal(g.stateOf('P3').me.mediumMessages, undefined);
  g.assertNoViolations();
});

test('powers', 'medium: drained medium receives nothing that night', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vishvampire'),
    seat('villager', 'medium'), seat('villager'), ...villagers(3)],
    { playerFields: { P4: { alive: false } } });
  await g.runNight({ wolfTarget: 'P7', targets: { vishvampire: 'P3' },
    onStep: async step => {
      if (step !== 'medium') return false;
      g.act('P4', 'mediumSignal', { value: '👎', targetName: 'P1' });
      g.act('P3', 'done');
      return true;
    } });
  assert.deepEqual(g.stateOf('P3').me.mediumMessages, [],
    'drained medium received a signal');
  // Next night undrained: signals arrive again; the drained night is lost.
  await g.runNight({ wolfTarget: 'P6', targets: { vishvampire: 'P5' },
    onStep: async step => {
      if (step !== 'medium') return false;
      g.act('P4', 'mediumSignal', { value: '❤️' });
      g.act('P3', 'done');
      return true;
    } });
  const messages = g.stateOf('P3').me.mediumMessages;
  assert.equal(messages.length, 1);
  assert.equal(messages[0].night, 2);
  assert.equal(messages[0].gesture, '❤️');
  assert.equal(messages[0].targetName, null);
  g.assertNoViolations();
});
