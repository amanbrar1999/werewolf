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
    ROLE_STEP_PAUSE_MS: '2' },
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
  const player = { name, socket, state: null, states: [], says: [], sounds: [] };
  socket.on('state', state => {
    player.state = state;
    player.states.push(state);
  });
  socket.on('say', text => player.says.push(text));
  socket.on('sound', name => player.sounds.push(name));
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
    if (state.me.alive) assert.equal(state.gameSummary, undefined, 'the play-by-play leaked before the game ended');
    assert.equal(state.protectedId, undefined, 'Bodyguard protection leaked');
    assert.equal(state.me.toughGirlWounded, undefined, 'Tough Girl delayed death was disclosed to a player');
    for (const p of state.players) {
      assert.equal(p.allegiance, undefined, 'other players’ allegiance leaked');
      assert.equal(p.power, undefined, 'other players’ power leaked');
      if (state.me.alive) assert.equal(p.cards, undefined, 'cards leaked before game end');
      assert.equal(p.readings, undefined, 'role reading history leaked onto another player');
      assert.equal(p.toughGirlWounded, undefined, 'Tough Girl status leaked onto another player');
      if (role(room, player.state.me.id) !== 'werewolf') assert.notEqual(p.wolf, true, 'wolf list leaked');
      if (role(room, player.state.me.id) !== 'werewolf' || state.step !== 'wolves')
        assert.equal(p.pick, undefined, 'wolf picks leaked out of turn');
    }
    assert.equal(state.nomination?.votes, undefined, 'other votes leaked');
    for (const p of state.players) {
      if (p.id !== player.id) assert.equal(p.seen, undefined, 'Seer result leaked');
    }
    if (player.state.me.allegiance !== 'mason') assert.equal(player.state.me.masons, undefined, 'Mason identities leaked');
    if (player.state.me.power !== 'witch') assert.equal(player.state.me.witchUsed, undefined, 'Witch usage leaked');
    if (player.state.me.power !== 'fox') assert.equal(player.state.me.foxLost, undefined, 'Fox state leaked');
    if (player.state.me.power !== 'bodyguard') assert.equal(player.state.me.lastProtected, undefined, 'Bodyguard history leaked');
    if (player.state.me.power !== 'cutthroat') assert.equal(player.state.me.cutthroatUsed, undefined, 'Cutthroat usage leaked');
    if (player.state.me.allegiance !== 'minion') assert.equal(player.state.me.wolves, undefined, 'Minion wolf list leaked');
    if (player.state.me.lover) assert.ok(room.players.some(p => p.state.me.id === player.state.me.lover), 'lover id invalid');
  }
}

async function makeRoom(count, tanners, prefix, werewolves = 1, acceptRoles = () => true,
  powerSelection = { seer: true }, configureLobby = async () => {}, minions = 0, piedpiper = 0, masons = 0) {
  const host = await connectPlayer(`${prefix}1`);
  const players = [host];
  for (let i = 2; i <= count; i++) players.push(await connectPlayer(`${prefix}${i}`, host.code));
  const room = { players, staleSockets: [], code: host.code, roles: new Map() };
  rooms.push(room);

  act(host, 'settings', { value: { werewolves, tanners, minions, piedpiper, masons, firstNightKill: true, powers: powerSelection } });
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
    const previousReadingCount = seer.state.me.readings.length;
    await waitUntil(() => seer.state.me.readings.length > previousReadingCount && seer.state.me.powerActed, 'Seer result');
    const result = seer.state.me.readings.at(-1).text;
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
  await waitUntil(() => room.players.every(p => p.state.nominations?.some(x => x.target === targetId)), 'nomination');
  act(seconder, 'second');
  await waitUntil(() => room.players.every(p => p.state.phase === 'vote'), 'defense starts');
  act(room.players[0], 'startVote');
  await waitUntil(() => room.players.every(p => p.state.nomination?.started), 'leader opens vote');
  assertNoLeaks(room);
  const first = room.players.find(p => aliveIds.includes(p.state.me.id) && !p.state.me.silenced);
  act(first, 'vote', { value: yesIds.has(first.state.me.id) });
  await waitUntil(() => first.state.nomination?.cast === 1, 'first ballot');
  const initialVote = first.state.me.vote;
  act(first, 'vote', { value: !initialVote });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(first.state.me.vote, initialVote, 'a cast ballot could be changed');
  assertNoLeaks(room);
  for (const player of room.players) {
    const id = player.state.me.id;
    if (aliveIds.includes(id) && id !== first.state.me.id && !player.state.me.silenced)
      act(player, 'vote', { value: yesIds.has(id) });
  }
  await waitUntil(() => room.players.every(p => ['day', 'over', 'night'].includes(p.state.phase) && p.state.step !== 'hunter'), 'vote resolves');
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
  if (room.players.some(p => p.state.me.allegiance === 'mason')) {
    await waitUntil(() => room.players.every(p => p.states.slice(start.get(p))
      .some(s => s.phase === 'night' && s.step === 'masons')), 'Masons wake');
    const masonIds = room.players.filter(p => p.state.me.allegiance === 'mason').map(p => p.state.me.id);
    assert.equal(masonIds.length, 2, 'the Masons power must deal exactly two cards');
    for (const mason of room.players.filter(p => p.state.me.allegiance === 'mason')) {
      assert.equal(mason.state.me.allegiance, 'mason', 'Masons must have Mason allegiance');
      const partnerId = masonIds.find(id => id !== mason.state.me.id);
      const wake = mason.states.findLast((s, i) => i >= start.get(mason) && s.step === 'masons');
      assert.deepEqual(wake.me.masons, [partnerId], 'Mason did not learn the other Mason');
    }
    for (const player of room.players.filter(p => p.state.me.allegiance !== 'mason')) {
      const wake = player.states.findLast((s, i) => i >= start.get(player) && s.step === 'masons');
      assert.equal(wake.me.masons, undefined, 'Mason identities leaked to another player');
    }
  }
  await waitUntil(() => room.players.every(p => p.state.phase === 'day' || p.state.phase === 'over'), 'dawn');
  assert.equal(room.players.find(p => p.state.me.id === victimId).state.me.alive, false);
}

