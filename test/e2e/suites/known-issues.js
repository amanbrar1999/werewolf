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

test('known-issues', 'KI-15 terrorist explodes when shot by hunter / broken heart',
  { knownIssue: 'KI-15' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'hunter'),
      seat('villager', 'terrorist'), ...villagers(5)], { phase: 'day', nightNumber: 1 });
    await g.voteOut('P2'); // hunter P2 shoots first living (P1) by driver default
    // Direct: hunter shot on terrorist via resolveDeaths chain.
    const g2 = Game.create([seat('werewolf'), seat('villager', 'hunter'),
      seat('villager', 'terrorist'), ...villagers(5)], { phase: 'day', nightNumber: 1 });
    const deaths = g2.engine.resolveDeaths(g2.room,
      [{ id: g2.player('P2').id, cause: 'Village vote', message: false }]);
    await g2.waitFor(x => x.room.pendingHunter, 'hunter pending');
    g2.act('P2', 'hunter', { targetName: 'P3' });
    await deaths;
    assert.deepEqual(g2.deadNames().sort(), ['P1', 'P2', 'P3', 'P4'],
      'terrorist shot by hunter did not explode (card: dies by any means)');
    void g;
  });

test('known-issues', 'KI-16 two vampires: both drains stick; drained witch cannot act',
  { knownIssue: 'KI-16' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
      seat('villager', 'vishvampire'), seat('villager', 'seer'),
      seat('villager', 'bodyguard'), ...villagers(4)]);
    await g.runNight({ wolfTarget: 'P8', copyTarget: 'P3',
      targets: { vishvampire: 'P4', seer: 'P1', bodyguard: 'P9' } });
    // Night 2: copy drains seer P4 (order 6), original drains bodyguard
    // P5 (order 7) overwriting drainedId. Both should be blocked.
    await g.runNight({ wolfTarget: 'P4',
      onStep: async step => {
        if (step === 'vyshnanator') { g.act('P2', 'power', { targetName: 'P4' }); g.act('P2', 'done'); return true; }
        if (step === 'vishvampire') { g.act('P3', 'power', { targetName: 'P5' }); g.act('P3', 'done'); return true; }
        return false;
      },
      targets: { seer: 'P1', bodyguard: 'P4' } });
    assert.ok(g.player('P4').alive,
      'copy drain overwritten by original: bodyguard protected / seer read');
    assert.equal(g.player('P4').readings.length, 1, 'drained seer read on night 2');
  });

test('known-issues', 'KI-16b drained witch cannot kill or save (server-side)',
  { knownIssue: 'KI-16' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'vishvampire'),
      seat('villager', 'witch'), ...villagers(5)]);
    await g.runNight({ wolfTarget: 'P7', targets: { vishvampire: 'P3' },
      onStep: async step => {
        if (step !== 'witch') return false;
        // Raw socket action, as a stale/modified client could send; the
        // real UI hides the panel but the server is authoritative.
        g.act('P3', 'witch', { value: 'kill', targetName: 'P6' });
        g.act('P3', 'done');
        return true;
      } });
    assert.ok(g.player('P6').alive, 'drained witch kill landed');
    assert.equal(g.player('P3').witchUsed, false);
  });

test('known-issues', 'KI-17 vyshnanator copies only on first night (no retry on blank/skip)',
  { knownIssue: 'KI-17' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
      seat('villager', 'seer'), ...villagers(5)]);
    await g.runNight({ wolfTarget: 'P7', copyTarget: 'P4', targets: { seer: 'P1' } });
    assert.match(g.player('P2').seen, /no power/);
    await g.runNight({ wolfTarget: 'P8', targets: { seer: 'P1' },
      onStep: async step => {
        if (step !== 'vyshnanator') return false;
        g.act('P2', 'power', { targetName: 'P3' }); // re-copy attempt night 2
        g.act('P2', 'done');
        return true;
      } });
    assert.equal(g.player('P2').power, 'vyshnanator',
      'vyshnanator re-copied on night 2 after copying a powerless player');
  });

