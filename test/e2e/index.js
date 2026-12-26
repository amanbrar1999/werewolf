#!/usr/bin/env node
'use strict';
// Comprehensive permutation e2e framework. See test/e2e/README.md.
//   node test/e2e/index.js [--suite detectors] [--filter drained] [--list]
//   FUZZ_GAMES=500 node test/e2e/index.js --suite fuzz
// Known-issue tests encode desired behavior and are expected to fail;
// they never justify changing game code without Aman's go-ahead.
require('./suites/deal');
require('./suites/detectors');
require('./suites/powers');
require('./suites/deaths');
require('./suites/death-stories');
require('./suites/wins');
require('./suites/sleeping');
require('./suites/draft');
require('./suites/single-role');
require('./suites/voting');
require('./suites/interactions');
require('./suites/session');
require('./suites/spectator');
require('./suites/client');
require('./suites/timing');
require('./suites/fuzz');
require('./suites/known-issues');

const { run } = require('./runner');
const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : '';
};
run({
  filter: opt('filter'), suite: opt('suite'),
  listOnly: args.includes('--list'),
}).then(code => process.exit(code));
