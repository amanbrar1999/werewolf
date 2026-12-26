// Game-over reveal sequence (Aman, Dec 20 2026): an intense,
// faction-neutral "THE GAME IS OVER" interstitial before the winner
// screen — narrator line + thunder/heartbeat bed (B1 slow-heavy,
// auditioned rounds 1-6), slam on "the game is over", a suspense
// pause to process it with the heartbeat running continuously through
// it (last beat tail decays across the transition), then the
// winner scene + theme. Tanner wins skip the interstitial and the
// narrator line entirely: the surprise lands immediately.
export const GAME_OVER_LINE =
  'Everyone, please direct your attention to the screen, the game is over';
// Timeline from interstitial start (narrator + heartbeat start
// together): slam/thunder on "the game is over" at 2.28s, voice ends
// ~3.38s, suspense pause, reveal + win theme at 5.05s, shatter
// transition 5.05-5.75s. The bed file runs 6.05s; its thunder tail
// decays under the theme's opening.
export const SLAM_MS = 2280;
export const REVEAL_MS = 5050;
export const SHATTER_MS = 700;

// The interstitial runs for every faction win except Tanner, and
// never under prefers-reduced-motion (static settled winner scene,
// theme immediately). Leader-ended games have no faction: no
// interstitial, straight to the summary.
export function shouldRunInterstitial(faction, reducedMotion) {
  return !!faction && faction !== 'tanner' && !reducedMotion;
}

export function prefersReducedMotion(matchMediaFn) {
  const mm = matchMediaFn
    || (typeof window !== 'undefined' ? window.matchMedia : null);
  return !!mm?.('(prefers-reduced-motion: reduce)').matches;
}

// Final-action narration ordering (Aman, Dec 20): whatever ended the
// game is narrated first, THEN the game-over sequence starts. The
// dawn announcement is compound ("Everyone, open your eyes. X was
// killed in the night. … Werewolves win") — the trailing winner
// sentence would spoil the interstitial reveal, so strip it and let
// the reveal announce the winner. Standalone winner lines are
// suppressed entirely by the caller. Tanner/reduced-motion keep the
// full line (no interstitial to spoil).
const WINNER_SUFFIX =
  /\s*(?:[A-Z][\w' -]*? the (?:Tanner|Angel) wins|Werewolves win|Villagers win|Pied Piper wins|Lovers win|White Wolf wins|Tanner wins|Draw — everyone died)\.?$/;
export function stripWinnerSuffix(text) {
  const trimmed = String(text).trim();
  const stripped = trimmed.replace(WINNER_SUFFIX, '').trim();
  // Only strip when real announcement content remains before it.
  return stripped && stripped !== trimmed ? stripped : trimmed;
}
export function isStandaloneWinnerLine(text) {
  const trimmed = String(text).trim();
  return WINNER_SUFFIX.test(trimmed)
    && !trimmed.replace(WINNER_SUFFIX, '').trim();
}

// Pre-spiel hold (Aman, Dec 20): the screen only goes black once
// the narrator starts the ending spiel. While the last action is
// still being narrated (stage 'waiting' for the interstitial,
// 'pre-reveal' for Tanner/reduced-motion), the screen stays in its
// normal pre-interstitial state — no dark overlay, no vignette, no
// "winner is" text, no winner spoiler. The dark overlay exists
// only from 'playing' (spiel + heartbeat start) through the shatter.
export function isPreSpielStage(stage) {
  return stage === 'waiting' || stage === 'pre-reveal';
}
// Stages where the held (spoiler-free) state must stay mounted
// instead of the end screen: pre-spiel AND the interstitial itself.
// Mounting EndGame/TV-over at 'playing' put the full winner screen
// in the DOM under a still-transparent overlay canvas (it only
// paints in an effect + rAF), so the win screen flashed for a frame
// or two before "THE GAME IS OVER" covered it (Aman, Dec 25). The
// winner content now mounts only at the reveal moment.
export function isEndHoldStage(stage) {
  return isPreSpielStage(stage) || stage === 'playing';
}
// Winner-identifying content (scene, outcome text, summary, cards,
// win theme) may only render from the reveal onward — or when no
// sequence is running at all (long-finished reconnect).
export function winContentVisible(stage) {
  return !stage || stage === 'revealing' || stage === 'revealed';
}
export function overlayVisible(stage) {
  return stage === 'playing' || stage === 'revealing';
}

// Server-coordinated spiel start (Aman, Dec 20): the server
// schedules when the ending spiel begins — after the last action's
// narration — and every client holds the normal screen until that
// moment, narrator on or off. (Local speech-queue gating alone
// desynced the room: narrator-off phones went black immediately
// while the leader/TV was still narrating; only the leader's
// screen behaved.) `endSequence` carries the server epoch target
// plus the server clock at broadcast for offset correction.
export function msUntilSpiel(endSequence, nowMs = Date.now(),
  receivedAtMs = nowMs) {
  if (!endSequence?.spielAt) return 0;
  // Offset is captured at receipt: serverNow goes stale in the
  // held state, so recomputing it against a later nowMs would
  // freeze the countdown (spiel never starts).
  const offset = (endSequence.serverNow || receivedAtMs) - receivedAtMs;
  return Math.max(0, endSequence.spielAt - (nowMs + offset));
}

// Where a client reconnecting to a finished game lands: before the
// coordinated spiel it joins the waiting hold; during the
// interstitial it joins mid-playing (elapsed offset so slam/reveal
// stay aligned with the room); after the reveal, straight to the
// summary. Direct-reveal factions (Tanner/reduced-motion) wait
// until the spiel moment, then reveal.
export function reconnectStage(endSequence, interstitial, nowMs = Date.now()) {
  const until = msUntilSpiel(endSequence, nowMs);
  if (until > 0) return { stage: interstitial ? 'waiting' : 'pre-reveal', elapsedMs: 0 };
  if (!interstitial) return { stage: 'revealed', elapsedMs: 0 };
  const offset = (endSequence?.serverNow || nowMs) - nowMs;
  const elapsedMs = endSequence?.spielAt
    ? Math.max(0, nowMs + offset - endSequence.spielAt) : REVEAL_MS;
  return elapsedMs < REVEAL_MS
    ? { stage: 'playing', elapsedMs }
    : { stage: 'revealed', elapsedMs };
}

// Display state for the pre-spiel hold: the over-state's public
// facts (who just died, vote result, log, announcement) under a
// normal day phase, with everything that would spoil the reveal
// stripped (winner, summary/cards, dead-spectator full info).
// Night endings hold on the dawn/day view the announcement
// describes; vote endings hold on the day vote-result view.
function heldLine(text) {
  if (!text || isStandaloneWinnerLine(text)) return null;
  return stripWinnerSuffix(text);
}
export function heldEndState(state, prevPhase) {
  if (!state || state.phase !== 'over') return state;
  const phase = ['lobby', 'draft', 'reveal'].includes(prevPhase)
    ? prevPhase : 'day';
  return {
    ...state,
    phase,
    winner: null,
    gameSummary: null,
    publicSummary: null,
    spectate: null,
    // The public log's final entry is the winner line, and the
    // over-state player list carries every card — neither may sit
    // in the held view (log panel / player list) before the reveal.
    log: (state.log || []).filter(entry =>
      !isStandaloneWinnerLine(typeof entry === 'string' ? entry : entry?.text)),
    players: (state.players || []).map(({ cards, ...player }) => player),
    hunterPending: false,
    nomination: null,
    nominations: [],
    announcement: heldLine(state.announcement),
    narratorPrompt: heldLine(state.narratorPrompt),
  };
}
