// Synthesized sound effects (WebAudio, no audio files).
// The server only emits sounds for public events, so nothing here can
// leak hidden information. Each player toggles sound on their own device.

import { markSfx, waitForSpeech } from './audioQueue.js';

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
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

// Master limiter: catches peaks from the loud sub layers below so the
// TV amp / phone speaker never clips. Threshold is high (-3dB) so
// ordinary effects pass through untouched and only the transition
// swells get reined in.
let masterNode = null;
function master(ctx) {
  if (!masterNode) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.12;
    limiter.connect(ctx.destination);
    masterNode = limiter;
  }
  return masterNode;
}

// Subwoofer layer: a pure sine with a slow swell-in, a sustained hold,
// and a long release — unlike tone()'s fast exponential decay, which
// dies before a sub can really engage. `gain` is the true peak (no
// 1.9x scaling / 0.5 cap), so callers stage it against the limiter.
// On phone speakers this layer is mostly inaudible, which is fine:
// the harmonic layer above it carries the cue there.
function subTone(ctx, { freq, slideTo, start = 0, dur = 3, gain = 0.8, attack = 0.4 }) {
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + attack);
  // Hold near peak through the middle, then release over the last 40%.
  amp.gain.setValueAtTime(gain, t0 + dur * 0.6);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(master(ctx));
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