async function finishNightWithPowers(room, wolfVictimId, options = {}) {
  const host = room.players[0];
  const start = new Map(room.players.map(p => [p, p.states.length]));
  for (const wolf of room.players.filter(p => p.state.me.allegiance === 'werewolf'))
    act(wolf, 'pick', { target: wolfVictimId });

  while (host.state.phase === 'night') {
    await waitUntil(() => host.state.phase !== 'night' || (host.state.step && host.state.step !== 'wolves'),
      'next night role');
    if (host.state.phase !== 'night') break;
    const step = host.state.step;
    const holder = room.players.find(p => p.state.me.power === step || p.state.me.allegiance === step);
    if (step === 'masons' || !holder || !holder.state.me.alive) {
      if (step === 'hunter') {
        const hunter = room.players.find(p => p.state.me.hunterPending);
        const target = room.players.find(p => p.state.me.id === options.hunterTarget) ||
          room.players.find(p => p.state.me.alive && p !== hunter);
        if (hunter && target) act(hunter, 'hunter', { target: target.state.me.id });
        await waitUntil(() => host.state.phase !== 'night' || host.state.step !== 'hunter', 'Hunter choice');
        continue;
      }
      await waitUntil(() => host.state.phase !== 'night' || host.state.step !== step, `${step} finishes`);
      continue;
    }
    if (step === 'hunter') {
      const target = room.players.find(p => p.state.me.alive);
      if (target) act(holder, 'hunter', { target: target.state.me.id });
    } else if (step === 'seer') {
      const target = options.seerTarget || room.players.find(p => p.state.me.alive && p !== holder)?.state.me.id;
      if (target) {
        const previousReadingCount = holder.state.me.readings.length;
        act(holder, 'power', { target });
        await waitUntil(() => holder.state.me.readings.length > previousReadingCount && holder.state.me.powerActed, 'Seer result');
        act(holder, 'done');
      }
    } else if (step === 'whitewolf') {
      if (options.whiteWolfTarget) act(holder, 'power', { target: options.whiteWolfTarget });
      await new Promise(resolve => setTimeout(resolve, 30));
      if (host.state.step === 'whitewolf') act(holder, 'done');
    } else if (step === 'fox') {
      const target = options.foxTarget ||
        room.players.find(p => p.state.me.alive && p !== holder).state.me.id;
      act(holder, 'power', { target });
      await waitUntil(() => holder.state.me.powerActed || holder.state.me.foxLost, 'Fox result');
      act(holder, 'done');
    } else if (step === 'raven') {
      const target = options.ravenTarget ||
        room.players.find(p => p.state.me.alive && p !== holder).state.me.id;
      act(holder, 'power', { target });
    } else if (step === 'piedpiper') {
      const pair = options.piperPair || room.players.filter(p => p.state.me.alive && p !== holder).slice(0, 2).map(p => p.state.me.id);
      act(holder, 'power', { target: pair[0], target2: pair[1] });
    } else if (step === 'cupid') {
      const pair = options.cupidPair || room.players.filter(p => p.state.me.alive && p !== holder).slice(0, 2).map(p => p.state.me.id);
      act(holder, 'power', { target: pair[0], target2: pair[1] });
    } else if (step === 'nightsoothsayer' && holder.state.me.shyamsterUsed) {
      act(holder, 'done');
    } else if (step === 'soothsayer' || step === 'nightsoothsayer') {
      const pair = options.soothsayerPair || room.players.filter(p => p.state.me.alive && p !== holder).slice(0, 2).map(p => p.state.me.id);
      const previousReadingCount = holder.state.me.readings.length;
      act(holder, 'power', { target: pair[0], target2: pair[1] });
      await waitUntil(() => holder.state.me.readings.length > previousReadingCount && holder.state.me.powerActed, 'Soothsayer result');
      act(holder, 'done');
    } else if (step === 'witch') {
      const choice = options.witchChoice;
      if (choice === 'save') act(holder, 'witch', { value: 'save' });
      else if (choice === 'kill') act(holder, 'witch', { value: 'kill', target: options.witchTarget });
      else act(holder, 'done');
    } else if (step === 'silencer') {
      const target = options.silencerTarget || room.players.find(p => p.state.me.alive && p !== holder)?.state.me.id;
      if (target) act(holder, 'power', { target });
    } else if (step === 'medium') {
      if (options.mediumSignal) {
        const { from, gesture, target } = options.mediumSignal;
        act(from, 'mediumSignal', { value: gesture, target });
        await waitUntil(() => (holder.state.me.mediumMessages || []).length > 0,
          'Medium receives the dead signal live');
      }
      act(holder, 'done');
    } else if (step === 'bodyguard') {
      if (options.bodyguardRejectedTarget) {
        act(holder, 'power', { target: options.bodyguardRejectedTarget });
        await new Promise(resolve => setTimeout(resolve, 30));
        assert.equal(host.state.step, 'bodyguard', 'Bodyguard protected the same person two nights in a row');
      }
      const target = options.bodyguardTarget || room.players.find(p => p.state.me.alive && p !== holder)?.state.me.id;
      if (target) act(holder, 'power', { target });
    }
    await waitUntil(() => host.state.phase !== 'night' || host.state.step !== step, `${step} completes`);
  }
  await waitUntil(() => room.players.every(p => ['day', 'over'].includes(p.state.phase) && p.state.step !== 'hunter'),
    `dawn completes: ${room.players.map(p => `${p.name}=${p.state.phase}/${p.state.step}`).join(',')}`);
  return { start };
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
  assert.ok(room.players[0].state.log.some(line => line.text.startsWith('The Bear growled')),
    'an adjacent living werewolf should trigger a Bear growl');
  assert.ok(room.players[0].says.some(line => line.includes('The Bear growls.')),
    'the party leader should hear the Bear growl announcement');

  // The growl is judged on the daybreak state: if the player seated between
  // the Bear and a werewolf dies in the night, the circle closes up and the
  // werewolf is beside the Bear at dawn.
  let gapRoom;
  for (let attempt = 1; attempt <= 30 && !gapRoom; attempt++) {
    gapRoom = await makeRoom(6, 0, `BG${attempt}`, 1,
      candidate => {
        const bear = candidate.players.find(p => p.state.me.power === 'bear');
        const wolf = candidate.players.find(p => p.state.me.allegiance === 'werewolf');
        if (!bear || bear.state.me.allegiance === 'werewolf') return false;
        const seats = seatOrder(candidate);
        const distance = Math.abs(seats.indexOf(bear.state.me.id) - seats.indexOf(wolf.state.me.id));
        return Math.min(distance, seats.length - distance) === 2;
      },
      { bear: true });
  }
  assert.ok(gapRoom, 'could not deal Bear with a werewolf two seats away');
  {
    const seats = seatOrder(gapRoom);
    const bear = gapRoom.players.find(p => p.state.me.power === 'bear');
    const wolf = gapRoom.players.find(p => p.state.me.allegiance === 'werewolf');
    const bearSeat = seats.indexOf(bear.state.me.id);
    const between = [1, -1]
      .map(dir => gapRoom.players.find(p =>
        p.state.me.id === seats[(bearSeat + dir + seats.length) % seats.length]))
      .find((p, i) => seats[(bearSeat + (i === 0 ? 2 : -2) + seats.length * 2) % seats.length] === wolf.state.me.id);
    assert.ok(between, 'no player seated between Bear and werewolf');
    await finishNightWithoutSeer(gapRoom, between.state.me.id);
    assert.ok(gapRoom.players[0].state.log.some(line => line.text.startsWith('The Bear growled')),
      'a night death between Bear and werewolf should leave the werewolf beside the Bear at daybreak');
  }

  // Likewise, if the werewolf beside the Bear dies in the night and another
  // werewolf is the next living player on that side, the Bear still growls.
  let wolfRoom;
  const wolfLayout = candidate => {
    const bear = candidate.players.find(p => p.state.me.power === 'bear');
    const witch = candidate.players.find(p => p.state.me.power === 'witch');
    if (!bear || !witch || bear.state.me.allegiance === 'werewolf' ||
        witch.state.me.allegiance === 'werewolf') return null;
    const seats = seatOrder(candidate);
    const byId = id => candidate.players.find(p => p.state.me.id === id);
    const bearSeat = seats.indexOf(bear.state.me.id);
    for (const dir of [1, -1]) {
      const at = offset => byId(seats[(bearSeat + dir * offset + seats.length * 2) % seats.length]);
      const [near, far, otherSide] = [at(1), at(2), at(-1)];
      if (near.state.me.allegiance !== 'werewolf' || far.state.me.allegiance !== 'werewolf' ||
          otherSide.state.me.allegiance === 'werewolf') continue;
      const victim = candidate.players.find(p => p !== bear && p !== witch && p !== otherSide &&
        p.state.me.allegiance !== 'werewolf');
      if (victim) return { bear, witch, nearWolf: near, victim };
    }
    return null;
  };
  for (let attempt = 1; attempt <= 200 && !wolfRoom; attempt++) {
    wolfRoom = await makeRoom(7, 0, `BW${attempt}`, 2,
      candidate => Boolean(wolfLayout(candidate)),
      { bear: true, witch: true });
  }
  assert.ok(wolfRoom, 'could not deal Bear beside two werewolves with a Witch');
  {
    const { witch, nearWolf, victim } = wolfLayout(wolfRoom);
    await finishNightWithPowers(wolfRoom, victim.state.me.id,
      { witchChoice: 'kill', witchTarget: nearWolf.state.me.id });
    assert.equal(nearWolf.state.me.alive, false, 'Witch should have killed the werewolf beside the Bear');
    assert.ok(wolfRoom.players[0].state.log.some(line => line.text.startsWith('The Bear growled')),
      'the next living werewolf on that side should be beside the Bear at daybreak');
  }
}

