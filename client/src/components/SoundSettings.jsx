import { useEffect, useState } from 'react';
import { NarratorVoicePicker } from './NarratorVoicePicker.jsx';
import { subscribeKokoro } from '../lib/kokoroNarrator.js';

// Subtle status for the Kokoro name voice (model download / sentence
// pre-generation). Only shown on narrator devices once loading starts.
function KokoroStatus() {
  const [status, setStatus] = useState(null);
  useEffect(() => subscribeKokoro(setStatus), []);
  if (!status || status.state === 'idle') return null;
  let text;
  if (status.state === 'failed')
    text = 'Name voice unavailable — using device dictation.';
  else if (status.state === 'loading') {
    const pct = status.progress?.total
      ? ` ${Math.round(100 * status.progress.loaded / status.progress.total)}%`
      : '';
    text = `Downloading name voice…${pct}`;
  } else if (status.cached < status.queuedTotal)
    text = `Preparing name announcements… ${status.cached}/${status.queuedTotal}`;
  else
    text = 'Name voice ready.';
  return (
    <div className="sound-row">
      <span className="sound-note">{text}</span>
    </div>
  );
}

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
        {g.narratorOn && <KokoroStatus />}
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
