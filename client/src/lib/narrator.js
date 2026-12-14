// Narrator playback: pre-generated voice clips for fixed lines, device
// text-to-speech for dynamic sentences (player names). Two voices ship
// as separate base64 packs with identical clip keys — Southern (the
// default, client/public/narrator-clips.json) and Indian-accent
// (client/public/narrator-clips-indian.json) — decoded to blob URLs on
// demand. Only the selected voice's pack is ever fetched. The choice is
// per-device (localStorage), unlike the narrator on/off toggle, which
// is per-tab. Playback is a client-side queue only — the server's
// randomized step timing governs game advancement, never clip length,
// and the same clip plays whether the called role is alive or dead, so
// timing leaks nothing.
import { NARRATOR_CLIPS } from './narratorClips.js';
import {
  nextAudioSeq, noteSpeechQueued, noteSpeechDone, waitForSfxBefore,
  resetAudioQueue,
} from './audioQueue.js';

export const NARRATOR_VOICE_KEY = 'ww_narrator_voice';
export const DEFAULT_NARRATOR_VOICE = 'southern';
export const NARRATOR_VOICES = [
  { id: 'southern', label: 'Southern', pack: '/narrator-clips.json', lang: 'en-US' },
  { id: 'indian', label: 'Indian', pack: '/narrator-clips-indian.json', lang: 'en-IN' },
];

export function normalizeNarratorVoice(voice) {
  return NARRATOR_VOICES.some(v => v.id === voice) ? voice : DEFAULT_NARRATOR_VOICE;
}

function defaultStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; }
  catch { return null; }
}

// Stored voice for this device; Southern when unset or unrecognized.
export function loadNarratorVoice(storage = defaultStorage()) {
  try { return normalizeNarratorVoice(storage?.getItem(NARRATOR_VOICE_KEY)); }
  catch { return DEFAULT_NARRATOR_VOICE; }
}

export function storeNarratorVoice(voice, storage = defaultStorage()) {
  const normalized = normalizeNarratorVoice(voice);
  try { storage?.setItem(NARRATOR_VOICE_KEY, normalized); } catch { /* private mode */ }
  return normalized;
}

let currentVoice = loadNarratorVoice();

export function narratorVoice() { return currentVoice; }

export function setNarratorVoice(voice) {
  currentVoice = normalizeNarratorVoice(voice);
  return currentVoice;
}

export function normalizeLine(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

// Split a spoken announcement into segments: the whole line if it has a
// clip, otherwise sentence by sentence, each with its clip or null
// (null = speak with device TTS). Clip filenames are shared by both
// voice packs, so segments resolve the same way for either voice.
export function narratorSegments(text) {
  const whole = normalizeLine(text);
  if (NARRATOR_CLIPS[whole]) return [{ text: whole, clip: NARRATOR_CLIPS[whole] }];
  const sentences = whole.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [whole];
  return sentences.map(s => s.trim()).filter(Boolean)
    .map(s => ({ text: s, clip: NARRATOR_CLIPS[s] || NARRATOR_CLIPS[s.replace(/[.!?]+$/, '')] || null }));
}

// One in-flight/resolved fetch per voice, created only when that voice
// is selected (preload or first clip) — the other pack is never loaded.
const packPromises = new Map();
const blobUrls = new Map();

function loadPack(voice) {
  if (!packPromises.has(voice)) {
    const { pack } = NARRATOR_VOICES.find(v => v.id === voice);
    packPromises.set(voice, fetch(pack)
      .then(r => (r.ok ? r.json() : {}))
      .catch(() => ({})));
  }
  return packPromises.get(voice);
}

// Warm the selected voice's pack so night prompts play with no fetch
// delay. Called when narration is on and a game is starting;
// browser-cached afterwards.
export function preloadNarratorClips(voice = currentVoice) {
  if (typeof fetch !== 'undefined') loadPack(normalizeNarratorVoice(voice));
}

async function clipUrl(file, voice) {
  const key = `${voice}:${file}`;
  if (blobUrls.has(key)) return blobUrls.get(key);
  const pack = await Promise.race([
    loadPack(voice),
    new Promise(r => setTimeout(() => r(null), 1500)),
  ]);
  const b64 = pack?.[file];
  if (!b64) return null;
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
  blobUrls.set(key, url);
  return url;
}

let queue = [];
let playing = false;
let currentAudio = null;
let generation = 0;

async function playNext(gen) {
  if (gen !== generation) return;
  const segment = queue.shift();
  if (!segment) {
    playing = false; currentAudio = null; return;
  }
  playing = true;
  // Never talk over a transition/victory effect reserved before this
  // segment was queued (audioQueue.js arrival order).
  await waitForSfxBefore(segment.seq);
  if (gen !== generation) return;
  const url = segment.clip ? await clipUrl(segment.clip, segment.voice) : null;
  if (gen !== generation) return;
  if (!url) { speakTts(segment, gen); return; }
  const audio = new Audio(url);
  currentAudio = audio;
  audio.onended = () => { noteSpeechDone(segment.seq); playNext(gen); };
  audio.onerror = () => speakTts(segment, gen);
  audio.play().catch(() => speakTts(segment, gen));
}

// Dynamic lines (player names, death stories) use device TTS, steered
// toward the selected accent when the device offers a matching voice
// (e.g. an en-IN voice for the Indian narrator); otherwise the device
// default speaks, exactly as before.
function speakTts(segment, gen) {
  if (!('speechSynthesis' in window)) {
    noteSpeechDone(segment.seq); playNext(gen); return;
  }
  const utterance = new SpeechSynthesisUtterance(segment.text);
  utterance.rate = 0.9;
  const { lang } = NARRATOR_VOICES.find(v => v.id === segment.voice);
  utterance.lang = lang;
  const match = speechSynthesis.getVoices?.()
    .find(v => v.lang?.toLowerCase().startsWith(lang.toLowerCase()));
  if (match) utterance.voice = match;
  utterance.onend = () => { noteSpeechDone(segment.seq); playNext(gen); };
  utterance.onerror = () => { noteSpeechDone(segment.seq); playNext(gen); };
  speechSynthesis.speak(utterance);
}

export function speakNarrator(text) {
  // Capture the voice at queue time so a mid-queue switch (which also
  // cancels) can never mix voices within one announcement.
  queue.push(...narratorSegments(text).map(s => {
    const seq = nextAudioSeq();
    noteSpeechQueued(seq);
    return { ...s, voice: currentVoice, seq };
  }));
  if (!playing) { playing = true; playNext(generation); }
}

export function cancelNarrator() {
  generation++;
  resetAudioQueue();
  queue = [];
  playing = false;
  if (currentAudio) { currentAudio.pause(); currentAudio.onended = null; currentAudio = null; }
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
