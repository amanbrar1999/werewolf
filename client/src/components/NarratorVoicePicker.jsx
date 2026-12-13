import { NARRATOR_VOICES } from '../lib/narrator.js';

// Per-device narrator voice choice (Southern default, Indian-accent
// option), shown beside the narrator toggle on player and TV screens.
export function NarratorVoicePicker({ g }) {
  return (
    <label className="narrator-voice-picker">
      <span>Voice</span>
      <select aria-label="Narrator voice" value={g.narratorVoice}
        onChange={e => g.setNarratorVoice(e.target.value)}>
        {NARRATOR_VOICES.map(voice => (
          <option key={voice.id} value={voice.id}>{voice.label}</option>
        ))}
      </select>
    </label>
  );
}
