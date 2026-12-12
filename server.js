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
      actor.seen = `${target.name} is ${target.allegiance === 'werewolf' || target.power === 'lycan' ? '' : 'not '}a werewolf.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Seer ${actor.name} checked ${target.name}: ${actor.seen}`);
      if (target.allegiance === 'werewolf' && target.power === 'kamikazewolf') {
        room.nightDeaths.push(
          { id: target.id, cause: 'Kamikaze Wolf' },
          { id: actor.id, cause: 'Kamikaze Wolf' },
        );
        recordSecret(room, `Night ${room.nightNumber}: Kamikaze Wolf ${target.name} triggered; both ${target.name} and Seer ${actor.name} were marked to die.`);
      }
      return true; // night continues once the Seer taps Done
    },
  },
  cupid: {
    name: 'Cupid', nightOrder: 5, firstNightOnly: true,
    wake: 'Cupid, open your eyes and choose two lovers.',
    sleep: 'Cupid, close your eyes.',
    act(room, actor, first, second) {
      if (!first || !second || first === second) return false;
      room.lovers = [first.id, second.id];
      recordSecret(room, `Night ${room.nightNumber}: Cupid ${actor.name} made ${first.name} and ${second.name} lovers.`);
      return true;
    },
  },
  whitewolf: {
    name: 'White Wolf', nightOrder: 8, allegiance: 'werewolf',
    wake: 'White Wolf, open your eyes.',
    sleep: 'White Wolf, close your eyes.',
    act(room, actor, target) {
      if (room.nightNumber % 2 !== 0 || !target || target === actor ||
        target.allegiance !== 'werewolf') return false;
      room.nightDeaths.push({ id: target.id, cause: 'White Wolf' });
      recordSecret(room, `Night ${room.nightNumber}: White Wolf ${actor.name} chose to kill werewolf ${target.name}.`);
      return true;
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
      const group = player => ['werewolf', 'minion'].includes(player.allegiance) ? 'werewolf' : 'villager';
      actor.seen = `${first.name} and ${second.name} ${group(first) === group(second) ? 'share' : 'do not share'} an allegiance.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Soothsayer ${actor.name} checked ${first.name} and ${second.name}: ${actor.seen}`);
      return true;
    },
  },
  fox: {
    name: 'Fox', nightOrder: 22,
    wake: 'Fox, open your eyes and choose someone to sniff out.',
    sleep: 'Fox, close your eyes.',
    act(room, actor, target) {
      if (!target || target === actor || actor.foxLost) return false;
      const circle = living(room).sort((a, b) => a.seat - b.seat);
      const index = circle.indexOf(target);
      const trio = [circle[(index - 1 + circle.length) % circle.length], target,
        circle[(index + 1) % circle.length]];
      const found = trio.some(p => p.allegiance === 'werewolf' || p.power === 'lycan');
      actor.seen = found
        ? `A werewolf is ${target.name} or sitting beside them.`
        : `No werewolf is ${target.name} or sitting beside them. Your nose goes quiet — the power is spent.`;
      if (!found) actor.foxLost = true;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Fox ${actor.name} sniffed ${target.name}: ${actor.seen}`);
      return true;
    },
  },
  bodyguard: {
    name: 'Bodyguard', nightOrder: 25,
    wake: 'Bodyguard, open your eyes and choose someone to protect.',
    sleep: 'Bodyguard, close your eyes.',
    act(room, actor, target) {
      if (!target || target.id === room.lastProtectedId) return false;
      room.protectedId = target.id;
      room.lastProtectedId = target.id;
      recordSecret(room, `Night ${room.nightNumber}: Bodyguard ${actor.name} protected ${target.name} from the werewolves.`);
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
      recordSecret(room, `Night ${room.nightNumber}: Silencer ${actor.name} silenced ${target.name} for the day.`);
      return true;
    },
  },
  hunter: {
    name: 'Hunter', passive: true,
  },
  cutthroat: {
    name: 'Cutthroat', passive: true,
  },
  toughgirl: {
    name: 'Tough Girl', passive: true,
  },
  kamikazewolf: {
    name: 'Kamikaze Wolf', passive: true, allegiance: 'werewolf',
  },
  bear: {
    name: 'Bear', nightOrder: 100, passive: true,
  },
  knight: {
    name: 'Knight with the Rusty Sword', passive: true,
  },
  villageidiot: {
    name: 'Village Idiot', passive: true,
  },
  pacifist: {
    name: 'Pacifist', passive: true,
  },
  lycan: {
    name: 'Lycan', passive: true, allegiance: 'villager',
  },
  prince: {
    name: 'Prince', passive: true,
  },
  diseased: {
    name: 'Diseased', passive: true,
  },
  angel: {
    name: 'Angel', passive: true,
  },
  raven: {
    name: 'Raven', nightOrder: 35,
    wake: 'Raven, open your eyes and choose someone to mark.',
    sleep: 'Raven, close your eyes.',
    act(room, actor, target) {
      if (!target || target === actor) return false;
      room.ravenMark = target.id;
      recordSecret(room, `Night ${room.nightNumber}: Raven ${actor.name} marked ${target.name}.`);
      return true;
    },
  },
  cursed: {
    name: 'Cursed', passive: true, allegiance: 'villager',
  },
  piedpiper: {
    name: 'Pied Piper', nightOrder: 45,
    wake: 'Pied Piper, open your eyes and choose two players to charm.',
    sleep: 'Pied Piper, close your eyes.',
    act(room, actor, first, second) {
      if (!first || !second || first === second || first === actor || second === actor) return false;
      room.charmed = [...new Set([...(room.charmed || []), first.id, second.id])];
      recordSecret(room, `Night ${room.nightNumber}: Pied Piper ${actor.name} charmed ${first.name} and ${second.name}.`);
      return true;
    },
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
    gameSummary: over ? room.gameSummary : undefined,
    powers: Object.entries(POWERS).map(([id, p]) => ({ id, name: p.name })),
    step: room.step,
    ravenMark: room.ravenMark || undefined,
    dayEliminations: room.dayEliminations || 0,
    nightNumber: room.nightNumber || 0,
    me: { id: me.id, host: me.id === room.players[0].id, alive: me.alive,
      allegiance: me.allegiance, power: me.power, ready: me.ready, seen: me.seen,
      readings: me.readings || [], powerActed: me.lastPowerActionNight === room.nightNumber,
      silenced: room.silencedId === me.id && ['day', 'vote'].includes(room.phase),
      hunterPending: room.pendingHunter === me.id,
      witchUsed: me.power === 'witch' ? !!me.witchUsed : undefined,
      lastProtected: me.power === 'bodyguard' ? room.lastProtectedId : undefined,
      cutthroatUsed: me.power === 'cutthroat' ? !!me.cutthroatUsed : undefined,
      masons: me.power === 'masons' && room.masonsRevealed ? room.masons.filter(id => id !== me.id) : undefined,
      foxLost: me.power === 'fox' ? !!me.foxLost : undefined,
      charmed: room.charmed?.includes(me.id) || undefined,
      lover: room.lovers?.includes(me.id) ? room.lovers.find(id => id !== me.id) : undefined,
      wolves: me.allegiance === 'minion'
        ? room.players.filter(p => p.allegiance === 'werewolf').map(p => p.id) : undefined,
      vote: room.nomination?.votes?.[me.id] },
    players: room.players.map(p => ({
      id: p.id, name: p.name, seat: p.seat, alive: p.alive, ready: p.ready,
      wolf: isWolf && p.allegiance === 'werewolf',
      pick: isWolf && room.step === 'wolves' ? room.picks[p.id] : undefined,
      silenced: room.silencedId === p.id && ['day', 'vote'].includes(room.phase),
      prince: p.princeRevealed || undefined,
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
  // Broadcast to everyone; each client decides whether to speak it
  // (narrator toggle), so remote players can follow along by ear.
  for (const player of room.players)
    if (player.socket) io.to(player.socket).emit('say', text);
  await sleep(pause);
}

function checkWin(room) {
  if (room.winner) { room.phase = 'over'; return true; }
  const w = wolves(room).length;
  const alive = living(room);
  if (alive.length === 1 && alive[0].power === 'whitewolf') room.winner = 'White Wolf wins';
  else if (alive.some(p => p.power === 'piedpiper') &&
    alive.every(p => p.power === 'piedpiper' || room.charmed?.includes(p.id)))
    room.winner = 'Pied Piper wins';
  else if (room.lovers && alive.length === 2 && alive.every(p => room.lovers.includes(p.id)))
    room.winner = 'Lovers win';
  else if (w === 0) room.winner = 'Villagers win';
  else if (w === 1 && alive.length === 2 && alive.some(p =>
    p.allegiance === 'villager' && p.power === 'toughgirl')) room.winner = 'Villagers win';
  // Strictly outnumber, not merely match: at parity the village may still
  // carry a vote (e.g. a werewolf Village Idiot forced to vote yes, or a
  // Tanner who would rather hang a wolf), so the game plays on.
  else if (w + alive.filter(p => p.allegiance === 'minion').length >
    alive.filter(p => !['werewolf', 'minion'].includes(p.allegiance)).length)
    room.winner = 'Werewolves win';
  if (room.winner) {
    room.phase = 'over';
    recordPublicEvent(room, `${room.winner}.`);
    revealGameSummary(room);
  }
  return !!room.winner;
}

function recordSecret(room, entry) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Secret revealed', text: entry });
}

function recordPublicEvent(room, entry) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Game event', text: entry });
}

function revealGameSummary(room) {
  if (room.gameSummary) return;
  room.gameSummary = {
    cards: room.players.map(player => ({
      player: player.name,
      allegiance: player.allegiance,
      power: player.power ? POWERS[player.power]?.name || player.power : null,
    })),
    events: [...(room.playByPlay || [])],
  };
}

function bearDetectsWolf(room) {
  // Judged on the daybreak state: the circle of living players closes up
  // over empty seats, so a Bear's neighbors are the nearest living players
  // on either side after that night's deaths have been resolved.
  const seats = [...room.players].filter(p => p.alive).sort((a, b) => a.seat - b.seat);
  if (seats.length < 2) return false;
  return seats.some((player, index) => {
    if (player.power !== 'bear') return false;
    const left = seats[(index - 1 + seats.length) % seats.length];
    const right = seats[(index + 1) % seats.length];
    return [left, right].some(neighbor => neighbor.allegiance === 'werewolf' || neighbor.power === 'lycan');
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
  if (step === 'masons') {
    room.masonsRevealed = true;
    if (room.settings.powers.masons) {
      const names = room.players.filter(p => p.power === 'masons').map(p => p.name);
      recordSecret(room, `Night ${room.nightNumber}: Masons ${names.join(' and ')} recognized each other.`);
    }
  }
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

function loverDeathPending(room) {
  if (!room.lovers) return false;
  const lovers = room.lovers.map(id => room.players.find(p => p.id === id));
  return lovers.some(p => p && !p.alive) && lovers.some(p => p && p.alive);
}

async function resolveDeaths(room, deaths, afterDeaths = async () => {}) {
  const hunterQueue = [];
  const killed = [];
  for (const death of deaths) {
    const player = room.players.find(p => p.id === death.id && p.alive);
    if (!player) continue;
    player.alive = false;
    player.toughGirlWounded = false;
    killed.push(player.name);
    recordSecret(room, `${player.name} died${death.cause ? ` from ${death.cause}` : ''}.`);
    if (death.message !== false) room.log.unshift(death.message || `${player.name} was killed in the night.`);
    if (player.power === 'hunter') hunterQueue.push(player.id);
  }
  room.pendingHunter = null;
  update(room);

  while (hunterQueue.length || loverDeathPending(room)) {
    if (!hunterQueue.length) {
      const partner = room.players.find(p => room.lovers.includes(p.id) && p.alive);
      partner.alive = false;
      partner.toughGirlWounded = false;
      killed.push(partner.name);
      room.log.unshift(`${partner.name} died of a broken heart.`);
      recordSecret(room, `${partner.name} died of a broken heart after their lover died.`);
      if (partner.power === 'hunter') hunterQueue.push(partner.id);
      update(room);
      continue;
    }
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
    target.toughGirlWounded = false;
    killed.push(target.name);
    room.log.unshift(`${target.name} was taken by the Hunter.`);
    recordSecret(room, `${hunter.name} the Hunter took ${target.name} with them.`);
    recordSecret(room, `${target.name} died from the Hunter's shot.`);
    if (target.power === 'hunter') hunterQueue.push(target.id);
    update(room);
  }

  room.pendingHunter = null;
  room.step = null;
  const angel = room.players.find(p => p.power === 'angel' && !p.alive);
  if (angel && room.nightNumber === 1 && killed.includes(angel.name) && !room.winner) {
    room.winner = `${angel.name} the Angel wins`;
    recordPublicEvent(room, `${angel.name} was the Angel and wins by dying in the first round.`);
  }
  await afterDeaths(killed);
  if (room.winner && room.phase !== 'over') {
    room.phase = 'over';
    revealGameSummary(room);
    update(room);
  }
  return killed;
}

