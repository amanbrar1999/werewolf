// Narrator playback: pre-generated voice clips for fixed lines, device
// text-to-speech for dynamic sentences (player names). Clips ship as a
// base64 pack (client/public/narrator-clips.json, ~1.4MB) decoded to
// blob URLs on demand. Playback is a client-side queue only — the
// server's randomized step timing governs game advancement, never clip
// length, and the same clip plays whether the called role is alive or
// dead, so timing leaks nothing.
import { NARRATOR_CLIPS } from './narratorClips.js';

export function normalizeLine(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

// Split a spoken announcement into segments: the whole line if it has a
// clip, otherwise sentence by sentence, each with its clip or null
// (null = speak with device TTS).
export function narratorSegments(text) {
  const whole = normalizeLine(text);
  if (NARRATOR_CLIPS[whole]) return [{ text: whole, clip: NARRATOR_CLIPS[whole] }];
  const sentences = whole.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [whole];
  return sentences.map(s => s.trim()).filter(Boolean)
    .map(s => ({ text: s, clip: NARRATOR_CLIPS[s] || NARRATOR_CLIPS[s.replace(/[.!?]+$/, '')] || null }));
}

let packPromise = null;
const blobUrls = new Map();

function loadPack() {
  if (!packPromise) {
    packPromise = fetch('/narrator-clips.json')
      .then(r => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return packPromise;
}

// Warm the pack so night prompts play with no fetch delay. Called when
// narration is on and a game is starting; browser-cached afterwards.
export function preloadNarratorClips() {
  if (typeof fetch !== 'undefined') loadPack();
}

async function clipUrl(file) {
  if (blobUrls.has(file)) return blobUrls.get(file);
  const pack = await Promise.race([
    loadPack(),
    new Promise(r => setTimeout(() => r(null), 1500)),
  ]);
  const b64 = pack?.[file];
  if (!b64) return null;
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  blobUrls.set(file, url);
  return url;
}

let queue = [];
let playing = false;
let currentAudio = null;
let generation = 0;

async function playNext(gen) {
  if (gen !== generation) return;
  const segment = queue.shift();
  if (!segment) { playing = false; currentAudio = null; return; }
  playing = true;
  const url = segment.clip ? await clipUrl(segment.clip) : null;
  if (gen !== generation) return;
  if (!url) { speakTts(segment.text, gen); return; }
  const audio = new Audio(url);
  currentAudio = audio;
  audio.onended = () => playNext(gen);
  audio.onerror = () => speakTts(segment.text, gen);
  audio.play().catch(() => speakTts(segment.text, gen));
}

function speakTts(text, gen) {
  if (!('speechSynthesis' in window)) { playNext(gen); return; }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.9;
  utterance.onend = () => playNext(gen);
  utterance.onerror = () => playNext(gen);
  speechSynthesis.speak(utterance);
}

export function speakNarrator(text) {
  queue.push(...narratorSegments(text));
  if (!playing) { playing = true; playNext(generation); }
}

export function cancelNarrator() {
  generation++;
  queue = [];
  playing = false;
  if (currentAudio) { currentAudio.pause(); currentAudio.onended = null; currentAudio = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
