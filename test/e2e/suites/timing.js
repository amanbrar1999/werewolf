'use strict';
// Night-step timing must not leak who is acting: every role step (alive,
// dead, spent, drained, absent) is held open for a sampled human-like
// duration. These tests pin the sampler's bounds, cap, spread, and
// mixture shape with a seeded RNG so they cannot flake.
const assert = require('node:assert/strict');
const { test, rng } = require('../runner');

// The harness pins ROLE_STEP_PAUSE_MS=0 for speed; load a fresh copy of
// util without the override to exercise the production sampler.
function productionUtil() {
  const saved = process.env.ROLE_STEP_PAUSE_MS;
  delete process.env.ROLE_STEP_PAUSE_MS;
  delete require.cache[require.resolve('../../../server/util')];
  const util = require('../../../server/util');
  if (saved != null) process.env.ROLE_STEP_PAUSE_MS = saved;
  delete require.cache[require.resolve('../../../server/util')];
  return util;
}

test('timing', 'role step pause is bounded, capped, and varies', () => {
  const { sampleRoleStepPause } = productionUtil();
  const rand = rng(20261212);
  const samples = Array.from({ length: 4000 }, () => sampleRoleStepPause(rand));
  assert.ok(samples.every(ms => ms >= 1500 && ms <= 8000),
    `pause outside 1.5-8s: ${Math.min(...samples)}-${Math.max(...samples)}`);
  // Not a set timer: thousands of distinct durations, wide spread.
  assert.ok(new Set(samples).size > 1000, 'durations look quantized/fixed');
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  assert.ok(mean > 3800 && mean < 4600, `mean ${Math.round(mean)}ms drifts from ~4.2s`);
  const sorted = [...samples].sort((a, b) => a - b);
  const p90 = sorted[Math.floor(0.9 * sorted.length)];
  assert.ok(p90 < 7000, `p90 ${p90}ms: night would drag`);
  // Mixture shape: some quick steps, most typical, some deliberating.
  const frac = (lo, hi) => samples.filter(ms => ms >= lo && ms < hi).length / samples.length;
  assert.ok(frac(1500, 2800) > 0.12 && frac(1500, 2800) < 0.28, 'quick band off');
  assert.ok(frac(5200, 8001) > 0.12 && frac(5200, 8001) < 0.28, 'deliberating band off');
});

test('timing', 'consecutive dead-role steps do not repeat a duration', () => {
  const { sampleRoleStepPause } = productionUtil();
  const rand = rng(42);
  const samples = Array.from({ length: 50 }, () => sampleRoleStepPause(rand));
  const repeats = samples.filter((ms, i) => i && ms === samples[i - 1]).length;
  assert.equal(repeats, 0);
});

test('timing', 'prompt pause jitter is proportional and preserves 0', () => {
  const { jitteredPause } = productionUtil();
  const rand = rng(7);
  const samples = Array.from({ length: 1000 }, () => jitteredPause(4500, rand));
  assert.ok(samples.every(ms => ms >= 3825 && ms <= 5175));
  assert.ok(new Set(samples).size > 100, 'prompt pause looks fixed');
  assert.equal(jitteredPause(0, rand), 0);
});

// Night-step reminders: every REMINDER_MS (30s in production) the narrator
// re-prompts the active role while its step is still open. Tests shrink
// the interval via the env override the engine reads per step.
const { Game, seat, villagers } = require('../harness');
const wait = ms => new Promise(r => setTimeout(r, ms));
async function withReminderMs(ms, fn) {
  const saved = process.env.REMINDER_MS;
  process.env.REMINDER_MS = String(ms);
  try { return await fn(); }
  finally {
    if (saved == null) delete process.env.REMINDER_MS;
    else process.env.REMINDER_MS = saved;
  }
}

test('timing', 'reminder interval defaults to 30s and honors REMINDER_MS', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(4)]);
  const saved = process.env.REMINDER_MS;
  delete process.env.REMINDER_MS;
  try {
    assert.equal(g.engine.reminderMs(), 30000);
    process.env.REMINDER_MS = '1234';
    assert.equal(g.engine.reminderMs(), 1234);
    process.env.REMINDER_MS = '0';
    assert.equal(g.engine.reminderMs(), 0, '0 disables reminders');
  } finally {
    if (saved == null) delete process.env.REMINDER_MS;
    else process.env.REMINDER_MS = saved;
  }
});

