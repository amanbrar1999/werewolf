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

test('powers', 'wolf chat: emoji only, pack only, minion excluded, clears nightly', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf', 'vytlingwolf'),
    seat('minion'), ...villagers(5)]);
  for (const c of g.clients) g.act(c.name, 'ready');
  const tv = g.spectate(g.room.code);
  await g.waitStep('wolves');
  g.act('P1', 'wolfChat', { value: '🐺👉' });
  g.act('P2', 'wolfChat', { value: '👍' }); // Vytlingwolf is pack
  g.act('P1', 'wolfChat', { value: 'kill P4' }); // text rejected
  g.act('P1', 'wolfChat', { value: '4' }); // digit rejected
  g.act('P3', 'wolfChat', { value: '🐺' }); // Minion excluded
  g.act('P4', 'wolfChat', { value: '🐺' }); // villager excluded
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(g.stateOf('P1').me.wolfChat.map(m => m.text), ['🐺👉', '👍']);
  assert.deepEqual(g.stateOf('P2').me.wolfChat.map(m => m.fromName), ['P1', 'P2']);
  assert.equal(g.stateOf('P3').me.wolfChat, undefined, 'minion saw pack chat');
  assert.equal(g.stateOf('P4').me.wolfChat, undefined, 'villager saw pack chat');
  assert.ok(!JSON.stringify(g.spectatorState(tv)).includes('wolfChat'),
    'TV payload carried pack chat');
  // Agree and finish the night; chat is gone from views after the step.
  g.act('P1', 'pick', { targetName: 'P5' });
  g.act('P2', 'pick', { targetName: 'P5' });
  await g.waitPhase('day');
  assert.equal(g.stateOf('P1').me.wolfChat, undefined);
  // Next night starts with an empty chat.
  await g.runNight({ wolfTarget: 'P6', onStep: async step => {
    if (step !== 'wolves') return false;
    assert.deepEqual(g.stateOf('P1').me.wolfChat, []);
    return false;
  } });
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
  assert.ok(!g.saysOf('P3').some(x => /White Wolf, open/.test(x)),
    'white wolf called on odd night 1 (guaranteed no-act)');
  await g.runNight({ wolfTarget: 'P7', whiteWolf: 'spare' });
  assert.ok(g.player('P1').alive);
  await g.runNight({ wolfTarget: 'P8', whiteWolf: 'P1' }); // night 3: odd, no
  assert.ok(g.player('P1').alive, 'white wolf killed on night 3');
  assert.equal(g.saysOf('P3').filter(x => /White Wolf, open/.test(x)).length, 1,
    'white wolf called on odd night 3');
  await g.runNight({ wolfTarget: 'P5', whiteWolf: 'P1' }); // night 4: yes
  assert.equal(g.player('P1').alive, false);
  g.assertNoViolations();
});

test('powers', 'cupid: lovers learn each other at dawn, self allowed, first night only', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'cupid'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P6',
    onStep: async step => {
      if (step !== 'cupid') return false;
      g.act('P2', 'power', { targetName: 'P2', target2Name: 'P3' });
      // Synchronous assert, before dawn: Aman, Dec 13 — no trace in
      // either lover's view that night (no toast/hand timing leak).
      assert.equal(g.stateOf('P2').me.lover, undefined, 'lover told during the night');
      assert.equal(g.stateOf('P3').me.lover, undefined, 'lover told during the night');
      return true;
    } });
  assert.equal(g.stateOf('P2').me.lover, g.player('P3').id);
  assert.equal(g.stateOf('P3').me.lover, g.player('P2').id);
  assert.equal(g.stateOf('P4').me.lover, undefined);
  await g.runNight({ wolfTarget: 'P7' });
  assert.equal(g.saysOf('P1').filter(s => /Cupid, open/.test(s)).length, 1);
  g.assertNoViolations();
});

test('powers', 'vampire: drains active power, learns nothing about it', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'vishvampire'),
    seat('villager', 'seer'), seat('villager', 'hunter'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P6', targets: { vishvampire: 'P3', seer: 'P1' } });
  // Identical generic feedback whatever was drained (Aman, Dec 13): the
  // Vampire does not learn the power's name, or that there was one.
  assert.equal(g.player('P2').seen,
    'You drained P3. Their power will not work tonight.');
  assert.doesNotMatch(g.player('P2').seen, /Seer/);
  assert.equal(g.player('P3').seen, null, 'drained seer got reading');
  await g.runNight({ wolfTarget: 'P7', targets: { vishvampire: 'P5' } });
  // No power card at all: same line, so power/no-power leaks nothing.
  assert.equal(g.player('P2').seen,
    'You drained P5. Their power will not work tonight.');
  g.assertNoViolations();
});

