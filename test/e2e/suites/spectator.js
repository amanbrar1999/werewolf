'use strict';
// Public spectator / TV mode: join by lobby code with no seat, public
// information only during play; at game over the TV reveals
// everything (all cards + secret play-by-play, Aman 2026-12-13).
// Every spectator payload emitted during these scenarios is
// deep-scanned by checkSpectatorInvariants (harness emit hook):
// allegiance/power/private fields forbidden before 'over', ids/tokens
// forbidden always.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers, tick } = require('../harness');

test('spectator', 'TV joins the lobby by code with no seat and cannot act', async () => {
  const g = new Game();
  const host = g.connect('Ana');
  g.connect('Ben', host.reply.code);
  g.connect('Cid', host.reply.code);
  g.connect('Dee', host.reply.code);

  const badCode = g.spectate('ZZZZ');
  assert.equal(badCode.reply.error, 'No lobby has that code.');
  const empty = g.spectate('');
  assert.ok(empty.reply.error);

  const tv = g.spectate(host.reply.code.toLowerCase());
  assert.equal(tv.reply.error, undefined);
  assert.equal(tv.reply.spectator, true);
  assert.equal(g.room.players.length, 4, 'spectator took a seat');
  const state = g.spectatorState(tv);
  assert.equal(state.spectator, true);
  assert.equal(state.phase, 'lobby');
  assert.equal(state.code, host.reply.code);
  assert.deepEqual(state.players.map(p => p.name), ['Ana', 'Ben', 'Cid', 'Dee']);
  assert.deepEqual(state.players.map(p => p.seat), [0, 1, 2, 3]);
  assert.equal(state.players[0].leader, true);

  // Every action type is rejected and changes nothing.
  for (const type of ['start', 'settings', 'ready', 'nominate', 'second',
    'vote', 'pick', 'power', 'restart', 'endGame', 'again', 'moveSeat']) {
    const { reply } = g.spectatorAct(tv, type, { value: {} });
    assert.equal(reply()?.error, 'Spectators cannot act.', `${type} not rejected`);
  }
  assert.equal(g.room.phase, 'lobby');
  assert.equal(g.room.players.length, 4);
  g.assertNoViolations();
});

test('spectator', 'spectator does not block the ready check', async () => {
  const g = new Game();
  const host = g.connect('Ana');
  for (const name of ['Ben', 'Cid', 'Dee']) g.connect(name, host.reply.code);
  const tv = g.spectate(host.reply.code);
  g.act('Ana', 'start');
  assert.equal(g.room.phase, 'reveal');
  let state = g.spectatorState(tv);
  assert.equal(state.phase, 'reveal');
  assert.ok(state.players.every(p => p.ready === false));
  g.act('Ana', 'ready'); g.act('Ben', 'ready'); g.act('Cid', 'ready');
  state = g.spectatorState(tv);
  assert.equal(state.players.filter(p => p.ready).length, 3);
  assert.equal(g.room.phase, 'reveal', 'night started before everyone was ready');
  // A spectator "ready" must not complete the check.
  g.spectatorAct(tv, 'ready');
  assert.equal(g.room.phase, 'reveal');
  g.act('Dee', 'ready');
  await g.waitPhase('night');
  state = g.spectatorState(tv);
  assert.equal(state.phase, 'night');
  assert.equal(state.nightNumber, 1);
  g.act('Ana', 'restart'); // stop the night driver
  await tick(3);
  assert.equal(g.spectatorState(tv).phase, 'lobby',
    'spectator should follow the game back to the lobby');
  assert.equal(g.spectatorState(tv).narratorPrompt, null);
  g.assertNoViolations();
});