async function night(room) {
  Object.assign(room, { phase: 'night', step: null, nomination: null, picks: {},
    nightDeaths: [], nightSave: false, silencedId: null, protectedId: null, ravenMark: null,
    nightNumber: (room.nightNumber || 0) + 1 });
  recordPublicEvent(room, `Night ${room.nightNumber} begins.`);
  update(room);
  await say(room, 'Night falls. Everyone, close your eyes.');
  await runStep(room, 'wolves', 'Werewolves, open your eyes and choose a victim.',
    'Werewolves, close your eyes.', true);
  const victim = room.players.find(p => p.id === room.picks[wolves(room)[0].id]);
  recordSecret(room, `Night ${room.nightNumber}: Werewolves agreed to kill ${victim.name}.`);

  // Only powers selected during setup are narrated. A selected power is
  // still called every night after its holder dies, so the prompt
  // sequence never leaks who is gone.
  const order = Object.keys(POWERS)
    .filter(id => !POWERS[id].passive && room.settings.powers[id])
    .sort((a, b) => POWERS[a].nightOrder - POWERS[b].nightOrder);
  for (const id of order) {
    if (POWERS[id].firstNightOnly && room.nightNumber !== 1) continue;
    if (POWERS[id].automatic) {
      recordSecret(room, `Night ${room.nightNumber}: ${POWERS[id].name} were called; the role step was given its full pause.`);
      await runAutomaticStep(room, id, POWERS[id].wake, POWERS[id].sleep);
      continue;
    }
    // Powers act even if their holder is the wolves' target tonight.
    const inPlay = !!room.settings.powers[id];
    const awake = inPlay && living(room).some(p => p.power === id);
    recordSecret(room, `Night ${room.nightNumber}: ${POWERS[id].name} were called; the role step was given its full pause${awake ? ' and an eligible living holder could act' : ''}.`);
    await runStep(room, id, POWERS[id].wake, POWERS[id].sleep, awake);
  }

  const extraNightDeaths = room.nightDeaths || [];
  const protectedFromWolves = room.protectedId === victim.id;
  if (protectedFromWolves)
    recordSecret(room, `Night ${room.nightNumber}: The Bodyguard's protection saved ${victim.name} from the werewolf attack.`);
  const toughGirlsDue = living(room).filter(p => p.power === 'toughgirl' && p.toughGirlWounded);
  const newlyWounded = !room.nightSave && !protectedFromWolves && victim.power === 'toughgirl' && !victim.toughGirlWounded &&
    !extraNightDeaths.some(death => death.id === victim.id);
  if (newlyWounded) {
    victim.toughGirlWounded = true;
    recordSecret(room, `Night ${room.nightNumber}: The wolves attacked Tough Girl ${victim.name}; the delayed death was scheduled for the following night.`);
  }
  if (room.nightSave) {
    recordSecret(room, `Night ${room.nightNumber}: The Witch used the blanket save${extraNightDeaths.length ? `; it prevented ${extraNightDeaths.map(d => room.players.find(p => p.id === d.id)?.name).filter(Boolean).join(', ')} from dying` : ''}.`);
    if (toughGirlsDue.length) recordSecret(room, `Night ${room.nightNumber}: The Witch's blanket save prevented Tough Girl ${toughGirlsDue.map(p => p.name).join(' and ')} from dying.`);
    toughGirlsDue.forEach(p => (p.toughGirlWounded = false));
  }
  const wolvesSick = room.wolvesSickDue === room.nightNumber;
  if (wolvesSick) {
    recordSecret(room, `Night ${room.nightNumber}: The werewolves were too sick to kill ${victim.name}.`);
    room.wolvesSickDue = null;
  }
  const cursedTurns = !room.nightSave && !protectedFromWolves && !wolvesSick && victim.power === 'cursed' &&
    victim.allegiance === 'villager' &&
    !extraNightDeaths.some(death => death.id === victim.id);
  if (cursedTurns) {
    victim.allegiance = 'werewolf';
    recordSecret(room, `Night ${room.nightNumber}: The wolves attacked Cursed ${victim.name}, who turned into a werewolf instead of dying.`);
  }
  const nightDeaths = room.nightSave ? [] : [
    ...(newlyWounded || protectedFromWolves || cursedTurns || wolvesSick ? [] : [{ id: victim.id, cause: 'Werewolf attack' }]),
    ...extraNightDeaths,
    ...toughGirlsDue.map(p => ({ id: p.id, cause: 'Delayed Tough Girl death' })),
  ];
  if (!room.nightSave && room.knightRevenge?.dueNight === room.nightNumber) {
    const target = room.players.find(p => p.id === room.knightRevenge.targetId && p.alive);
    if (target) {
      nightDeaths.push({ id: target.id, cause: 'Knight with the Rusty Sword',
        message: `${target.name} died from the Knight's rusty sword.` });
      recordSecret(room, `Night ${room.nightNumber}: The Knight's rusty sword claimed ${target.name}.`);
    }
    room.knightRevenge = null;
  }
  if (!room.nightSave && !protectedFromWolves && victim.power === 'knight' &&
      nightDeaths.some(death => death.id === victim.id && death.cause === 'Werewolf attack')) {
    const circle = living(room).sort((a, b) => a.seat - b.seat);
    const index = circle.indexOf(victim);
    let revengeTarget = null;
    for (let distance = 1; distance < circle.length && !revengeTarget; distance++) {
      const left = circle[(index - distance + circle.length) % circle.length];
      const right = circle[(index + distance) % circle.length];
      if (left.allegiance === 'werewolf') revengeTarget = left;
      else if (right.allegiance === 'werewolf') revengeTarget = right;
    }
    if (revengeTarget) {
      room.knightRevenge = { targetId: revengeTarget.id, dueNight: room.nightNumber + 1 };
      recordSecret(room, `Night ${room.nightNumber}: Knight ${victim.name} was killed by the werewolves; the rusty sword will claim ${revengeTarget.name} after the following night.`);
    }
  }
  if (!room.nightSave && victim.power === 'diseased' &&
      nightDeaths.some(death => death.id === victim.id && death.cause === 'Werewolf attack')) {
    room.wolvesSickDue = room.nightNumber + 1;
    recordSecret(room, `Night ${room.nightNumber}: The wolves ate Diseased ${victim.name} and will be too sick to kill the following night.`);
  }
  const uniqueDeaths = [...new Map(nightDeaths.map(death => [death.id, death])).values()];
  await resolveDeaths(room, uniqueDeaths, async killed => {
    const growl = bearDetectsWolf(room);
    recordPublicEvent(room, growl
      ? `Day ${room.nightNumber}: The Bear growled.`
      : `Day ${room.nightNumber}: No Bear growl was heard.`);
    const gameOver = checkWin(room);
    if (!gameOver) {
      room.phase = 'day';
      recordPublicEvent(room, `Day ${room.nightNumber} begins.`);
    }
    room.dayEliminations = 0;
    room.log.unshift(growl
      ? 'The Bear growled. A living werewolf is beside the Bear.'
      : 'No Bear growl was heard today.');
    const marked = room.players.find(p => p.id === room.ravenMark && p.alive);
    if (marked) room.log.unshift(`The Raven marked ${marked.name}. Votes against them count double today.`);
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
  const no = alive.filter(p => p.id in n.votes && !n.votes[p.id]);
  const ravenBonus = room.ravenMark === target.id ? 2 : 0;
  const passed = yes.length + ravenBonus > eligibleVoters.length / 2;
  recordSecret(room, `Day ${room.nightNumber}: Vote on ${target.name}: Yes — ${yes.map(p => p.name).join(', ') || 'nobody'}; No — ${no.map(p => p.name).join(', ') || 'nobody'}; ${eligibleVoters.length} eligible voters.`);
  recordPublicEvent(room, `Day ${room.nightNumber}: ${target.name} ${passed ? 'was voted out' : 'survived the vote'} (${yes.length} Yes${ravenBonus ? ' + 2 Raven votes' : ''} of ${eligibleVoters.length} eligible voters).`);
  room.log.unshift(`${target.name} ${passed ? 'was voted out' : 'survived the vote'} (${yes.length}${ravenBonus ? ' + 2 Raven votes' : ''} of ${eligibleVoters.length} eligible voters). Yes: ${yes.map(p => p.name).join(', ') || 'nobody'}.`);
  room.nomination = null;
  room.phase = 'day';
  if (!passed) { update(room); return; }
  room.dayEliminations = (room.dayEliminations || 0) + 1;
  if (target.power === 'prince' && !target.princeRevealed) {
    target.princeRevealed = true;
    room.log.unshift(`${target.name} is the Prince and survives the vote!`);
    recordPublicEvent(room, `Day ${room.nightNumber}: ${target.name} revealed as the Prince and survived the vote.`);
    update(room);
    if (room.dayEliminations >= 2) return night(room);
    return;
  }
  const tannerVotedOut = target.allegiance === 'tanner';
  await resolveDeaths(room, [{ id: target.id, cause: 'Village vote', message: false }], async () => {
    if (tannerVotedOut) {
      room.winner = `${target.name} the Tanner wins`;
      room.phase = 'over';
      recordPublicEvent(room, `${target.name} was the Tanner and wins by being voted out.`);
      revealGameSummary(room);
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
    // Reconnect by name: joining an existing lobby with the same name
    // reattaches to that player's seat, even mid-game and without the
    // session token (closed tab, new browser, different phone).
    if (!me && room && name)
      me = room.players.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (!me) {
      if (!name) return reply({ error: 'Enter your name.' });
      if (room && room.phase !== 'lobby') return reply({ error: 'That game already started.' });
      if (room?.players.some(p => p.name.toLowerCase() === name.toLowerCase()))
        return reply({ error: 'That name is taken.' });
      if (!room) {
        do code = Array.from({ length: 4 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[randomInt(23)]).join('');
        while (rooms.has(code));
        room = { code, players: [], phase: 'lobby', log: [], picks: {},
          settings: { werewolves: 1, tanners: 0, minions: 0, powers: {
            seer: 1, bear: 0, masons: 0, soothsayer: 0, witch: 0, bodyguard: 0, cupid: 0, fox: 0, whitewolf: 0, knight: 0, villageidiot: 0, pacifist: 0, lycan: 0, prince: 0, piedpiper: 0, cursed: 0, raven: 0, angel: 0, diseased: 0,
            silencer: 0, hunter: 0, cutthroat: 0, toughgirl: 0, kamikazewolf: 0,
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
          recordSecret(room, `Night ${room.nightNumber}: Cutthroat ${me.name} killed adjacent player ${t.name}.`);
          room.nightDeaths.push({ id: t.id, cause: 'Cutthroat' });
        } else {
          recordSecret(room, `Day ${room.nightNumber}: Cutthroat ${me.name} killed adjacent player ${t.name}.`);
          room.nomination = null;
          room.phase = 'day';
          await resolveDeaths(room, [{ id: t.id, cause: 'Cutthroat', message: `${t.name} was killed by the Cutthroat.` }], async () => {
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
        minions: num(value.minions),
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
      const { werewolves: w, tanners, minions = 0, powers } = room.settings;
      const count = room.players.length;
      if (count < 4) return reply('You need at least 4 players.');
      if (w < 1 || w + tanners + minions > count || w >= count - w)
        return reply('Use at least 1 werewolf, fewer than half the players.');
      const villagerCount = count - w - tanners - minions;
      if (powers.masons && villagerCount < 2)
        return reply('Masons needs at least two Villager allegiance cards.');
      const wolfPowerCount = Object.entries(powers).reduce((total, [id, enabled]) =>
        total + (enabled && POWERS[id].allegiance === 'werewolf' ? 1 : 0), 0);
      if (wolfPowerCount > w)
        return reply('There must be at least one Werewolf for every wolf-only power.');
      const powerCardCount = Object.entries(powers).reduce((total, [id, enabled]) =>
        total + (enabled ? (id === 'masons' ? 2 : 1) : 0), 0);
      if (powerCardCount > count)
        return reply('There are more power cards than players.');
      const sides = shuffle(room.players.map((_, i) =>
        i < w ? 'werewolf' : i < w + tanners ? 'tanner' :
        i < w + tanners + minions ? 'minion' : 'villager'));
      room.players.forEach((p, i) => Object.assign(p,
        { allegiance: sides[i], power: null, alive: true, ready: false, seen: null,
          readings: [], lastPowerActionNight: null,
          witchUsed: false, cutthroatUsed: false, toughGirlWounded: false, foxLost: false, princeRevealed: false }));
      const masonHolders = powers.masons
        ? shuffle(room.players.filter(p => p.allegiance === 'villager')).slice(0, 2)
        : [];
      masonHolders.forEach(p => (p.power = 'masons'));
      const powerRecipients = shuffle(room.players.filter(p => !p.power));
      const selectedPowerIds = Object.keys(powers).filter(id => powers[id] && id !== 'masons')
        .sort((a, b) => Number(!!POWERS[b].allegiance) - Number(!!POWERS[a].allegiance));
      for (const id of selectedPowerIds) {
        const eligible = POWERS[id].allegiance
          ? powerRecipients.filter(p => p.allegiance === POWERS[id].allegiance)
          : powerRecipients;
        const recipient = eligible.pop();
        if (!recipient) return reply(`${POWERS[id].name} needs an eligible allegiance card.`);
        recipient.power = id;
        powerRecipients.splice(powerRecipients.indexOf(recipient), 1);
      }
      room.masons = masonHolders.map(p => p.id);
      Object.assign(room, { phase: 'reveal', log: [], winner: null, nightNumber: 0,
        dayEliminations: 0, masonsRevealed: false, pendingHunter: null, silencedId: null,
        protectedId: null, lastProtectedId: null, lovers: null, knightRevenge: null, charmed: [], ravenMark: null, wolvesSickDue: null, knightRevenge: null });
    } else if (type === 'ready' && room.phase === 'reveal') {
      me.ready = true;
      if (room.players.every(p => p.ready)) return night(room);
    } else if (room.phase === 'night' && me.alive) {
      if (type === 'pick' && room.step === 'wolves' && me.allegiance === 'werewolf' && t && t.allegiance !== 'werewolf') {
        room.picks[me.id] = t.id;
        recordSecret(room, `Night ${room.nightNumber}: Werewolf ${me.name} chose ${t.name}.`);
        if (wolves(room).every(p => room.picks[p.id] === t.id)) room.done?.();
      } else if (type === 'power' && room.step === me.power && typeof POWERS[me.power]?.act === 'function' && t && me.lastPowerActionNight !== room.nightNumber) {
        const second = room.players.find(p => p.id === target2 && p.alive);
        if (POWERS[me.power].act(room, me, t, second)) {
          me.lastPowerActionNight = room.nightNumber;
          if (['silencer', 'bodyguard', 'cupid', 'piedpiper', 'raven'].includes(me.power)) room.done?.();
        }
      } else if (type === 'witch' && room.step === 'witch' && me.power === 'witch' && !me.witchUsed) {
        if (value === 'save') {
          me.witchUsed = true;
          room.nightSave = true;
          recordSecret(room, `Night ${room.nightNumber}: Witch ${me.name} chose to save everyone from tonight's deaths.`);
          room.done?.();
        } else if (value === 'kill' && t && t !== me) {
          me.witchUsed = true;
          room.nightDeaths.push({ id: t.id, cause: 'Witch' });
          recordSecret(room, `Night ${room.nightNumber}: Witch ${me.name} chose to kill ${t.name}.`);
          room.done?.();
        }
      } else if (type === 'done' && room.step === me.power && (me.lastPowerActionNight === room.nightNumber || me.power === 'witch' ||
          (me.power === 'fox' && me.foxLost) ||
          me.power === 'whitewolf')) {
        if (me.power === 'witch' && !me.witchUsed)
          recordSecret(room, `Night ${room.nightNumber}: Witch ${me.name} kept the potion.`);
        room.done?.();
      }
    } else if (type === 'nominate' && room.phase === 'day' && !n && me.alive && !isSilenced(room, me) && t && t !== me) {
      room.nomination = { target: t.id, by: me.id, votes: {} };
      recordPublicEvent(room, `Day ${room.nightNumber}: ${me.name} nominated ${t.name}.`);
    } else if (type === 'second' && room.phase === 'day' && n && me.alive && !isSilenced(room, me) && me.id !== n.by && me.id !== n.target) {
      room.phase = 'vote';
      recordPublicEvent(room, `Day ${room.nightNumber}: ${me.name} seconded the nomination of ${room.players.find(p => p.id === n.target)?.name}.`);
    } else if (type === 'withdraw' && room.phase === 'day' && n && !isSilenced(room, me) && (me.id === n.by || host)) {
      recordPublicEvent(room, `Day ${room.nightNumber}: ${me.name} withdrew the nomination of ${room.players.find(p => p.id === n.target)?.name}.`);
      room.nomination = null;
    } else if (type === 'vote' && room.phase === 'vote' && me.alive && !isSilenced(room, me)) {
      // A ballot is final once cast, even if a client sends another event.
      if (me.id in n.votes) return;
      // The Village Idiot always votes yes and the Pacifist always votes no,
      // whatever their clients send.
      const ballot = me.power === 'villageidiot' ? true : me.power === 'pacifist' ? false : !!value;
      n.votes[me.id] = ballot;
      recordSecret(room, `Day ${room.nightNumber}: ${me.name} voted ${ballot ? 'Yes' : 'No'} on ${room.players.find(p => p.id === n.target)?.name}.`);
      await resolveVote(room);
    } else if (type === 'endDay' && host && room.phase === 'day') {
      recordPublicEvent(room, `Day ${room.nightNumber} ended.`);
      return night(room);
    } else if (type === 'again' && host && room.phase === 'over') {
      Object.assign(room, { phase: 'lobby', winner: null, nomination: null, log: [],
        dayEliminations: 0, pendingHunter: null, silencedId: null, nightDeaths: [], nightSave: false,
        protectedId: null, lastProtectedId: null, lovers: null, knightRevenge: null,
        playByPlay: [], gameSummary: null });
      room.players.forEach(p => Object.assign(p, { alive: true, allegiance: null, power: null,
        witchUsed: false, cutthroatUsed: false, toughGirlWounded: false,
        foxLost: false, princeRevealed: false,
        seen: null, readings: [], lastPowerActionNight: null }));
    }
    update(room);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Werewolf running on http://localhost:${port}`));
