'use strict';
// Session lifecycle: reconnect, restart/end mid-night, spectator,
// play-by-play compaction, state reset between games.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers, tick } = require('../harness');
const { compactEvents } = require('../../../server/log');

test('session', 'round-table seating: leader moveSeat steps reorder, non-leader cannot', async () => {
  const g = new Game();
  const host = g.connect('Ana');
  for (const name of ['Ben', 'Cid', 'Dee', 'Eli']) g.connect(name, host.reply.code);
  const order = () => [...g.room.players].sort((a, b) => a.seat - b.seat)
    .map(p => p.name).join(',');
  assert.equal(order(), 'Ana,Ben,Cid,Dee,Eli');
  // Drag Eli from seat 5 to seat 2: three moveSeat steps, as the
  // round-table client sends them.
  for (let i = 0; i < 3; i++) g.act('Ana', 'moveSeat', { targetName: 'Eli', value: -1 });
  assert.equal(order(), 'Ana,Eli,Ben,Cid,Dee');
  g.act('Ben', 'moveSeat', { targetName: 'Ben', value: 1 }); // non-leader rejected
  assert.equal(order(), 'Ana,Eli,Ben,Cid,Dee');
  // Seats stay a permutation of 0..n-1 and every view agrees.
  assert.deepEqual(g.stateOf('Cid').players.map(p => p.seat).sort(), [0, 1, 2, 3, 4]);
  g.assertNoViolations();
});

test('session', 'reconnect by token and by name (case-insensitive); stale socket powerless', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(4)]);
  const token = g.clients[1].reply.token;
  const byToken = g.connect('P2', g.room.code, token);
  assert.equal(byToken.reply.error, undefined);
  assert.equal(g.player('P2').socket, byToken.socket.id);
  // Old socket can no longer act.
  const old = g.clients[1];
  old.socket.emitFromClient('act', { type: 'ready' });
  assert.equal(g.player('P2').ready, false);
  const byName = g.connect('p2', g.room.code);
  assert.equal(byName.reply.error, undefined);
  assert.equal(g.player('P2').socket, byName.socket.id);
  assert.equal(g.room.players.length, 6, 'reconnect created a new seat');
  g.assertNoViolations();
});

test('session', 'leader restart mid-night returns to lobby; stale night cannot advance new game', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(4)]);
  for (const c of g.clients) g.act(c.name, 'ready');
  await g.waitStep('wolves');
  g.act('P1', 'restart');
  assert.equal(g.room.phase, 'lobby');
  await tick(50);
  assert.equal(g.room.phase, 'lobby', 'stale night resumed after restart');
  assert.equal(g.room.nightNumber, 0);
  g.assertNoViolations();
});

test('session', 'leader end game mid-night reveals summary; again resets to lobby', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(4)]);
  for (const c of g.clients) g.act(c.name, 'ready');
  await g.waitStep('wolves');
  g.act('P2', 'endGame'); // non-host rejected
  assert.equal(g.room.phase, 'night');
  g.act('P1', 'endGame');
  assert.equal(g.room.phase, 'over');
  assert.ok(g.stateOf('P3').gameSummary.cards.length === 6);
  assert.ok(g.stateOf('P3').players.every(p => p.cards), 'cards not revealed at end');
  g.act('P1', 'again');
  assert.equal(g.room.phase, 'lobby');
  await tick(30);
  assert.equal(g.room.phase, 'lobby');
  g.assertNoViolations();
});

test('session', 'dead spectator sees all cards + compacted events; alive sees neither', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(5)]);
  await g.runNight({ wolfTarget: 'P4', targets: { seer: 'P1' } });
  const dead = g.stateOf('P4');
  assert.ok(dead.spectate, 'dead player has no spectate payload');
  assert.equal(dead.spectate.cards.find(c => c.name === 'P1').allegiance, 'werewolf');
  assert.equal(g.stateOf('P5').spectate, undefined);
  assert.equal(g.stateOf('P5').gameSummary, undefined);
  g.assertNoViolations();
});

test('session', 'play-by-play compaction keeps deaths/votes/wins, drops routine calls', async () => {
  const events = [
    { text: 'Night 1 begins.' },
    { text: 'Night 1: Seer were called; the role step was given its full pause.' },
    { text: 'Night 1: Seer P2 checked P1: P1 is a werewolf.' },
    { text: 'Night 1: Bodyguard P3 protected P4 from the werewolves.' },
    { text: 'P4 died from Werewolf attack.' },
    { text: 'Day 1: P1 was voted out (4 Yes of 6 weighted votes).' },
    { text: 'Day 1: P2 voted Yes on P1.' },
    { text: 'Villagers win.' },
    { text: 'Day 1: No Bear growl was heard.' },
  ];
  const kept = compactEvents(events).map(e => e.text);
  assert.deepEqual(kept, [
    'P4 died from Werewolf attack.',
    'Day 1: P1 was voted out (4 Yes of 6 weighted votes).',
    'Villagers win.',
  ]);
});

