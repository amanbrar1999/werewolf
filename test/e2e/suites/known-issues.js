'use strict';
// Known-issue tests: desired behavior, expected to FAIL today. Each maps
// to an entry in test/e2e/KNOWN_ISSUES.md with severity + repro + the
// rules question for Aman. Do not fix game code to make these pass
// without his go-ahead; if one starts passing, the runner fails (XPASS)
// so the list gets updated deliberately.
//
// KI-1/KI-2/KI-3/KI-4 live in session.js / interactions.js next to the
// behavior they concern. This file holds the rest. Client-only issues
// that need a browser to reproduce honestly are marked with a source
// contract assertion (the exact condition that must change) plus the
// manual repro in KNOWN_ISSUES.md.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('../runner');
const { Game, seat, villagers, tick } = require('../harness');

const clientSrc = rel => fs.readFileSync(
  path.join(__dirname, '../../../client/src', rel), 'utf8');

test('known-issues', 'KI-5 failed start leaves lobby untouched (no partial deal)',
  { knownIssue: 'KI-5' }, async () => {
    const g = new Game();
    const host = g.connect('P1');
    for (let i = 2; i <= 6; i++) g.connect(`P${i}`, host.reply.code);
    // Lycan needs villager/mason; deck has none -> start must reject.
    g.act('P1', 'settings', { value: { werewolves: 2, tanners: 2, minions: 2,
      piedpiper: 0, masons: 0, firstNightKill: true, powers: { lycan: 1 } } });
    const { reply } = g.act('P1', 'start');
    assert.match(String(reply()), /eligible/);
    assert.equal(g.room.phase, 'lobby');
    assert.ok(g.room.players.every(p => !p.allegiance && !p.power),
      'failed start partially dealt cards into the lobby');
    assert.equal(g.stateOf('P2').me.allegiance, undefined,
      'lobby player can see a dealt allegiance after failed start');
  });

test('known-issues', 'KI-6 copied white wolf can see pack targets on even nights',
  { knownIssue: 'KI-6' }, async () => {
    const g = Game.create([seat('werewolf'), seat('werewolf', 'whitewolf'),
      seat('villager', 'vyshnanator'), ...villagers(5)]);
    await g.runNight({ wolfTarget: 'P7', copyTarget: 'P2', whiteWolf: 'spare' });
    assert.equal(g.player('P3').power, 'whitewolf');
    // Night 2: at the Vyshnanator step the panel lists pack members from
    // the view's wolf flags. A villager copy receives none.
    let wolfFlags = null;
    await g.runNight({ wolfTarget: 'P8', whiteWolf: 'spare',
      onStep: async step => {
        if (step !== 'vyshnanator') return false;
        wolfFlags = g.stateOf('P3').players.filter(p => p.wolf).map(p => p.name);
        g.act('P3', 'done');
        return true;
      } });
    assert.deepEqual(wolfFlags, ['P1', 'P2'],
      'copied white wolf sees an empty pack and cannot choose a target');
    g.assertNoViolations();
  });

test('known-issues', 'KI-7 repeated identical log lines still toast',
  { knownIssue: 'KI-7' }, async () => {
    const { diffToasts } = await import(
      require('node:url').pathToFileURL(
        path.join(__dirname, '../../../client/src/lib/toasts.js')).href);
    const line = 'No Bear growl was heard today.';
    const prev = { code: 'ABCD', players: [], me: { id: 'a', alive: true, readings: [] },
      log: [line] };
    const next = { ...prev, log: [line, line] }; // second dawn, same line
    const toasts = [];
    diffToasts(structuredClone(prev), structuredClone(next), (i, t) => toasts.push(t));
    assert.ok(toasts.includes(line), 'second identical dawn line never toasts');
  });

test('known-issues', 'KI-8 drained vyshnanator gets drained panel (no night stall)',
  { knownIssue: 'KI-8' }, async () => {
    // NightActions remaps the vyshnanator step to the stolen power, but the
    // drained-panel condition compares step to me.power (the stolen id),
    // so a drained copy sees the stolen panel with dead clicks and no Done.
    const src = clientSrc('components/actions/NightActions.jsx');
    assert.match(src, /me\.drained && \(step === me\.power \|\| step === 'vyshnanator'\)/,
      'drained panel condition does not cover the vyshnanator step');
  });