test('timing', 'reminder repeats while a night step blocks, resets on step change, stops after resolve', async () => {
  await withReminderMs(30, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(4)]);
    const count = line => g.saysOf('P1').filter(s => s === line).length;
    for (const c of g.clients) g.act(c.name, 'ready');
    await g.waitStep('wolves');
    await wait(115);
    assert.ok(count('Werewolves, choose a victim.') >= 2,
      `wolves reminder did not repeat: ${JSON.stringify(g.saysOf('P1'))}`);
    // Every player hears the broadcast; narrator toggle decides speaking.
    assert.equal(g.saysOf('P3').filter(s => s === 'Werewolves, choose a victim.').length,
      count('Werewolves, choose a victim.'));
    g.act('P1', 'pick', { targetName: 'P4' });
    await g.waitStep('seer');
    const wolfReminders = count('Werewolves, choose a victim.');
    await wait(115);
    assert.equal(count('Werewolves, choose a victim.'), wolfReminders,
      'wolves reminder kept firing after the step resolved');
    assert.ok(count('Seer, make your choice.') >= 2,
      'seer reminder did not start fresh on the new step');
    g.act('P2', 'power', { targetName: 'P1' });
    g.act('P2', 'done');
    await g.waitPhase('day');
    const total = count('Werewolves, choose a victim.') + count('Seer, make your choice.');
    await wait(80);
    assert.equal(count('Werewolves, choose a victim.') + count('Seer, make your choice.'),
      total, 'reminder fired during the day');
    g.assertNoViolations();
  });
});

test('timing', 'no reminder for auto-advancing absent-role steps', async () => {
  await withReminderMs(200, async () => {
    // Seer selected in setup but dealt to nobody: the step is still called
    // (prompt sequence must not leak) but auto-advances, so no reminder.
    const g = Game.create([seat('werewolf'), ...villagers(5)],
      { extraPowers: ['seer'] });
    await g.runNight({ wolfTarget: 'P3' });
    assert.ok(g.saysOf('P1').some(s => /Seer, open your eyes/.test(s)),
      'absent seer step was not called');
    assert.ok(!g.saysOf('P1').includes('Seer, make your choice.'),
      'reminder fired for an auto-advancing step');
    g.assertNoViolations();
  });
});

test('timing', 'medium step pause is longer but still sampled', () => {
  const { sampleMediumStepPause } = productionUtil();
  const rand = rng(20261213);
  const samples = Array.from({ length: 2000 }, () => sampleMediumStepPause(rand));
  assert.ok(samples.every(ms => ms >= 8000 && ms <= 15000),
    `medium pause outside 8-15s: ${Math.min(...samples)}-${Math.max(...samples)}`);
  assert.ok(new Set(samples).size > 1000, 'medium durations look fixed');
});

test('timing', 'vote reminder: ballots open only, count only, resets and stops', async () => {
  await withReminderMs(30, async () => {
    const g = Game.create([seat('werewolf'), ...villagers(6)],
      { phase: 'day', nightNumber: 1 });
    const reminders = () => g.saysOf('P1').filter(s => /^Awaiting votes\./.test(s));
    // P6 silenced: excluded from the outstanding count and from voting.
    g.room.silences = [{ id: g.player('P6').id, by: 'silencer' }];
    g.act('P2', 'nominate', { targetName: 'P7' });
    g.act('P3', 'second', { targetName: 'P7' });
    await g.waitPhase('vote');
    await wait(90);
    assert.deepEqual(reminders(), [], 'reminder fired during defense (ballots locked)');
    g.act('P1', 'startVote');
    await wait(115);
    assert.ok(reminders().length >= 2, `vote reminder did not repeat: ${JSON.stringify(g.saysOf('P1'))}`);
    assert.ok(reminders().every(s => s === 'Awaiting votes. 6 ballots still to cast.'),
      `wrong outstanding count (silenced voter counted?): ${JSON.stringify(reminders())}`);
    assert.ok(reminders().every(s => !/P\d/.test(s)), 'reminder named a voter');
    // Count drops as ballots land.
    for (const name of ['P1', 'P2', 'P3', 'P4']) g.act(name, 'vote', { value: true });
    const before = reminders().length;
    await wait(115);
    const fresh = reminders().slice(before);
    assert.ok(fresh.length >= 1 &&
      fresh.every(s => s === 'Awaiting votes. 2 ballots still to cast.'),
      `count did not update: ${JSON.stringify(fresh)}`);
    // Resolution stops it; the outcome is announced instead.
    g.act('P5', 'vote', { value: true });
    g.act('P7', 'vote', { value: false });
    await g.waitFor(x => !x.player('P7').alive, 'vote resolution');
    assert.match(g.saysOf('P1').join('\n'), /P7 was voted out\./);
    const total = reminders().length;
    await wait(100);
    assert.equal(reminders().length, total, 'reminder kept firing after resolution');
    // A new vote arms a fresh reminder with the new outstanding count.
    g.room.silences = [];
    g.act('P2', 'nominate', { targetName: 'P5' });
    g.act('P3', 'second', { targetName: 'P5' });
    await g.waitPhase('vote');
    g.act('P1', 'startVote');
    await wait(115);
    const second = reminders().slice(total);
    assert.ok(second.length >= 1 &&
      second.every(s => s === 'Awaiting votes. 6 ballots still to cast.'),
      `new vote did not re-arm reminder: ${JSON.stringify(second)}`);
    for (const name of g.aliveNames()) g.act(name, 'vote', { value: false });
    await g.waitFor(x => x.room.phase !== 'vote', 'second vote resolution');
    const total2 = reminders().length;
    await wait(100);
    assert.equal(reminders().length, total2, 'reminder fired after second resolution');
    g.assertNoViolations();
  });
});