test('session', 'once-per-game flags reset on redeal (witch/cutthroat/vishvegas/binillionaire)', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'witch'),
    seat('villager', 'cutthroat'), seat('villager', 'binibro'),
    seat('villager', 'binillionaire'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P7', witch: 'save' });
  assert.equal(g.player('P2').witchUsed, true);
  g.player('P4').binibroUsed = true;
  g.player('P5').binillionaireUsed = true;
  g.act('P3', 'cutthroat', { targetName: 'P2' });
  await g.waitFor(x => !x.player('P2').alive, 'cutthroat kill');
  // Restart and redeal through the real start handler with same deck.
  g.act('P1', 'restart');
  assert.equal(g.room.phase, 'lobby');
  const { reply } = g.act('P1', 'start');
  assert.equal(reply(), undefined, reply());
  for (const p of g.room.players) {
    assert.equal(p.witchUsed, false, `${p.name} witchUsed survived redeal`);
    assert.equal(p.cutthroatUsed, false, `${p.name} cutthroatUsed survived redeal`);
    assert.equal(p.binibroUsed || false, false, `${p.name} binibroUsed survived redeal`);
    assert.equal(p.binillionaireUsed || false, false,
      `${p.name} binillionaireUsed survived redeal`);
  }
  g.assertNoViolations();
});

test('session', 'restart during hunter-pending does not resurrect deaths into lobby', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'hunter'), ...villagers(5)],
    { phase: 'day', nightNumber: 1 });
  const vote = g.voteOut('P2'); // hunter pending inside voteOut driver
  await g.waitFor(x => x.room.pendingHunter, 'hunter pending', 2000).catch(() => {});
  g.act('P1', 'restart');
  await vote.catch(() => {});
  await tick(30);
  assert.equal(g.room.phase, 'lobby');
  assert.ok(g.room.players.every(p => p.alive), 'lobby players not restored alive');
});

test('session', 'ready status visible to everyone during reveal (mixed ready states)', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'seer'), ...villagers(4)]);
  assert.equal(g.room.phase, 'reveal');
  g.act('P1', 'ready');
  g.act('P3', 'ready');
  // Every player's payload lists who has and has not readied up,
  // so the leader (and everyone) can see who is holding things up.
  for (const viewer of ['P1', 'P2', 'P6']) {
    const players = g.stateOf(viewer).players;
    const readyNames = players.filter(p => p.ready).map(p => p.name).sort();
    const waitingNames = players.filter(p => !p.ready).map(p => p.name).sort();
    assert.deepEqual(readyNames, ['P1', 'P3'], `${viewer} cannot see who is ready`);
    assert.deepEqual(waitingNames, ['P2', 'P4', 'P5', 'P6'], `${viewer} cannot see who is not ready`);
  }
  assert.equal(g.room.phase, 'reveal', 'night started before everyone readied');
  g.assertNoViolations();
});

test('session', 'leave lobby: seat removed, leadership passes, last out closes, mid-game rejected', async () => {
  const g = new Game();
  const host = g.connect('P1');
  g.connect('P2', host.reply.code);
  g.connect('P3', host.reply.code);
  assert.equal(g.room.phase, 'lobby');
  // Non-leader leaves: seat closes up.
  g.act('P2', 'leave');
  assert.deepEqual(g.room.players.map(p => p.name), ['P1', 'P3']);
  assert.deepEqual(g.room.players.map(p => p.seat), [0, 1]);
  assert.equal(g.stateOf('P3').players.length, 2);
  // Leader leaves: leadership passes to next player.
  g.act('P1', 'leave');
  assert.deepEqual(g.room.players.map(p => p.name), ['P3']);
  assert.equal(g.stateOf('P3').me.host, true, 'leadership did not pass');
  // Leaver can rejoin by name while setup lasts (fresh seat).
  const back = g.connect('P1', host.reply.code);
  assert.equal(back.reply.error, undefined);
  assert.deepEqual(g.room.players.map(p => p.name), ['P3', 'P1']);
  // Last players out closes the lobby.
  g.act('P3', 'leave');
  back.socket.emitFromClient('act', { type: 'leave' }, () => {});
  assert.equal(g.rooms.size, 0, 'empty lobby not closed');
  g.assertNoViolations();

  // Mid-game leave is rejected (lobby only).
  const g2 = Game.create([seat('werewolf'), ...villagers(4)]);
  let reply;
  g2.client('P2').socket.emitFromClient('act', { type: 'leave' }, r => { reply = r; });
  assert.match(reply.error, /only leave during setup/);
  assert.equal(g2.room.players.length, 5);
  g2.assertNoViolations();
});

