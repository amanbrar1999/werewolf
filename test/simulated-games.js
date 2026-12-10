const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { io } = require('socket.io-client');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.TEST_PORT || 3137);
const url = `http://127.0.0.1:${port}`;
const serverProcess = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), PROMPT_PAUSE_MS: '2', CLOSE_PROMPT_PAUSE_MS: '2',
    DEAD_ROLE_PAUSE_MS: '2', DEAD_ROLE_JITTER_MS: '1' },
  stdio: 'ignore',
});
const rooms = [];

function waitUntil(predicate, message, timeout = 5000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      try {
        if (predicate()) { clearInterval(timer); resolve(); }
        else if (Date.now() - started > timeout) {
          clearInterval(timer);
          reject(new Error(`Timed out: ${message}`));
        }
      } catch (error) { clearInterval(timer); reject(error); }
    }, 5);
  });
}

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    if (serverProcess.exitCode !== null) throw new Error('Test server exited early.');
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Test server did not start.');
}

async function connectPlayer(name, code = '', token = '') {
  const socket = io(url, { autoConnect: false, reconnection: false, transports: ['websocket'] });
  const player = { name, socket, state: null, states: [], says: [] };
  socket.on('state', state => {
    player.state = state;
    player.states.push(state);
  });
  socket.on('say', text => player.says.push(text));
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
    socket.connect();
  });
  const joined = await new Promise(resolve => {
    socket.emit('join', { name, code, token }, resolve);
  });
  assert.equal(joined.error, undefined, joined.error);
  player.code = joined.code;
  player.token = joined.token;
  await waitUntil(() => player.state !== null, `${name} receives initial state`);
  return player;
}

function act(player, type, fields = {}) {
  player.socket.emit('act', { type, ...fields });
}

function living(room) {
  return room.players[0].state.players.filter(p => p.alive).map(p => p.id);
}

function role(room, id) { return room.roles.get(id); }

function assertNoLeaks(room) {
  for (const player of room.players) {
    const state = player.state;
    if (!state) continue;
    assert.equal(state.phase === 'over', false, 'use a separate end-state assertion');
    for (const p of state.players) {
      assert.equal(p.allegiance, undefined, 'other players’ allegiance leaked');
      assert.equal(p.power, undefined, 'other players’ power leaked');
      assert.equal(p.cards, undefined, 'cards leaked before game end');
      if (role(room, player.state.me.id) !== 'werewolf') assert.notEqual(p.wolf, true, 'wolf list leaked');
      if (role(room, player.state.me.id) !== 'werewolf' || state.step !== 'wolves')
        assert.equal(p.pick, undefined, 'wolf picks leaked out of turn');
    }
    assert.equal(state.nomination?.votes, undefined, 'other votes leaked');
    for (const p of state.players) {
      if (p.id !== player.id) assert.equal(p.seen, undefined, 'Seer result leaked');
    }
    if (player.state.me.power !== 'masons') assert.equal(player.state.me.masons, undefined, 'Mason identities leaked');
  }
}

async function makeRoom(count, tanners, prefix, werewolves = 1, acceptRoles = () => true,
  powerSelection = { seer: true }, configureLobby = async () => {}) {
  const host = await connectPlayer(`${prefix}1`);
  const players = [host];
  for (let i = 2; i <= count; i++) players.push(await connectPlayer(`${prefix}${i}`, host.code));
  const room = { players, staleSockets: [], code: host.code, roles: new Map() };
  rooms.push(room);

  act(host, 'settings', { value: { werewolves, tanners, powers: powerSelection } });
  await waitUntil(() => host.state.settings.tanners === tanners, 'host settings update');
  act(players[1], 'settings', { value: { werewolves: count - 1, tanners: 0, powers: {} } });
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(host.state.settings.werewolves, werewolves, 'non-host changed settings');
  await configureLobby(room);
  act(host, 'start');
  await waitUntil(() => players.every(p => p.state.phase === 'reveal'), 'cards dealt');
  for (const player of players) room.roles.set(player.state.me.id, player.state.me.allegiance);
  assertNoLeaks(room);

  // Rejoin one wolf with its session token. The replacement keeps its seat;
  // events from the old socket must no longer control that seat.
  const wolfIndex = players.findIndex(p => p.state.me.allegiance === 'werewolf');
  const old = players[wolfIndex];
  const replacement = await connectPlayer(old.name, room.code, old.token);
  room.staleSockets.push(old.socket);
  players[wolfIndex] = replacement;
  assert.equal(replacement.state.me.id, old.state.me.id, 'reconnect did not restore player identity');
  assert.equal(replacement.state.me.allegiance, 'werewolf', 'reconnect lost private role');
  room.roles.set(replacement.state.me.id, 'werewolf');
  assertNoLeaks(room);
  if (!acceptRoles(room)) return null;
  for (const player of players) act(player, 'ready');
  await waitUntil(() => players.every(p => p.state.phase === 'night' && p.state.step === 'wolves'), 'wolves wake');
  return room;
}

