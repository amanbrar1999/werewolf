// The end-game play-by-play: secret actions and public events, in order.

function recordSecret(room, entry) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Secret revealed', text: entry });
}

function recordPublicEvent(room, entry) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Game event', text: entry });
}

// The end-game log keeps only important updates: deaths, votes, wins, and
// the secret actions that changed the game. Routine calls, picks, checks,
// and protections are noise.
const NOISE = /were called|agreed to kill|chose |checked |sniffed |protected |silenced .* for the day|marked .*double|charmed |recognized each other|kept the potion|voted (Yes|No)|begins\.|No Bear growl|first night/i;
function compactEvents(events) {
  return (events || []).filter(event => !NOISE.test(event.text || ''));
}

module.exports = { recordSecret, recordPublicEvent, compactEvents };
