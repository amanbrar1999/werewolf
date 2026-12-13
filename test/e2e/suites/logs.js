'use strict';
// Key-moment log callouts (Aman, Dec 12): game-changing interactions are
// explicit in the logs at the right secrecy level; routine actions stay
// compacted out of the end-game play-by-play.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers } = require('../harness');
const { compactEvents } = require('../../../server/log');

const publicLog = g => g.stateOf('P1').log.map(l => l.text).join('\n');
const secretLog = g => (g.room.playByPlay || []).map(e => e.text).join('\n');
const compactLog = g => compactEvents(g.room.playByPlay).map(e => e.text).join('\n');

test('logs', 'seer <> kamikaze: explicit public key moment, redundant wolf kill secret-only', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf', 'kamikazewolf'),
    seat('villager', 'seer'), ...villagers(4)]);
  // Wolves also target the Seer (P3): kill is redundant.
  await g.runNight({ wolfTarget: 'P3', targets: { seer: 'P2' } });
  assert.deepEqual(g.deadNames().sort(), ['P2', 'P3']);
  assert.match(publicLog(g), /Key moment: P3 checked P2, the Kamikaze Wolf — both died/);
  assert.doesNotMatch(publicLog(g), /redundant|also targeted/);
  assert.match(secretLog(g), /werewolves also targeted Seer P3; the kill was redundant/);
  assert.match(compactLog(g), /Seer P3 checked P2, the Kamikaze Wolf/);
  g.assertNoViolations();
});

test('logs', 'witch blanket save prevents seer <> kamikaze: anonymous public, named secret', async () => {
  const g = Game.create([seat('werewolf'), seat('werewolf', 'kamikazewolf'),
    seat('villager', 'seer'), seat('villager', 'witch'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P5', targets: { seer: 'P2' }, witch: 'save' });
  assert.deepEqual(g.deadNames(), []);
  // Public: save called out, but living Seer/Kamikaze/Witch never named.
  assert.match(publicLog(g), /blanket save prevented deaths/);
  assert.doesNotMatch(publicLog(g), /Kamikaze|Seer P3|Witch P4/);
  // Secret/end: the full interaction is explicit.
  assert.match(secretLog(g),
    /Witch P4's blanket save prevented the Seer <> Kamikaze Wolf double death — Seer P3 had checked Kamikaze Wolf P2, and both survived/);
  assert.match(compactLog(g), /Seer <> Kamikaze Wolf double death/);
  g.assertNoViolations();
});

test('logs', 'witch save of wolf victim only: public generic, secret names witch + victim', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'witch'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P4', witch: 'save' });
  assert.deepEqual(g.deadNames(), []);
  assert.match(publicLog(g), /blanket save prevented deaths/);
  assert.doesNotMatch(publicLog(g), /P4|Witch/);
  assert.match(compactLog(g), /Witch P2's blanket save prevented P4 from dying/);
  g.assertNoViolations();
});

test('logs', 'bodyguard save stays secret (public would leak wolf target), key in play-by-play', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'bodyguard'), ...villagers(4)]);
  await g.runNight({ wolfTarget: 'P4', targets: { bodyguard: 'P4' } });
  assert.deepEqual(g.deadNames(), []);
  assert.doesNotMatch(publicLog(g), /Bodyguard|blanket save/);
  assert.match(compactLog(g), /Key moment: The Bodyguard's protection saved P4/);
  g.assertNoViolations();
});

test('logs', 'compaction keeps key moments, drops routine checks/protections', async () => {
  const events = [
    { kind: 'Secret revealed', text: 'Night 1: Seer P2 checked P1: P1 is a werewolf.' },
    { kind: 'Secret revealed', text: 'Night 1: Bodyguard P3 protected P4 from the werewolves.' },
    { kind: 'Secret revealed', text: 'Night 2: Key moment: Witch P5 killed P1 with the potion.', key: true },
    { kind: 'Secret revealed', text: 'Night 2: Key moment: White Wolf P6 killed fellow werewolf P7.', key: true },
    { kind: 'Game event', text: 'Night 2 begins.' },
  ];
  const kept = compactEvents(events).map(e => e.text).join('\n');
  assert.match(kept, /Witch P5 killed P1/);
  assert.match(kept, /White Wolf P6 killed/);
  assert.doesNotMatch(kept, /checked P1|protected P4|begins/);
});

test('logs', 'tough girl delayed death has explicit public cause', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'toughgirl'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P2' });
  assert.deepEqual(g.deadNames(), []);
  await g.runNight({ wolfTarget: 'P4' });
  assert.ok(g.deadNames().includes('P2'));
  assert.match(publicLog(g), /P2 died from the wounds of an earlier werewolf attack/);
  g.assertNoViolations();
});