test('timing', 'game-over spiel is server-scheduled after last-action narration', () => {
  // Aman, Dec 20: non-narrator screens went black while the leader
  // was still narrating "X was voted out". The server estimates the
  // narration queue drain and broadcasts one coordinated start.
  const { estimateNarrationMs, noteNarration, endSpielAt } =
    require('../../../server/endSequence');
  // Vote-out line gets a generous window (actual splice ~1.9s).
  const voteMs = estimateNarrationMs('Marcus was voted out.', 'Werewolves win');
  assert.ok(voteMs >= 2000 && voteMs <= 3000, `vote-out estimate ${voteMs}`);
  // Standalone winner line is suppressed client-side: no time.
  assert.equal(estimateNarrationMs('Werewolves win.', 'Werewolves win'), 0);
  // Compound dawn line: only the news counts, winner stripped.
  const dawn = estimateNarrationMs(
    'Everyone, open your eyes. Aman was killed in the night. Werewolves win',
    'Werewolves win');
  const dawnNewsOnly = estimateNarrationMs(
    'Everyone, open your eyes. Aman was killed in the night.',
    'Werewolves win');
  assert.equal(dawn, dawnNewsOnly);
  // Tanner winner line IS spoken (no interstitial).
  assert.ok(estimateNarrationMs('Aman the Tanner wins', 'Aman the Tanner wins') > 0);
  // Queue model: back-to-back lines stack; drained queue restarts.
  const room = { phase: 'day', winner: null };
  noteNarration(room, 'Marcus was voted out.', 1000);
  const firstEnd = room.narrationBusyUntil;
  assert.equal(firstEnd, 1000 + voteMs);
  noteNarration(room, 'They walked into a library and shouted quiet.',
    1200);
  assert.ok(room.narrationBusyUntil > firstEnd, 'queued line must stack');
  const stackedEnd = room.narrationBusyUntil;
  noteNarration(room, 'Marcus was voted out.', stackedEnd + 5000);
  assert.equal(room.narrationBusyUntil, stackedEnd + 5000 + voteMs);
  // Spiel scheduled at queue drain; trailing announcement pushes it.
  const over = { phase: 'over', winner: 'Werewolves win' };
  noteNarration(over, 'Marcus was voted out.', 10000);
  assert.equal(endSpielAt(over, 10000), 10000 + voteMs);
  noteNarration(over, 'They walked into a library and shouted quiet.', 10500);
  assert.ok(endSpielAt(over, 10500) > 10000 + voteMs,
    'trailing story must push the spiel later');
  // No narration queued: short hold only, never forever.
  const quiet = { phase: 'over', winner: 'Villagers win' };
  assert.equal(endSpielAt(quiet, 50000), 50350);
  // Leaving 'over' clears the schedule for the next game.
  quiet.phase = 'lobby';
  assert.equal(endSpielAt(quiet, 51000), null);
  assert.equal(quiet.endSpielAt, null);
});
