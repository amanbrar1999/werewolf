// The end-game play-by-play: secret actions and public events, in order.

function recordSecret(room, entry) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Secret revealed', text: entry });
}

function recordPublicEvent(room, entry) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Game event', text: entry });
}

module.exports = { recordSecret, recordPublicEvent };