function pickVictim(room, avoidRoles = []) {
  const candidates = living(room).filter(id => role(room, id) !== 'werewolf');
  return candidates.find(id => !avoidRoles.includes(role(room, id))) || candidates[0];
}

async function finishNight(room, victimId) {
  const stateStart = new Map(room.players.map(p => [p, p.states.length]));
  const wolves = room.players.filter(p => p.state.me.allegiance === 'werewolf');
  const nonwolf = room.players.find(p => p.state.me.allegiance !== 'werewolf');
  act(nonwolf, 'pick', { target: victimId }); // out-of-turn action is ignored
  act(nonwolf, 'vote', { value: true });
  const staleWolf = room.staleSockets[0];
  staleWolf.emit('act', { type: 'pick', target: victimId });
  await new Promise(resolve => setTimeout(resolve, 20));
  for (const wolf of wolves) {
    const visiblePicks = wolf.state.players.some(p => p.pick !== undefined);
    assert.equal(visiblePicks, false, 'out-of-turn or superseded socket acted');
  }
  for (const wolf of wolves) act(wolf, 'pick', { target: victimId });
  await waitUntil(() => room.players.every(p => p.states.slice(stateStart.get(p))
    .some(s => s.phase === 'night' && s.step === 'seer')), 'Seer wake');
  const seer = room.players.find(p => p.state.me.power === 'seer');
  assert.ok(seer, 'Seer card was not dealt');
  const seerWakeIndex = seer.states.findLastIndex((s, i) => i >= stateStart.get(seer) && s.phase === 'night' && s.step === 'seer');
  const seerWake = seer.states[seerWakeIndex];
  if (seerWake.me.alive) {
    const other = room.players.find(p => p.state.me.alive && p.state.me.id !== seer.state.me.id);
    assert.ok(other, 'Seer has no living target');
    act(seer, 'power', { target: other.state.me.id });
    await waitUntil(() => seer.states.slice(seerWakeIndex + 1).some(s => typeof s.me.seen === 'string'), 'Seer result');
    const result = seer.states.slice(seerWakeIndex + 1).find(s => typeof s.me.seen === 'string').me.seen;
    assert.equal(result.includes('is a werewolf'), other.state.me.allegiance === 'werewolf');
    act(seer, 'done');
  }
  const target = room.players.find(p => p.state.me.id === victimId);
  await waitUntil(() => room.players.every(p => p.state.phase === 'day' || p.state.phase === 'over'),
    `day begins: ${room.players.map(p => `${p.name}=${p.state.phase}/${p.state.step}/${p.state.me.alive}`).join(',')}`);
  assert.equal(target.state.me.alive, false, 'night victim survived');
  if (room.players[0].state.phase !== 'over') assertNoLeaks(room);
  return { seer, seerWake, victimId, roles: room.roles };
}

async function callVote(room, targetId, yesIds) {
  const aliveIds = living(room);
  const proposer = room.players.find(p => aliveIds.includes(p.state.me.id) && p.state.me.id !== targetId);
  const seconder = room.players.find(p => aliveIds.includes(p.state.me.id) &&
    p.state.me.id !== targetId && p.state.me.id !== proposer.state.me.id);
  assert.ok(proposer && seconder, 'not enough eligible players to nominate and second');
  act(proposer, 'nominate', { target: targetId });
  await waitUntil(() => room.players.every(p => p.state.nomination?.target === targetId), 'nomination');
  act(seconder, 'second');
  await waitUntil(() => room.players.every(p => p.state.phase === 'vote'), 'vote starts');
  assertNoLeaks(room);
  const first = room.players.find(p => aliveIds.includes(p.state.me.id));
  act(first, 'vote', { value: yesIds.has(first.state.me.id) });
  await waitUntil(() => first.state.nomination?.cast === 1, 'first ballot');
  const initialVote = first.state.me.vote;
  act(first, 'vote', { value: !initialVote });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(first.state.me.vote, initialVote, 'a cast ballot could be changed');
  assertNoLeaks(room);
  for (const player of room.players) {
    const id = player.state.me.id;
    if (aliveIds.includes(id) && id !== first.state.me.id)
      act(player, 'vote', { value: yesIds.has(id) });
  }
  await waitUntil(() => room.players.every(p => p.state.phase === 'day' || p.state.phase === 'over'), 'vote resolves');
  return room.players[0].state.phase;
}

