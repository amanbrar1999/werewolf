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

// ---- Approved-candidate primitives (2026-12-13) ----
// Aman auditioned offline renders and picked: Villagers B sunrise,
// Werewolves A pack, Tanner clown, Pied Piper jig, Draw A sad
// trombone, Nightfall E5, Dawn H5, plus the full remaining set
// (small events + whitewolf/lovers/angel). These helpers mirror the offline
// synth (additive harmonics, pan, vibrato, convolution reverb) so
// the in-game sounds match what he approved.
const mf = midi => 440 * 2 ** ((midi - 69) / 12);

let verbNode = null;
function reverbSend(ctx, wet = 0.3) {
  if (!verbNode) {
    const dur = 2.6, rate = ctx.sampleRate;
    const ir = ctx.createBuffer(2, rate * dur, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < d.length; i++)
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / rate * 3.0);
    }
    verbNode = ctx.createConvolver();
    verbNode.buffer = ir;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 5200;
    verbNode.connect(lp).connect(master(ctx));
  }
  const g = ctx.createGain(); g.gain.value = wet;
  g.connect(verbNode);
  return g;
}

// Bus for one approved sound: dry to master + wet reverb send.
function bus(ctx, wet) {
  const input = ctx.createGain();
  input.connect(master(ctx));
  input.connect(reverbSend(ctx, wet));
  return input;
}

// Additive voice: harmonics [[mult, gain],...], optional pitch glide,
// vibrato, lowpass, pan, and attack/decay-to-sustain/release envelope.
function voice(ctx, out, { freq, slideTo, start = 0, dur = 0.5, gain = 0.15,
  harmonics = [[1, 1]], attack = 0.02, sustain = 0.6, release = 0.15,
  vibrato = 0, vibRate = 5, pan = 0, lowpass = 0, detune = 0 }) {
  const t0 = ctx.currentTime + start;
  const amp = ctx.createGain();
  const peak = gain;
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(peak, t0 + attack);
  const decayEnd = t0 + Math.max(attack + 0.02, dur - release);
  amp.gain.exponentialRampToValueAtTime(Math.max(peak * sustain, 0.0002), decayEnd);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = amp;
  if (lowpass) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = lowpass;
    amp.connect(f); node = f;
  }
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    node.connect(p); node = p;
  }
  node.connect(out);
  for (const [mult, hg] of harmonics) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(freq * mult, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo * mult, t0 + dur);
    if (vibrato) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = vibRate;
      lg.gain.setValueAtTime(0, t0);
      lg.gain.linearRampToValueAtTime(freq * mult * vibrato, t0 + 0.4);
      lfo.connect(lg).connect(osc.frequency);
      lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    }
    const hgNode = ctx.createGain(); hgNode.gain.value = hg;
    osc.connect(hgNode).connect(amp);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
}

const SAW = [[1,0.7],[2,0.35],[3,0.23],[4,0.18],[5,0.14],[6,0.12],[7,0.1],[8,0.09]];
const SQUARE = [[1,0.8],[3,0.27],[5,0.16],[7,0.11],[9,0.09]];
const CLARINET = [[1,1],[3,0.21],[5,0.1],[7,0.06],[9,0.04]];

function strings(ctx, out, midi, { start = 0, dur = 2, gain = 0.06, attack = 0.4, pan = 0 } = {}) {
  for (const detune of [-7, 0, 7])
    voice(ctx, out, { freq: mf(midi), start, dur, gain: gain / 2.2, harmonics: SAW,
      attack, sustain: 0.8, release: Math.min(0.6, dur * 0.45),
      vibrato: 0.005, vibRate: 4.6, pan, lowpass: 2400, detune });
}

function pluck(ctx, out, midi, { start = 0, dur = 1.6, gain = 0.12, pan = 0 } = {}) {
  voice(ctx, out, { freq: mf(midi), start, dur, gain,
    harmonics: [[1,1],[2,0.4],[3,0.15]], attack: 0.004, sustain: 0.02, release: 0.2, pan });
}

function bellNote(ctx, out, midi, { start = 0, dur = 1.8, gain = 0.06, pan = 0 } = {}) {
  // Inharmonic partials, higher ones decaying faster (approx: shorter voices).
  for (const [mult, g, frac] of [[1,1,1],[2.76,0.5,0.55],[5.4,0.25,0.3],[8.9,0.1,0.16]])
    voice(ctx, out, { freq: mf(midi) * mult, start, dur: dur * frac, gain: gain * g,
      attack: 0.003, sustain: 0.02, release: Math.min(0.3, dur * frac * 0.5), pan });
}

