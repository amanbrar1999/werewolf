// Sound effects: the renders Aman auditioned and approved
// (2026-12-13), shipped in client/public/sfx/ and played back through
// WebAudio. An earlier in-browser synthesis port degraded the quality,
// and the ~192kbps mp3s still sounded degraded on the TV sound system,
// so the primary files are now lossless FLAC encoded from the WAV
// masters (bit-exact PCM; Chrome decodeAudioData handles FLAC). The
// approved mp3s remain as a fallback for browsers that cannot decode
// FLAC (older Safari). The server only emits sounds for public
// events, so nothing here can leak hidden information. Each player
// toggles sound on their own device.

import {
  nextAudioSeq, reserveSfx, waitForSpeechBefore, waitForSfxBefore,
  acceptSound,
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
    // 'playback' asks for a larger output buffer than the default
    // interactive one: on a TV browser feeding a sound system the
    // extra headroom avoids underrun crackle, and the added latency
    // (tens of ms) is inaudible against narrator sequencing.
    try { audioContext = new Ctx({ latencyHint: 'playback' }); }
    catch { audioContext = new Ctx(); }
    preloadSounds();
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

// Master output: a plain linear gain, nothing else in the chain.
// This used to be a DynamicsCompressor limiter, but a compressor
// sitting permanently in the path colors transients even below its
// threshold — one of the quality killers on the TV system. The
// approved files peak at about -1dBFS and blocking effects are
// sequenced against each other, so a transparent -1dB trim is all
// the headroom overlapping small effects need.
let masterNode = null;
function master(ctx) {
  if (!masterNode) {
    const gain = ctx.createGain();
    gain.gain.value = 0.89;
    gain.connect(ctx.destination);
    masterNode = gain;
  }
  return masterNode;
}

// Approved set (2026-12-13): Villagers B sunrise, Werewolves A pack,
// Tanner clown, Pied Piper jig, Draw A sad trombone, White Wolf,
// Lovers, Angel, Nightfall E5, Dawn H5, and the nine small events.
// Each name maps to /sfx/<name>.flac (lossless, ~4MB for the set)
// with /sfx/<name>.mp3 as the decode fallback. Preloaded once audio
// unlocks (first tap / joining): small effects and transitions
// first since they fire earliest, victory stingers deferred to idle.
const SOUND_FILES = {
  deal: '/sfx/deal',
  nominate: '/sfx/nominate',
  shot: '/sfx/shot',
  night: '/sfx/night',
  dawn: '/sfx/dawn',
  bear: '/sfx/bear',
  'vote-start': '/sfx/vote-start',
  'vote-out': '/sfx/vote-out',
  'vote-survived': '/sfx/vote-survived',
  'guardian-save': '/sfx/guardian-save',
  prince: '/sfx/prince',
  // Game-over interstitial bed (Aman, Dec 20): B thunder + B1
  // continuous heartbeat (steady lub-dub from narrator start
  // through the whole pause, no gaps; last beat just before the
  // reveal, its tail decaying across the transition — no beats
  // under the win theme), synthesized to the approved audition.
  // Narrator line is a separate clip so the narrator/sound toggles
  // work independently.
  gameover: '/sfx/gameover',
  'win-werewolves': '/sfx/win-werewolves',
  'win-whitewolf': '/sfx/win-whitewolf',
  'win-villagers': '/sfx/win-villagers',
  'win-tanner': '/sfx/win-tanner',
  'win-lovers': '/sfx/win-lovers',
  'win-piper': '/sfx/win-piper',
  'win-draw': '/sfx/win-draw',
  'win-angel': '/sfx/win-angel',
};

// Decoded buffers, cached as promises so concurrent requests for the
// same sound share one fetch. A failed load resolves null (silence,
// never a crash) and clears the cache so a later play can retry.
const buffers = new Map();

function loadBuffer(name) {
  if (!buffers.has(name)) {
    const ctx = ensureAudio();
    if (!ctx) return Promise.resolve(null);
    const fetchDecode = ext => fetch(`${SOUND_FILES[name]}.${ext}`)
      .then(res => {
        if (!res.ok) throw new Error(`sfx ${name}.${ext}: ${res.status}`);
        return res.arrayBuffer();
      })
      .then(data => ctx.decodeAudioData(data));
    // Lossless FLAC first; if this browser cannot decode it (older
    // Safari), fall back to the approved mp3 of the same render.
    const promise = fetchDecode('flac')
      .catch(() => fetchDecode('mp3'))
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
  // Small effects + transitions (~1MB of FLAC) load immediately in
  // parallel — they fire from the first minute. The victory
  // stingers (~3MB) are only needed at game end, so they preload
  // staggered during idle time instead of competing with joining
  // the game; loadBuffer still fetches on demand if a game somehow
  // ends before the idle preload reaches that stinger.
  const names = Object.keys(SOUND_FILES);
  for (const name of names.filter(n => !n.startsWith('win-') && n !== 'gameover'))
    loadBuffer(name);
  const wins = names.filter(n => n.startsWith('win-') || n === 'gameover');
  const idle = window.requestIdleCallback
    ? cb => window.requestIdleCallback(cb, { timeout: 10000 })
    : cb => setTimeout(cb, 3000);
  idle(() => wins.forEach((name, i) =>
    setTimeout(() => loadBuffer(name), i * 400)));
}

document.addEventListener('pointerdown', () => { if (soundOn()) ensureAudio(); });

// Approximate audible length of each effect (seconds), for sequencing
// SFX against narrator speech so they never overlap. Slightly under
// the file lengths: the reverb/bass tails are near-silent by then.
export const SOUND_DURATIONS = {
  deal: 1.0, nominate: 0.9, shot: 1.1, night: 5.0, dawn: 4.8,
  bear: 1.2, 'vote-start': 1.0, 'vote-out': 1.2, 'vote-survived': 1.1,
  'guardian-save': 1.2, prince: 1.2, gameover: 6.05,
  'win-werewolves': 5.6, 'win-whitewolf': 5.0, 'win-villagers': 5.8,
  'win-tanner': 4.2, 'win-lovers': 5.1, 'win-piper': 4.6,
  'win-draw': 5.4, 'win-angel': 5.0,
};

// EVERY effect sequences against narrator speech (Aman, Dec 13 —
// vote-out SFX overlapped "X was voted out"; audit found the same for
// vote-survived, guardian-save, prince, and bear vs the dawn news):
// an effect waits for speech queued before it, then reserves the
// soundscape so the next narrator line waits for it (audioQueue.js).
// Effects otherwise layer over each other (prince over vote-out),
// with one exception: the Bear growl waits for the dawn transition
// to finish instead of growling over it (Aman, Dec 25) — dawn,
// then growl, then the narrator's dawn news (which already waits
// for both reservations). A quiet dawn simply has no growl slot;
// growl-vs-quiet is public information either way.
const BLOCKING_SFX = new Set(Object.keys(SOUND_DURATIONS));

// Win-theme hold (Aman, Dec 20): the server emits the win theme at
// game over, but the interstitial reveal is ~5s later (Tanner and
// reduced-motion reveal immediately). The theme event also arrives
// before the state that says who won, so win themes are held by
// default and App releases them at the reveal/skip — or immediately
// for Tanner/reduced-motion/leader-ended. holdWinTheme() re-arms
// for the next game; discardWinTheme() drops a held theme on
// restart so it never plays into the lobby.
let winThemeHeld = true;
let heldWinTheme = null;

export function holdWinTheme() {
  winThemeHeld = true;
  heldWinTheme = null;
}

export function releaseWinTheme() {
  winThemeHeld = false;
  const name = heldWinTheme;
  heldWinTheme = null;
  if (name) playSound(name);
}

export function discardWinTheme() {
  heldWinTheme = null;
}

// Game-over bed: played directly (no audioQueue gate — it layers
// under the narrator line, ducked, exactly as auditioned) and
// stoppable on skip/restart. prepareGameOverBed() lets App wait for
// the decode before starting the interstitial timeline so bed,
// voice, and slam stay in sync.
let bedSource = null;
let bedGain = null;

export function prepareGameOverBed() {
  if (!soundOn()) return Promise.resolve(null);
  return Promise.race([
    loadBuffer('gameover'),
    new Promise(resolve => setTimeout(() => resolve(null), 2000)),
  ]);
}

export async function playGameOverBed({ duck = false, offsetSec = 0 } = {}) {
  if (!soundOn()) return;
  const ctx = ensureAudio();
  if (!ctx) return;
  const buffer = await prepareGameOverBed();
  if (!buffer || !soundOn()) return;
  stopGameOverBed(0);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  const now = ctx.currentTime;
  if (duck) {
    // Sidechain-style duck under the narrator line (voice ends
    // ~3.38s), releasing into the suspense pause.
    gain.gain.setValueAtTime(0.42, now);
    gain.gain.setValueAtTime(0.42, Math.max(now, now + 3.3 - offsetSec));
    gain.gain.linearRampToValueAtTime(1, Math.max(now, now + 4.0 - offsetSec));
  } else {
    gain.gain.value = 1;
  }
  source.connect(gain).connect(master(ctx));
  // offsetSec joins mid-bed (reconnect during the interstitial) so
  // heartbeat/slam stay aligned with the room.
  source.start(0, Math.min(offsetSec, Math.max(0, buffer.duration - 0.05)));
  bedSource = source;
  bedGain = gain;
  source.onended = () => {
    if (bedSource === source) { bedSource = null; bedGain = null; }
  };
}

export function stopGameOverBed(fadeMs = 250) {
  if (!bedSource) return;
  const ctx = audioContext;
  const source = bedSource, gain = bedGain;
  bedSource = null; bedGain = null;
  try {
    if (ctx && fadeMs > 0) {
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + fadeMs / 1000);
      source.stop(ctx.currentTime + fadeMs / 1000 + 0.05);
    } else {
      source.stop();
    }
  } catch { /* already stopped */ }
}

export async function playSound(name) {
  if (!SOUND_FILES[name]) return;
  if (name.startsWith('win-') && winThemeHeld) {
    heldWinTheme = name;
    return;
  }
  if (!soundOn()) return;
  const blocking = BLOCKING_SFX.has(name);
  // Dedupe synchronously on arrival: a transition/victory effect
  // never replays within its own duration, however many times the
  // trigger fires; small effects get a short guard window so rapid
  // repeat nominations still sound.
  const big = name === 'night' || name === 'dawn' || name.startsWith('win-');
  const windowMs = big ? (SOUND_DURATIONS[name] || 3) * 1000 : 250;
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
    if (name === 'bear') await waitForSfxBefore(seq);
    if (!soundOn()) { gate.start(0); return; }
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(master(ctx));
  source.start();
  gate?.start(SOUND_DURATIONS[name] || 0);
}
