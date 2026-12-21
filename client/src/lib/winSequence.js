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
