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
export function overlayVisible(stage) {
  return stage === 'playing' || stage === 'revealing';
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
    spectate: null,
    hunterPending: false,
    nomination: null,
    nominations: [],
    announcement: heldLine(state.announcement),
    narratorPrompt: heldLine(state.narratorPrompt),
  };
}
