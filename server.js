const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { randomUUID, randomInt } = require('crypto');

const app = express();
app.use(express.static(__dirname + '/public'));
const server = http.createServer(app);
const io = new Server(server);
const rooms = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const promptPause = Number(process.env.PROMPT_PAUSE_MS ?? 4500);
const closePromptPause = Number(process.env.CLOSE_PROMPT_PAUSE_MS ?? 3000);
const deadRolePause = Number(process.env.DEAD_ROLE_PAUSE_MS ?? 3000);
const deadRoleJitter = Number(process.env.DEAD_ROLE_JITTER_MS ?? 2000);

// Add new powers here. nightOrder decides when they wake.
const POWERS = {
  seer: {
    name: 'Seer', nightOrder: 20,
    wake: 'Seer, open your eyes and choose someone to check.',
    sleep: 'Seer, close your eyes.',
    act(room, actor, target) {
      if (target === actor) return false;
      actor.seen = `${target.name} is ${target.allegiance === 'werewolf' ? '' : 'not '}a werewolf.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      return true; // night continues once the Seer taps Done
    },
  },
  masons: {
    name: 'Masons', nightOrder: 10, firstNightOnly: true, automatic: true,
    wake: 'Masons, open your eyes and recognize each other.',
    sleep: 'Masons, close your eyes.',
  },
  soothsayer: {
    name: 'Soothsayer', nightOrder: 15, firstNightOnly: true,
    wake: 'Soothsayer, open your eyes and choose two players.',
    sleep: 'Soothsayer, close your eyes.',
    act(room, actor, first, second) {
      if (!first || !second || first === actor || second === actor || first === second) return false;
      const group = player => player.allegiance === 'werewolf' ? 'werewolf' : 'villager';
      actor.seen = `${first.name} and ${second.name} ${group(first) === group(second) ? 'share' : 'do not share'} an allegiance.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      return true;
    },
  },
  witch: {
    name: 'Witch', nightOrder: 30,
    wake: 'Witch, open your eyes. You may kill one player, save the village, or keep your potion.',
    sleep: 'Witch, close your eyes.',
  },
  silencer: {
    name: 'Silencer', nightOrder: 40,
    wake: 'Silencer, open your eyes and choose someone to silence.',
    sleep: 'Silencer, close your eyes.',
    act(room, actor, target) {
      if (!target || target === actor) return false;
      room.silencedId = target.id;
      return true;
    },
  },
  hunter: {
    name: 'Hunter', passive: true,
  },
  cutthroat: {
    name: 'Cutthroat', passive: true,
  },
  bear: {
    name: 'Bear', nightOrder: 100, passive: true,
  },
};

const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const living = room => room.players.filter(p => p.alive);
const wolves = room => living(room).filter(p => p.allegiance === 'werewolf');

// Each player only ever receives what they are allowed to know.
function view(room, me) {
  const over = room.phase === 'over';
  const isWolf = me.allegiance === 'werewolf';
  return {
    code: room.code, phase: room.phase, settings: room.settings, log: room.log,
    winner: room.winner, nomination: room.nomination,
    powers: Object.entries(POWERS).map(([id, p]) => ({ id, name: p.name })),
    step: room.step,
    dayEliminations: room.dayEliminations || 0,
    nightNumber: room.nightNumber || 0,
    me: { id: me.id, host: me.id === room.players[0].id, alive: me.alive,
      allegiance: me.allegiance, power: me.power, ready: me.ready, seen: me.seen,
      readings: me.readings || [], powerActed: me.lastPowerActionNight === room.nightNumber,
      silenced: room.silencedId === me.id && ['day', 'vote'].includes(room.phase),
      hunterPending: room.pendingHunter === me.id,
      witchUsed: me.power === 'witch' ? !!me.witchUsed : undefined,
      cutthroatUsed: me.power === 'cutthroat' ? !!me.cutthroatUsed : undefined,
      masons: me.power === 'masons' && room.masonsRevealed ? room.masons.filter(id => id !== me.id) : undefined,
      vote: room.nomination?.votes?.[me.id] },
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, ready: p.ready,
      wolf: isWolf && p.allegiance === 'werewolf',
      pick: isWolf && room.step === 'wolves' ? room.picks[p.id] : undefined,
      silenced: room.silencedId === p.id && ['day', 'vote'].includes(room.phase),
      cards: over ? [p.allegiance, p.power] : undefined,
    })),
  };
}