test('spectator', 'public-only during play, full reveal at game over', async () => {
  // P1 wolf; P2 Seer; P3 Raven; P4 Binillionaire; P5-P7 villagers.
  const g = Game.create([
    seat('werewolf'), seat('villager', 'seer'), seat('villager', 'raven'),
    seat('villager', 'binillionaire'), ...villagers(3),
  ]);
  const tv = g.spectate(g.room.code);
  assert.equal(g.spectatorState(tv).phase, 'reveal');

  await g.runNight({
    wolfTarget: 'P7',
    targets: { seer: 'P1', raven: 'P1' },
  });
  assert.equal(g.room.phase, 'day');
  // The narrator prompts the room heard were shown on the TV, and the
  // Raven mark stayed hidden until dawn.
  const prompts = g.spectatorStates(tv).map(s => s.narratorPrompt).filter(Boolean);
  assert.ok(prompts.some(t => t.includes('Werewolves, open your eyes')),
    `wolf prompt missing from TV: ${prompts.join(' | ')}`);
  assert.ok(prompts.some(t => t.includes('P7 was killed in the night')),
    'dawn announcement missing from TV');
  // TV headline (Aman, Dec 13): the dawn announcement is the big
  // sentence and persists — the death story queued behind it overwrites
  // narratorPrompt, so the announcement needs its own field or the TV
  // only ever shows the narrator's fixed dictation lines.
  let dawnState = g.spectatorState(tv);
  assert.ok(dawnState.announcement?.includes('P7 was killed in the night'),
    `TV headline missing dawn death: ${dawnState.announcement}`);
  assert.ok(dawnState.announcement.includes('The Raven marked P1'),
    `TV headline missing Raven mark: ${dawnState.announcement}`);
  assert.notEqual(dawnState.narratorPrompt, dawnState.announcement,
    'death story should be the narrator line, announcement the headline');
  for (const s of g.spectatorStates(tv).filter(s => s.phase === 'night'))
    assert.deepEqual(s.ravenMarks, [], 'raven mark shown during the night');
  let state = g.spectatorState(tv);
  assert.equal(state.phase, 'day');
  assert.equal(state.nightNumber, 1);
  assert.deepEqual(state.ravenMarks, [0], 'raven mark on P1 (seat 0) not public at dawn');
  assert.equal(state.players.find(p => p.name === 'P7').alive, false);
  assert.equal(state.players.filter(p => p.alive).length, 6);
  assert.ok(state.log.some(e => e.text.includes('P7 was killed')));
  g.spectatorAct(tv, 'nominate', { target: g.player('P1').id });
  assert.equal(g.room.nominations.length, 0);

  // First vote fails: nomination, defense, ballots, revealed breakdown.
  g.act('P2', 'nominate', { targetName: 'P5' });
  state = g.spectatorState(tv);
  assert.deepEqual(state.nominations, [{ target: 4, by: 1 }]);
  g.act('P3', 'second', { targetName: 'P5' });
  state = g.spectatorState(tv);
  assert.equal(state.phase, 'vote');
  assert.equal(state.nomination.started, false, 'defense phase not shown');
  assert.equal(state.nomination.target, 4);
  assert.equal(state.nomination.secondedBy, 2);
  g.spectatorAct(tv, 'startVote');
  assert.equal(g.room.nomination.started, false, 'spectator opened the vote');
  g.act('P1', 'startVote'); // host opens ballots after the defense
  state = g.spectatorState(tv);
  assert.equal(state.nomination.started, true);
  assert.equal(state.nomination.cast, 0);
  assert.equal(state.nomination.eligible, 6);
  g.act('P2', 'vote', { value: true });
  await tick(2);
  state = g.spectatorState(tv);
  assert.equal(state.nomination.cast, 1, 'ballot progress not shown');
  g.spectatorAct(tv, 'vote', { value: true });
  assert.equal(Object.keys(g.room.nomination.votes).length, 1,
    'spectator ballot was counted');
  for (const name of ['P1', 'P3', 'P4', 'P5', 'P6'])
    g.act(name, 'vote', { value: false });
  await tick(5);
  assert.equal(g.room.phase, 'day');
  state = g.spectatorState(tv);
  assert.equal(state.lastVote.target, 'P5');
  assert.equal(state.lastVote.passed, false);
  assert.equal(state.announcement, 'P5 survived the vote.',
    'TV headline should show the vote outcome');
  assert.deepEqual(state.lastVote.yes, ['P2']);
  assert.equal(state.lastVote.targetAllegiance, undefined);
  const logVote = state.log.find(e => e.vote);
  assert.ok(logVote, 'revealed ballots missing from TV log');
  assert.equal(logVote.vote.targetPower, undefined);

  // Second vote eliminates the wolf, with an anonymous bribe: weight is
  // public, the briber never is.
  g.act('P2', 'nominate', { targetName: 'P1' });
  g.act('P3', 'second', { targetName: 'P1' });
  g.act('P1', 'startVote');
  g.act('P4', 'bribe');
  state = g.spectatorState(tv);
  assert.equal(state.nomination.bribeActive, true);
  assert.equal(state.nomination.bribedBy, undefined);
  for (const name of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'])
    g.act(name, 'vote', { value: name !== 'P1' });
  await tick(5);
  assert.equal(g.room.phase, 'over');
  state = g.spectatorState(tv);
  assert.equal(state.winner, 'Villagers win');
  assert.equal(state.announcement, 'P1 was voted out.',
    'TV headline should keep the final vote-out announcement at game over');
  assert.ok(state.publicSummary, 'public summary missing at game over');
  assert.equal(state.publicSummary.winner, 'Villagers win');
  assert.deepEqual(state.publicSummary.deaths.map(d => d.player), ['P7', 'P1']);
  assert.equal(state.publicSummary.ballots.length, 2);
  assert.equal(state.publicSummary.ballots[1].bribeBonus, 2);
  // At game over the TV reveals everything, like the phones.
  assert.ok(g.stateOf('P2').gameSummary);
  assert.ok(state.gameSummary, 'TV full reveal missing at game over');
  assert.deepEqual(
    state.gameSummary.cards.map(c => [c.player, c.allegiance, c.power]),
    [['P1', 'werewolf', null], ['P2', 'villager', 'seer'],
     ['P3', 'villager', 'raven'], ['P4', 'villager', 'binillionaire'],
     ['P5', 'villager', null], ['P6', 'villager', null],
     ['P7', 'villager', null]]);
  assert.ok(state.gameSummary.events.length, 'secret play-by-play missing on TV');
  assert.equal(state.spectate, undefined);
  // ...but nothing secret reached the TV before the game ended.
  for (const s of g.spectatorStates(tv).filter(x => x.phase !== 'over'))
    assert.equal(s.gameSummary, undefined,
      `reveal leaked to TV during ${s.phase}`);
  g.spectatorAct(tv, 'again');
  assert.equal(g.room.phase, 'over', 'spectator reset the game');

  // Explicit deep scan: secret fields forbidden before game over;
  // ids/tokens/live private state forbidden always.
  const preOver = /"(allegiance|power|cards|gameSummary|playByPlay|votes|targetAllegiance|targetPower)":/;
  const always = /"(me|spectate|readings|seen|token|wolf|pick|bribedBy)":/;
  for (const s of g.spectatorStates(tv)) {
    assert.ok(!always.test(JSON.stringify(s)),
      `forbidden field in TV payload (${s.phase}): ${JSON.stringify(s).slice(0, 200)}`);
    if (s.phase !== 'over')
      assert.ok(!preOver.test(JSON.stringify(s)),
        `secret field in TV payload before game over (${s.phase})`);
  }
  const phases = new Set(g.spectatorStates(tv).map(s => s.phase));
  for (const phase of ['reveal', 'night', 'day', 'vote', 'over'])
    assert.ok(phases.has(phase), `TV never saw phase ${phase}`);
  g.assertNoViolations();
});

test('spectator', 'multiple TVs, mid-game join, disconnect and rejoin', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(5)]);
  const tv1 = g.spectate(g.room.code);
  await g.runNight({ wolfTarget: 'P6' });
  assert.equal(g.room.phase, 'day');
  // A second TV can join mid-game and immediately gets public state.
  const tv2 = g.spectate(g.room.code);
  assert.equal(g.spectatorState(tv2).phase, 'day');
  assert.equal(g.spectatorState(tv2).players.find(p => p.name === 'P6').alive, false);
  assert.equal(g.room.players.length, 6);
  // Disconnect removes only that spectator; the other keeps updating.
  tv1.socket.handlers.disconnect();
  assert.equal(g.room.spectators.size, 1);
  g.act('P2', 'nominate', { targetName: 'P1' });
  assert.deepEqual(g.spectatorState(tv2).nominations, [{ target: 0, by: 1 }]);
  const tv1Events = tv1.socket.events.length;
  g.act('P3', 'second', { targetName: 'P1' });
  assert.equal(tv1.socket.events.length, tv1Events,
    'disconnected spectator kept receiving state');
  // Rejoining with the code resumes the public view.
  const tv3 = g.spectate(g.room.code);
  assert.equal(g.spectatorState(tv3).phase, 'vote');
  assert.equal(g.spectatorState(tv3).nomination.started, false);
  g.assertNoViolations();
});

test('spectator', 'a seated player cannot also spectate on the same socket', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(4)]);
  const host = g.client('P1');
  let reply;
  host.socket.emitFromClient('spectate', { code: g.room.code }, r => { reply = r; });
  assert.ok(reply.error, 'seated player was allowed to spectate');
  assert.equal(g.room.spectators?.size || 0, 0);
  // The player is untouched and can still act.
  g.act('P1', 'ready');
  assert.equal(g.player('P1').ready, true);
  g.assertNoViolations();
});