function tubaNote(ctx, out, midi, { start = 0, dur = 0.3, gain = 0.16, pan = 0 } = {}) {
  voice(ctx, out, { freq: mf(midi), start, dur, gain,
    harmonics: [[1,1.4],[2,0.35],[3,0.23],[4,0.18]],
    attack: 0.03, sustain: 0.5, release: Math.min(0.12, dur * 0.4), pan, lowpass: 650 });
}

function fluteNote(ctx, out, midi, { start = 0, dur = 0.34, gain = 0.16, pan = 0 } = {}) {
  voice(ctx, out, { freq: mf(midi), start, dur, gain, harmonics: [[1,1],[2,0.25]],
    attack: 0.05, sustain: 0.7, release: 0.12, vibrato: 0.006, pan });
}

function clarinetNote(ctx, out, midi, { start = 0, dur = 0.32, gain = 0.16 } = {}) {
  voice(ctx, out, { freq: mf(midi), start, dur, gain, harmonics: CLARINET,
    attack: 0.02, sustain: 0.6, release: 0.07, vibrato: 0.008 });
}

function slideWhistle(ctx, out, f0, f1, { start = 0, dur = 0.4, gain = 0.09, pan = 0 } = {}) {
  voice(ctx, out, { freq: f0, slideTo: f1, start, dur, gain,
    attack: 0.04, sustain: 0.85, release: 0.08, vibrato: 0.01, vibRate: 7, pan });
}

function honkNote(ctx, out, midi, { start = 0, dur = 0.24, gain = 0.14, pan = 0 } = {}) {
  const f = mf(midi);
  voice(ctx, out, { freq: f, slideTo: f * 0.84, start, dur, gain, harmonics: SQUARE,
    attack: 0.015, sustain: 0.5, release: 0.06, pan, lowpass: 3400 });
  voice(ctx, out, { freq: f * 1.5, slideTo: f * 1.26, start, dur, gain: gain * 0.5,
    harmonics: SQUARE, attack: 0.015, sustain: 0.5, release: 0.06, pan, lowpass: 3400 });
}

function shaker(ctx, out, { start = 0, gain = 0.05, pan = 0 } = {}) {
  const t0 = ctx.currentTime + start, dur = 0.09;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6500;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = amp;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    amp.connect(p); node = p;
  }
  src.connect(hp).connect(amp); node.connect(out);
  src.start(t0);
}

function cymbal(ctx, out, { start = 0, dur = 1.6, gain = 0.06, reverse = false } = {}) {
  const t0 = ctx.currentTime + start;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5200;
  const amp = ctx.createGain();
  if (reverse) {
    amp.gain.setValueAtTime(0.0001, t0);
    amp.gain.exponentialRampToValueAtTime(gain, t0 + dur);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.05);
  } else {
    amp.gain.setValueAtTime(gain, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }
  src.connect(hp).connect(amp).connect(out);
  src.start(t0);
}

function timpani(ctx, out, midi, { start = 0, dur = 0.9, gain = 0.3 } = {}) {
  const f = mf(midi);
  voice(ctx, out, { freq: f * 1.12, slideTo: f * 0.92, start, dur, gain,
    harmonics: [[1,1],[1.34,0.3]], attack: 0.005, sustain: 0.05, release: 0.2 });
}

function heartbeat(ctx, out, { start = 0, gain = 0.5 } = {}) {
  for (const [off, g] of [[0, 1], [0.32, 0.72]])
    voice(ctx, out, { freq: 58, slideTo: 38, start: start + off, dur: 0.3,
      gain: gain * g, attack: 0.012, sustain: 0.02, release: 0.1 });
}

// Pack howl: glide up, hold with vibrato, fall (offline shape curve).
function packHowl(ctx, out, midi, { start = 0, dur = 2.4, gain = 0.16, pan = 0 } = {}) {
  const t0 = ctx.currentTime + start, f = mf(midi);
  const shape = [0.72, 1.05, 1.22, 1.2, 1.17, 0.95, 0.62];
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.25);
  amp.gain.exponentialRampToValueAtTime(gain * 0.75, t0 + dur - 0.5);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = amp;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
  bp.frequency.value = 1100; bp.Q.value = 0.5;
  amp.connect(bp); node = bp;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    node.connect(p); node = p;
  }
  node.connect(out);
  for (const [mult, hg] of [[1,1],[2,0.35],[3,0.12],[4,0.05]]) {
    const osc = ctx.createOscillator(); osc.type = 'sine';
    const curve = new Float32Array(shape.map(v => f * mult * v));
    osc.frequency.setValueCurveAtTime(curve, t0, dur);
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 5.2;
    lg.gain.setValueAtTime(0, t0);
    lg.gain.linearRampToValueAtTime(f * mult * 0.012, t0 + 0.5);
    lfo.connect(lg).connect(osc.frequency);
    lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    const hgNode = ctx.createGain(); hgNode.gain.value = hg;
    osc.connect(hgNode).connect(amp);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
}