test('powers', 'pied piper: charm two/night, told at dawn not that night, no additional power', async () => {
  const g = Game.create([seat('werewolf'), seat('piedpiper'), seat('villager', 'seer'), ...villagers(5)]);
  assert.equal(g.player('P2').power, null, 'piper dealt a power');
  await g.runNight({ wolfTarget: 'P7', targets: { seer: 'P1' },
    onStep: async step => {
      if (step !== 'piedpiper') return false;
      g.act('P2', 'power', { targetName: 'P3', target2Name: 'P4' });
      // Assert synchronously: the act closes the step and dawn (with
      // the reveal) follows on the next tick.
      // Aman, Dec 13: no trace in the targets' views that night, so
      // no toast/hand notice can leak the Piper step's timing.
      for (const name of ['P3', 'P4']) {
        assert.equal(g.stateOf(name).me.charmed, undefined, `${name} told of charm during the night`);
        assert.equal(g.stateOf(name).me.charmCount, undefined);
        assert.equal(g.stateOf(name).me.lastCharmNight, undefined);
      }
      return true;
    } });
  assert.match(g.player('P3').seen, /P1 is a werewolf/);
  assert.equal(g.stateOf('P3').me.charmed, true);
  assert.equal(g.stateOf('P5').me.charmed, undefined);
  assert.equal(g.stateOf('P3').me.wolves, undefined);
  g.assertNoViolations();
});

test('powers', 'pied piper re-charm: told again at dawn, count hidden during the night', async () => {
  const g = Game.create([seat('werewolf'), seat('piedpiper'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P7', targets: { piedpiper: ['P3', 'P4'] } });
  assert.equal(g.stateOf('P3').me.charmCount, 1, 'first charm not revealed at dawn');
  assert.equal(g.stateOf('P3').me.lastCharmNight, 1);
  assert.equal(g.stateOf('P5').me.charmCount, undefined, 'charm count leaked to uncharmed');
  // Night 2: Piper re-charms P3 (already charmed) plus P5. During
  // that night P3 still sees only the old count and P5 sees nothing.
  await g.runNight({ wolfTarget: 'P8',
    onStep: async step => {
      if (step !== 'piedpiper') return false;
      g.act('P2', 'power', { targetName: 'P3', target2Name: 'P5' });
      // Synchronous assert, before dawn reveals the new count.
      assert.equal(g.stateOf('P3').me.charmCount, 1, 're-charm count leaked during the night');
      assert.equal(g.stateOf('P3').me.lastCharmNight, 1);
      assert.equal(g.stateOf('P5').me.charmed, undefined, 'first charm leaked during the night');
      return true;
    } });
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
  assert.doesNotMatch(says, /Hunter, open|Prince( Naman)?, open|Bear, open/);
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
});

test('powers', 'guardian angel: ward assigned secretly, heal negates wolf kill once', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('mason'), seat('mason'), ...villagers(2), seat('tanner')]);
  // Exact deal bypasses the deal-time assignment; night 1 assigns.
  // P7 is a Tanner so the random ward can never be the night-1 victim
  // (which would spend the heal before the test's ward attack).
  await g.runNight({ wolfTarget: 'P7' });
  const wardId = g.stateOf('P2').me.guardianWardId;
  assert.ok(wardId && wardId !== g.player('P2').id, 'no ward assigned');
  const ward = g.room.players.find(p => p.id === wardId);
  assert.ok(['villager', 'mason'].includes(ward.allegiance),
    `ward allegiance ${ward.allegiance} is not villager-side`);
  assert.equal(g.stateOf('P4').me.guardianWardId, undefined, 'ward leaked to another player');
  assert.equal(g.stateOf(ward.name).me.guardianWardId, undefined, 'ward learned the pairing');
  // Wolves attack the ward: heal negates it, public line names no Guardian.
  await g.runNight({ wolfTarget: ward.name });
  assert.ok(ward.alive, 'guardian heal did not save the ward from the wolves');
  assert.equal(g.player('P2').guardianHealUsed, true);
  assert.ok(g.stateOf('P4').log.some(e => e.text === `A guardian angel saved ${ward.name}.`),
    'public guardian save line missing');
  assert.ok(!g.stateOf('P4').log.some(e => /saved/.test(e.text) && e.text.includes('P2')),
    'public log named the Guardian');
  assert.ok(g.saysOf('P4').some(s => s.includes(`A guardian angel saved ${ward.name}.`)),
    'dawn narration omitted the guardian save');
  // Second attack: heal spent, ward dies.
  await g.runNight({ wolfTarget: ward.name });
  assert.equal(ward.alive, false, 'ward survived a second death with heal spent');
  g.assertNoViolations();
});

