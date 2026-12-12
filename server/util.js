const { randomInt } = require('crypto');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const promptPause = Number(process.env.PROMPT_PAUSE_MS ?? 4500);
const closePromptPause = Number(process.env.CLOSE_PROMPT_PAUSE_MS ?? 3000);
const deadRolePause = Number(process.env.DEAD_ROLE_PAUSE_MS ?? 3000);
const deadRoleJitter = Number(process.env.DEAD_ROLE_JITTER_MS ?? 2000);

const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const living = room => room.players.filter(p => p.alive);
const wolves = room => living(room).filter(p => p.allegiance === 'werewolf');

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

module.exports = {
  sleep, promptPause, closePromptPause, deadRolePause, deadRoleJitter,
  shuffle, living, wolves, areAdjacent, isSilenced,
};
