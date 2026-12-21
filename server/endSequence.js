// Server-coordinated game-over reveal timing (Aman, Dec 20).
//
// The ending spiel ("Everyone, please direct your attention…") must
// start on every screen at the same moment — the screen only goes
// black when the narrator starts the spiel. Gating that purely on
// each client's local speech queue desyncs the room: narrator-off
// phones have an empty queue, so their gate passed instantly and
// they went black while the leader/TV narrator was still saying
// "X was voted out" (only the party leader's screen behaved).
//
// So the server estimates when the room's narration queue drains —
// every `say` line is timed at a generous chars/sec against the
// measured narrator clips (~15 ch/s median; short fragments slower)
// — and broadcasts a coordinated spiel start time in the state.
// Every client (narrator on or off, phone or TV) holds the normal
// pre-spiel screen until that moment, then goes black together;
// narrator devices additionally wait for their local queue to
// actually settle, so the spiel line/slam sync is preserved even
// when the estimate runs short. With no narrator device in the
// room the estimate is simply a short processing pause — nobody
// waits forever (hard cap below).

const WINNER_SUFFIX =
  /\s*(?:[A-Z][\w' -]*? the (?:Tanner|Angel) wins|Werewolves win|Villagers win|Pied Piper wins|Lovers win|White Wolf wins|Tanner wins|Draw — everyone died)\.?$/;

// How long a narrator device will spend speaking `text`. Mirrors the
// client: a standalone winner line is suppressed for interstitial
// factions (never spoken, zero time), and a compound final-action
// line has its trailing winner sentence stripped before speaking.
// Tanner wins have no interstitial, so their winner line IS spoken.
function estimateNarrationMs(text, winner) {
  let line = String(text || '').replace(/\s+/g, ' ').trim();
  if (!line) return 0;
  const tannerWin = /Tanner wins/.test(winner || '');
  if (!tannerWin && WINNER_SUFFIX.test(line)) {
    const stripped = line.replace(WINNER_SUFFIX, '').trim();
    if (!stripped) return 0; // standalone winner line: suppressed
    line = stripped;
  }
  // 800ms base (clip lead-in / name splice) + 70ms/char (~14 ch/s,
  // a touch slower than the measured clips so the room's voice
  // finishes before screens go black, never after).
  return Math.round(800 + line.length * 70);
}

// Track the room narration queue: lines speak back-to-back on
// narrator devices, so each new line starts when the previous
// estimated line ends (or now, if the queue had drained). The
// backlog is capped: estimates run generous, so over a long night
// of prompts the modeled queue would drift far behind the real
// one — assume the narrator is at most ~6s behind instead.
const MAX_BACKLOG_MS = 6000;
function noteNarration(room, text, now = Date.now()) {
  const ms = estimateNarrationMs(text, room.winner);
  if (!ms) return;
  const start = Math.max(now,
    Math.min(room.narrationBusyUntil || 0, now + MAX_BACKLOG_MS));
  room.narrationBusyUntil =
    Math.max(room.narrationBusyUntil || 0, start + ms);
}

const MIN_HOLD_MS = 350; // let the final action register on screen
const MAX_HOLD_MS = 25000; // never hold the reveal hostage

// The coordinated spiel start for a finished game. Computed once
// when the over state first broadcasts, then only ever pushed
// later if a trailing announcement (e.g. a dawn death story
// emitted after the over flip) extends the narration queue.
function endSpielAt(room, now = Date.now()) {
  if (room.phase !== 'over') {
    room.endSpielAt = null;
    room.overAt = null;
    return null;
  }
  if (!room.overAt) room.overAt = now;
  const target = Math.max(now + MIN_HOLD_MS, room.narrationBusyUntil || 0);
  if (!room.endSpielAt) room.endSpielAt = target;
  else if (target > room.endSpielAt) room.endSpielAt = target;
  return Math.min(room.endSpielAt, (room.overAt || now) + MAX_HOLD_MS);
}

module.exports = { estimateNarrationMs, noteNarration, endSpielAt };
