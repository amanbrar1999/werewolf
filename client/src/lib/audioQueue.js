// Sequencing between transition/victory SFX and narrator speech so
// they never overlap (Aman, 2026-12-13): nightfall plays the drop,
// then the narrator line; dawn plays the sweep, then the announcement.
// Only big SFX participate (see BLOCKING_SFX in audio.js); small
// effects (bells, shuffles) still layer freely. This is purely
// client-side playback order — server step timing is untouched, and
// delays depend only on public sound durations, so nothing leaks.

let sfxUntil = 0;
let speechActive = false;
let speechWaiters = [];

const now = () => Date.now();

// Reserve the soundscape for an SFX of `seconds` starting now.
export function markSfx(seconds) {
  sfxUntil = Math.max(sfxUntil, now() + seconds * 1000);
}

// Resolves when no blocking SFX is sounding.
export function waitForSfx() {
  const delay = sfxUntil - now();
  return delay <= 0 ? Promise.resolve()
    : new Promise(r => setTimeout(r, delay));
}

export function setSpeechActive(active) {
  speechActive = active;
  if (!active) {
    const waiters = speechWaiters;
    speechWaiters = [];
    waiters.forEach(r => r());
  }
}

// Resolves when the narrator queue is idle.
export function waitForSpeech() {
  return speechActive ? new Promise(r => speechWaiters.push(r))
    : Promise.resolve();
}

export function resetAudioQueue() {
  sfxUntil = 0;
  setSpeechActive(false);
}