test('powers', 'guardian angel: vote save spends no day slot; second vote kills', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    ...villagers(5)], { phase: 'day', nightNumber: 1 });
  g.player('P2').guardianWardId = g.player('P3').id;
  await g.voteOut('P3');
  assert.ok(g.player('P3').alive, 'guardian heal did not negate the vote');
  assert.equal(g.room.dayEliminations, 0, 'guardian save spent a day-elimination slot');
  assert.equal(g.room.lastVote.guardianSaved, true);
  assert.equal(g.room.phase, 'day');
  await g.voteOut('P3');
  assert.equal(g.player('P3').alive, false, 'ward survived second vote');
  assert.equal(g.room.dayEliminations, 1);
  g.assertNoViolations();
});

test('powers', 'guardian angel: chain deaths save only the ward (explosion, hunter, lover)', async () => {
  // Terrorist explosion: ward neighbor saved, other neighbor dies.
  const g = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), seat('villager', 'terrorist'), seat('villager'),
    ...villagers(2)], { phase: 'day', nightNumber: 1 });
  g.player('P2').guardianWardId = g.player('P3').id;
  await g.voteOut('P4');
  assert.ok(g.player('P3').alive, 'ward died in explosion despite heal');
  assert.equal(g.player('P5').alive, false, 'non-ward neighbor survived explosion');
  g.assertNoViolations();

  // Hunter shot at the ward is negated.
  const g3 = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), seat('villager', 'hunter'), ...villagers(3)],
    { phase: 'day', nightNumber: 1 });
  g3.player('P2').guardianWardId = g3.player('P3').id;
  const living = g3.room.players.filter(p => p.alive);
  g3.act('P5', 'nominate', { targetName: 'P4' });
  g3.act('P6', 'second', { targetName: 'P4' });
  await g3.waitPhase('vote');
  g3.act('P1', 'startVote');
  for (const p of living) { g3.act(p.name, 'vote', { value: true }); await new Promise(r => setTimeout(r, 2)); }
  await g3.waitFor(x => x.room.pendingHunter, 'hunter pending');
  g3.act('P4', 'hunter', { targetName: 'P3' });
  await g3.waitFor(x => !x.room.pendingHunter, 'hunter resolved');
  assert.ok(g3.player('P3').alive, 'ward died to hunter shot despite heal');
  g3.assertNoViolations();

  // Broken heart: lover dies, ward saved; and ward voted out first means
  // the lover does not die at all.
  const g4 = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), seat('villager'), ...villagers(3)],
    { phase: 'day', nightNumber: 1 });
  g4.player('P2').guardianWardId = g4.player('P3').id;
  g4.room.lovers = [g4.player('P3').id, g4.player('P4').id];
  await g4.voteOut('P4');
  assert.ok(g4.player('P3').alive, 'ward died of broken heart despite heal');
  g4.assertNoViolations();

  const g5 = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), seat('villager'), ...villagers(3)],
    { phase: 'day', nightNumber: 1 });
  g5.player('P2').guardianWardId = g5.player('P3').id;
  g5.room.lovers = [g5.player('P3').id, g5.player('P4').id];
  await g5.voteOut('P3');
  assert.ok(g5.player('P3').alive && g5.player('P4').alive,
    'saved ward still triggered lover death');
  g5.assertNoViolations();
});

