// Sound effects: the actual mp3 renders Aman auditioned and approved
// (2026-12-13), shipped in client/public/sfx/ and played back through
// WebAudio. An earlier in-browser synthesis port of the same sounds
// degraded the quality, so these are the approved files bit-for-bit.
// The server only emits sounds for public events, so nothing here can
// leak hidden information. Each player toggles sound on their own device.

import {
  nextAudioSeq, reserveSfx, waitForSpeechBefore, acceptSound,
} from './audioQueue.js';

let audioContext = null;

export function soundOn() {
  return localStorage.getItem('ww_sound') !== '0';
}

export function setSound(next) {
  localStorage.setItem('ww_sound', next ? '1' : '0');
  if (next) playSound('vote-survived');
}

export function ensureAudio() {
  if (!audioContext) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioContext = new Ctx();
    preloadSounds();
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

// Master limiter: the approved files peak at about -1dBFS, so the
// threshold sits there — a single effect passes untouched, and only
// overlapping effects summing past full scale get reined in instead
// of clipping the TV amp / phone speaker.
let masterNode = null;
function master(ctx) {
  if (!masterNode) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.12;
    limiter.connect(ctx.destination);
    masterNode = limiter;
  }
  return masterNode;
}

// Approved set (2026-12-13): Villagers B sunrise, Werewolves A pack,
// Tanner clown, Pied Piper jig, Draw A sad trombone, White Wolf,
// Lovers, Angel, Nightfall E5, Dawn H5, and the nine small events.
// ~1.6MB total; preloaded once audio unlocks (first tap / joining),
// small effects and transitions first since they fire earliest.
const SOUND_FILES = {
  deal: '/sfx/deal.mp3',
  nominate: '/sfx/nominate.mp3',
  shot: '/sfx/shot.mp3',
  night: '/sfx/night.mp3',
  dawn: '/sfx/dawn.mp3',
  bear: '/sfx/bear.mp3',
  'vote-start': '/sfx/vote-start.mp3',
  'vote-out': '/sfx/vote-out.mp3',
  'vote-survived': '/sfx/vote-survived.mp3',
  'guardian-save': '/sfx/guardian-save.mp3',
  prince: '/sfx/prince.mp3',
  'win-werewolves': '/sfx/win-werewolves.mp3',
  'win-whitewolf': '/sfx/win-whitewolf.mp3',
  'win-villagers': '/sfx/win-villagers.mp3',
  'win-tanner': '/sfx/win-tanner.mp3',
  'win-lovers': '/sfx/win-lovers.mp3',
  'win-piper': '/sfx/win-piper.mp3',
  'win-draw': '/sfx/win-draw.mp3',
  'win-angel': '/sfx/win-angel.mp3',
};

// Decoded buffers, cached as promises so concurrent requests for the
// same sound share one fetch. A failed load resolves null (silence,
// never a crash) and clears the cache so a later play can retry.
const buffers = new Map();

function loadBuffer(name) {
  if (!buffers.has(name)) {
    const ctx = ensureAudio();
    if (!ctx) return Promise.resolve(null);
    const promise = fetch(SOUND_FILES[name])
      .then(res => {
        if (!res.ok) throw new Error(`sfx ${name}: ${res.status}`);
        return res.arrayBuffer();
      })
      .then(data => ctx.decodeAudioData(data))
      .catch(() => {
        buffers.delete(name);
        return null;
      });
    buffers.set(name, promise);
  }
  return buffers.get(name);
}

let preloaded = false;
function preloadSounds() {
  if (preloaded) return;
  preloaded = true;
  // Object key order above: small effects + transitions first, then
  // the victory stingers. Fetches run in parallel; decode is cheap.
  for (const name of Object.keys(SOUND_FILES)) loadBuffer(name);
}

document.addEventListener('pointerdown', () => { if (soundOn()) ensureAudio(); });

// Approximate audible length of each effect (seconds), for sequencing
// SFX against narrator speech so they never overlap. Slightly under
// the file lengths: the reverb/bass tails are near-silent by then.
export const SOUND_DURATIONS = {
  deal: 1.0, nominate: 0.9, shot: 1.1, night: 5.0, dawn: 4.8,
  bear: 1.2, 'vote-start': 1.0, 'vote-out': 1.2, 'vote-survived': 1.1,
  'guardian-save': 1.2, prince: 1.2,
  'win-werewolves': 5.6, 'win-whitewolf': 5.0, 'win-villagers': 5.8,
  'win-tanner': 4.2, 'win-lovers': 5.1, 'win-piper': 4.6,
  'win-draw': 5.4, 'win-angel': 5.0,
};

// Big transition/victory effects sequence against narrator speech:
// they wait for the narrator to finish, then reserve the soundscape
// so the next narrator line waits for them (audioQueue.js).
const BLOCKING_SFX = new Set(['night', 'dawn',
  ...Object.keys(SOUND_DURATIONS).filter(n => n.startsWith('win-'))]);

export async function playSound(name) {
  if (!soundOn() || !SOUND_FILES[name]) return;
  const blocking = BLOCKING_SFX.has(name);
  // Dedupe synchronously on arrival: a transition/victory effect
  // never replays within its own duration, however many times the
  // trigger fires; small effects get a short guard window.
  const windowMs = blocking ? (SOUND_DURATIONS[name] || 3) * 1000 : 250;
  if (!acceptSound(name, windowMs)) return;
  // Reserve the soundscape slot synchronously, before any fetch or
  // decode, so speech queued after this effect (e.g. "Night falls")
  // waits behind it and speech queued before it (the vote-out
  // announcement) finishes first — arrival order, no overlap.
  const seq = nextAudioSeq();
  const gate = blocking ? reserveSfx(seq) : null;
  const ctx = ensureAudio();
  if (!ctx) { gate?.start(0); return; }
  // Normally preloaded; if this is the very first play, wait for the
  // fetch+decode but not forever — a stale effect seconds late is
  // worse than silence.
  const buffer = await Promise.race([
    loadBuffer(name),
    new Promise(resolve => setTimeout(() => resolve(null), 2500)),
  ]);
  if (!buffer || !soundOn()) { gate?.start(0); return; }
  if (blocking) {
    await waitForSpeechBefore(seq);
    if (!soundOn()) { gate.start(0); return; }
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(master(ctx));
  source.start();
  gate?.start(SOUND_DURATIONS[name] || 0);
}
