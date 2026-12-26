// Kokoro name narrator: on-device neural TTS for dynamic narrator
// sentences (player names), replacing browser dictation for those
// segments (Aman, Dec 13). Fixed lines still play the pre-generated
// narrator voice clips; only name sentences use Kokoro, in the
// closest matching voice:
//   all      -> bm_lewis (~107Hz). Chinese narrator measures
//               ~122Hz median F0, Jamaican ~140Hz; lewis plays at
//               1.08 / 1.12 rate toward them (name slightly faster,
//               intelligibility kept). Pitch-matching picked am_onyx
//               (~83Hz) for Southern, but onyx is Kokoro's worst
//               voice for intelligibility — Vishvam came out "This
//               one", Vraj/Vum as different words (Aman, Dec 13).
//               Lewis transcribes clean for every tested name;
//               Southern plays it at 0.94 rate (~100Hz) toward the
//               Southern narrator's ~85-95Hz. Names are generated
//               in a carrier sentence and extracted, never bare
//               (kokoroNames.js).
// The model (~92MB q8) lazy-loads in a Web Worker only on a device
// with narration on, never blocks game start, and is cached by the
// browser after first download. One name clip per joined player is
// pre-generated uniformly during the lobby so
// generation timing reveals nothing; anything uncovered is generated
// on demand with a capped wait, then device dictation as fallback if
// the model failed or is not ready.

export const KOKORO_VOICES = {
  southern: { voice: 'bm_lewis', playbackRate: 0.94 },
  indian: { voice: 'bm_lewis', playbackRate: 1 },
  chinese: { voice: 'bm_lewis', playbackRate: 1.08 },
  jamaican: { voice: 'bm_lewis', playbackRate: 1.12 },
};

// Re-exported for tests/callers that build carrier specs directly.
export { kokoroCarrier, respellName, NAME_IPA } from './kokoroNames.js';
import { kokoroCarrier } from './kokoroNames.js';

// How long a spoken segment waits for on-demand generation before
// falling back to dictation. Pre-generated clips play instantly; this
// only bounds uncovered sentences on slow devices.
export const KOKORO_WAIT_MS = 6000;

// Bump whenever generation changes (voice, IPA map, carrier,
// extraction, device): cached name clips from an older pipeline
// must never be reused. The cache is in-memory only, so this
// guards a long-lived tab that hot-swaps bundles; the stale-tab
// reload check in App.jsx covers tabs that never refresh.
export const KOKORO_CACHE_VERSION = 2;

let worker = null;
let state = 'idle'; // idle | loading | ready | failed
let progress = null; // { loaded, total } during model download
let generated = 0;
let queuedTotal = 0;
const listeners = new Set();
const cache = new Map(); // `${voice}|${name}` -> blob URL
const pending = new Map(); // key -> { promise, resolve }
let queue = []; // keys waiting to generate, priority first
let busy = false;
let nextId = 1;
const inflight = new Map(); // worker message id -> key

export function kokoroStatus() {
  return { state, progress, generated, queuedTotal, cached: cache.size };
}

export function subscribeKokoro(fn) {
  listeners.add(fn);
  fn(kokoroStatus());
  return () => listeners.delete(fn);
}

function notify() {
  const status = kokoroStatus();
  for (const fn of listeners) fn(status);
}

function keyFor(name, narratorVoice) {
  return `v${KOKORO_CACHE_VERSION}|${KOKORO_VOICES[narratorVoice]?.voice || KOKORO_VOICES.southern.voice}|${String(name).trim().toLowerCase()}`;
}

function ensureWorker() {
  if (worker || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./kokoroWorker.js', import.meta.url),
      { type: 'module' });
  } catch {
    state = 'failed'; notify(); return null;
  }
  worker.onmessage = event => {
    const msg = event.data || {};
    if (msg.type === 'progress') {
      progress = { loaded: msg.loaded, total: msg.total };
      notify();
    } else if (msg.type === 'ready') {
      state = 'ready'; progress = null; notify(); pump();
    } else if (msg.type === 'audio') {
      const key = inflight.get(msg.id);
      inflight.delete(msg.id);
      busy = false;
      if (key) {
        const url = URL.createObjectURL(
          new Blob([msg.wav], { type: 'audio/wav' }));
        cache.set(key, url);
        generated++;
        pending.get(key)?.resolve(url);
        pending.delete(key);
      }
      notify(); pump();
    } else if (msg.type === 'error') {
      busy = false;
      if (msg.id && inflight.has(msg.id)) {
        const key = inflight.get(msg.id);
        inflight.delete(msg.id);
        pending.get(key)?.resolve(null);
        pending.delete(key);
      } else if (state !== 'ready') {
        // Model load failed: dictation fallback for this session.
        state = 'failed'; progress = null;
        for (const { resolve } of pending.values()) resolve(null);
        pending.clear(); queue = [];
      }
      notify(); pump();
    }
  };
  worker.onerror = () => {
    if (state !== 'ready') state = 'failed';
    busy = false;
    for (const { resolve } of pending.values()) resolve(null);
    pending.clear(); queue = []; notify();
  };
  return worker;
}

// Start (or retry) the model download. Safe to call repeatedly; only
// narrator devices call this, so phones that never narrate never
// download the model.
export function ensureKokoro() {
  if (state === 'loading' || state === 'ready') return;
  if (!ensureWorker()) return;
  state = 'loading'; notify();
  worker.postMessage({ type: 'load' });
}

function enqueue(key, priority) {
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  if (!pending.has(key)) {
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    pending.set(key, { promise, resolve });
    if (priority) queue.unshift(key); else queue.push(key);
    queuedTotal++;
  } else if (priority) {
    queue = [key, ...queue.filter(k => k !== key)];
  }
  pump();
  return pending.get(key).promise;
}

function pump() {
  if (busy || state !== 'ready' || !worker) return;
  const key = queue.shift();
  if (!key) return;
  if (cache.has(key)) {
    pending.get(key)?.resolve(cache.get(key));
    pending.delete(key);
    pump(); return;
  }
  busy = true;
  const id = nextId++;
  inflight.set(id, key);
  const sep1 = key.indexOf('|'), sep2 = key.indexOf('|', sep1 + 1);
  const voice = key.slice(sep1 + 1, sep2), name = key.slice(sep2 + 1);
  worker.postMessage({
    type: 'generate', id, voice,
    carrier: kokoroCarrier(name),
  });
}

// Pre-generate one name clip per joined player (reused across every
// template splice). Uniform across players; safe to call on every
// roster/voice change — cached or queued names are skipped.
export function pregenKokoro(names, narratorVoice) {
  if (!names?.length) return;
  ensureKokoro();
  if (state === 'failed') return;
  for (const name of new Set(names.map(n => String(n).trim()).filter(Boolean)))
    enqueue(keyFor(name, narratorVoice), false);
  notify();
}

// Clip URL for a player name, generating on demand (priority)
// when not pre-generated. Resolves null when the model is not ready,
// failed, or generation exceeds the wait cap — caller falls back to
// device dictation. A late generation still lands in the cache.
export async function kokoroClip(name, narratorVoice,
  waitMs = KOKORO_WAIT_MS) {
  const key = keyFor(name, narratorVoice);
  if (cache.has(key)) return cache.get(key);
  if (state !== 'ready') return null;
  const generatedPromise = enqueue(key, true);
  return Promise.race([
    generatedPromise,
    new Promise(r => setTimeout(() => r(null), waitMs)),
  ]);
}

export function kokoroPlaybackRate(narratorVoice) {
  return KOKORO_VOICES[narratorVoice]?.playbackRate || 1;
}