async function endDay(room) {
  act(room.players[0], 'endDay');
  await waitUntil(() => room.players.every(p => p.state.phase === 'night' && p.state.step === 'wolves'), 'next night');
}

function seatOrder(room) {
  return [...room.players[0].state.players].sort((a, b) => a.seat - b.seat).map(p => p.id);
}

async function arrangeSeats(room, desiredOrder) {
  const host = room.players[0];
  for (let index = 0; index < desiredOrder.length; index++) {
    let current = seatOrder(room).indexOf(desiredOrder[index]);
    while (current > index) {
      act(host, 'moveSeat', { target: desiredOrder[index], value: -1 });
      const next = current - 1;
      await waitUntil(() => seatOrder(room).indexOf(desiredOrder[index]) === next,
        `seat order update ${seatOrder(room).join(',')} wanted ${desiredOrder.join(',')}`);
      current = next;
    }
  }
  assert.deepEqual(seatOrder(room), desiredOrder, 'leader could not arrange the seating order');
}

async function finishNightWithoutSeer(room, victimId) {
  const start = new Map(room.players.map(p => [p, p.states.length]));
  const wolves = room.players.filter(p => p.state.me.allegiance === 'werewolf');
  for (const wolf of wolves) act(wolf, 'pick', { target: victimId });
  if (room.players.some(p => p.state.me.power === 'masons')) {
    await waitUntil(() => room.players.every(p => p.states.slice(start.get(p))
      .some(s => s.phase === 'night' && s.step === 'masons')), 'Masons wake');
    const masonIds = room.players.filter(p => p.state.me.power === 'masons').map(p => p.state.me.id);
    assert.equal(masonIds.length, 2, 'the Masons power must deal exactly two cards');
    for (const mason of room.players.filter(p => p.state.me.power === 'masons')) {
      assert.equal(mason.state.me.allegiance, 'villager', 'Masons must have Villager allegiance');
      const partnerId = masonIds.find(id => id !== mason.state.me.id);
      const wake = mason.states.findLast((s, i) => i >= start.get(mason) && s.step === 'masons');
      assert.deepEqual(wake.me.masons, [partnerId], 'Mason did not learn the other Mason');
    }
    for (const player of room.players.filter(p => p.state.me.power !== 'masons')) {
      const wake = player.states.findLast((s, i) => i >= start.get(player) && s.step === 'masons');
      assert.equal(wake.me.masons, undefined, 'Mason identities leaked to another player');
    }
  }
  await waitUntil(() => room.players.every(p => p.state.phase === 'day' || p.state.phase === 'over'), 'dawn');
  assert.equal(room.players.find(p => p.state.me.id === victimId).state.me.alive, false);
}

async function bearAdjacency() {
  let room;
  for (let attempt = 1; attempt <= 10 && !room; attempt++) {
    room = await makeRoom(4, 0, `B${attempt}`, 1,
      candidate => {
        const bear = candidate.players.find(p => p.state.me.power === 'bear');
        const wolf = candidate.players.find(p => p.state.me.allegiance === 'werewolf');
        if (!bear || bear.state.me.allegiance === 'werewolf') return false;
        const seats = [...candidate.players].sort((a, b) => a.state.players[0].seat - b.state.players[0].seat);
        const seat = seats.findIndex(p => p.state.me.id === bear.state.me.id);
        return [seats[(seat - 1 + seats.length) % seats.length], seats[(seat + 1) % seats.length]]
          .some(p => p.state.me.id === wolf.state.me.id);
      },
      { bear: true }, candidate => arrangeSeats(candidate, seatOrder(candidate).reverse()));
  }
  assert.ok(room, 'could not deal Bear power to a non-werewolf');
  const bear = room.players.find(p => p.state.me.power === 'bear');
  const others = room.players.filter(p => p !== bear && p.state.me.allegiance !== 'werewolf');
  const victim = others[0];
  await finishNightWithoutSeer(room, victim.state.me.id);
  assert.ok(room.players[0].state.log.some(line => line.startsWith('The Bear growled')),
    'an adjacent living werewolf should trigger a Bear growl');
  assert.ok(room.players[0].says.some(line => line.includes('The Bear growls.')),
    'the party leader should hear the Bear growl announcement');
}

async function masonPairing() {
  const room = await makeRoom(6, 1, 'M', 1, () => true, { masons: true });
  const masons = room.players.filter(p => p.state.me.power === 'masons');
  assert.equal(masons.length, 2, 'Masons should contribute exactly two power cards');
  assert.ok(masons.every(p => p.state.me.allegiance === 'villager'), 'Masons must both be Villagers');
  const target = room.players.find(p => p.state.me.allegiance === 'villager' && p.state.me.power !== 'masons');
  await finishNightWithoutSeer(room, target.state.me.id);
  await endDay(room);
  const nextNightStart = new Map(room.players.map(p => [p, p.states.length]));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.ok(room.players.every(p => !p.states.slice(nextNightStart.get(p)).some(s => s.step === 'masons')),
    'Masons should only wake on the first night');
}

