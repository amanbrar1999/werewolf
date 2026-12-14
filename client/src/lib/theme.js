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

// Win-screen colors (Aman, Dec 13): at game over every screen —
// player phones and TV alike — takes the winning faction's card
// color: werewolves red, villagers blue, Tanner beige/tan, Pied
// Piper teal, Lovers rose (Cupid card), Angel gold-cream, White
// Wolf pale silver, draw grey. Leader-ended games stay neutral.
export const WIN_FACTIONS = ['werewolves', 'villagers', 'tanner', 'piedpiper',
  'lovers', 'angel', 'whitewolf', 'draw'];

export function winnerFaction(winner) {
  if (!winner) return null;
  if (/^Werewolves win/.test(winner)) return 'werewolves';
  if (/^Villagers win/.test(winner)) return 'villagers';
  if (/Tanner wins/.test(winner)) return 'tanner';
  if (/^Pied Piper wins/.test(winner)) return 'piedpiper';
  if (/^Lovers win/.test(winner)) return 'lovers';
  if (/the Angel wins/.test(winner)) return 'angel';
  if (/^White Wolf wins/.test(winner)) return 'whitewolf';
  if (/^Draw/.test(winner)) return 'draw';
  return null;
}

export function applyWinTheme(phase, winner, root) {
  const faction = phase === 'over' ? winnerFaction(winner) : null;
  if (root) {
    for (const f of WIN_FACTIONS)
      root.classList.toggle(`win-${f}`, f === faction);
    if (faction) root.dataset.winFaction = faction;
    else delete root.dataset.winFaction;
  }
  return faction;
}