// Wah trombone (Draw A): saw+tri through sweeping bandpass.
function wahTrombone(ctx, out, midi, { start = 0, dur = 0.62, gain = 0.2,
  slideSemitones = 0, wahRate = 5.5, pan = -0.1 } = {}) {
  const t0 = ctx.currentTime + start, f = mf(midi);
  const slideTo = f * 2 ** (slideSemitones / 12);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.05);
  amp.gain.exponentialRampToValueAtTime(gain * 0.6, t0 + dur - Math.min(0.25, dur * 0.4));
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 750;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
  bp.frequency.value = 950; bp.Q.value = 0.8;
  const wahGain = ctx.createGain();
  wahGain.gain.setValueAtTime(0.55, t0);
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = wahRate; lg.gain.value = 0.55;
  lfo.connect(lg).connect(wahGain.gain);
  lfo.start(t0); lfo.stop(t0 + dur + 0.05);
  let node = amp;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    amp.connect(p); node = p;
  }
  node.connect(out);
  lp.connect(amp); bp.connect(wahGain).connect(amp);
  for (const [harmonics, hg] of [[SAW, 0.7], [[[1,1],[3,-0.11],[5,0.04]], 0.5]]) {
    for (const [mult, h] of harmonics) {
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(f * mult, t0);
      if (slideSemitones) osc.frequency.exponentialRampToValueAtTime(slideTo * mult, t0 + dur);
      const g = ctx.createGain(); g.gain.value = hg * h;
      osc.connect(g); g.connect(lp); g.connect(bp);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
    }
  }
}

function windNoise(ctx, out, { start = 0, dur = 4.6, gain = 0.05 } = {}) {
  const t0 = ctx.currentTime + start;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
  bp.frequency.value = 420; bp.Q.value = 0.6;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.6);
  const lfo = ctx.createOscillator(), lg = ctx.createGain();
  lfo.frequency.value = 0.16; lg.gain.value = gain * 0.4;
  lfo.connect(lg).connect(amp.gain);
  lfo.start(t0); lfo.stop(t0 + dur);
  amp.gain.setValueAtTime(gain, t0 + dur - 1.2);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(bp).connect(amp).connect(out);
  src.start(t0);
}

function crickets(ctx, out, { start = 0, dur = 2.2, gain = 0.025 } = {}) {
  for (let t = 0; t < dur - 0.3; t += 0.8)
    for (let k = 0; k < 3; k++)
      voice(ctx, out, { freq: 4300, start: start + t + k * 0.09, dur: 0.045,
        gain, attack: 0.008, sustain: 0.02, release: 0.02, pan: 0.45 });
}


// Smooth single bass note (Nightfall E5 / Dawn H5, bass-boosted):
// exponential glide then hold final pitch while decaying smoothly to
// zero — no hard cut. Harmonics include the reinforcing layer Aman
// approved (strong octave-up + sub-octave) on top of the original
// glide; the master limiter catches the peaks.
function bassGlide(ctx, out, { f0, f1, glideDur, totalDur, gain = 0.85, tau = 0.45 }) {
  const t0 = ctx.currentTime;
  const amp = ctx.createGain();
  const N = 64, curve = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = totalDur * i / (N - 1);
    const swell = 1 - Math.exp(-t / 0.45);
    const decay = Math.exp(-Math.max(0, t - 0.99) / (glideDur * tau));
    let e = swell * decay;
    const relStart = totalDur - (tau < 0.4 ? 1.4 : 2.0);
    if (t > relStart) e *= 0.5 * (1 + Math.cos(Math.PI * (t - relStart) / (totalDur - relStart)));
    curve[i] = Math.max(gain * e, 0.00001);
  }
  amp.gain.setValueCurveAtTime(curve, t0, totalDur);
  amp.connect(out);
  for (const [mult, hg] of [[1, 1.7], [2, 0.55], [3, 0.18], [0.5, 0.16]]) {
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(f0 * mult, t0);
    osc.frequency.exponentialRampToValueAtTime(f1 * mult, t0 + glideDur);
    osc.frequency.setValueAtTime(f1 * mult, t0 + glideDur);
    const hgNode = ctx.createGain(); hgNode.gain.value = hg;
    osc.connect(hgNode).connect(amp);
    osc.start(t0); osc.stop(t0 + totalDur + 0.05);
  }
}

function owlHoot(ctx, out, { start = 0, dur = 0.4, f0 = 365, gain = 0.13, pan = 0.25 } = {}) {
  voice(ctx, out, { freq: f0, slideTo: f0 * 0.9, start, dur, gain,
    harmonics: [[1,1],[2,0.12]], attack: 0.07, sustain: 0.25, release: 0.14, pan });
}


