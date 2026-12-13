'use strict';
// Minimal deterministic test registry/runner for the permutation framework.
//
// Why not node:test? We need three things it doesn't give us cleanly:
//   * strict expected-failure ("known issue") tests — a test that starts
//     PASSING must fail the run (XPASS) so the known-issue list can't rot;
//   * a coverage/issue report at the end (counts by suite, known issues);
//   * --filter / --suite / --list for iterating on one permutation family.
// A test is: test(suite, name, fn) or test(suite, name, {knownIssue}, fn).
// knownIssue tests encode DESIRED behavior; they are expected to fail today
// and are never a reason to change game code without Aman's go-ahead.

const tests = [];
function test(suite, name, opts, fn) {
  if (typeof opts === 'function') { fn = opts; opts = {}; }
  tests.push({ suite, name, fn, knownIssue: opts.knownIssue || null, skip: opts.skip || null, timeoutMs: opts.timeoutMs });
}

// Seeded RNG (mulberry32) so fuzz failures reproduce from the printed seed.
function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];
function shuffle(rand, arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Greedy pairwise (2-wise) covering array: given factors {name: [levels]},
// return rows (objects) such that every pair of levels across every pair of
// factors appears in at least one row. Full cross-product of ~30 powers x
// allegiances x targets x timing is infeasible; pairwise + targeted
// scenarios + fuzz is the combinatorial strategy (see README).
function pairwise(factors) {
  const names = Object.keys(factors);
  const uncovered = new Set();
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++)
      for (const a of factors[names[i]])
        for (const b of factors[names[j]])
          uncovered.add(`${names[i]}=${a}|${names[j]}=${b}`);
  const rows = [];
  const rand = rng(0xC0FFEE);
  while (uncovered.size) {
    let best = null; let bestScore = -1;
    for (let attempt = 0; attempt < 200; attempt++) {
      const row = Object.fromEntries(names.map(n => [n, pick(rand, factors[n])]));
      let score = 0;
      for (let i = 0; i < names.length; i++)
        for (let j = i + 1; j < names.length; j++)
          if (uncovered.has(`${names[i]}=${row[names[i]]}|${names[j]}=${row[names[j]]}`)) score++;
      if (score > bestScore) { bestScore = score; best = row; }
    }
    rows.push(best);
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++)
        uncovered.delete(`${names[i]}=${best[names[i]]}|${names[j]}=${best[names[j]]}`);
  }
  return rows;
}

async function run({ filter = '', suite = '', listOnly = false, timeoutMs = 15000 } = {}) {
  const selected = tests.filter(t =>
    (!suite || t.suite === suite) &&
    (!filter || `${t.suite} ${t.name}`.toLowerCase().includes(filter.toLowerCase())));
  if (listOnly) {
    for (const t of selected) console.log(`${t.suite} :: ${t.name}${t.knownIssue ? ` [known issue ${t.knownIssue}]` : ''}`);
    console.log(`\n${selected.length} tests`);
    return 0;
  }
  const started = Date.now();
  let pass = 0; let fail = 0; let xfail = 0; let xpass = 0; let skipped = 0;
  const failures = []; const bySuite = new Map();
  for (const t of selected) {
    const stat = bySuite.get(t.suite) || { pass: 0, fail: 0, xfail: 0, skip: 0 };
    bySuite.set(t.suite, stat);
    if (t.skip) { skipped++; stat.skip++; continue; }
    let error = null;
    try {
      await Promise.race([
        t.fn(),
        new Promise((_, reject) => setTimeout(
          () => reject(new Error(`test timed out after ${t.timeoutMs || timeoutMs}ms (possible night hang)`)), t.timeoutMs || timeoutMs)),
      ]);
    } catch (e) { error = e; }
    if (!error && !t.knownIssue) { pass++; stat.pass++; }
    else if (!error && t.knownIssue) {
      xpass++; stat.fail++;
      failures.push({ t, error: new Error(`XPASS: known issue ${t.knownIssue} now passes — remove the marker and update KNOWN_ISSUES.md`) });
    } else if (error && t.knownIssue) { xfail++; stat.xfail++; }
    else { fail++; stat.fail++; failures.push({ t, error }); }
  }
  for (const { t, error } of failures)
    console.log(`\n✗ ${t.suite} :: ${t.name}\n  ${String(error.stack || error).split('\n').slice(0, 6).join('\n  ')}`);
  console.log('\n— by suite —');
  for (const [name, s] of [...bySuite].sort())
    console.log(`  ${name.padEnd(16)} pass ${String(s.pass).padStart(4)}  fail ${s.fail}  known-issue ${s.xfail}  skip ${s.skip}`);
  console.log(`\n${pass} passed, ${fail} failed, ${xfail} known-issue (expected fail), ${xpass} unexpected pass, ${skipped} skipped — ${selected.length} tests in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return (fail || xpass) ? 1 : 0;
}

module.exports = { test, run, rng, pick, shuffle, pairwise, tests };
