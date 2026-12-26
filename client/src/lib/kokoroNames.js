// Kokoro name pronunciation (Aman, Dec 13 playtest: "Vraj" and "Vum"
// came out as completely different words).
//
// Root cause, verified by transcription: Kokoro garbles short /
// out-of-vocabulary names generated bare ("Vum."), the pitch-matched
// am_onyx voice is its worst for intelligibility (Vishvam -> "This
// one" even in a sentence), and the espeak phonemizer mangles Indic
// names (Shyam -> "shy-am", Vraj's vr- cluster dropped -> "Raj").
//
// Fix: never generate a bare name. The name is generated inside a
// carrier sentence ("<name> was voted out.") in bm_lewis — the
// cleanest voice in transcription tests, for every narrator — and
// the name segment is extracted from the carrier audio. Known Indic
// names bypass the phonemizer entirely via direct IPA input
// (generate_from_ids); other names get a conservative respelling.
// One extracted clip per player, reused at every sentence position:
// medial/final carrier extraction proved unreliable in testing, and
// intelligibility beats contour. Aman approved the carrier-IPA
// rendering of Vraj by ear, Dec 13.

// Direct IPA for names the phonemizer mangles. Keys are lowercase.
export const NAME_IPA = {
  // Aman heard the old əmˈɑn as "Aggeh" live (Dec 13); ˈɑmɑn is
  // the variant whose carrier transcribes exactly "Aman".
  aman: 'ˈɑmɑn',
  binil: 'bɪnˈɪl',
  naman: 'nəmˈɑn',
  shyam: 'ʃˈɑm',
  vishvam: 'vɪʃvˈɑm',
  vishwa: 'vɪʃvˈɑ',
  vraj: 'vɹˈɑdʒ',
  vum: 'vˈʌm',
  vyshna: 'vɪʃnˈɑ',
};

// Conservative respelling for names without an IPA entry, applied
// before the phonemizer: a trailing -a is long in Indic names
// (Vishwa -> Vishvaa), and -yam is -yaam (Shyam pattern).
export function respellName(name) {
  let out = String(name).trim();
  out = out.replace(/yam$/i, 'yaam');
  if (/[^aeiou]a$/i.test(out)) out = `${out}a`;
  return out;
}

const IPA_VOWELS = /[aeiouæɑɔəɚɛɜɪʊʌ]/g;

function syllables(text, isIpa) {
  if (isIpa) return Math.max(1, (text.match(IPA_VOWELS) || []).length);
  return Math.max(1, (text.toLowerCase().match(/[aeiouy]+/g) || []).length);
}

// Carrier sentence + extraction weights for a player name. The name
// segment's share of the voiced carrier is estimated from syllable
// counts (name weight vs the carrier tail "was voted out", ~10
// phonemes), then snapped to a nearby energy valley — verified by
// transcription for the friend-group names plus Vum.
export function kokoroCarrier(name) {
  const clean = String(name).trim();
  const ipa = NAME_IPA[clean.toLowerCase()];
  const spoken = ipa || respellName(clean);
  return {
    text: ipa ? `${ipa} wəz vˈoʊtɪd ˈaʊt.` : `${spoken} was voted out.`,
    isIpa: Boolean(ipa),
    nameWeight: 2 * syllables(spoken, Boolean(ipa)) + 1,
    tailWeight: 10,
  };
}

// Extract the name segment (head of the carrier) from mono samples.
// Returns a Float32Array view/copy of just the name.
export function extractNameSegment(samples, sampleRate, nameWeight, tailWeight) {
  const win = Math.max(1, Math.floor(sampleRate / 100)); // 10ms
  const frames = Math.floor(samples.length / win);
  if (frames < 10) return samples;
  const rms = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let j = 0; j < win; j += 4) {
      const v = samples[i * win + j];
      sum += v * v;
    }
    rms[i] = Math.sqrt(sum / (win / 4));
  }
  let start = 0, end = frames - 1;
  while (start < end && rms[start] <= 0.01) start++;
  while (end > start && rms[end] <= 0.01) end--;
  const frac = nameWeight / (nameWeight + tailWeight);
  const est = start + (end - start) * frac;
  const lo = Math.max(start + 3, Math.floor(est - (end - start) * 0.15));
  const hi = Math.min(end - 3, Math.ceil(est + (end - start) * 0.15));
  // Smooth (5-frame) then snap the cut to the quietest frame nearby —
  // the name/tail boundary sits in an energy dip.
  let cut = lo, best = Infinity;
  for (let i = lo; i < hi; i++) {
    let sm = 0;
    for (let k = -2; k <= 2; k++) sm += rms[Math.min(frames - 1, Math.max(0, i + k))];
    if (sm < best) { best = sm; cut = i; }
  }
  return samples.slice(start * win, cut * win);
}

// Minimal PCM16 WAV encoder for the extracted segment (the worker
// slices RawAudio samples itself, so it cannot reuse toBlob()).
export function encodeWavPcm16(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVE'); writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, v * 0x7fff, true);
  }
  return buffer;
}