// Small-event primitives (approved remaining set, 2026-12-13).
function noiseBurst(ctx, out, { start = 0, dur = 0.2, gain = 0.2, type = 'bandpass',
  freq = 1200, q = 0.7, decayRate = 10, pan = 0, swell = false } = {}) {
  const t0 = ctx.currentTime + start;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buffer;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const amp = ctx.createGain();
  if (swell) {
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(gain, t0 + dur / 2);
    amp.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  } else {
    amp.gain.setValueAtTime(gain, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(dur, 4 / decayRate));
  }
  let node = amp;
  if (pan && ctx.createStereoPanner) {
    const pn = ctx.createStereoPanner(); pn.pan.value = pan;
    amp.connect(pn); node = pn;
  }
  src.connect(f).connect(amp); node.connect(out);
  src.start(t0);
}

function swish(ctx, out, { start = 0, dur = 0.17, gain = 0.2, pan = 0, freq = 2200 } = {}) {
  noiseBurst(ctx, out, { start, dur, gain, freq, q: 0.5, pan, swell: true });
}

function knock(ctx, out, { start = 0, freq = 190, dur = 0.14, gain = 0.3, pan = 0 } = {}) {
  voice(ctx, out, { freq: freq * 1.4, slideTo: freq * 0.8, start, dur, gain,
    attack: 0.003, sustain: 0.02, release: 0.04, pan });
  noiseBurst(ctx, out, { start, dur: Math.min(dur, 0.08), gain: gain * 0.35,
    freq: 1500, q: 0.6, decayRate: 60, pan });
}

function brassNote(ctx, out, midi, { start = 0, dur = 0.75, gain = 0.16, pan = 0 } = {}) {
  voice(ctx, out, { freq: mf(midi), start, dur, gain, harmonics: SAW,
    attack: 0.045, sustain: 0.55, release: Math.min(0.35, dur * 0.4),
    vibrato: 0.004, pan, lowpass: 2600 });
  voice(ctx, out, { freq: mf(midi), start, dur, gain: gain * 0.7,
    harmonics: [[1,1],[3,-0.11],[5,0.04]], attack: 0.045, sustain: 0.55,
    release: Math.min(0.35, dur * 0.4), pan });
}

function choirNote(ctx, out, midi, { start = 0, dur = 4.5, gain = 0.07, pan = 0 } = {}) {
  for (const detune of [-9, 0, 9])
    voice(ctx, out, { freq: mf(midi), start, dur, gain: gain / 2,
      harmonics: [[1,1],[2,0.35],[3,-0.11]], attack: 0.55, sustain: 0.85,
      release: Math.min(0.9, dur * 0.4), vibrato: 0.004, vibRate: 4.2,
      pan, lowpass: 3200, detune });
}

function subNote(ctx, out, { freq, slideTo, start = 0, dur = 0.8, gain = 0.3, attack = 0.03 }) {
  voice(ctx, out, { freq, slideTo, start, dur, gain, attack,
    sustain: 0.45, release: Math.min(0.8, dur * 0.4) });
}

