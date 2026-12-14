import { NarratorVoicePicker } from './NarratorVoicePicker.jsx';

// All sound settings in one tab (Aman, 2026-12-13): narrator toggle,
// narrator voice, and sound-effects toggle live behind this Sound
// dropdown instead of cluttering the main game topbar. Defaults and
// persistence are unchanged — same handlers as before, just moved.
export function SoundSettings({ g }) {
  return (
    <details className="sound-settings">
      <summary>🔊 Sound</summary>
      <div className="sound-drawer">
        <div className="sound-row">
          <span>Narrator</span>
          <button className="button small" onClick={g.toggleNarrator}
            aria-pressed={g.narratorOn}>
            {g.narratorOn ? '🔊 On' : '🔇 Off'}</button>
        </div>
        <div className="sound-row">
          <NarratorVoicePicker g={g} />
        </div>
        <div className="sound-row">
          <span>Sound effects</span>
          <button className="button small" onClick={g.toggleSound}
            aria-pressed={g.soundOn}>
            {g.soundOn ? '🎵 On' : '🔇 Off'}</button>
        </div>
      </div>
    </details>
  );
}
