// The end-game play-by-play: secret actions and public events, in order.

// Key moments (game-changing interactions: Kamikaze trigger, blanket
// save, Cursed turning, ...) pass { key: true } so compaction always
// keeps them, even when their wording matches the routine-noise filter.
function recordSecret(room, entry, opts = {}) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Secret revealed', text: entry, ...(opts.key ? { key: true } : {}) });
}

function recordPublicEvent(room, entry, opts = {}) {
  if (!room.playByPlay) room.playByPlay = [];
  room.playByPlay.push({ kind: 'Game event', text: entry, ...(opts.key ? { key: true } : {}) });
}

// The end-game log keeps only important updates: deaths, votes, wins, and
// the secret actions that changed the game. Routine calls, picks, checks,
// and protections are noise. Charm lines stay: the charm
// progression is how a Pied Piper win happened (Aman, Dec 13).
const NOISE = /were called|agreed to kill|chose |checked |sniffed |protected |silenced .* for the day|marked .*double|distracted |recognized each other|kept the potion|voted (Yes|No)|begins\.|No Bear growl|first night/i;
function compactEvents(events) {
  return (events || []).filter(event => event.key || !NOISE.test(event.text || ''));
}

module.exports = { recordSecret, recordPublicEvent, compactEvents };