test('known-issues', 'KI-18 pied piper + one other player: night can complete',
  { knownIssue: 'KI-18' }, async () => {
    const g = Game.create([seat('werewolf'), seat('piedpiper'), seat('villager'),
      seat('villager')], { phase: 'day', nightNumber: 2 });
    g.player('P3').alive = false; g.player('P4').alive = false;
    g.update(g.room);
    await g.runNight({ wolfTarget: 'P2', targets: { piedpiper: ['P1', 'P1'] } });
    assert.notEqual(g.room.phase, 'night', 'piper step hung with one other player');
  });

test('known-issues', 'KI-19 sick wolves do not wound tough girl',
  { knownIssue: 'KI-19' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'diseased'),
      seat('villager', 'toughgirl'), ...villagers(5)]);
    await g.runNight({ wolfTarget: 'P2' });
    await g.runNight({ wolfTarget: 'P3' }); // sick night
    assert.ok(g.player('P3').alive);
    await g.runNight({ wolfTarget: 'P6' });
    assert.ok(g.player('P3').alive,
      'tough girl died of a wound from the sick night attack that never landed');
  });

test('known-issues', 'KI-20 silencer-copy death does not resurrect cancelled silence',
  { knownIssue: 'KI-20' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'vyshnanator'),
      seat('villager', 'silencer'), ...villagers(6)]);
    await g.runNight({ wolfTarget: 'P8', copyTarget: 'P3',
      targets: { silencer: 'P6' },
      onStep: async step => {
        if (step !== 'vyshnanator') return false;
        // Night 1 driver handles copy; this hook only fires night 2+.
        return false;
      } });
    // Night 2: copy silences P5, original silences P6, wolves kill original.
    await g.runNight({ wolfTarget: 'P3',
      onStep: async step => {
        if (step === 'vyshnanator') { g.act('P2', 'power', { targetName: 'P5' }); return true; }
        if (step === 'silencer') { g.act('P3', 'power', { targetName: 'P6' }); return true; }
        return false;
      } });
    assert.equal(g.stateOf('P5').me.silenced, true, 'copy silence lost');
    assert.equal(g.stateOf('P6').me.silenced, false,
      'dead original silencer silence resurrected via stale silencedId');
  });

test('known-issues', 'KI-21 raven mark is not visible before dawn; zero-yes cannot eliminate',
  { knownIssue: 'KI-21' }, async () => {
    const g = Game.create([seat('werewolf'), seat('villager', 'raven'), ...villagers(4)]);
    let markAtNight = 'unset';
    await g.runNight({ wolfTarget: 'P6', targets: { raven: 'P3' },
      onStep: async step => {
        if (step === 'raven') return false;
        return false;
      } });
    markAtNight = g.stateOf('P3').ravenMark;
    assert.ok(markAtNight, 'mark missing at dawn (sanity)');
    // The leak: snapshots emitted during the night already carried it.
    const nightStates = g.client('P3').socket.events
      .filter(e => e.event === 'state' && e.payload.phase === 'night');
    assert.ok(nightStates.every(s => !s.payload.ravenMark),
      'raven mark leaked to all players during the night, before dawn');
  });

test('known-issues', 'KI-22 lovers precedence over pied piper; knight revenge vs parity',
  { knownIssue: 'KI-22' }, async () => {
    const g = Game.create([seat('piedpiper'), seat('villager'), seat('villager'),
      seat('villager')], { phase: 'day', nightNumber: 3 });
    g.room.lovers = [g.player('P1').id, g.player('P2').id];
    g.room.charmed = [g.player('P2').id];
    g.player('P3').alive = false; g.player('P4').alive = false;
    g.engine.checkWin(g.room);
    assert.equal(g.room.winner, 'Lovers win',
      'piper win checked before lovers despite stated precedence');
  });

test('known-issues', 'KI-23 copied restricted powers respect allegiance rules',
  { knownIssue: 'KI-23' }, async () => {
    // Werewolf copies Shyamster -> learns Tanner identity (villager-only card).
    const g = Game.create([seat('werewolf', 'vyshnanator'), seat('villager', 'shyamster'),
      seat('tanner'), ...villagers(4)]);
    await g.runNight({ wolfTarget: 'P6', copyTarget: 'P2' });
    assert.equal(g.stateOf('P1').me.tannerId, undefined,
      'werewolf copy of shyamster learned the tanner identity');
  });