function update(room) {
  if (room.nomination) room.nomination.cast = Object.keys(room.nomination.votes).length;
  for (const p of room.players) {
    const v = view(room, p);
    // votes stay secret until everyone has voted
    if (v.nomination) v.nomination = { ...v.nomination, votes: undefined };
    io.to(p.socket).emit('state', v);
  }
}

async function say(room, text, pause = promptPause) {
  io.to(room.players[0].socket).emit('say', text);
  await sleep(pause);
}

function checkWin(room) {
  const w = wolves(room).length;
  if (w === 0) room.winner = 'Villagers win';
  else if (w >= living(room).length - w) room.winner = 'Werewolves win';
  if (room.winner) room.phase = 'over';
  return !!room.winner;
}

function bearDetectsWolf(room) {
  const seats = [...room.players].sort((a, b) => a.seat - b.seat);
  if (seats.length < 2) return false;
  return seats.some((player, index) => {
    if (!player.alive || player.power !== 'bear') return false;
    const left = seats[(index - 1 + seats.length) % seats.length];
    const right = seats[(index + 1) % seats.length];
    return [left, right].some(neighbor => neighbor.alive && neighbor.allegiance === 'werewolf');
  });
}

function areAdjacent(room, a, b) {
  const seats = [...room.players].sort((x, y) => x.seat - y.seat);
  const index = seats.indexOf(a);
  if (index < 0 || seats.length < 2) return false;
  return seats[(index - 1 + seats.length) % seats.length] === b ||
    seats[(index + 1) % seats.length] === b;
}

function isSilenced(room, player) {
  return room.silencedId === player.id && ['day', 'vote'].includes(room.phase);
}

async function runAutomaticStep(room, step, wake, close) {
  await say(room, wake);
  room.step = step;
  if (step === 'masons') room.masonsRevealed = true;
  update(room);
  // Give the role time to look, with the same randomized pause used for hidden roles.
  await sleep(deadRolePause + randomInt(deadRoleJitter));
  room.step = null;
  update(room);
  await say(room, close, closePromptPause);
}

async function runStep(room, step, wake, close, someoneAwake) {
  await say(room, wake);
  room.step = step;
  const done = new Promise(r => (room.done = r));
  update(room);
  // Keep every role call open for a few seconds, including absent and dead roles.
  const artificialPause = sleep(deadRolePause + randomInt(deadRoleJitter));
  await Promise.all([someoneAwake ? done : Promise.resolve(), artificialPause]);
  room.step = null;
  update(room);
  await say(room, close, closePromptPause);
}

async function resolveDeaths(room, deaths, afterDeaths = async () => {}) {
  const hunterQueue = [];
  const killed = [];
  for (const death of deaths) {
    const player = room.players.find(p => p.id === death.id && p.alive);
    if (!player) continue;
    player.alive = false;
    killed.push(player.name);
    if (death.message !== false) room.log.unshift(death.message || `${player.name} was killed in the night.`);
    if (player.power === 'hunter') hunterQueue.push(player.id);
  }
  room.pendingHunter = null;
  update(room);

  while (hunterQueue.length) {
    const hunterId = hunterQueue.shift();
    const hunter = room.players.find(p => p.id === hunterId);
    if (!hunter || hunter.alive || !living(room).length) continue;
    room.pendingHunter = hunterId;
    room.step = 'hunter';
    const hunterChoice = new Promise(resolve => { room.done = resolve; });
    update(room);
    await say(room, 'The Hunter, choose one player to take with you.');
    const targetId = await hunterChoice;
    room.done = null;
    room.pendingHunter = null;
    room.step = null;
    const target = room.players.find(p => p.id === targetId && p.alive);
    if (!target) continue;
    target.alive = false;
    killed.push(target.name);
    room.log.unshift(`${target.name} was taken by the Hunter.`);
    if (target.power === 'hunter') hunterQueue.push(target.id);
    update(room);
  }

  room.pendingHunter = null;
  room.step = null;
  await afterDeaths(killed);
  return killed;
}

