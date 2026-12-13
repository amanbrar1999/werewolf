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
// Binary detection: werewolf or Lycan reads as werewolf — except the
// Vytlingwolf, a werewolf every detector reads as not a werewolf.
const readsWerewolf = p => p.power !== 'vytlingwolf' &&
  (p.allegiance === 'werewolf' || p.power === 'lycan');

function areAdjacent(room, a, b) {
  const seats = [...room.players].sort((x, y) => x.seat - y.seat);
  const index = seats.indexOf(a);
  if (index < 0 || seats.length < 2) return false;
  return seats[(index - 1 + seats.length) % seats.length] === b ||
    seats[(index + 1) % seats.length] === b;
}

function isSilenced(room, player) {
  return (room.silences?.some(s => s.id === player.id) || room.silencedId === player.id) && ['day', 'vote'].includes(room.phase);
}

// Public "From the village" log entries are structured: { text, vote? }.
// Vote entries carry the revealed ballot breakdown so the client can
// render labeled, color-coded Yes/No voter lists.
const pushLog = (room, text, vote) =>
  room.log.unshift(vote ? { text, vote } : { text });

const isDrained = (room, player) =>
  (room.drainedIds?.includes(player.id) || room.drainedId === player.id);

module.exports = { readsWerewolf, isDrained, pushLog,
  sleep, promptPause, closePromptPause, deadRolePause, deadRoleJitter,
  shuffle, living, wolves, areAdjacent, isSilenced,
};