test('session', 'open lobbies: listed in setup, gone after start/stale, join via listing, code join unchanged', async () => {
  const g = new Game();
  const host = g.connect('Ana');
  g.connect('Ben', host.reply.code);
  const watcher = g.spectate(host.reply.code);
  const list = () => {
    let out;
    watcher.socket.emitFromClient('listLobbies', r => { out = r; });
    return out;
  };
  let listed = list();
  assert.equal(listed.length, 1);
  const ana = listed[0];
  assert.deepEqual(Object.keys(ana).sort(), ['code', 'host', 'players'],
    'listing exposes more than host/count/code');
  assert.equal(ana.host, 'Ana');
  assert.equal(ana.players, 2);
  assert.equal(ana.code, host.reply.code);
  // Join via the listing handle.
  const dee = g.connect('Dee', ana.code);
  assert.equal(dee.reply.error, undefined);
  assert.equal(list()[0].players, 3);
  // Code join still works exactly as before.
  const eli = g.connect('Eli', host.reply.code);
  assert.equal(eli.reply.error, undefined);
  // Started game disappears from the list.
  g.room.phase = 'reveal';
  assert.equal(list().length, 0, 'started lobby still listed');
  g.room.phase = 'lobby';
  // Abandoned lobby (idle > 2h) is hidden, but code join still works.
  g.room.lastActivity = Date.now() - 3 * 60 * 60 * 1000;
  assert.equal(list().length, 0, 'stale lobby still listed');
  const fay = g.connect('Fay', host.reply.code);
  assert.equal(fay.reply.error, undefined, 'code join broke for stale lobby');
  // Empty/closed lobby is not listed.
  for (const name of ['Ana', 'Ben', 'Dee', 'Eli', 'Fay']) g.act(name, 'leave');
  assert.equal(g.rooms.size, 0);
  assert.equal(list().length, 0);
  g.assertNoViolations();
});

test('session', 'leader remove-player: setup only, leader only, kicked client cleared, may rejoin', async () => {
  const g = new Game();
  const host = g.connect('Ana');
  g.connect('Ben', host.reply.code);
  const cid = g.connect('Cid', host.reply.code);
  g.connect('Dee', host.reply.code);
  const actReply = (client, fields) => {
    let reply;
    client.socket.emitFromClient('act', fields, r => { reply = r; });
    return reply;
  };
  // Non-leader cannot remove.
  let reply = actReply(g.client('Ben'),
    { type: 'removePlayer', target: g.player('Cid').id });
  assert.match(reply.error, /Only the party leader/);
  assert.equal(g.room.players.length, 4);
  // Leader cannot remove themself (leave covers that).
  reply = actReply(host, { type: 'removePlayer', target: g.player('Ana').id });
  assert.match(reply.error, /not in this lobby/);
  assert.equal(g.room.players.length, 4);
  // Leader removes Cid: seat closes up, Cid's client is told.
  reply = actReply(host, { type: 'removePlayer', target: g.player('Cid').id });
  assert.equal(reply, undefined);
  assert.deepEqual(g.room.players.map(p => p.name), ['Ana', 'Ben', 'Dee']);
  assert.deepEqual(g.room.players.map(p => p.seat), [0, 1, 2]);
  assert.ok(cid.socket.events.some(e => e.event === 'removed'),
    'kicked client not notified');
  // Kicked socket can no longer act.
  reply = actReply(cid, { type: 'ready' });
  assert.match(reply.error, /removed/);
  // No ban: Cid may rejoin with the same name while setup lasts.
  const back = g.connect('Cid', host.reply.code);
  assert.equal(back.reply.error, undefined);
  assert.deepEqual(g.room.players.map(p => p.name), ['Ana', 'Ben', 'Dee', 'Cid']);
  g.assertNoViolations();

  // Cannot remove after the game starts.
  const g2 = Game.create([seat('werewolf'), ...villagers(4)]);
  let reply2;
  g2.client('P1').socket.emitFromClient('act',
    { type: 'removePlayer', target: g2.player('P2').id }, r => { reply2 = r; });
  assert.match(reply2.error, /only remove players during setup/);
  assert.equal(g2.room.players.length, 5);
  g2.assertNoViolations();
});