test('powers', 'guardian angel: additionally wins with ward alive even when dead; draw grants none', async () => {
  // Villagers win, Guardian dead, ward alive.
  const g = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), ...villagers(3)]);
  g.player('P2').guardianWardId = g.player('P3').id;
  await g.runNight({ wolfTarget: 'P2' }); // Guardian dies night 1
  await g.voteOut('P1');
  assert.equal(g.room.winner, 'Villagers win');
  assert.deepEqual(g.room.gameSummary.guardianAngelWins,
    [{ guardian: 'P2', ward: 'P3' }]);
  assert.ok(g.room.gameSummary.events.some(e =>
    /P2 the Guardian Angel additionally wins/.test(e.text)),
    'play-by-play omitted Guardian Angel additional win');
  g.assertNoViolations();

  // Werewolves win at parity, Guardian dead, ward alive: still additional.
  const g2 = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), seat('villager')], { phase: 'day', nightNumber: 2 });
  g2.player('P2').guardianWardId = g2.player('P3').id;
  g2.player('P2').alive = false;
  await g2.voteOut('P4'); // wolf vs ward at parity, no village path
  assert.equal(g2.room.winner, 'Werewolves win');
  assert.deepEqual(g2.room.gameSummary.guardianAngelWins,
    [{ guardian: 'P2', ward: 'P3' }]);
  g2.assertNoViolations();

  // Ward dead at game end: no additional win.
  const g3 = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), ...villagers(3)]);
  g3.player('P2').guardianWardId = g3.player('P3').id;
  g3.player('P2').guardianHealUsed = true;
  await g3.runNight({ wolfTarget: 'P3' });
  await g3.voteOut('P1');
  assert.equal(g3.room.winner, 'Villagers win');
  assert.deepEqual(g3.room.gameSummary.guardianAngelWins, []);
  g3.assertNoViolations();

  // Draw: everyone dies, no Guardian win.
  const g4 = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager', 'terrorist')], { phase: 'day', nightNumber: 2 });
  g4.player('P2').guardianWardId = g4.player('P3').id;
  g4.player('P2').guardianHealUsed = true;
  await g4.voteOut('P3'); // explosion takes both neighbors
  assert.equal(g4.room.winner, 'Draw — everyone died');
  assert.deepEqual(g4.room.gameSummary.guardianAngelWins, []);
  g4.assertNoViolations();
});

test('powers', 'guardian angel: heal works while guardian dead; copy assigns own ward', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'guardianangel'),
    seat('villager'), ...villagers(4)]);
  g.player('P2').guardianWardId = g.player('P3').id;
  await g.runNight({ wolfTarget: 'P2' }); // Guardian dies
  await g.runNight({ wolfTarget: 'P3' }); // ward attacked after Guardian death
  assert.ok(g.player('P3').alive, 'dead Guardian heal did not save ward');
  g.assertNoViolations();

  const g2 = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
    seat('villager', 'guardianangel'), ...villagers(4)]);
  await g2.runNight({ wolfTarget: 'P7', copyTarget: 'P3' });
  assert.equal(g2.player('P2').power, 'vyshnanator',
    'copied Guardian Angel not dormant night one');
  assert.equal(g2.player('P2').guardianWardId, null,
    'copied Guardian Angel got a ward before night two');
  await g2.runNight({ wolfTarget: 'P6' });
  assert.equal(g2.player('P2').power, 'guardianangel');
  assert.ok(g2.player('P2').guardianWardId, 'copied Guardian Angel got no ward');
  assert.notEqual(g2.player('P2').guardianWardId, g2.player('P2').id);
  g2.assertNoViolations();
});