async function tannerWin() {
  const room = await makeRoom(4, 1, 'T');
  const victim = pickVictim(room, ['tanner']);
  await finishNight(room, victim);
  const tannerId = [...room.roles].find(([, allegiance]) => allegiance === 'tanner')[0];
  assert.equal(role(room, tannerId), 'tanner');
  const status = await callVote(room, tannerId, new Set(living(room)));
  assert.equal(status, 'over');
  assert.match(room.players[0].state.winner, /Tanner wins/);
  assertEndCards(room);
}

async function villagerWinAndSeerDyingNight() {
  const room = await makeRoom(4, 0, 'V');
  const seerId = room.players.find(p => p.state.me.power === 'seer').state.me.id;
  const victim = role(room, seerId) === 'werewolf' ? pickVictim(room) : seerId;
  await finishNight(room, victim);
  const seer = room.players.find(p => p.state.me.power === 'seer');
  if (victim === seerId) {
    assert.equal(seer.state.me.alive, false);
    assert.equal(typeof seer.state.me.seen, 'string', 'Seer did not act on the night they were killed');
  }
  const wolfId = [...room.roles].find(([, allegiance]) => allegiance === 'werewolf')[0];
  const status = await callVote(room, wolfId, new Set(living(room)));
  assert.equal(status, 'over');
  assert.match(room.players[0].state.winner, /Villagers win/);
  assertEndCards(room);
}

async function wolfWinAndStrictMajority() {
  let room;
  for (let attempt = 1; attempt <= 10 && !room; attempt++) {
    room = await makeRoom(6, 0, `W${attempt}`, 2, candidate => {
      const seer = candidate.players.find(p => p.state.me.power === 'seer');
      return seer.state.me.allegiance !== 'werewolf';
    });
  }
  assert.ok(room, 'could not deal the Seer to a non-werewolf after 10 attempts');
  const seerId = room.players.find(p => p.state.me.power === 'seer').state.me.id;
  await finishNight(room, seerId);
  const seer = room.players.find(p => p.state.me.power === 'seer');
  assert.equal(seer.state.me.alive, false, 'Seer was not killed on the first night');
  assert.equal(typeof seer.state.me.seen, 'string', 'Seer did not act on the night they were killed');
  // Five living voters need three yes votes. Two yes votes must fail.
  const target = pickVictim(room);
  const aliveIds = living(room);
  const proposer = room.players.find(p => aliveIds.includes(p.state.me.id) && p.state.me.id !== target);
  act(proposer, 'nominate', { target });
  await waitUntil(() => room.players.every(p => p.state.nomination?.target === target), 'nomination');
  const seconder = room.players.find(p => aliveIds.includes(p.state.me.id) &&
    p.state.me.id !== target && p.state.me.id !== proposer.state.me.id);
  act(seconder, 'second');
  await waitUntil(() => room.players.every(p => p.state.phase === 'vote'), 'vote starts');
  const yes = new Set([proposer.state.me.id, seconder.state.me.id]);
  for (const player of room.players) {
    if (aliveIds.includes(player.state.me.id)) act(player, 'vote', { value: yes.has(player.state.me.id) });
  }
  await waitUntil(() => room.players.every(p => p.state.phase === 'day'), 'two of four votes fail');
  assert.equal(room.players[0].state.log[0].includes('survived the vote'), true);
  await endDay(room);
  const nightTwo = await finishNight(room, pickVictim(room));
  assert.equal(nightTwo.seerWake.me.alive, false, 'dead Seer was not called on the later night');
  assert.equal(room.players[0].state.phase, 'over');
  assert.match(room.players[0].state.winner, /Werewolves win/);
  assertEndCards(room);
}

function assertEndCards(room) {
  for (const player of room.players) {
    for (const p of player.state.players) assert.ok(Array.isArray(p.cards), 'end-game cards were not revealed');
  }
}

async function main() {
  await waitForServer();
  await tannerWin();
  await villagerWinAndSeerDyingNight();
  await wolfWinAndStrictMajority();
  await bearAdjacency();
  await masonPairing();
  console.log('Passed: all win conditions; reconnects and turn checks; hidden information; strict majority; Bear seat detection; paired Masons.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  for (const room of rooms) {
    for (const player of room.players) player.socket.disconnect();
    for (const socket of room.staleSockets) socket.disconnect();
  }
  serverProcess.kill();
});