async function night(room) {
  Object.assign(room, { phase: 'night', step: null, nomination: null, picks: {},
    nightDeaths: [], nightSave: false, silencedId: null,
    nightNumber: (room.nightNumber || 0) + 1 });
  update(room);
  await say(room, 'Night falls. Everyone, close your eyes.');
  await runStep(room, 'wolves', 'Werewolves, open your eyes and choose a victim.',
    'Werewolves, close your eyes.', true);
  const victim = room.players.find(p => p.id === room.picks[wolves(room)[0].id]);

  const order = Object.keys(POWERS)
    .filter(id => !POWERS[id].passive)
    .sort((a, b) => POWERS[a].nightOrder - POWERS[b].nightOrder);
  for (const id of order) {
    if (POWERS[id].passive) continue;
    if (POWERS[id].firstNightOnly && room.nightNumber !== 1) continue;
    if (POWERS[id].automatic) {
      await runAutomaticStep(room, id, POWERS[id].wake, POWERS[id].sleep);
      continue;
    }
    // Powers act even if their holder is the wolves' target tonight.
    const inPlay = !!room.settings.powers[id];
    const awake = inPlay && living(room).some(p => p.power === id);
    await runStep(room, id, POWERS[id].wake, POWERS[id].sleep, awake);
  }

  const nightDeaths = room.nightSave ? [] : [
    { id: victim.id },
    ...room.nightDeaths.map(id => ({ id })),
  ];
  const uniqueDeaths = [...new Map(nightDeaths.map(death => [death.id, death])).values()];
  await resolveDeaths(room, uniqueDeaths, async killed => {
    const gameOver = checkWin(room);
    const growl = bearDetectsWolf(room);
    if (!gameOver) room.phase = 'day';
    room.dayEliminations = 0;
    room.log.unshift(growl
      ? 'The Bear growled. A living werewolf is in an adjacent seat.'
      : 'No Bear growl was heard today.');
    const silenced = room.players.find(p => p.id === room.silencedId && p.alive);
    if (silenced) room.log.unshift(`${silenced.name} is silenced and cannot speak or vote today.`);
    update(room);
    const news = killed.length
      ? `${killed.join(' and ')} ${killed.length === 1 ? 'was' : 'were'} killed in the night.`
      : 'No one died in the night.';
    await say(room, `Everyone, open your eyes. ${news} ${growl ? 'The Bear growls.' : 'No Bear growl is heard.'} ${room.winner || ''}`);
  });
}

async function resolveVote(room) {
  const n = room.nomination;
  const alive = living(room);
  const eligibleVoters = alive.filter(p => !isSilenced(room, p));
  if (!eligibleVoters.every(p => p.id in n.votes)) return;
  const target = room.players.find(p => p.id === n.target);
  const yes = alive.filter(p => n.votes[p.id]);
  const passed = yes.length > alive.length / 2;
  room.log.unshift(`${target.name} ${passed ? 'was voted out' : 'survived the vote'} (${yes.length} of ${alive.length}). Yes: ${yes.map(p => p.name).join(', ') || 'nobody'}.`);
  room.nomination = null;
  room.phase = 'day';
  if (!passed) { update(room); return; }
  room.dayEliminations = (room.dayEliminations || 0) + 1;
  const tannerVotedOut = target.allegiance === 'tanner';
  await resolveDeaths(room, [{ id: target.id, message: false }], async () => {
    if (tannerVotedOut) {
      room.winner = `${target.name} the Tanner wins`;
      room.phase = 'over';
    } else if (!checkWin(room)) {
      room.phase = 'day';
      if (room.dayEliminations >= 2) return night(room);
    }
    update(room);
  });
}