async function roleNeutralNightCalls() {
  // Only selected powers are narrated; unselected roles stay silent.
  const room = await makeRoom(5, 0, 'RN', 1, () => true, { seer: true });
  await finishNightWithPowers(room, pickVictim(room));
  const prompts = room.players[0].says.join('\n');
  assert.ok(prompts.includes('Seer, open your eyes'), 'selected Seer prompt missing');
  for (const roleName of ['Cupid', 'White Wolf', 'Masons', 'Soothsayer', 'Fox', 'Bodyguard', 'Witch', 'Silencer', 'Raven', 'Pied Piper']) {
    assert.ok(!prompts.includes(`${roleName}, open your eyes`), `${roleName} prompt played though not selected`);
  }
  // A selected power keeps being called after its holder dies.
  // Retry the deal: a single attempt fails whenever the Seer lands on
  // the werewolf (~1 in 6), which made npm test flaky.
  let seerRoom;
  for (let attempt = 1; attempt <= 40 && !seerRoom; attempt++) {
    seerRoom = await makeRoom(6, 0, `SD${attempt}`, 1, candidate => {
      const seer = candidate.players.find(p => p.state.me.power === 'seer');
      return seer && seer.state.me.allegiance !== 'werewolf';
    }, { seer: true });
  }
  assert.ok(seerRoom, 'could not deal a non-werewolf Seer');
  const seer = seerRoom.players.find(p => p.state.me.power === 'seer');
  await finishNightWithPowers(seerRoom, seer.state.me.id);
  assert.equal(seer.state.me.alive, false);
  await endDay(seerRoom);
  const before = seerRoom.players[0].says.length;
  await finishNightWithPowers(seerRoom, pickVictim(seerRoom));
  assert.ok(seerRoom.players[0].says.slice(before).some(line => line.includes('Seer, open your eyes')),
    'dead selected Seer stopped being called');

  const bearRoom = await createPowerRoom('BD', 'bear', 6);
  const bear = bearRoom.players.find(p => p.state.me.power === 'bear');
  await finishNightWithPowers(bearRoom, bear.state.me.id);
  assert.equal(bear.state.me.alive, false, 'Bear should be dead for the quiet-signal check');
  assert.ok(bearRoom.players[0].state.log.some(line => line.text === 'No Bear growl was heard today.'),
    'a dead Bear should produce the same visible quiet signal');
  assert.ok(bearRoom.players[0].says.some(line => line.includes('No Bear growl is heard.')),
    'the party leader should speak the quiet Bear signal');
  assert.ok(!bearRoom.players[0].state.log.some(line => /Bear.{0,20}(dead|died|eliminated)/i.test(line.text)),
    'the quiet signal must not reveal that the Bear died');
}

async function masonPairing() {
  const room = await makeRoom(6, 1, 'M', 1, () => true, {}, async () => {}, 0, 0, 2);
  const masons = room.players.filter(p => p.state.me.allegiance === 'mason');
  assert.equal(masons.length, 2, 'Masons should contribute exactly two allegiance cards');
  const target = room.players.find(p => p.state.me.allegiance === 'villager');
  await finishNightWithoutSeer(room, target.state.me.id);
  await endDay(room);
  const nextNightStart = new Map(room.players.map(p => [p, p.states.length]));
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.ok(room.players.every(p => !p.states.slice(nextNightStart.get(p)).some(s => s.step === 'masons')),
    'Masons should only wake on the first night');
}

async function createPowerRoom(prefix, power, count = 6) {
  for (let attempt = 1; attempt <= 12; attempt++) {
    const room = await makeRoom(count, 0, `${prefix}${attempt}`, 1, candidate => {
      const holder = candidate.players.find(p => p.state.me.power === power);
      return !!holder && holder.state.me.allegiance !== 'werewolf';
    }, { [power]: true });
    if (room) return room;
  }
  assert.fail(`could not deal ${power} to a Villager after 12 attempts`);
}

async function createKamikazeRoom() {
  for (let attempt = 1; attempt <= 12; attempt++) {
    const room = await makeRoom(6, 0, `KW${attempt}`, 1, candidate => {
      const kamikaze = candidate.players.find(p => p.state.me.power === 'kamikazewolf');
      const seer = candidate.players.find(p => p.state.me.power === 'seer');
      return kamikaze?.state.me.allegiance === 'werewolf' && !!seer && seer !== kamikaze;
    }, { seer: true, kamikazewolf: true });
    if (room) return room;
  }
  assert.fail('could not deal Kamikaze Wolf to the Werewolf allegiance');
}

