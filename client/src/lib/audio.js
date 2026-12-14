// Synthesized sound effects (WebAudio, no audio files).
// The server only emits sounds for public events, so nothing here can
// leak hidden information. Each player toggles sound on their own device.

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
  osc.connect(amp).connect(ctx.destination);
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
  source.connect(filter).connect(amp).connect(ctx.destination);
  source.start(t0);
}

function howl(ctx, base = 392, start = 0, gain = 0.12) {
  tone(ctx, { freq: base * 0.8, slideTo: base * 1.5, type: 'sawtooth', start, dur: 0.7, gain: gain * 0.5 });
  tone(ctx, { freq: base * 1.5, slideTo: base * 1.35, type: 'sawtooth', start: start + 0.7, dur: 0.9, gain: gain * 0.5 });
  tone(ctx, { freq: base * 1.35, slideTo: base * 0.7, type: 'sawtooth', start: start + 1.6, dur: 0.8, gain: gain * 0.4 });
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
  // Night falls: a deep subwoofer drop — low sine gliding down into
  // rumble range with a long decay, a harmonic above it, low noise
  // underneath, and a distant owl. Built to be felt on a TV sound
  // system with a sub (Aman, 2026-12-13).
  night(ctx) {
    tone(ctx, { freq: 72, slideTo: 34, type: 'sine', dur: 2.8, gain: 0.26 });
    tone(ctx, { freq: 144, slideTo: 68, type: 'triangle', dur: 2.4, gain: 0.1 });
    noise(ctx, { dur: 2.2, gain: 0.16, freq: 90, q: 0.7, slideTo: 45 });
    tone(ctx, { freq: 392, start: 0.9, dur: 0.25, gain: 0.04 });
    tone(ctx, { freq: 330, start: 1.35, dur: 0.4, gain: 0.04 });
  },
  // Dawn: the opposite contour — a deep rising sweep out of the
  // subwoofer range up into morning, then birdsong.
  dawn(ctx) {
    tone(ctx, { freq: 46, slideTo: 196, type: 'sine', dur: 2.2, gain: 0.22 });
    tone(ctx, { freq: 92, slideTo: 392, type: 'triangle', dur: 2.2, gain: 0.08 });
    [880, 1175, 988, 1319, 1175].forEach((freq, i) =>
      tone(ctx, { freq, slideTo: freq * 1.2, start: 1.1 + i * 0.14, dur: 0.16, gain: 0.06 }));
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
  'win-werewolves'(ctx) {
    howl(ctx, 392, 0);
    howl(ctx, 330, 0.5, 0.09);
    howl(ctx, 466, 1.1, 0.08);
  },
  'win-whitewolf'(ctx) {
    howl(ctx, 523, 0, 0.14);
  },
  'win-villagers'(ctx) {
    [523, 659, 784, 1047, 784, 1047].forEach((freq, i) =>
      tone(ctx, { freq, type: 'triangle', start: i * 0.16, dur: 0.45, gain: 0.1 }));
  },
  'win-tanner'(ctx) {
    // A cheeky slide-whistle taunt.
    tone(ctx, { freq: 600, slideTo: 1200, start: 0, dur: 0.3, gain: 0.09 });
    tone(ctx, { freq: 1200, slideTo: 700, start: 0.35, dur: 0.3, gain: 0.09 });
    tone(ctx, { freq: 700, slideTo: 1400, start: 0.7, dur: 0.45, gain: 0.09 });
  },
  'win-lovers'(ctx) {
    [659, 784, 988, 784, 1047].forEach((freq, i) =>
      tone(ctx, { freq, start: i * 0.22, dur: 0.5, gain: 0.08 }));
  },
  'win-piper'(ctx) {
    [784, 880, 988, 1175, 988, 880, 784, 1175].forEach((freq, i) =>
      tone(ctx, { freq, start: i * 0.13, dur: 0.2, gain: 0.07 }));
  },
  'win-draw'(ctx) {
    // Two flat, unresolved notes — nobody won.
    tone(ctx, { freq: 392, type: 'triangle', dur: 0.5, gain: 0.09 });
    tone(ctx, { freq: 392, type: 'triangle', start: 0.45, dur: 0.7, gain: 0.09 });
  },
  'win-angel'(ctx) {
    [1047, 1319, 1568, 2093].forEach((freq, i) =>
      tone(ctx, { freq, start: i * 0.18, dur: 0.8, gain: 0.06 }));
  },
};

document.addEventListener('pointerdown', () => { if (soundOn()) ensureAudio(); });

export function playSound(name) {
  if (!soundOn() || !SOUNDS[name]) return;
  const ctx = ensureAudio();
  if (ctx) SOUNDS[name](ctx);
}