// One oscillator note with a soft envelope. `slideTo` glides the pitch.
function tone(ctx, { freq, slideTo, type = 'sine', start = 0, dur = 0.3, gain = 0.15 }) {
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(Math.min(gain * 1.9, 0.5), t0 + 0.03);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(master(ctx));
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

// Filtered noise burst (growls, thuds, caws).
function noise(ctx, { start = 0, dur = 0.3, gain = 0.2, freq = 400, q = 1, slideTo }) {
  const t0 = ctx.currentTime + start;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, t0);
  if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  filter.Q.value = q;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(Math.min(gain * 1.6, 0.6), t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  source.connect(filter).connect(amp).connect(master(ctx));
  source.start(t0);
}

function howl(ctx, base = 392, start = 0, gain = 0.12) {
  tone(ctx, { freq: base * 0.8, slideTo: base * 1.5, type: 'sawtooth', start, dur: 0.7, gain: gain * 0.5 });
  tone(ctx, { freq: base * 1.5, slideTo: base * 1.35, type: 'sawtooth', start: start + 0.7, dur: 0.9, gain: gain * 0.5 });
  tone(ctx, { freq: base * 1.35, slideTo: base * 0.7, type: 'sawtooth', start: start + 1.6, dur: 0.8, gain: gain * 0.4 });
}

// A chord of soft brass-ish tones (triangle + quiet sawtooth octave).
function chord(ctx, freqs, { start = 0, dur = 0.8, gain = 0.07 } = {}) {
  for (const freq of freqs) {
    tone(ctx, { freq, type: 'triangle', start, dur, gain });
    tone(ctx, { freq: freq * 2, type: 'sawtooth', start, dur, gain: gain * 0.25 });
  }
}

// Clown honk: a square blip with a pitch dip, like a squeeze horn.
function honk(ctx, freq, start, dur = 0.22) {
  tone(ctx, { freq, slideTo: freq * 0.82, type: 'square', start, dur, gain: 0.055 });
  tone(ctx, { freq: freq * 1.5, slideTo: freq * 1.23, type: 'square', start, dur, gain: 0.03 });
}

const SOUNDS = {
  // Cards dealt: a quick shuffle riffle.
  deal(ctx) {
    for (let i = 0; i < 6; i++)
      noise(ctx, { start: i * 0.07, dur: 0.05, gain: 0.12, freq: 1800 + i * 200, q: 1 });
    tone(ctx, { freq: 392, start: 0.45, dur: 0.3, gain: 0.08 });
    tone(ctx, { freq: 523, start: 0.6, dur: 0.4, gain: 0.08 });
  },
  // A nomination lands: a single accusing bell.
  nominate(ctx) {
    tone(ctx, { freq: 1047, type: 'triangle', dur: 0.5, gain: 0.1 });
    tone(ctx, { freq: 1568, start: 0.02, dur: 0.35, gain: 0.04 });
  },
  // The Hunter fires.
  shot(ctx) {
    noise(ctx, { dur: 0.25, gain: 0.45, freq: 900, q: 0.6, slideTo: 150 });
    tone(ctx, { freq: 160, slideTo: 60, type: 'triangle', dur: 0.4, gain: 0.16 });
  },
  // Night falls: a deep subwoofer drop built to be felt on a TV sound
  // system with a sub (Aman, 2026-12-13; strengthened same day — the
  // first version wasn't strong enough). Main sub sine glides 58→29Hz
  // with a slow swell and sustained hold at near-full scale, a
  // sub-harmonic layer underneath it (36→18Hz, felt more than heard),
  // a harmonic above for phone speakers, low rumble noise, and a
  // distant owl once the drop settles. The master limiter keeps the
  // stacked layers from clipping.
  night(ctx) {
    subTone(ctx, { freq: 58, slideTo: 29, dur: 4.2, gain: 0.9, attack: 0.45 });
    subTone(ctx, { freq: 36, slideTo: 18, dur: 4.2, gain: 0.55, attack: 0.6 });
    tone(ctx, { freq: 116, slideTo: 58, type: 'triangle', dur: 3.4, gain: 0.12 });
    noise(ctx, { dur: 3.2, gain: 0.18, freq: 80, q: 0.7, slideTo: 40 });
    tone(ctx, { freq: 392, start: 1.7, dur: 0.25, gain: 0.035 });
    tone(ctx, { freq: 330, start: 2.15, dur: 0.4, gain: 0.035 });
  },
  // Dawn: the opposite contour — a deep rising sweep starting in the
  // subwoofer range (32Hz, strong low end) up into morning, a held
  // 30Hz floor under the first half, then birdsong.
  dawn(ctx) {
    subTone(ctx, { freq: 32, slideTo: 196, dur: 3.2, gain: 0.85, attack: 0.3 });
    subTone(ctx, { freq: 30, dur: 2.2, gain: 0.5, attack: 0.25 });
    tone(ctx, { freq: 64, slideTo: 392, type: 'triangle', dur: 3.2, gain: 0.1 });
    [880, 1175, 988, 1319, 1175].forEach((freq, i) =>
      tone(ctx, { freq, slideTo: freq * 1.2, start: 1.6 + i * 0.14, dur: 0.16, gain: 0.06 }));
  },
  bear(ctx) {
    noise(ctx, { dur: 0.9, gain: 0.3, freq: 160, q: 2, slideTo: 90 });
    tone(ctx, { freq: 65, slideTo: 50, type: 'sawtooth', dur: 0.9, gain: 0.1 });
  },
  'vote-start'(ctx) {
    tone(ctx, { freq: 196, type: 'triangle', dur: 0.25, gain: 0.14 });
    tone(ctx, { freq: 196, type: 'triangle', start: 0.3, dur: 0.25, gain: 0.14 });
  },
  'vote-out'(ctx) {
    noise(ctx, { dur: 0.5, gain: 0.25, freq: 120, q: 1, slideTo: 60 });
    tone(ctx, { freq: 220, slideTo: 110, type: 'triangle', dur: 0.7, gain: 0.12 });
  },
  'vote-survived'(ctx) {
    tone(ctx, { freq: 523, dur: 0.2, gain: 0.08 });
    tone(ctx, { freq: 659, start: 0.15, dur: 0.35, gain: 0.08 });
  },
  'guardian-save'(ctx) {
    [784, 988, 1319].forEach((freq, i) =>
      tone(ctx, { freq, type: 'triangle', start: i * 0.14, dur: 0.55, gain: 0.07 }));
  },
  prince(ctx) {
    [523, 659, 784, 1047].forEach((freq, i) =>
      tone(ctx, { freq, type: 'square', start: i * 0.12, dur: 0.3, gain: 0.05 }));
  },
  // Victory stingers (Aman, 2026-12-13): bigger, longer, characterful,
  // with the sub layer for the TV sound system.
  'win-werewolves'(ctx) {
    // Very sinister: deep minor drone + tritone, heartbeat thumps,
    // and a pack of low howls over ~4s.
    subTone(ctx, { freq: 41, dur: 4.2, gain: 0.85, attack: 0.5 });
    subTone(ctx, { freq: 58, dur: 4.2, gain: 0.4, attack: 0.7 });
    chord(ctx, [82, 123, 165], { start: 0.2, dur: 3.6, gain: 0.05 });
    tone(ctx, { freq: 233, slideTo: 220, type: 'sawtooth', start: 0.6, dur: 2.8, gain: 0.035 });
    [0.3, 0.62, 1.5, 1.82, 2.7, 3.02].forEach(start =>
      subTone(ctx, { freq: 49, slideTo: 36, start, dur: 0.28, gain: 0.7, attack: 0.02 }));
    howl(ctx, 294, 0.4, 0.11);
    howl(ctx, 262, 1.2, 0.1);
    howl(ctx, 349, 2.0, 0.09);
  },
  'win-whitewolf'(ctx) {
    // One lone, high howl over a cold sub drone.
    subTone(ctx, { freq: 55, slideTo: 41, dur: 3.4, gain: 0.6, attack: 0.4 });
    howl(ctx, 523, 0.2, 0.15);
    howl(ctx, 466, 1.8, 0.1);
  },
  'win-villagers'(ctx) {
    // Very triumphant: rising fanfare arpeggio into a sustained major
    // chord with timpani and a sub root, ~3.5s.
    subTone(ctx, { freq: 65, dur: 3.6, gain: 0.7, attack: 0.25 });
    [262, 330, 392, 523].forEach((freq, i) =>
      chord(ctx, [freq], { start: i * 0.22, dur: 0.7, gain: 0.09 }));
    noise(ctx, { start: 0.88, dur: 0.5, gain: 0.22, freq: 140, q: 0.8, slideTo: 70 });
    chord(ctx, [523, 659, 784, 1047], { start: 0.95, dur: 2.4, gain: 0.085 });
    chord(ctx, [392, 523, 659], { start: 1.9, dur: 1.6, gain: 0.06 });
    [1319, 1568, 2093].forEach((freq, i) =>
      tone(ctx, { freq, start: 1.1 + i * 0.18, dur: 0.7, gain: 0.04 }));
  },
  'win-tanner'(ctx) {
    // Clowny: slide-whistle taunt, honks, and circus oom-pah bass.
    [131, 98, 131, 98, 131, 98].forEach((freq, i) =>
      tone(ctx, { freq, type: 'triangle', start: i * 0.32, dur: 0.28, gain: 0.12 }));
    tone(ctx, { freq: 600, slideTo: 1300, start: 0, dur: 0.35, gain: 0.09 });
    tone(ctx, { freq: 1300, slideTo: 650, start: 0.4, dur: 0.35, gain: 0.09 });
    tone(ctx, { freq: 650, slideTo: 1500, start: 0.85, dur: 0.5, gain: 0.09 });
    honk(ctx, 466, 1.5); honk(ctx, 466, 1.85); honk(ctx, 622, 2.2, 0.45);
    tone(ctx, { freq: 1500, slideTo: 900, start: 2.2, dur: 0.6, gain: 0.06 });
  },
  'win-lovers'(ctx) {
    // Warm two-voice duet resolving together.
    subTone(ctx, { freq: 73, dur: 3.2, gain: 0.45, attack: 0.4 });
    [587, 740, 880].forEach((freq, i) =>
      tone(ctx, { freq, start: i * 0.3, dur: 0.9, gain: 0.07 }));
    [440, 554, 659].forEach((freq, i) =>
      tone(ctx, { freq, start: 0.15 + i * 0.3, dur: 0.9, gain: 0.06 }));
    chord(ctx, [587, 740, 880, 1175], { start: 1.15, dur: 2.0, gain: 0.06 });
  },
  'win-piper'(ctx) {
    // Clowny pied-piper dance: bouncy flute run, honks, oom-pah.
    [98, 131, 98, 131, 98, 147, 98, 131].forEach((freq, i) =>
      tone(ctx, { freq, type: 'triangle', start: i * 0.26, dur: 0.24, gain: 0.11 }));
    [784, 880, 988, 1175, 988, 880, 784, 880, 988, 1319].forEach((freq, i) =>
      tone(ctx, { freq, slideTo: freq * 1.06, start: i * 0.21, dur: 0.24, gain: 0.075 }));
    honk(ctx, 523, 2.2); honk(ctx, 659, 2.5); honk(ctx, 784, 2.8, 0.5);
  },
  'win-draw'(ctx) {
    // Flat, unresolved, and final — nobody won.
    subTone(ctx, { freq: 55, dur: 2.6, gain: 0.5, attack: 0.3 });
    tone(ctx, { freq: 392, type: 'triangle', dur: 0.7, gain: 0.09 });
    tone(ctx, { freq: 392, type: 'triangle', start: 0.65, dur: 0.7, gain: 0.09 });
    tone(ctx, { freq: 370, type: 'triangle', start: 1.3, dur: 1.3, gain: 0.09 });
  },
  'win-angel'(ctx) {
    // Bright ascending chimes over a soft sub glow.
    subTone(ctx, { freq: 87, dur: 3.4, gain: 0.4, attack: 0.5 });
    [1047, 1319, 1568, 2093, 2637].forEach((freq, i) =>
      tone(ctx, { freq, start: i * 0.22, dur: 1.4, gain: 0.055 }));
    chord(ctx, [1047, 1319, 1568], { start: 1.2, dur: 2.2, gain: 0.045 });
  },
};

document.addEventListener('pointerdown', () => { if (soundOn()) ensureAudio(); });

// Approximate audible length of each effect (seconds), for sequencing
// SFX against narrator speech so they never overlap.
export const SOUND_DURATIONS = {
  deal: 0.9, nominate: 0.6, shot: 0.5, night: 4.2, dawn: 3.4,
  bear: 1.0, 'vote-start': 0.6, 'vote-out': 0.8, 'vote-survived': 0.6,
  'guardian-save': 0.9, prince: 0.8,
  'win-werewolves': 4.4, 'win-whitewolf': 3.6, 'win-villagers': 3.8,
  'win-tanner': 3.0, 'win-lovers': 3.4, 'win-piper': 3.4,
  'win-draw': 2.8, 'win-angel': 3.6,
};

// Big transition/victory effects sequence against narrator speech:
// they wait for the narrator to finish, then reserve the soundscape
// so the next narrator line waits for them (audioQueue.js).
const BLOCKING_SFX = new Set(['night', 'dawn',
  ...Object.keys(SOUND_DURATIONS).filter(n => n.startsWith('win-'))]);

export async function playSound(name) {
  if (!soundOn() || !SOUNDS[name]) return;
  if (BLOCKING_SFX.has(name)) {
    await waitForSpeech();
    if (!soundOn()) return;
    markSfx(SOUND_DURATIONS[name] || 0);
  }
  const ctx = ensureAudio();
  if (ctx) SOUNDS[name](ctx);
}
