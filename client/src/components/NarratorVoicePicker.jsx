import { NARRATOR_VOICES } from '../lib/narrator.js';

// Per-device narrator voice choice (Southern default; Indian, Chinese and
// Jamaican accent options), shown beside the narrator toggle on player and TV screens.
// Segmented toggle buttons — obviously a selector on mobile, unlike
// the old dropdown whose affordance was invisible (Aman, 2026-12-13).
export function NarratorVoicePicker({ g }) {
  return (
    <div className="narrator-voice-picker">
      <span className="narrator-voice-label" id="narrator-voice-label">Voice</span>
      <div className="segmented" role="group" aria-labelledby="narrator-voice-label">
        {NARRATOR_VOICES.map(voice => (
          <button key={voice.id} type="button"
            className={`segmented-option${g.narratorVoice === voice.id ? ' selected' : ''}`}
            aria-pressed={g.narratorVoice === voice.id}
            onClick={() => g.setNarratorVoice(voice.id)}>
            {voice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
