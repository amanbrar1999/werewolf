// Sequencing between transition/victory SFX and narrator speech so
// they never overlap (Aman, 2026-12-13), in arrival order: the vote
// announcement finishes, then the nightfall transition plays, then
// "Night falls" is spoken. A plain speech-active boolean could not
// express that order — speech queued after a transition (the "Night
// falls" line) jumped ahead of it, and the transition then landed
// over later dictation. So every speech segment and blocking SFX
// takes a sequence number on arrival: a blocking SFX waits only for
// speech queued before it, and speech waits only for SFX reserved
// before it. Only big SFX participate (see BLOCKING_SFX in
// audio.js); small effects layer freely. Purely client-side playback
// order — server step timing is untouched, and delays depend only on
// public sound durations, so nothing leaks.

let seqCounter = 0;
export function nextAudioSeq() {
  return ++seqCounter;
}

// Speech segments queued or playing, by sequence number.
const pendingSpeech = new Set();
let speechWaiters = []; // { beforeSeq, resolve }

export function noteSpeechQueued(seq) {
  pendingSpeech.add(seq);
}

let idleWaiters = [];

export function noteSpeechDone(seq) {
  if (!pendingSpeech.delete(seq)) return;
  const ready = speechWaiters.filter(w =>
    ![...pendingSpeech].some(s => s < w.beforeSeq));
  speechWaiters = speechWaiters.filter(w => !ready.includes(w));
  ready.forEach(w => w.resolve());
  if (!pendingSpeech.size) {
    const idle = idleWaiters;
    idleWaiters = [];
    idle.forEach(resolve => resolve());
  }
}

// Resolves when no narrator speech is queued or playing. The
// game-over interstitial waits for this so its narrator line, slam,
// and heartbeat start in sync after the final announcement/story
// instead of talking over them.
export function waitForSpeechIdle() {
  return pendingSpeech.size
    ? new Promise(resolve => idleWaiters.push(resolve))
    : Promise.resolve();
}

// Resolves when speech is idle AND stays idle for a settle window.
// The game-over sequence gates on this (Aman, Dec 20): the final
// action's announcement (vote-out, dawn news, daytime kill) must
// finish before the interstitial line/heartbeat starts, and on some
// ending paths that announcement is emitted in the same tick as —
// or just after — the state flip to 'over', so a bare idle check
// can pass before the announcement has even queued. The settle
// window lets a trailing announcement land and then waits it out.
export async function waitForSpeechSettled(settleMs = 300) {
  for (;;) {
    await waitForSpeechIdle();
    await new Promise(resolve => setTimeout(resolve, settleMs));
    if (!pendingSpeech.size) return;
  }
}

// Resolves when every speech segment queued before `seq` has finished.
export function waitForSpeechBefore(seq) {
  return [...pendingSpeech].some(s => s < seq)
    ? new Promise(resolve => speechWaiters.push({ beforeSeq: seq, resolve }))
    : Promise.resolve();
}

// Blocking SFX reservations, in arrival order. A reservation is made
// synchronously when the sound event arrives — before any fetch or
// decode — so speech arriving afterwards knows to wait behind it
// even while the effect itself is still loading.
const sfxGates = []; // { seq, done: Promise, finish() }

export function reserveSfx(seq) {
  let finish;
  const done = new Promise(resolve => { finish = resolve; });
  const gate = { seq, done, finish };
  sfxGates.push(gate);
  return {
    // Call when the effect starts sounding; the gate opens after its
    // audible duration. Call immediately if it will not play at all.
    start(seconds) {
      setTimeout(() => {
        const i = sfxGates.indexOf(gate);
        if (i >= 0) sfxGates.splice(i, 1);
        finish();
      }, Math.max(0, seconds * 1000));
    },
  };
}

// Resolves when every blocking SFX reserved before `seq` has finished.
export async function waitForSfxBefore(seq) {
  const gates = sfxGates.filter(g => g.seq < seq);
  if (gates.length) await Promise.all(gates.map(g => g.done));
}

// Duplicate-trigger guard: the same transition/victory effect must
// not replay back to back (double state diff, double listener, or a
// repeated emit). Returns true once per name per window; the caller
// passes the effect's duration as the window for blocking sounds.
const lastAcceptedAt = new Map();
export function acceptSound(name, windowMs, now = Date.now()) {
  const last = lastAcceptedAt.get(name);
  if (last !== undefined && now - last < windowMs) return false;
  lastAcceptedAt.set(name, now);
  return true;
}

export function resetAudioQueue() {
  pendingSpeech.clear();
  const waiters = speechWaiters;
  speechWaiters = [];
  waiters.forEach(w => w.resolve());
  const idle = idleWaiters;
  idleWaiters = [];
  idle.forEach(resolve => resolve());
  while (sfxGates.length) sfxGates.pop().finish();
}
