// Kokoro name narrator: on-device neural TTS for dynamic narrator
// sentences (player names), replacing browser dictation for those
// segments (Aman, Dec 13). Fixed lines still play the pre-generated
// Southern/Indian voice clips; only name sentences use Kokoro, in the
// closest matching voice:
//   southern -> am_onyx (measured ~83Hz median f0, matching the
//               Southern narrator's ~85-95Hz; am_fenrir sat at
//               ~165Hz, nearly an octave above the narrator, which
//               sounded terrible when the name landed sentence-final
//               after a narrator fragment — Aman, Dec 13)
//   indian   -> bm_lewis (~107Hz vs the Indian narrator's ~95Hz;
//               bm_george was ~132Hz. Kokoro has no Indian-English
//               voice; British male is the closest register)
// The model (~92MB q8) lazy-loads in a Web Worker only on a device
// with narration on, never blocks game start, and is cached by the
// browser after first download. One name clip per joined player is
// pre-generated uniformly during the lobby so
// generation timing reveals nothing; anything uncovered is generated
// on demand with a capped wait, then device dictation as fallback if
// the model failed or is not ready.

export const KOKORO_VOICES = {
  southern: { voice: 'am_onyx', playbackRate: 1 },
  indian: { voice: 'bm_lewis', playbackRate: 1 },
};

// Name prosody depends on where the name sits in the sentence: a
// citation-form name spliced sentence-finally keeps its rising
// contour and sounds pasted on. Punctuation steers Kokoro's contour
// (plain = sentence-initial subject, comma = medial continuation,
// period = sentence-final fall). One clip per variant per player is
// pre-generated uniformly in the lobby.
export function kokoroNameText(name, position) {
  if (position === 'final') return `${name}.`;
  if (position === 'medial') return `${name},`;
  return name;
}

// How long a spoken segment waits for on-demand generation before
// falling back to dictation. Pre-generated clips play instantly; this
// only bounds uncovered sentences on slow devices.
export const KOKORO_WAIT_MS = 6000;

let worker = null;
let state = 'idle'; // idle | loading | ready | failed
let progress = null; // { loaded, total } during model download
let generated = 0;
let queuedTotal = 0;
const listeners = new Set();
const cache = new Map(); // `${voice}|${text}` -> blob URL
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

function keyFor(text, narratorVoice) {
  return `${KOKORO_VOICES[narratorVoice]?.voice || KOKORO_VOICES.southern.voice}|${text}`;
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
  const sep = key.indexOf('|');
  worker.postMessage({
    type: 'generate', id,
    voice: key.slice(0, sep), text: key.slice(sep + 1),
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
    for (const position of ['initial', 'medial', 'final'])
      enqueue(keyFor(kokoroNameText(name, position), narratorVoice), false);
  notify();
}

// Clip URL for a dynamic sentence, generating on demand (priority)
// when not pre-generated. Resolves null when the model is not ready,
// failed, or generation exceeds the wait cap — caller falls back to
// device dictation. A late generation still lands in the cache.
export async function kokoroClip(text, narratorVoice,
  waitMs = KOKORO_WAIT_MS) {
  const key = keyFor(text, narratorVoice);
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