test('known-issues', 'KI-9 two-tap arms reset on phase change / restart',
  { knownIssue: 'KI-9' }, async () => {
    const src = clientSrc('App.jsx');
    assert.match(src, /setArmedNomination\(null\)[\s\S]{0,400}phase|phase[\s\S]{0,400}setArmedNomination\(null\)/,
      'armed nomination is not cleared when phase changes');
  });

test('known-issues', 'KI-10 dead host can reach leader actions from all-information tab',
  { knownIssue: 'KI-10' }, async () => {
    const src = clientSrc('components/Game.jsx');
    assert.doesNotMatch(src, /deadTab === 'all'[\s\S]{0,200}leaderTab/,
      'all-information tab shadows leader actions for a dead host');
  });

test('known-issues', 'KI-11 lobby deck math counts masons',
  { knownIssue: 'KI-11' }, async () => {
    const src = clientSrc('components/Lobby.jsx');
    assert.match(src, /count >= wolves \+ tanners \+ minions \+ piedpiper \+ masons/,
      'villager auto-count note ignores masons');
    assert.match(src, /wolves \+ tanners \+ minions \+ piedpiper \+ masons > count/,
      'over-deck warning ignores masons');
  });

test('known-issues', 'KI-12 shyamster reveal usable during night (leader ruling anytime)',
  { knownIssue: 'KI-12' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'shyamster'),
      seat('tanner'), ...villagers(4)]);
    for (const c of g.clients) g.act(c.name, 'ready');
    await g.waitStep('wolves');
    g.act('P1', 'shyamsterReveal');
    await tick(10);
    assert.match(g.room.winner || '', /Tanner wins/,
      'leader cannot rule shyamster reveal during night phase');
  });

test('known-issues', 'KI-13 lone vytlingwolf ends the game (no targetless wolf night)',
  { knownIssue: 'KI-13' }, async () => {
    // Found by fuzz: sole survivor is a Vytlingwolf. checkWin counts them
    // as a villager for parity (0 effective wolves vs 1 "other" = themself)
    // and w!=0 blocks the village win, so play continues into a wolves
    // step where the only wolf cannot pick themself and no target exists.
    const g = Game.create([seat('werewolf', 'vytlingwolf'), seat('villager'),
      seat('villager'), seat('villager')], { phase: 'day', nightNumber: 3 });
    for (const name of ['P2', 'P3', 'P4']) g.player(name).alive = false;
    g.engine.checkWin(g.room);
    assert.ok(g.room.winner, 'lone vytlingwolf: game does not end');
  });

test('known-issues', 'KI-13b wolves-only endgame with parity path cannot agree a kill',
  { knownIssue: 'KI-13' }, async () => {
    // Two wolves remain, one is King Vraj (parity path, so no wolf win).
    // At night each wolf can only pick the other; agreement is impossible
    // because self-picks are rejected. Night hangs with no legal move.
    const g = Game.create([seat('werewolf', 'villageidiot'), seat('werewolf'),
      seat('villager'), seat('villager')], { phase: 'day', nightNumber: 3 });
    for (const name of ['P3', 'P4']) g.player(name).alive = false;
    g.engine.checkWin(g.room);
    assert.ok(g.room.winner, 'wolves-only endgame does not end');
  });

test('known-issues', 'KI-14 copied power step hangs after original holder dies',
  { knownIssue: 'KI-14' }, async () => {
    // Found by fuzz. Night 1: Vyshnanator copies Raven. Night 2 the
    // original Raven is dead. The Raven step is still called (correct,
    // anti-leak), but the engine's someoneAwake check counts the copy
    // (power === 'raven'), while the copy may only act at the
    // Vyshnanator step — so nobody can close the Raven step. Night hangs.
    const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
      seat('villager', 'raven'), ...villagers(5)]);
    await g.runNight({ wolfTarget: 'P7', copyTarget: 'P3', targets: { raven: 'P5' } });
    assert.equal(g.player('P2').power, 'raven');
    await g.runNight({ wolfTarget: 'P3', targets: { raven: 'P6' } });
    assert.equal(g.room.phase, 'day');
    // Night 3: original Raven dead, copy alive.
    await g.runNight({ wolfTarget: 'P8', targets: { raven: 'P6' } });
    assert.equal(g.room.phase, 'day', 'raven step hung with only the copy alive');
    g.assertNoViolations();
  });
