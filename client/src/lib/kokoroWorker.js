// Kokoro-82M text-to-speech worker: synthesizes dynamic narrator
// sentences (player names) on the narrator device so they don't fall
// back to browser dictation. Runs in a Web Worker so model download
// (~92MB q8, cached by transformers.js after first load) and inference
// never block the game UI or game start. The manager
// (kokoroNarrator.js) owns the queue/cache; this worker only loads the
// model once and generates one sentence at a time.
//
// Messages in:  { type: 'load' }
//               { type: 'generate', id, carrier, voice }
//                 carrier: { text, isIpa, nameWeight, tailWeight }
//                 (kokoroNames.js — the name is generated inside a
//                 carrier sentence and extracted; bare names garble)
// Messages out: { type: 'progress', loaded, total }
//               { type: 'ready', device }
//               { type: 'audio', id, wav: ArrayBuffer }
//               { type: 'error', id?, message }

import { extractNameSegment, encodeWavPcm16 } from './kokoroNames.js';

let ttsPromise = null;

async function load() {
  if (!ttsPromise) {
    ttsPromise = (async () => {
      // Pinned CDN build: bundling kokoro-js would commit a 2.2MB
      // worker chunk + 21MB ONNX WASM into public/. The model itself
      // already downloads from Hugging Face; if the CDN is unreachable
      // the manager falls back to device dictation.
      const { KokoroTTS } = await import(/* @vite-ignore */
        'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js');
      const model = 'onnx-community/Kokoro-82M-v1.0-ONNX';
      const progress_callback = p => {
        if (p?.status === 'progress' && p.total)
          postMessage({ type: 'progress', loaded: p.loaded || 0, total: p.total });
      };
      // WebGPU is ~2x faster where available (TV Chrome); WASM q8 is
      // the universal fallback. fp32/WebGPU would be a 326MB download,
      // so q8 either way.
      const device = typeof navigator !== 'undefined' && navigator.gpu
        ? 'webgpu' : 'wasm';
      try {
        const tts = await KokoroTTS.from_pretrained(model,
          { dtype: 'q8', device, progress_callback });
        postMessage({ type: 'ready', device });
        return tts;
      } catch (err) {
        if (device === 'wasm') throw err;
        const tts = await KokoroTTS.from_pretrained(model,
          { dtype: 'q8', device: 'wasm', progress_callback });
        postMessage({ type: 'ready', device: 'wasm' });
        return tts;
      }
    })();
    // A failed load must not poison retries (e.g. transient network).
    ttsPromise.catch(() => { ttsPromise = null; });
  }
  return ttsPromise;
}

self.onmessage = async event => {
  const msg = event.data || {};
  try {
    if (msg.type === 'load') {
      await load();
    } else if (msg.type === 'generate') {
      const tts = await load();
      const { carrier } = msg;
      const audio = carrier.isIpa
        ? await tts.generate_from_ids(
            tts.tokenizer(carrier.text, { truncation: true }).input_ids,
            { voice: msg.voice })
        : await tts.generate(carrier.text, { voice: msg.voice });
      const segment = extractNameSegment(
        audio.audio, audio.sampling_rate,
        carrier.nameWeight, carrier.tailWeight);
      const wav = encodeWavPcm16(segment, audio.sampling_rate);
      postMessage({ type: 'audio', id: msg.id, wav }, [wav]);
    }
  } catch (err) {
    postMessage({
      type: 'error', id: msg.id,
      message: String(err?.message || err),
    });
  }
};
