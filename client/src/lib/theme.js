// Night darkening: the whole screen shifts to a deep indigo theme while
// the phase is 'night' and reverts at dawn (day/vote) and for
// lobby/reveal/end/home. The theme lives on the root element
// (html.is-night + data-phase-theme) and styles.css keys every surface
// off CSS variables, so any view rendered under the root — player,
// dead-player spectator, or a future TV/spectator screen — inherits the
// darkening without wiring of its own.
export function themeForPhase(phase) {
  return phase === 'night' ? 'night' : 'day';
}

export function applyPhaseTheme(phase, root) {
  const theme = themeForPhase(phase);
  if (root) {
    root.dataset.phaseTheme = theme;
    root.classList.toggle('is-night', theme === 'night');
  }
  return theme;
}
