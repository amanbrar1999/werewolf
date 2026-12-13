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

test('timing', 'medium step pause is longer but still sampled', () => {
  const { sampleMediumStepPause } = productionUtil();
  const rand = rng(20261213);
  const samples = Array.from({ length: 2000 }, () => sampleMediumStepPause(rand));
  assert.ok(samples.every(ms => ms >= 8000 && ms <= 15000),
    `medium pause outside 8-15s: ${Math.min(...samples)}-${Math.max(...samples)}`);
  assert.ok(new Set(samples).size > 1000, 'medium durations look fixed');
});