io.on('connection', socket => {
  let room, me;

  socket.on('join', ({ name, code, token } = {}, reply = () => {}) => {
    name = String(name || '').trim().slice(0, 20);
    code = String(code || '').trim().toUpperCase();
    if (code) {
      room = rooms.get(code);
      if (!room) return reply({ error: 'No lobby has that code.' });
    }
    me = room?.players.find(p => p.token === token);
    if (!me) {
      if (!name) return reply({ error: 'Enter your name.' });
      if (room && room.phase !== 'lobby') return reply({ error: 'That game already started.' });
      if (room?.players.some(p => p.name.toLowerCase() === name.toLowerCase()))
        return reply({ error: 'That name is taken.' });
      if (!room) {
        do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[randomInt(23)]).join('');
        while (rooms.has(code));
        room = { code, players: [], phase: 'lobby', log: [], picks: {},
          settings: { werewolves: 1, tanners: 1, powers: {
            seer: 1, bear: 0, masons: 0, soothsayer: 0, witch: 0,
            silencer: 0, hunter: 0, cutthroat: 0,
          } } };
        rooms.set(code, room);
      }
      me = { id: randomUUID(), token: randomUUID(), name, seat: room.players.length, alive: true };
      room.players.push(me);
    }
    me.socket = socket.id;
    reply({ code: room.code, token: me.token });
    update(room);
  });

  socket.on('act', async ({ type, target, target2, value } = {}, reply = () => {}) => {
    // A token can reconnect on a new socket. The old connection must lose control.
    if (!me || me.socket !== socket.id) return;
    const host = me === room.players[0];
    const t = room.players.find(p => p.id === target && p.alive);
    const n = room.nomination;

    if (room.pendingHunter) {
      if (type === 'hunter' && room.pendingHunter === me.id && t && typeof room.done === 'function')
        room.done(t.id);
      return;
    }

    if (type === 'cutthroat') {
      if (me.alive && me.power === 'cutthroat' && !me.cutthroatUsed && t && t !== me &&
          ['night', 'day', 'vote'].includes(room.phase) && areAdjacent(room, me, t)) {
        me.cutthroatUsed = true;
        if (room.phase === 'night') {
          room.nightDeaths.push(t.id);
        } else {
          room.nomination = null;
          room.phase = 'day';
          await resolveDeaths(room, [{ id: t.id, message: `${t.name} was killed by the Cutthroat.` }], async () => {
            if (!checkWin(room)) room.phase = 'day';
            update(room);
          });
        }
      }
      update(room);
      return;
    }

    if (type === 'settings' && host && room.phase === 'lobby') {
      const num = x => Math.max(0, Math.min(20, parseInt(x, 10) || 0));
      room.settings = { werewolves: num(value.werewolves), tanners: num(value.tanners),
        powers: Object.fromEntries(Object.keys(POWERS).map(id => [id, value.powers?.[id] ? 1 : 0])) };
    } else if (type === 'moveSeat' && host && room.phase === 'lobby') {
      const player = room.players.find(p => p.id === target);
      const direction = Number(value);
      if (player && (direction === -1 || direction === 1) && room.players.length > 1) {
        const seats = [...room.players].sort((a, b) => a.seat - b.seat);
        const index = seats.indexOf(player);
        const neighbor = seats[(index + direction + seats.length) % seats.length];
        [player.seat, neighbor.seat] = [neighbor.seat, player.seat];
      }
    } else if (type === 'start' && host && room.phase === 'lobby') {
      const { werewolves: w, tanners, powers } = room.settings;
      const count = room.players.length;
      if (count < 4) return reply('You need at least 4 players.');
      if (w < 1 || w + tanners > count || w >= count - w)
        return reply('Use at least 1 werewolf, fewer than half the players.');
      const villagerCount = count - w - tanners;
      if (powers.masons && villagerCount < 2)
        return reply('Masons needs at least two Villager allegiance cards.');
      const powerCardCount = Object.entries(powers).reduce((total, [id, enabled]) =>
        total + (enabled ? (id === 'masons' ? 2 : 1) : 0), 0);
      if (powerCardCount > count)
        return reply('There are more power cards than players.');
      const sides = shuffle(room.players.map((_, i) =>
        i < w ? 'werewolf' : i < w + tanners ? 'tanner' : 'villager'));
      room.players.forEach((p, i) => Object.assign(p,
        { allegiance: sides[i], power: null, alive: true, ready: false, seen: null,
          readings: [], lastPowerActionNight: null,
          witchUsed: false, cutthroatUsed: false }));
      const masonHolders = powers.masons
        ? shuffle(room.players.filter(p => p.allegiance === 'villager')).slice(0, 2)
        : [];
      masonHolders.forEach(p => (p.power = 'masons'));
      const powerRecipients = shuffle(room.players.filter(p => !p.power));
      for (const id of Object.keys(powers).filter(id => powers[id] && id !== 'masons')) {
        powerRecipients.pop().power = id;
      }
      room.masons = masonHolders.map(p => p.id);
      Object.assign(room, { phase: 'reveal', log: [], winner: null, nightNumber: 0,
        dayEliminations: 0, masonsRevealed: false, pendingHunter: null, silencedId: null });
    } else if (type === 'ready' && room.phase === 'reveal') {
      me.ready = true;
      if (room.players.every(p => p.ready)) return night(room);
    } else if (room.phase === 'night' && me.alive) {
      if (type === 'pick' && room.step === 'wolves' && me.allegiance === 'werewolf' && t && t.allegiance !== 'werewolf') {
        room.picks[me.id] = t.id;
        if (wolves(room).every(p => room.picks[p.id] === t.id)) room.done?.();
      } else if (type === 'power' && room.step === me.power && typeof POWERS[me.power]?.act === 'function' && t && me.lastPowerActionNight !== room.nightNumber) {
        const second = room.players.find(p => p.id === target2 && p.alive);
        if (POWERS[me.power].act(room, me, t, second)) {
          me.lastPowerActionNight = room.nightNumber;
          if (me.power === 'silencer') room.done?.();
        }
      } else if (type === 'witch' && room.step === 'witch' && me.power === 'witch' && !me.witchUsed) {
        if (value === 'save') {
          me.witchUsed = true;
          room.nightSave = true;
          room.done?.();
        } else if (value === 'kill' && t && t !== me) {
          me.witchUsed = true;
          room.nightDeaths.push(t.id);
          room.done?.();
        }
      } else if (type === 'done' && room.step === me.power && (me.lastPowerActionNight === room.nightNumber || me.power === 'witch')) {
        room.done?.();
      }
    } else if (type === 'nominate' && room.phase === 'day' && !n && me.alive && !isSilenced(room, me) && t && t !== me) {
      room.nomination = { target: t.id, by: me.id, votes: {} };
    } else if (type === 'second' && room.phase === 'day' && n && me.alive && !isSilenced(room, me) && me.id !== n.by && me.id !== n.target) {
      room.phase = 'vote';
    } else if (type === 'withdraw' && room.phase === 'day' && n && !isSilenced(room, me) && (me.id === n.by || host)) {
      room.nomination = null;
    } else if (type === 'vote' && room.phase === 'vote' && me.alive && !isSilenced(room, me)) {
      // A ballot is final once cast, even if a client sends another event.
      if (me.id in n.votes) return;
      n.votes[me.id] = !!value;
      await resolveVote(room);
    } else if (type === 'endDay' && host && room.phase === 'day') {
      return night(room);
    } else if (type === 'again' && host && room.phase === 'over') {
      Object.assign(room, { phase: 'lobby', winner: null, nomination: null, log: [],
        dayEliminations: 0, pendingHunter: null, silencedId: null, nightDeaths: [], nightSave: false });
      room.players.forEach(p => Object.assign(p, { alive: true, allegiance: null, power: null,
        witchUsed: false, cutthroatUsed: false, seen: null, readings: [], lastPowerActionNight: null }));
    }
    update(room);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Werewolf running on http://localhost:${port}`));