async function newPowerRules() {
  const seerless = { seer: false };

  // Witch save is blanket, private usage stays private, and usage is one-time.
  let room = await createPowerRoom('WS', 'witch', 6);
  let witch = room.players.find(p => p.state.me.power === 'witch');
  const victim = pickVictim(room, ['witch']);
  await finishNightWithPowers(room, victim, { witchChoice: 'save' });
  assert.equal(room.players.find(p => p.state.me.id === victim).state.me.alive, true, 'Witch save did not prevent the night kill');
  assert.equal(witch.state.me.witchUsed, true, 'Witch save did not consume potion');
  assertNoLeaks(room);

  room = await createPowerRoom('WK', 'witch', 6);
  witch = room.players.find(p => p.state.me.power === 'witch');
  const witchTarget = room.players.find(p => p !== witch && p.state.me.allegiance !== 'werewolf');
  const wolfTarget = room.players.find(p => p !== witch && p !== witchTarget && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, wolfTarget.state.me.id,
    { witchChoice: 'kill', witchTarget: witchTarget.state.me.id });
  assert.equal(witchTarget.state.me.alive, false, 'Witch kill did not resolve');
  assert.equal(wolfTarget.state.me.alive, false, 'Werewolf kill did not resolve alongside Witch kill');
  assert.equal(witch.state.me.witchUsed, true, 'Witch kill did not consume potion');

  // Soothsayer compares allegiance groups, with Tanner counted as Villager.
  room = await createPowerRoom('SS', 'soothsayer', 6);
  const seer = room.players.find(p => p.state.me.power === 'soothsayer');
  const pair = room.players.filter(p => p !== seer && p.state.me.allegiance !== 'werewolf').slice(0, 2);
  assert.equal(pair.length, 2);
  await finishNightWithPowers(room, pickVictim(room), { soothsayerPair: pair.map(p => p.state.me.id) });
  assert.match(seer.state.me.seen, /share an allegiance/, 'Soothsayer did not report matching Villager/Tanner group');
  assert.equal(seer.state.me.readings.length, 1, 'Soothsayer result was not saved to private history');
  assertNoLeaks(room);

  // Detectors are binary: a Minion is "not a werewolf" to the Soothsayer,
  // so Minion + Werewolf do not share a side.
  room = await makeRoom(6, 0, 'SM', 1, candidate =>
    candidate.players.some(p => p.state.me.power === 'soothsayer'),
    { soothsayer: true }, async () => {}, 1);
  const sooth = room.players.find(p => p.state.me.power === 'soothsayer');
  const minion = room.players.find(p => p.state.me.allegiance === 'minion');
  const wolf2 = room.players.find(p => p.state.me.allegiance === 'werewolf');
  await finishNightWithPowers(room, pickVictim(room),
    { soothsayerPair: [minion.state.me.id, wolf2.state.me.id] });
  assert.match(sooth.state.me.seen, /do not share/,
    'Soothsayer grouped Minion with Werewolf');

  // Seer history remains visible and intact across later nights.
  room = await createPowerRoom('SH', 'seer', 7);
  const persistentSeer = room.players.find(p => p.state.me.power === 'seer');
  const firstNightVictim = room.players.find(p => p !== persistentSeer && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, firstNightVictim.state.me.id);
  const firstReading = persistentSeer.state.me.readings[0];
  assert.equal(firstReading.night, 1);
  await endDay(room);
  const secondNightVictim = room.players.find(p => p !== persistentSeer && p.state.me.alive && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, secondNightVictim.state.me.id);
  assert.equal(persistentSeer.state.me.readings.length, 2, 'Seer history did not retain both nights');
  assert.deepEqual(persistentSeer.state.me.readings[0], firstReading, 'first Seer reading was lost after the next night');
  assert.equal(persistentSeer.state.me.readings[1].night, 2);
  assertNoLeaks(room);

  // A Tough Girl survives the wolf's first attack, then dies after the next night.
  room = await createPowerRoom('TG', 'toughgirl', 6);
  const toughGirl = room.players.find(p => p.state.me.power === 'toughgirl');
  await finishNightWithPowers(room, toughGirl.state.me.id);
  assert.equal(toughGirl.state.me.alive, true, 'Tough Girl died on the initial wolf attack');
  assert.equal(toughGirl.state.me.toughGirlWounded, undefined, 'Tough Girl was explicitly told about the delayed death');
  assertNoLeaks(room);
  await endDay(room);
  const nextWolfVictim = room.players.find(p => p.state.me.alive && p !== toughGirl && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, nextWolfVictim.state.me.id);
  assert.equal(toughGirl.state.me.alive, false, 'Tough Girl did not die after the following night');

  // Witch's blanket save can prevent the Tough Girl's delayed death that night.
  let savedToughGirlRoom;
  for (let attempt = 1; attempt <= 12 && !savedToughGirlRoom; attempt++) {
    savedToughGirlRoom = await makeRoom(7, 0, `TS${attempt}`, 1, candidate =>
      candidate.players.some(p => p.state.me.power === 'toughgirl' && p.state.me.allegiance === 'villager'),
    { toughgirl: true, witch: true });
  }
  assert.ok(savedToughGirlRoom, 'could not deal Tough Girl with Witch');
  const savedToughGirl = savedToughGirlRoom.players.find(p => p.state.me.power === 'toughgirl');
  const firstAttackVictim = savedToughGirl.state.me.id;
  await finishNightWithPowers(savedToughGirlRoom, firstAttackVictim);
  assert.equal(savedToughGirl.state.me.alive, true, 'Tough Girl died on the attack night before the save test');
  await endDay(savedToughGirlRoom);
  const secondAttackVictim = savedToughGirlRoom.players.find(p => p.state.me.alive && p !== savedToughGirl && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(savedToughGirlRoom, secondAttackVictim.state.me.id, { witchChoice: 'save' });
  assert.equal(savedToughGirl.state.me.alive, false, 'Tough Girl delayed death should ignore the Witch save');
  assert.equal(secondAttackVictim.state.me.alive, true, 'Witch save did not prevent the wolf kill');
  assert.equal(savedToughGirl.state.me.toughGirlWounded, undefined, 'delayed-death state leaked to Tough Girl');

  // A lone Villager Tough Girl beats a lone Werewolf at parity.
  room = await createPowerRoom('TW', 'toughgirl', 4);
  const lastToughGirl = room.players.find(p => p.state.me.power === 'toughgirl');
  const firstVictim = room.players.find(p => p !== lastToughGirl && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, firstVictim.state.me.id);
  const finalVillager = room.players.find(p => p.state.me.alive && p !== lastToughGirl && p.state.me.allegiance === 'villager');
  assert.ok(finalVillager, 'test deal did not leave a second Villager to vote out');
  const result = await callVote(room, finalVillager.state.me.id, new Set(living(room)));
  assert.equal(result, 'over');
  assert.match(room.players[0].state.winner, /Villagers win/, 'lone Villager Tough Girl should beat one Werewolf');

  // The Seer checking a Kamikaze Wolf kills both of them at nightfall.
  room = await createKamikazeRoom();
  const kamikaze = room.players.find(p => p.state.me.power === 'kamikazewolf');
  const checkingSeer = room.players.find(p => p.state.me.power === 'seer');
  assert.equal(kamikaze.state.me.allegiance, 'werewolf', 'Kamikaze Wolf was not dealt to a Werewolf');
  const regularVictim = room.players.find(p => p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, regularVictim.state.me.id, { seerTarget: kamikaze.state.me.id });
  assert.equal(kamikaze.state.me.alive, false, 'Kamikaze Wolf survived a Seer check');
  assert.equal(checkingSeer.state.me.alive, false, 'Seer survived checking the Kamikaze Wolf');
  assert.match(checkingSeer.state.me.seen, /is a werewolf/, 'Seer did not learn the target was a Werewolf');

  // With four living and one silenced, two yes votes are a majority of the
  // three eligible voters (but not of all living players).
  room = await createPowerRoom('SL', 'silencer', 5);
  const silencer = room.players.find(p => p.state.me.power === 'silencer');
  const silentTarget = room.players.find(p => p !== silencer && p.state.me.allegiance !== 'werewolf');
  const nightTarget = room.players.find(p => p.state.me.alive && p !== silentTarget && p !== silencer && p.state.me.allegiance !== 'werewolf').state.me.id;
  await finishNightWithPowers(room, nightTarget, { silencerTarget: silentTarget.state.me.id });
  assert.equal(silentTarget.state.me.silenced, true, 'Silencer target was not marked for the day');
  const wolfId = room.players.find(p => p.state.me.allegiance === 'werewolf').state.me.id;
  const alive = living(room);
  const eligibleVillagers = room.players.filter(p => alive.includes(p.state.me.id) &&
    p.state.me.id !== wolfId && !p.state.me.silenced);
  assert.equal(eligibleVillagers.length, 2, 'test setup should leave two eligible Villager voters');
  const [proposer, seconder] = eligibleVillagers;
  act(proposer, 'nominate', { target: wolfId });
  await waitUntil(() => room.players.every(p => p.state.nominations?.some(x => x.target === wolfId)), 'silencer test nomination');
  act(seconder, 'second');
  await waitUntil(() => room.players.every(p => p.state.phase === 'vote'), 'silencer test defense');
  act(room.players[0], 'startVote');
  await waitUntil(() => room.players.every(p => p.state.nomination?.started), 'silencer test vote opens');
  act(silentTarget, 'vote', { value: true });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(silentTarget.state.me.vote, undefined, 'Silenced player cast a ballot');
  act(proposer, 'vote', { value: true });
  act(seconder, 'vote', { value: true });
  act(room.players.find(p => p.state.me.id === wolfId), 'vote', { value: false });
  await waitUntil(() => room.players.every(p => p.state.phase === 'over'), 'two of three eligible voters eliminate the wolf');
  assert.match(room.players[0].state.winner, /Villagers win/);
  assert.match(room.players[0].state.log[0].text, /2 of 3 weighted votes/,
    'vote result did not use the weighted-vote count');

  // Bodyguard protection cancels the werewolf kill for that night. The
  // Bodyguard may protect themselves, but not the same person twice in a row.
  room = await createPowerRoom('BG', 'bodyguard', 6);
  const bodyguard = room.players.find(p => p.state.me.power === 'bodyguard');
  const protectedPlayer = room.players.find(p => p !== bodyguard && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, protectedPlayer.state.me.id,
    { bodyguardTarget: protectedPlayer.state.me.id });
  assert.equal(protectedPlayer.state.me.alive, true, 'Bodyguard protection did not save the wolves’ target');
  assert.ok(room.players.every(p => p.state.me.alive), 'someone died despite the Bodyguard save');
  assert.ok(room.players[0].says.some(line => line.includes('No one died in the night.')),
    'the village was not told nobody died');
  assert.equal(bodyguard.state.me.lastProtected, protectedPlayer.state.me.id,
    'Bodyguard was not told who they protected last night');
  assertNoLeaks(room);
  await endDay(room);
  // Wolves target the Bodyguard; repeating last night's protection is
  // rejected, then the Bodyguard protects themselves and survives.
  await finishNightWithPowers(room, bodyguard.state.me.id,
    { bodyguardTarget: bodyguard.state.me.id, bodyguardRejectedTarget: protectedPlayer.state.me.id });
  assert.equal(bodyguard.state.me.alive, true, 'Bodyguard self-protection did not save them');
  assert.ok(room.players.every(p => p.state.me.alive), 'someone died despite the Bodyguard self-save');
  assertNoLeaks(room);

  // Hunter gets a choice after a night death and can take a second player.
  room = await createPowerRoom('HN', 'hunter', 6);
  const hunter = room.players.find(p => p.state.me.power === 'hunter');
  const hunterVictim = hunter.state.me.id;
  const followup = room.players.find(p => p.state.me.alive && p !== hunter && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, hunterVictim, { hunterTarget: followup.state.me.id });
  assert.equal(hunter.state.me.alive, false, 'Hunter night victim survived');
  assert.equal(followup.state.me.alive, false, 'Hunter did not take their chosen target');

  // Cutthroat can only kill an adjacent living seat and only once per game.
  room = await createPowerRoom('CT', 'cutthroat', 6);
  const cutthroat = room.players.find(p => p.state.me.power === 'cutthroat');
  const seatById = new Map(room.players[0].state.players.map(p => [p.id, p.seat]));
  const seats = [...room.players].sort((a, b) => seatById.get(a.state.me.id) - seatById.get(b.state.me.id));
  const ci = seats.indexOf(cutthroat);
  const adjacent = [seats[(ci + 1) % seats.length], seats[(ci + seats.length - 1) % seats.length]]
    .find(p => p.state.me.allegiance !== 'werewolf');
  const distant = seats[(ci + 3) % seats.length];
  assert.ok(adjacent, 'Cutthroat has no adjacent non-werewolf target');
  // Daytime only: a night attempt does nothing.
  act(cutthroat, 'cutthroat', { target: adjacent.state.me.id });
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(cutthroat.state.me.cutthroatUsed, false, 'Cutthroat acted at night');
  const wolfVictim = room.players.find(p => p !== cutthroat && p !== adjacent && p !== distant && p.state.me.allegiance !== 'werewolf');
  await finishNightWithPowers(room, wolfVictim.state.me.id);
  act(cutthroat, 'cutthroat', { target: distant.state.me.id });
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(distant.state.me.alive, true, 'Cutthroat killed a non-adjacent target');
  act(cutthroat, 'cutthroat', { target: adjacent.state.me.id });
  await waitUntil(() => cutthroat.state.me.cutthroatUsed && !adjacent.state.me.alive, 'Cutthroat usage recorded');
  const otherAdjacent = seats[(ci + 1) % seats.length] === adjacent
    ? seats[(ci + seats.length - 1) % seats.length]
    : seats[(ci + 1) % seats.length];
  if (otherAdjacent.state.me.alive) {
    act(cutthroat, 'cutthroat', { target: otherAdjacent.state.me.id });
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(otherAdjacent.state.me.alive, true, 'Cutthroat used more than once');
  }
  assertNoLeaks(room);

  // Two passed votes in one day automatically advance the night.
  room = await makeRoom(7, 0, 'DV', 1, () => true, seerless);
  await finishNightWithoutSeer(room, pickVictim(room));
  for (let i = 0; i < 2; i++) {
    const target = room.players.find(p => p.state.me.alive && p.state.me.allegiance === 'villager');
    const status = await callVote(room, target.state.me.id, new Set(living(room)));
    if (i === 0) assert.equal(status, 'day', 'first passed vote should leave one elimination remaining');
  }
  await waitUntil(() => room.players.every(p => p.state.phase === 'night' && p.state.step === 'wolves'), 'second elimination advances night');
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
  await waitUntil(() => room.players.every(p => p.state.nominations?.some(x => x.target === target)), 'nomination');
  const seconder = room.players.find(p => aliveIds.includes(p.state.me.id) &&
    p.state.me.id !== target && p.state.me.id !== proposer.state.me.id);
  act(seconder, 'second');
  await waitUntil(() => room.players.every(p => p.state.phase === 'vote'), 'defense starts');
  act(room.players[0], 'startVote');
  await waitUntil(() => room.players.every(p => p.state.nomination?.started), 'leader opens vote');
  const yes = new Set([proposer.state.me.id, seconder.state.me.id]);
  for (const player of room.players) {
    if (aliveIds.includes(player.state.me.id)) act(player, 'vote', { value: yes.has(player.state.me.id) });
  }
  await waitUntil(() => room.players.every(p => p.state.phase === 'day'), 'two of four votes fail');
  assert.equal(room.players[0].state.log[0].text.includes('survived the vote'), true);
  await endDay(room);
  const nightTwo = await finishNight(room, pickVictim(room));
  assert.equal(nightTwo.seerWake.me.alive, false, 'dead Seer was not called on the later night');
  // Two werewolves against two others with no village kill path left ends
  // the game at parity — the village can never carry a vote.
  assert.equal(room.players[0].state.phase, 'over', 'parity with no village path did not end the game');
  assert.match(room.players[0].state.winner, /Werewolves win/);
  assertEndCards(room);
}

function assertEndCards(room) {
  for (const player of room.players) {
    for (const p of player.state.players) assert.ok(Array.isArray(p.cards), 'end-game cards were not revealed');
    assert.ok(player.state.gameSummary, 'end-game play-by-play was not revealed');
    assert.equal(player.state.gameSummary.cards.length, room.players.length, 'final card roster is incomplete');
    assert.ok(player.state.gameSummary.events.length, 'play-by-play is empty');
  }
  const events = room.players[0].state.gameSummary.events;
  assert.ok(events.some(event => event.kind === 'Secret revealed' && /died from/.test(event.text)),
    'play-by-play did not reveal hidden night actions');
  assert.ok(events.some(event => /was voted out|survived the vote/.test(event.text)),
    'play-by-play did not include vote resolution');
}

async function minionAllegiance() {
  // The Minion knows the werewolves, the werewolves don't know the Minion,
  // and the Minion counts on the wolves' side for parity.
  const room = await makeRoom(4, 0, 'MN', 1, () => true, {}, async () => {}, 1);
  const minion = room.players.find(p => p.state.me.allegiance === 'minion');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  assert.ok(minion && wolf, 'Minion and Werewolf cards were not dealt');
  assert.deepEqual(minion.state.me.wolves, [wolf.state.me.id], 'Minion does not know the werewolf');
  assert.notEqual(wolf.state.players.find(p => p.id === minion.state.me.id).wolf, true,
    'werewolf can identify the Minion');
  const villager = room.players.find(p => p.state.me.allegiance === 'villager');
  await finishNightWithoutSeer(room, villager.state.me.id);
  assert.equal(room.players[0].state.phase, 'over', 'wolf+minion parity did not end the game');
  assert.match(room.players[0].state.winner, /Werewolves win/);

  // Villagers still win by eliminating the werewolves, Minion alive or not.
  const room2 = await makeRoom(6, 0, 'MV', 1, () => true, {}, async () => {}, 1);
  const wolf2 = room2.players.find(p => p.state.me.allegiance === 'werewolf');
  const victim2 = room2.players.find(p => p.state.me.allegiance === 'villager');
  await finishNightWithoutSeer(room2, victim2.state.me.id);
  const status = await callVote(room2, wolf2.state.me.id, new Set(living(room2)));
  assert.equal(status, 'over');
  assert.match(room2.players[0].state.winner, /Villagers win/);
}

async function cupidLovers() {
  // Lovers die together.
  let room = await createPowerRoom('CU', 'cupid', 6);
  let cupid = room.players.find(p => p.state.me.power === 'cupid');
  let lovers = room.players.filter(p => p !== cupid && p.state.me.allegiance !== 'werewolf').slice(0, 2);
  await finishNightWithPowers(room, lovers[0].state.me.id,
    { cupidPair: lovers.map(p => p.state.me.id) });
  assert.equal(lovers[0].state.me.alive, false);
  assert.equal(lovers[1].state.me.alive, false, 'lover survived their partner\'s death');
  assert.ok(room.players[0].state.log.some(line => line.text.includes('died of a broken heart')));

  // Lovers win as the last two standing.
  room = await createPowerRoom('CL', 'cupid', 4);
  cupid = room.players.find(p => p.state.me.power === 'cupid');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  lovers = room.players.filter(p => p !== cupid && p !== wolf);
  assert.equal(lovers.length, 2);
  await finishNightWithPowers(room, cupid.state.me.id,
    { cupidPair: lovers.map(p => p.state.me.id) });
  assert.equal(lovers[0].state.me.lover, lovers[1].state.me.id, 'lover does not know their partner');
  const status = await callVote(room, wolf.state.me.id, new Set(living(room)));
  assert.equal(status, 'over');
  assert.match(room.players[0].state.winner, /Lovers win/);
}

async function foxSniff() {
  const room = await createPowerRoom('FX', 'fox', 7);
  const fox = room.players.find(p => p.state.me.power === 'fox');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const seats = [...room.players].sort((a, b) =>
    a.state.players.find(p => p.id === a.state.me.id).seat -
    b.state.players.find(p => p.id === b.state.me.id).seat);
  const wolfIndex = seats.indexOf(wolf);
  const besideWolf = [seats[(wolfIndex + 1) % seats.length],
    seats[(wolfIndex - 1 + seats.length) % seats.length]].find(p => p !== fox);
  const farFromWolf = seats[(wolfIndex + 3) % seats.length];
  const victim1 = room.players.find(p => p !== fox && p !== wolf && p !== besideWolf);
  await finishNightWithPowers(room, victim1.state.me.id, { foxTarget: besideWolf.state.me.id });
  assert.match(fox.state.me.seen, /A werewolf is/, 'Fox missed the wolf beside the target');
  assert.equal(fox.state.me.foxLost, false);
  const livingSeats = seats.filter(p => p.state.me.alive);
  const far2 = livingSeats.find((p, i) => p !== fox && p !== wolf &&
    ![livingSeats[(i - 1 + livingSeats.length) % livingSeats.length], p,
      livingSeats[(i + 1) % livingSeats.length]].includes(wolf));
  const victim2 = room.players.find(p => p.state.me.alive && p !== fox && p !== wolf && p !== far2);
  await endDay(room);
  await finishNightWithPowers(room, victim2.state.me.id, { foxTarget: far2.state.me.id });
  assert.match(fox.state.me.seen, /No werewolf is/, 'Fox reported a wolf where there was none');
  assert.equal(fox.state.me.foxLost, true, 'Fox kept the power after a wrong sniff');
  const seenAfterLoss = fox.state.me.seen;
  const victim3 = room.players.find(p => p.state.me.alive && p !== fox && p !== wolf);
  await endDay(room);
  await finishNightWithPowers(room, victim3.state.me.id, { foxTarget: wolf.state.me.id });
  assert.equal(fox.state.me.seen, seenAfterLoss, 'spent Fox acted again');
}

async function whiteWolf() {
  let room;
  for (let attempt = 1; attempt <= 12 && !room; attempt++) {
    room = await makeRoom(7, 0, `WW${attempt}`, 2, candidate =>
      candidate.players.some(p => p.state.me.power === 'whitewolf'), { whitewolf: true });
  }
  assert.ok(room, 'could not deal White Wolf');
  const white = room.players.find(p => p.state.me.power === 'whitewolf');
  const otherWolf = room.players.find(p =>
    p.state.me.allegiance === 'werewolf' && p !== white);
  const villager = () => room.players.find(p =>
    p.state.me.alive && p.state.me.allegiance === 'villager');
  // Night 1 is odd: the White Wolf cannot hunt the pack yet.
  await finishNightWithPowers(room, villager().state.me.id,
    { whiteWolfTarget: otherWolf.state.me.id });
  assert.equal(otherWolf.state.me.alive, true, 'White Wolf killed on an odd night');
  await endDay(room);
  // Night 2: the White Wolf kills the other werewolf.
  await finishNightWithPowers(room, villager().state.me.id,
    { whiteWolfTarget: otherWolf.state.me.id });
  assert.equal(otherWolf.state.me.alive, false, 'White Wolf did not kill the other werewolf');
}

async function knightRevenge() {
  const room = await createPowerRoom('KN', 'knight', 7);
  const knight = room.players.find(p => p.state.me.power === 'knight');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  await finishNightWithPowers(room, knight.state.me.id);
  assert.equal(knight.state.me.alive, false);
  assert.equal(wolf.state.me.alive, true, 'rusty sword struck immediately');
  await endDay(room);
  const victim2 = room.players.find(p =>
    p.state.me.alive && p.state.me.allegiance === 'villager');
  await finishNightWithPowers(room, victim2.state.me.id);
  assert.equal(wolf.state.me.alive, false, 'rusty sword did not claim the werewolf');
  assert.ok(room.players[0].state.log.some(line => line.text.includes("rusty sword")),
    'village was not told about the rusty sword');
}

async function villageIdiotVote() {
  const room = await createPowerRoom('VI', 'villageidiot', 6);
  const idiot = room.players.find(p => p.state.me.power === 'villageidiot');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const victim = room.players.find(p => p !== idiot && p !== wolf);
  await finishNightWithPowers(room, victim.state.me.id);
  // Five alive, threshold is three. Only two players vote yes; the Idiot
  // tries to vote no but is forced to yes, which carries the elimination.
  const yesVoters = room.players.filter(p =>
    p.state.me.alive && p !== idiot && p !== wolf).slice(0, 2);
  const status = await callVote(room, wolf.state.me.id,
    new Set(yesVoters.map(p => p.state.me.id)));
  assert.equal(wolf.state.me.alive, false, 'Village Idiot was not forced to vote yes');
  assert.equal(status, 'over');
  assert.match(room.players[0].state.winner, /Villagers win/);
}

async function parityPlaysOn() {
  // Matching the village does not end the game: at 2v2 a werewolf Village
  // Idiot can be voted out by the two villagers plus their own forced yes.
  let room;
  for (let attempt = 1; attempt <= 20 && !room; attempt++) {
    room = await makeRoom(5, 0, `PI${attempt}`, 2, candidate => {
      const idiot = candidate.players.find(p => p.state.me.power === 'villageidiot');
      return idiot?.state.me.allegiance === 'werewolf';
    }, { villageidiot: true });
  }
  assert.ok(room, 'could not deal Village Idiot to a werewolf');
  const idiotWolf = room.players.find(p => p.state.me.power === 'villageidiot');
  const victim = room.players.find(p => p.state.me.allegiance === 'villager');
  await finishNightWithPowers(room, victim.state.me.id);
  assert.equal(room.players[0].state.phase, 'day',
    'game ended at parity instead of playing on');
  const villagers = room.players.filter(p =>
    p.state.me.alive && p.state.me.allegiance === 'villager');
  const status = await callVote(room, idiotWolf.state.me.id,
    new Set(villagers.map(p => p.state.me.id)));
  assert.equal(idiotWolf.state.me.alive, false,
    'village could not vote out the idiot werewolf at parity');
  assert.notEqual(status, 'over', 'game should continue with one werewolf left');
}

async function pacifistVote() {
  const room = await createPowerRoom('PA', 'pacifist', 6);
  const pacifist = room.players.find(p => p.state.me.power === 'pacifist');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const victim = room.players.find(p => p !== pacifist && p !== wolf);
  await finishNightWithPowers(room, victim.state.me.id);
  // Five alive, threshold three. Two genuine yes votes plus the Pacifist
  // trying to vote yes must still fail: their ballot is forced to no.
  const yesVoters = room.players.filter(p =>
    p.state.me.alive && p !== pacifist && p !== wolf).slice(0, 2);
  const status = await callVote(room, wolf.state.me.id,
    new Set([...yesVoters.map(p => p.state.me.id), pacifist.state.me.id]));
  assert.equal(wolf.state.me.alive, true, 'Pacifist was not forced to vote no');
  assert.equal(status, 'day');
}

async function lycanReadsWolf() {
  let room;
  for (let attempt = 1; attempt <= 20 && !room; attempt++) {
    room = await makeRoom(6, 0, `LY${attempt}`, 1, candidate => {
      const seer = candidate.players.find(p => p.state.me.power === 'seer');
      return seer && seer.state.me.allegiance !== 'werewolf';
    }, { seer: true, lycan: true, bear: true });
  }
  assert.ok(room, 'could not deal Seer/Lycan/Bear');
  const lycan = room.players.find(p => p.state.me.power === 'lycan');
  const seer = room.players.find(p => p.state.me.power === 'seer');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  assert.equal(lycan.state.me.allegiance, 'villager', 'Lycan not dealt to a Villager');
  const victim = room.players.find(p =>
    p !== lycan && p !== seer && p !== wolf && p.state.me.power !== 'bear');
  await finishNightWithPowers(room, victim.state.me.id, { seerTarget: lycan.state.me.id });
  assert.match(seer.state.me.seen, /is a werewolf/, 'Seer did not read the Lycan as a werewolf');
}

async function princeSurvivesVote() {
  const room = await createPowerRoom('PR', 'prince', 6);
  const prince = room.players.find(p => p.state.me.power === 'prince');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const victim = room.players.find(p => p !== prince && p !== wolf);
  await finishNightWithPowers(room, victim.state.me.id);
  const everyone = new Set(living(room));
  let status = await callVote(room, prince.state.me.id, everyone);
  assert.equal(prince.state.me.alive, true, 'Prince died to the first vote');
  assert.equal(status, 'day');
  assert.ok(room.players[0].state.log.some(line => line.text.includes('is Prince Naman')),
    'Prince Naman was not publicly revealed');
  assert.equal(room.players[0].state.players.find(p => p.id === prince.state.me.id).prince, true);
  // The second vote the same day eliminates them for real.
  status = await callVote(room, prince.state.me.id, everyone);
  assert.equal(prince.state.me.alive, false, 'Prince survived the second vote');
}

async function piedPiperWin() {
  const room = await makeRoom(5, 0, 'PP', 1, () => true, {}, async () => {}, 0, 1);
  const piper = room.players.find(p => p.state.me.allegiance === 'piedpiper');
  assert.ok(piper, 'Pied Piper allegiance was not dealt');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const villagers = room.players.filter(p => p !== piper && p !== wolf);
  await finishNightWithPowers(room, villagers[2].state.me.id,
    { piperPair: [villagers[0].state.me.id, villagers[1].state.me.id] });
  assert.equal(villagers[0].state.me.charmed, true, 'charmed player was not told');
  assert.equal(wolf.state.me.charmed, undefined);
  await endDay(room);
  await finishNightWithPowers(room, villagers[1].state.me.id,
    { piperPair: [wolf.state.me.id, villagers[0].state.me.id] });
  assert.equal(room.players[0].state.phase, 'over');
  assert.match(room.players[0].state.winner, /Pied Piper wins/);
}

async function reconnectByName() {
  const room = await makeRoom(4, 0, 'RN');
  const original = room.players[1];
  // No token, same name + lobby code, mid-game: restores the same seat.
  const rejoined = await connectPlayer(original.name.toUpperCase(), room.code);
  assert.equal(rejoined.state.me.id, original.state.me.id,
    'name reconnect did not restore player identity');
  assert.equal(rejoined.state.me.allegiance, original.state.me.allegiance,
    'name reconnect lost private role');
  rejoined.socket.disconnect();
  assert.ok(room.players[3].says.length > 0,
    'narrator prompts were not broadcast to non-host players');
  assert.ok(room.players[3].sounds.includes('night'),
    'night sound effect was not broadcast');
}

async function cursedTurns() {
  const room = await createPowerRoom('CU2', 'cursed', 6);
  const cursed = room.players.find(p => p.state.me.power === 'cursed');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  assert.equal(cursed.state.me.allegiance, 'villager');
  await finishNightWithPowers(room, cursed.state.me.id);
  assert.equal(cursed.state.me.alive, true, 'Cursed died instead of turning');
  assert.equal(cursed.state.me.allegiance, 'werewolf', 'Cursed did not turn');
  assert.equal(wolf.state.players.find(p => p.id === cursed.state.me.id).wolf, true,
    'pack cannot see the turned Cursed');
  assert.ok(room.players[0].says.some(line => line.includes('No one died in the night.')));
}

async function ravenMark() {
  const room = await createPowerRoom('RA', 'raven', 6);
  const raven = room.players.find(p => p.state.me.power === 'raven');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const victim = room.players.find(p => p !== raven && p !== wolf);
  await finishNightWithPowers(room, victim.state.me.id, { ravenTarget: wolf.state.me.id });
  assert.equal(room.players[0].state.ravenMark, wolf.state.me.id, 'Raven mark not public');
  // Five alive, threshold three weighted: true double means two genuine
  // yes ballots (counting as four) carry it; one yes (two) would not.
  const yesVoters = room.players.filter(p =>
    p.state.me.alive && p !== wolf && p !== raven).slice(0, 2);
  const status = await callVote(room, wolf.state.me.id, new Set(yesVoters.map(p => p.state.me.id)));
  assert.equal(wolf.state.me.alive, false, 'Raven double vote did not carry');
  assert.equal(status, 'over');
}

async function angelWin() {
  let room = await createPowerRoom('AN', 'angel', 6);
  let angel = room.players.find(p => p.state.me.power === 'angel');
  await finishNightWithPowers(room, angel.state.me.id);
  assert.equal(room.players[0].state.phase, 'over');
  assert.match(room.players[0].state.winner, /Angel wins/);

  room = await createPowerRoom('AV', 'angel', 6);
  angel = room.players.find(p => p.state.me.power === 'angel');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const victim = room.players.find(p => p !== angel && p !== wolf);
  await finishNightWithPowers(room, victim.state.me.id);
  const status = await callVote(room, angel.state.me.id, new Set(living(room)));
  assert.equal(status, 'over');
  assert.match(room.players[0].state.winner, /Angel wins/);
}

async function mediumSignals() {
  const room = await createPowerRoom('ME', 'medium', 7);
  const medium = room.players.find(p => p.state.me.power === 'medium');
  assert.equal(medium.state.me.allegiance, 'villager',
    'Medium was not dealt to a villager');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const victim = room.players.find(p => p !== medium && p !== wolf);
  await finishNightWithPowers(room, victim.state.me.id);
  assert.equal(victim.state.me.alive, false);
  for (const player of room.players)
    if (player !== medium)
      assert.equal(player.state.me.mediumMessages, undefined, 'medium inbox leaked');
  await endDay(room);
  const victim2 = room.players.find(p =>
    p.state.me.alive && p !== medium && p !== wolf);
  await finishNightWithPowers(room, victim2.state.me.id, {
    mediumSignal: { from: victim, gesture: '🐺', target: wolf.state.me.id },
  });
  const messages = medium.state.me.mediumMessages;
  assert.equal(messages.length, 1, 'Medium did not keep the signal in hand history');
  assert.equal(messages[0].fromName, victim.name);
  assert.equal(messages[0].gesture, '🐺');
  assert.equal(messages[0].targetName, wolf.name);
}

async function guardianAngelSave() {
  const room = await createPowerRoom('GA', 'guardianangel', 7);
  const guardian = room.players.find(p => p.state.me.power === 'guardianangel');
  assert.equal(guardian.state.me.allegiance, 'villager',
    'Guardian Angel was not dealt to a villager');
  const ward = room.players.find(p => p.state.me.id === guardian.state.me.guardianWardId);
  assert.ok(ward && ward !== guardian, 'Guardian Angel has no ward');
  assert.ok(['villager', 'mason'].includes(ward.state.me.allegiance),
    'ward is not villager-side');
  for (const player of room.players)
    if (player !== guardian)
      assert.equal(player.state.me.guardianWardId, undefined, 'ward pairing leaked');
  await finishNightWithPowers(room, ward.state.me.id);
  assert.equal(ward.state.me.alive, true, 'guardian heal did not save the ward');
  assert.equal(guardian.state.me.guardianHealUsed, true);
  assert.ok(room.players[0].state.log.some(line =>
    line.text === `A guardian angel saved ${ward.name}.`),
    'public guardian save line missing');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  const status = await callVote(room, wolf.state.me.id, new Set(living(room)));
  assert.equal(status, 'over');
  assert.equal(room.players[0].state.winner, 'Villagers win');
  assert.deepEqual(room.players[0].state.gameSummary.guardianAngelWins,
    [{ guardian: guardian.name, ward: ward.name }]);
}

async function diseasedSickWolves() {
  const room = await createPowerRoom('DI', 'diseased', 6);
  const diseased = room.players.find(p => p.state.me.power === 'diseased');
  assert.notEqual(diseased.state.me.allegiance, 'werewolf',
    'Diseased was dealt to a werewolf');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  await finishNightWithPowers(room, diseased.state.me.id);
  assert.equal(diseased.state.me.alive, false);
  await endDay(room);
  const victim2 = room.players.find(p =>
    p.state.me.alive && p.state.me.allegiance === 'villager');
  await finishNightWithPowers(room, victim2.state.me.id);
  assert.equal(victim2.state.me.alive, true,
    'sick werewolves killed the following night');
  await endDay(room);
  await finishNightWithPowers(room, victim2.state.me.id);
  assert.equal(victim2.state.me.alive, false,
    'werewolves stayed sick for more than one night');
}

async function masonWordRule() {
  // A Mason says it: both Masons die, and two daytime deaths bring night.
  let room = await makeRoom(7, 0, 'MW', 1, () => true, {}, async () => {}, 0, 0, 2);
  let masons = room.players.filter(p => p.state.me.allegiance === 'mason');
  const wolf = room.players.find(p => p.state.me.allegiance === 'werewolf');
  let victim = room.players.find(p =>
    p.state.me.allegiance === 'villager');
  await finishNightWithPowers(room, victim.state.me.id);
  act(room.players[0], 'saidMason', { target: masons[0].state.me.id });
  await waitUntil(() => masons.every(p => !p.state.me.alive), 'both Masons die');
  await waitUntil(() => room.players[0].state.phase === 'night', 'night after two Mason deaths');

  // Anyone else says it: they die alone; a second daytime death ends the day.
  room = await makeRoom(7, 0, 'MX', 1, () => true, {}, async () => {}, 0, 0, 2);
  masons = room.players.filter(p => p.state.me.allegiance === 'mason');
  const loudmouth = room.players.find(p =>
    p.state.me.allegiance === 'villager');
  victim = room.players.find(p => p !== loudmouth &&
    p.state.me.allegiance === 'villager');
  await finishNightWithPowers(room, victim.state.me.id);
  act(room.players[0], 'saidMason', { target: loudmouth.state.me.id });
  await waitUntil(() => !loudmouth.state.me.alive, 'loudmouth dies');
  assert.ok(masons.every(p => p.state.me.alive), 'Masons died for someone else\'s word');
  assert.equal(room.players[0].state.phase, 'day');
  const second = room.players.find(p => p.state.me.alive &&
    p.state.me.allegiance === 'villager');
  act(room.players[0], 'saidMason', { target: second.state.me.id });
  await waitUntil(() => room.players[0].state.phase === 'night',
    'night after second daytime death');
}

async function main() {
  await waitForServer();
  await tannerWin();
  await villagerWinAndSeerDyingNight();
  await wolfWinAndStrictMajority();
  await bearAdjacency();
  await minionAllegiance();
  await cupidLovers();
  await foxSniff();
  await whiteWolf();
  await knightRevenge();
  await villageIdiotVote();
  await parityPlaysOn();
  await pacifistVote();
  await lycanReadsWolf();
  await princeSurvivesVote();
  await piedPiperWin();
  await masonWordRule();
  await reconnectByName();
  await cursedTurns();
  await ravenMark();
  await angelWin();
  await mediumSignals();
  await guardianAngelSave();
  await diseasedSickWolves();
  await roleNeutralNightCalls();
  await masonPairing();
  await newPowerRules();
  console.log('Passed: win conditions; reconnects and turn checks; hidden information; strict majority; Bear, Masons, Tough Girl, Kamikaze Wolf; other powers; two vote eliminations.');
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