const SOUNDS = {
  deal(ctx) {
    // Approved: four cards dealt across, landing taps, table thump.
    const out = bus(ctx, 0.08);
    [-0.55, -0.2, 0.2, 0.55].forEach((pan, i) => {
      swish(ctx, out, { start: i * 0.13, gain: 0.2, pan, freq: 1800 + i * 500 });
      knock(ctx, out, { start: i * 0.13 + 0.09, freq: 320, dur: 0.07, gain: 0.1, pan });
    });
    subNote(ctx, out, { freq: 72, slideTo: 54, start: 0.05, dur: 0.45, gain: 0.16 });
  },
  nominate(ctx) {
    // Approved: attention knock, pointing plucks E -> A.
    const out = bus(ctx, 0.12);
    knock(ctx, out, { freq: 210, dur: 0.13, gain: 0.3, pan: -0.2 });
    pluck(ctx, out, 64, { start: 0.09, dur: 0.45, gain: 0.19, pan: 0.1 });
    pluck(ctx, out, 69, { start: 0.24, dur: 0.55, gain: 0.21, pan: 0.25 });
    subNote(ctx, out, { freq: mf(45), start: 0.09, dur: 0.55, gain: 0.2, attack: 0.02 });
  },
  shot(ctx) {
    // Approved: crack, body, chest-thump sub, ricochet air.
    const out = bus(ctx, 0.2);
    noiseBurst(ctx, out, { dur: 0.14, gain: 0.55, type: 'highpass', freq: 900, decayRate: 55 });
    noiseBurst(ctx, out, { dur: 0.5, gain: 0.36, freq: 700, q: 0.5, decayRate: 11 });
    subNote(ctx, out, { freq: 105, slideTo: 38, dur: 0.85, gain: 0.6, attack: 0.004 });
    swish(ctx, out, { start: 0.02, dur: 0.3, gain: 0.05, pan: 0.4, freq: 4200 });
  },
  night(ctx) {
    // Nightfall E5 (approved, bass-boosted): single deep bass
    // 49->33Hz smooth decay + reinforcing layer, double owl hoot
    // emerging at ~2.9s as the bass fades.
    const out = bus(ctx, 0.10);
    bassGlide(ctx, out, { f0: 49, f1: 33, glideDur: 3.2, totalDur: 6.2 });
    owlHoot(ctx, out, { start: 2.9, dur: 0.40, f0: 365 });
    owlHoot(ctx, out, { start: 3.52, dur: 0.46, f0: 345, gain: 0.12 });
  },
  dawn(ctx) {
    // Dawn H5 (approved, bass-boosted): bass rise 37->62Hz, smooth
    // shorter release (bass done ~4.3s), village bells over the top.
    const out = bus(ctx, 0.10);
    bassGlide(ctx, out, { f0: 37, f1: 62, glideDur: 3.0, totalDur: 4.3, tau: 0.32 });
    bellNote(ctx, out, 72, { start: 2.0, dur: 2.6, gain: 0.11, pan: 0.15 });
    bellNote(ctx, out, 79, { start: 2.55, dur: 2.0, gain: 0.05, pan: -0.15 });
  },
  bear(ctx) {
    // Approved: sinking growl with throat rattle + sub.
    const out = bus(ctx, 0.14);
    const t0 = ctx.currentTime, dur = 1.05;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(0.34, t0 + 0.14);
    amp.gain.exponentialRampToValueAtTime(0.34 * 0.7, t0 + dur - 0.3);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 300; bp.Q.value = 0.6;
    amp.connect(bp).connect(out);
    // 21Hz amplitude rattle
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 21; lg.gain.value = 0.1;
    lfo.connect(lg).connect(amp.gain);
    lfo.start(t0); lfo.stop(t0 + dur);
    for (const [mult, hg] of [[1,1],[2,0.6],[3,0.35],[5,0.2]]) {
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(62 * mult, t0);
      osc.frequency.linearRampToValueAtTime(48 * mult, t0 + dur);
      const g = ctx.createGain(); g.gain.value = hg;
      osc.connect(g).connect(amp);
      osc.start(t0); osc.stop(t0 + dur + 0.05);
    }
    noiseBurst(ctx, out, { dur, gain: 0.06, freq: 700, q: 0.5, decayRate: 2, swell: true });
    subNote(ctx, out, { freq: 46, slideTo: 36, dur: 1.0, gain: 0.36, attack: 0.12 });
  },
  'vote-start'(ctx) {
    // Approved: gavel knock knock KNOCK + timpani + pluck.
    const out = bus(ctx, 0.14);
    [0, 0.17, 0.34].forEach((start, i) =>
      knock(ctx, out, { start, freq: 175, dur: 0.16, gain: 0.26 + 0.09 * i, pan: -0.1 + 0.1 * i }));
    timpani(ctx, out, 45, { start: 0.34, dur: 0.55, gain: 0.26 });
    pluck(ctx, out, 69, { start: 0.36, dur: 0.5, gain: 0.12, pan: 0.2 });
  },
  'vote-out'(ctx) {
    // Approved: somber timpani, low bell toll, falling plucks, sub.
    const out = bus(ctx, 0.19);
    timpani(ctx, out, 41, { dur: 0.95, gain: 0.42 });
    bellNote(ctx, out, 52, { start: 0.02, dur: 1.0, gain: 0.17, pan: -0.15 });
    pluck(ctx, out, 64, { start: 0.05, dur: 0.5, gain: 0.14, pan: 0.2 });
    pluck(ctx, out, 59, { start: 0.3, dur: 0.7, gain: 0.14, pan: 0.2 });
    subNote(ctx, out, { freq: 58, slideTo: 41, dur: 0.95, gain: 0.36, attack: 0.02 });
  },
  'vote-survived'(ctx) {
    // Approved: relieved rise E A C# E, sparkle bell, sub.
    const out = bus(ctx, 0.16);
    [64, 69, 73, 76].forEach((m, i) =>
      pluck(ctx, out, m, { start: i * 0.11, dur: 0.6, gain: 0.18, pan: -0.3 + 0.2 * i }));
    bellNote(ctx, out, 88, { start: 0.36, dur: 0.8, gain: 0.08, pan: 0.3 });
    subNote(ctx, out, { freq: mf(45), dur: 0.85, gain: 0.21 });
    cymbal(ctx, out, { dur: 0.6, gain: 0.03, reverse: true });
  },
  'guardian-save'(ctx) {
    // Approved: warm A-major shield strings, bells, deep sub.
    const out = bus(ctx, 0.22);
    for (const m of [57, 64, 69, 76])
      strings(ctx, out, m, { start: 0.05, dur: 1.1, gain: 0.11, attack: 0.18, pan: (m - 66) / 28 });
    bellNote(ctx, out, 81, { start: 0.12, dur: 1.05, gain: 0.12, pan: 0.2 });
    bellNote(ctx, out, 88, { start: 0.3, dur: 0.9, gain: 0.07, pan: -0.25 });
    subNote(ctx, out, { freq: mf(33), dur: 1.1, gain: 0.3, attack: 0.1 });
    cymbal(ctx, out, { dur: 0.7, gain: 0.035, reverse: true });
  },
  prince(ctx) {
    // Approved: royal brass call G -> C, chord, bell, timpani, sub.
    const out = bus(ctx, 0.18);
    for (const [m, start] of [[67, 0], [72, 0.16]]) {
      brassNote(ctx, out, m, { start, dur: 0.75, gain: 0.19, pan: -0.1 });
      brassNote(ctx, out, m - 12, { start, dur: 0.75, gain: 0.14, pan: 0.12 });
    }
    for (const m of [64, 67, 72])
      brassNote(ctx, out, m, { start: 0.34, dur: 0.8, gain: 0.14, pan: (m - 68) / 24 });
    bellNote(ctx, out, 91, { start: 0.36, dur: 0.85, gain: 0.08, pan: 0.3 });
    timpani(ctx, out, 48, { start: 0.34, dur: 0.8, gain: 0.32 });
    subNote(ctx, out, { freq: mf(36), dur: 1.05, gain: 0.32, attack: 0.04 });
  },
  // Victory stingers: full set Aman-approved 2026-12-13.
  'win-werewolves'(ctx) {
    // Werewolves A "pack" (approved): D-minor sub drone + tritone,
    // minor strings, heartbeat, three harmonized pack howls.
    const out = bus(ctx, 0.30);
    voice(ctx, out, { freq: mf(38), dur: 5.2, gain: 0.42, attack: 0.5, sustain: 0.45, release: 0.8 });
    voice(ctx, out, { freq: mf(44), dur: 5.2, gain: 0.19, attack: 0.9, sustain: 0.45, release: 0.8 });
    for (const m of [50, 53, 57])
      strings(ctx, out, m, { dur: 5.0, gain: 0.075, attack: 0.9, pan: (m - 53) / 18 });
    strings(ctx, out, 56, { start: 0.5, dur: 4.4, gain: 0.04, attack: 1.2, pan: 0.35 });
    for (const start of [0.35, 1.55, 2.75, 3.95]) heartbeat(ctx, out, { start, gain: 0.5 });
    packHowl(ctx, out, 62, { start: 0.45, dur: 2.6, gain: 0.17, pan: -0.3 });
    packHowl(ctx, out, 57, { start: 1.35, dur: 2.4, gain: 0.14, pan: 0.35 });
    packHowl(ctx, out, 65, { start: 2.3, dur: 2.2, gain: 0.11, pan: 0.05 });
    cymbal(ctx, out, { start: 2.6, dur: 1.8, gain: 0.03, reverse: true });
  },
  'win-whitewolf'(ctx) {
    // Approved: cold wind, lone sub drone, D-minor strings, single
    // silvery howl + distant echo, icy bells, sparse plucks.
    const out = bus(ctx, 0.27);
    windNoise(ctx, out, { dur: 4.6, gain: 0.05 });
    subNote(ctx, out, { freq: 41, slideTo: 36, dur: 4.4, gain: 0.36, attack: 0.4 });
    strings(ctx, out, 50, { dur: 4.2, gain: 0.075, attack: 0.7, pan: -0.3 });
    strings(ctx, out, 53, { dur: 4.2, gain: 0.065, attack: 0.7, pan: 0.3 });
    packHowl(ctx, out, 74, { start: 0.35, dur: 2.6, gain: 0.17, pan: -0.15 });
    packHowl(ctx, out, 74, { start: 2.55, dur: 2.2, gain: 0.07, pan: 0.45 });
    for (const [m, start] of [[86, 1.4], [89, 2.1], [86, 3.3]])
      bellNote(ctx, out, m, { start, dur: 1.6, gain: 0.07, pan: 0.3 });
    pluck(ctx, out, 62, { start: 0.2, dur: 1.4, gain: 0.11, pan: 0.25 });
    pluck(ctx, out, 65, { start: 1.15, dur: 1.6, gain: 0.1, pan: 0.25 });
    pluck(ctx, out, 62, { start: 2.9, dur: 2.0, gain: 0.1, pan: 0.25 });
  },
  'win-villagers'(ctx) {
    // Villagers B "sunrise" (approved): rising D-major arpeggio,
    // warm string swells D -> G -> D, bells, soft timpani.
    const out = bus(ctx, 0.28);
    voice(ctx, out, { freq: mf(38), dur: 5.0, gain: 0.3, attack: 0.6, sustain: 0.45, release: 0.8 });
    [62, 66, 69, 74, 78, 81].forEach((m, i) => {
      pluck(ctx, out, m, { start: i * 0.21, dur: 1.6, gain: 0.11, pan: -0.4 + i * 0.16 });
      bellNote(ctx, out, m, { start: i * 0.21, dur: 1.8, gain: 0.04, pan: 0.4 - i * 0.16 });
    });
    for (const [start, notes, dur] of [[0.9, [62,66,69,74], 2.6],
                                       [2.5, [59,62,67,71], 2.0],
                                       [3.6, [62,66,69,74,78], 2.2]])
      for (const m of notes)
        strings(ctx, out, m, { start, dur, gain: 0.095, attack: 0.55, pan: (m - 68) / 28 });
    cymbal(ctx, out, { start: 0.9, dur: 2.8, gain: 0.04 });
    timpani(ctx, out, 38, { start: 3.6, dur: 1.6, gain: 0.28 });
    [86, 81, 78, 74].forEach((m, i) =>
      bellNote(ctx, out, m, { start: 3.7 + i * 0.24, dur: 1.8, gain: 0.055, pan: 0.3 - i * 0.2 }));
  },
  'win-tanner'(ctx) {
    // Tanner clown (approved): vaudeville oom-pah tuba, clarinet
    // melody, slide whistle, honks + cymbal sting.
    const out = bus(ctx, 0.16);
    [36, 43, 36, 43, 36, 43, 41, 43].forEach((m, i) => {
      tubaNote(ctx, out, m, { start: i * 0.34, dur: 0.3, gain: 0.24 });
      shaker(ctx, out, { start: i * 0.34 + 0.17, gain: 0.04, pan: 0.3 });
    });
    for (const [m, start] of [[72,0],[76,0.34],[79,0.68],[76,1.02],[74,1.36],[72,1.7],[74,2.04]])
      clarinetNote(ctx, out, m, { start, dur: 0.32, gain: 0.15 });
    slideWhistle(ctx, out, 700, 1500, { start: 0.05, dur: 0.4, pan: -0.3 });
    slideWhistle(ctx, out, 1500, 650, { start: 0.5, dur: 0.42, pan: -0.3 });
    slideWhistle(ctx, out, 650, 1750, { start: 1.05, dur: 0.55, gain: 0.1, pan: -0.3 });
    honkNote(ctx, out, 70, { start: 2.45, pan: 0.25 });
    honkNote(ctx, out, 70, { start: 2.78, pan: 0.25 });
    honkNote(ctx, out, 75, { start: 3.11, dur: 0.55, gain: 0.16, pan: 0.25 });
    cymbal(ctx, out, { start: 3.11, dur: 0.9, gain: 0.06 });
    tubaNote(ctx, out, 36, { start: 3.11, dur: 0.7, gain: 0.28 });
  },
  'win-lovers'(ctx) {
    // Approved: warm F-major strings, harp arpeggio, two flutes
    // converging, heartbeat + bell at the union.
    const out = bus(ctx, 0.24);
    for (const m of [53, 57, 60, 65])
      strings(ctx, out, m, { dur: 4.3, gain: 0.085, attack: 0.5, pan: (m - 59) / 26 });
    subNote(ctx, out, { freq: mf(41), dur: 4.4, gain: 0.3, attack: 0.25 });
    [65, 69, 72, 77, 72, 69, 72, 77].forEach((m, i) =>
      pluck(ctx, out, m, { start: 0.25 + i * 0.34, dur: 0.9, gain: 0.11, pan: -0.35 + 0.1 * i }));
    fluteNote(ctx, out, 77, { start: 0.3, dur: 1.1, gain: 0.17, pan: -0.35 });
    fluteNote(ctx, out, 72, { start: 0.85, dur: 1.1, gain: 0.16, pan: 0.35 });
    fluteNote(ctx, out, 81, { start: 1.75, dur: 1.2, gain: 0.17, pan: -0.25 });
    fluteNote(ctx, out, 77, { start: 2.3, dur: 1.2, gain: 0.16, pan: 0.25 });
    fluteNote(ctx, out, 84, { start: 3.05, dur: 1.7, gain: 0.18, pan: -0.12 });
    fluteNote(ctx, out, 72, { start: 3.05, dur: 1.7, gain: 0.17, pan: 0.12 });
    heartbeat(ctx, out, { start: 3.1, gain: 0.2 });
    bellNote(ctx, out, 89, { start: 3.1, dur: 1.5, gain: 0.07, pan: 0.3 });
  },
  'win-piper'(ctx) {
    // Pied Piper jig (approved): bouncy G-major flute jig over
    // oom-pah + tambourine, honk finale.
    const out = bus(ctx, 0.18);
    for (const [m, start] of [[79,0],[83,0.22],[86,0.44],[83,0.66],[81,0.88],[79,1.1],
                              [76,1.32],[79,1.54],[81,1.76],[83,1.98],[86,2.2],[91,2.55]])
      fluteNote(ctx, out, m, { start, dur: 0.34, gain: 0.17, pan: -0.1 });
    [43, 50, 43, 50, 43, 50, 45, 50, 43, 50].forEach((m, i) => {
      tubaNote(ctx, out, m, { start: i * 0.26, dur: 0.26, gain: 0.2 });
      shaker(ctx, out, { start: i * 0.26 + 0.13, gain: 0.05, pan: 0.35 });
    });
    slideWhistle(ctx, out, 900, 1600, { start: 2.55, dur: 0.35, gain: 0.06, pan: 0.3 });
    honkNote(ctx, out, 79, { start: 3.05, gain: 0.12, pan: -0.25 });
    honkNote(ctx, out, 83, { start: 3.35, gain: 0.12, pan: -0.25 });
    honkNote(ctx, out, 86, { start: 3.65, dur: 0.6, gain: 0.14, pan: -0.25 });
    tubaNote(ctx, out, 43, { start: 3.65, dur: 0.8, gain: 0.26 });
    cymbal(ctx, out, { start: 3.65, dur: 1.0, gain: 0.05 });
  },
  'win-draw'(ctx) {
    // Draw A sad trombone (approved): wah-wah-wah-wahhh descending
    // Bb A Ab G (final note sags flat), lonely bell, wind, crickets.
    const out = bus(ctx, 0.22);
    for (const [m, start] of [[58, 0], [57, 0.68], [56, 1.36]]) {
      wahTrombone(ctx, out, m, { start, dur: 0.62, gain: 0.2 });
      tubaNote(ctx, out, m - 12, { start, dur: 0.62, gain: 0.13, pan: 0.1 });
    }
    wahTrombone(ctx, out, 55, { start: 2.04, dur: 1.9, gain: 0.21, slideSemitones: -2.2, wahRate: 3.2 });
    tubaNote(ctx, out, 43, { start: 2.04, dur: 1.6, gain: 0.14, pan: 0.1 });
    bellNote(ctx, out, 50, { start: 3.3, dur: 2.6, gain: 0.08, pan: 0.3 });
    windNoise(ctx, out, { start: 0.8, dur: 4.6, gain: 0.045 });
    crickets(ctx, out, { start: 3.4, dur: 2.2 });
  },
  'win-angel'(ctx) {
    // Approved: heavenly Cmaj9 choir swell, harp glissando, bells,
    // soft sub root, light-arriving cymbals.
    const out = bus(ctx, 0.3);
    for (const m of [60, 64, 67, 71, 74])
      choirNote(ctx, out, m, { start: 0.15, dur: 4.5, gain: 0.09, pan: (m - 67) / 24 });
    subNote(ctx, out, { freq: mf(36), dur: 4.6, gain: 0.29, attack: 0.5 });
    [72, 76, 79, 83, 86, 91, 95].forEach((m, i) =>
      pluck(ctx, out, m, { start: 0.35 + i * 0.17, dur: 1.1, gain: 0.11, pan: -0.4 + 0.13 * i }));
    for (const [m, start] of [[88, 1.7], [91, 2.35], [95, 3.1]])
      bellNote(ctx, out, m, { start, dur: 1.9, gain: 0.08, pan: 0.25 });
    cymbal(ctx, out, { dur: 1.8, gain: 0.04, reverse: true });
    cymbal(ctx, out, { start: 1.65, dur: 2.2, gain: 0.03 });
  },
};

document.addEventListener('pointerdown', () => { if (soundOn()) ensureAudio(); });

// Approximate audible length of each effect (seconds), for sequencing
// SFX against narrator speech so they never overlap.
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
  if (!soundOn() || !SOUNDS[name]) return;
  if (BLOCKING_SFX.has(name)) {
    await waitForSpeech();
    if (!soundOn()) return;
    markSfx(SOUND_DURATIONS[name] || 0);
  }
  const ctx = ensureAudio();
  if (ctx) SOUNDS[name](ctx);
}