test('powers', 'silversmith: grant hidden + unusable night 1, revealed at dawn, shoot night 2', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'silversmith'),
    ...villagers(5)]);
  let sawBulletStep = false;
  await g.runNight({ wolfTarget: 'P7', targets: { silversmith: 'P3' },
    onStep: async step => {
      if (step !== 'silverbullet') return false;
      sawBulletStep = true;
      // Aman, Dec 13: the holder does not learn of the bullet the
      // night they receive it, and cannot shoot that night. The step
      // still runs its sampled pause silently (timing/no-leak) but
      // the narrator does not call the holder.
      assert.equal(g.stateOf('P3').me.silverBulletCount, undefined,
        'bullet grant leaked to holder during night 1');
      g.act('P3', 'silverbullet', { targetName: 'P1' });
      await new Promise(r => setTimeout(r, 10));
      assert.equal(g.room.silverBullets[0].spent, false, 'same-night shot spent the bullet');
      assert.ok(!g.room.nightDeaths.some(d => d.cause === 'Silver bullet'),
        'same-night shot queued a death');
      return false; // nobody eligible: step auto-advances after its pause
    } });
  assert.ok(sawBulletStep, 'bullet step pause missing on night 1');
  assert.ok(!g.saysOf('P4').some(x => /Silver bullet holder/.test(x)),
    'holder called on night 1 despite guaranteed no-act');
  assert.equal(g.player('P7').alive, false);
  assert.equal(g.player('P1').alive, true, 'same-night shot killed');
  assert.equal(g.stateOf('P3').me.silverBulletCount, 1, 'holder not notified at dawn');
  assert.equal(g.stateOf('P4').me.silverBulletCount, undefined, 'bullet leaked');
  assert.match(g.stateOf('P2').me.seen, /gave the silver bullet to P3/);
  await g.runNight({ wolfTarget: 'P6', silverBullet: 'P1' });
  assert.equal(g.player('P1').alive, false, 'silver bullet did not kill the wolf');
  assert.equal(g.room.winner, 'Villagers win');
  const publicLog = g.room.log.map(e => e.text ?? e).join('\n');
  assert.ok(!/silver bullet|P3 fired/i.test(publicLog), `shot not anonymous: ${publicLog}`);
  assert.ok(JSON.stringify(g.room.playByPlay).includes('fired the silver bullet at P1'),
    'secret log missing the shot');
  g.assertNoViolations();
});

test('powers', 'silversmith: self-give rejected; holder death night 1 loses bullet, step still called', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'silversmith'),
    ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P3', silverBullet: 'P4',
    onStep: async step => {
      if (step !== 'silversmith') return false;
      g.act('P2', 'power', { targetName: 'P2' });
      await new Promise(r => setTimeout(r, 10));
      assert.equal(g.room.step, 'silversmith', 'self-give accepted');
      g.act('P2', 'power', { targetName: 'P3' });
      g.act('P2', 'done');
      return true;
    } });
  assert.equal(g.player('P3').alive, false, 'wolves killed the holder');
  // No same-night shot (Aman, Dec 13): the bullet is lost with the
  // holder before it ever becomes usable.
  assert.equal(g.player('P4').alive, true, 'holder shot the night they received the bullet');
  const before = g.saysOf('P4').filter(s => /Silver bullet holder, open/.test(s)).length;
  await g.runNight({ wolfTarget: 'P7' });
  const after = g.saysOf('P4').filter(s => /Silver bullet holder, open/.test(s)).length;
  assert.equal(after, before + 1, 'bullet step not called after holder death');
  assert.ok(!g.saysOf('P4').some(s => /Silversmith, open/.test(s) && g.room.nightNumber > 1) ||
    g.saysOf('P4').filter(s => /Silversmith, open/.test(s)).length === 1,
    'silversmith called after night 1');
  g.assertNoViolations();
});

test('powers', 'silversmith: witch save stops the shot but spends the bullet', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'silversmith'),
    seat('villager', 'witch'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P7', targets: { silversmith: 'P4' }, witch: 'keep' });
  assert.equal(g.stateOf('P4').me.silverBulletCount, 1, 'holder not notified at dawn');
  await g.runNight({ wolfTarget: 'P6', witch: 'save', silverBullet: 'P1' });
  assert.equal(g.player('P1').alive, true, 'blanket save did not stop silver bullet');
  assert.equal(g.player('P6').alive, true);
  assert.equal(g.stateOf('P4').me.silverBulletCount, 0, 'bullet not spent');
  g.assertNoViolations();
});

test('powers', 'silversmith: drained holder cannot shoot, keeps bullet for later', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'silversmith'),
    seat('villager', 'vishvampire'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P7', targets: { silversmith: 'P4', vishvampire: 'P5' } });
  assert.equal(g.stateOf('P4').me.silverBulletCount, 1, 'holder not notified at dawn');
  await g.runNight({ wolfTarget: 'P6', targets: { vishvampire: 'P4' },
    silverBullet: 'P1' });
  assert.equal(g.player('P1').alive, true, 'drained holder shot');
  assert.equal(g.stateOf('P4').me.silverBulletCount, 1, 'drained shot spent the bullet');
  await g.runNight({ wolfTarget: 'P5', targets: { vishvampire: 'P5' }, silverBullet: 'P1' });
  assert.equal(g.player('P1').alive, false);
  g.assertNoViolations();
});
