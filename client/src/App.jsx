import { useEffect, useRef, useState } from 'react';
import { socket, act } from './lib/socket.js';
import { roleNameFor, vanillaTextFor, applyVanillaText } from './lib/names.js';
import { soundOn, setSound, playSound, holdWinTheme, releaseWinTheme,
  discardWinTheme, prepareGameOverBed, playGameOverBed,
  stopGameOverBed } from './lib/audio.js';
import { waitForSpeechSettled } from './lib/audioQueue.js';
import { diffToasts } from './lib/toasts.js';
import { applyPhaseTheme, applyWinTheme, winnerFaction } from './lib/theme.js';
import { GAME_OVER_LINE, REVEAL_MS, SHATTER_MS,
  shouldRunInterstitial, prefersReducedMotion,
  stripWinnerSuffix, isStandaloneWinnerLine,
  isEndHoldStage, heldEndState, msUntilSpiel,
  reconnectStage } from './lib/winSequence.js';
import { speakNarrator, cancelNarrator, preloadNarratorClips,
  loadNarratorVoice, storeNarratorVoice,
  setNarratorVoice as setNarratorVoiceLib } from './lib/narrator.js';
import { useWakeLock, wakeLockWantedForPhase } from './lib/wakeLock.js';
import { pregenKokoro } from './lib/kokoroNarrator.js';
import { Home } from './components/Home.jsx';
import { Lobby } from './components/Lobby.jsx';
import { Game } from './components/Game.jsx';
import { EndGame } from './components/EndGame.jsx';
import { Tv } from './components/Tv.jsx';
import { GameOverOverlay } from './components/WinAnimation.jsx';

// Root component: owns socket state, narrator/sound preferences, armed
// two-tap confirms, tabs, and toasts; screens live in components/ and
// receive everything through the `g` context object.
export default function App() {
  const [S, setS] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [firstPick, setFirstPick] = useState(null);
  const [armedNomination, setArmedNomination] = useState(null);
  const [armedCutthroat, setArmedCutthroat] = useState(null);
  const [armedVishvegas, setArmedVishvegas] = useState(false);
  const [armedMasonReport, setArmedMasonReport] = useState(null);
  const [armedDrunkReport, setArmedDrunkReport] = useState(null);
  const [armedLeaderAction, setArmedLeaderAction] = useState(null);
  const [leaderTab, setLeaderTab] = useState('game');
  const [deadTab, setDeadTab] = useState('hand');
  const [sound, setSoundState] = useState(() => soundOn());
  const [narratorPref, setNarratorPref] = useState(() => sessionStorage.getItem('ww_narrator'));
  // TV narrator is its own preference and defaults ON (Aman,
  // 2026-12-13: the TV has the good sound system — it should be the
  // room's narrator). Still toggleable in the Sound tab; an explicit
  // off is remembered for the tab/session.
  const [tvNarratorPref, setTvNarratorPref] = useState(() => sessionStorage.getItem('ww_tv_narrator'));
  // Narrator voice (Southern default / Indian accent) is per-device:
  // localStorage, shared by the player and TV screens on this device.
  const [narratorVoice, setNarratorVoiceState] = useState(() => loadNarratorVoice());
  const [watchError, setWatchError] = useState(null);
  const [removedNotice, setRemovedNotice] = useState(false);
  // Game-over reveal sequence (Aman, Dec 20): neutral interstitial
  // overlay, then winner scene + theme. null when not running;
  // ambientStartedAt marks the reveal for the scene entrance.
  const [winSeq, setWinSeq] = useState(null);
  const winSeqRef = useRef(null);
  const winSeqGen = useRef(0);
  const winSeqTimers = useRef([]);
  const reducedMotion = prefersReducedMotion();
  // ?spectate=CODE opens the public TV view directly (bookmark it on the
  // TV / AirPlay tab). It wins over any saved player session in this tab.
  const [spectateCode] = useState(() =>
    (new URLSearchParams(window.location.search).get('spectate') || '')
      .trim().toUpperCase().slice(0, 4));

  // End hold (Aman, Dec 20 + Dec 25): while the last action is
  // narrated AND while the interstitial plays, render the normal
  // pre-interstitial screen (day / vote-result view, no spoiler)
  // under the overlay — the winner screen mounts only at the
  // reveal, so no frame can flash it under a transparent overlay.
  const endHold = S?.phase === 'over' && isEndHoldStage(winSeq?.stage);
  const displayS = endHold ? heldEndState(S, winSeq.prevPhase) : S;

  // Night darkening: root-level theme follows the phase (night only);
  // every screen — player, spectator, future TV view — inherits it via
  // the CSS variables in styles.css.
  useEffect(() => {
    applyPhaseTheme(displayS?.phase, document.documentElement);
    // TV/spectator view keeps the normal green theme in every phase
    // except night (dark) and game over (win colors) — the bright
    // cream day theme was too bright (Aman, 2026-12-13).
    document.documentElement.classList.toggle('is-tv', !!S?.spectator);
    // Win screen takes the winning faction's card color on every
    // screen (phones + TV); over phase only, cleared on restart.
    // Win colors wait for the spiel too: no faction tint while the
    // last action is being narrated.
    applyWinTheme(endHold ? displayS?.phase : S?.phase, S?.winner,
      document.documentElement);
  }, [S?.phase, S?.spectator, S?.winner, endHold, displayS?.phase]);

  const stateRef = useRef(null);
  // Receipt time of the current endSequence schedule, for clock
  // offset correction (serverNow in the held state goes stale).
  const endSeqReceiptRef = useRef(null);
  const prevRef = useRef(null);
  const toastId = useRef(0);

  // Default: only the party leader narrates. A manual toggle is remembered
  // for this tab/session only — a saved preference from hosting an earlier
  // game (or another tab on the same browser) must not turn narration on
  // for every player.
  const narratorOn = S?.spectator
    ? tvNarratorPref !== '0'
    : narratorPref !== null ? narratorPref === '1' : !!S?.me?.host;
  const narratorRef = useRef(narratorOn);
  narratorRef.current = narratorOn;
  const reducedRef = useRef(reducedMotion);
  reducedRef.current = reducedMotion;

  // --- Game-over reveal sequence -----------------------------------
  // Live transition into 'over' only (reconnecting to a finished
  // game goes straight to the summary). The overlay is
  // faction-neutral until the reveal; the win theme is held in
  // audio.js until then. Prior narrator dictation (final kill
  // announcement, death story) finishes first so the line, slam,
  // and heartbeat start in sync; tap-to-skip jumps to the reveal.
  function setWinSeqBoth(next) {
    winSeqRef.current = next;
    setWinSeq(next);
  }
  function clearWinSeqTimers() {
    winSeqTimers.current.forEach(clearTimeout);
    winSeqTimers.current = [];
  }
  function revealWinSequence(gen) {
    if (gen !== winSeqGen.current || !winSeqRef.current) return;
    clearWinSeqTimers();
    window.scrollTo(0, 0);
    const now = performance.now();
    setWinSeqBoth({
      ...winSeqRef.current, stage: 'revealing',
      startedAt: now - REVEAL_MS, ambientStartedAt: now,
    });
    releaseWinTheme();
    winSeqTimers.current.push(setTimeout(() => {
      if (gen === winSeqGen.current)
        setWinSeqBoth({ ...winSeqRef.current, stage: 'revealed' });
    }, SHATTER_MS + 50));
  }
  function skipWinSequence() {
    const seq = winSeqRef.current;
    if (!seq || seq.stage === 'revealing' || seq.stage === 'revealed'
        || seq.stage === 'pre-reveal')
      return;
    stopGameOverBed();
    cancelNarrator();
    revealWinSequence(winSeqGen.current);
  }
  function cancelWinSequence() {
    winSeqGen.current++;
    clearWinSeqTimers();
    stopGameOverBed();
    discardWinTheme();
    setWinSeqBoth(null);
  }
  // Hold until the server-coordinated spiel moment: the server
  // schedules the ending spiel for when the last action's narration
  // drains, and EVERY screen — narrator on or off — stays on the
  // normal view until then and goes black together (Aman, Dec 20;
  // local queue gating alone let narrator-off phones black out
  // while the leader/TV was still narrating). Polls the latest
  // state so a trailing announcement pushing spielAt later is
  // honored; capped so a stuck schedule never holds the reveal.
  async function waitForSpielMoment(gen) {
    const deadline = Date.now() + 30000;
    for (;;) {
      if (gen !== winSeqGen.current) return;
      const until = msUntilSpiel(stateRef.current?.endSequence,
        Date.now(), endSeqReceiptRef.current?.receivedAt);
      if (until <= 0 || Date.now() >= deadline) return;
      await new Promise(r => setTimeout(r, Math.min(until, 100)));
    }
  }
  async function startWinSequence(faction, prevPhase) {
    const gen = ++winSeqGen.current;
    clearWinSeqTimers();
    setWinSeqBoth({
      faction, prevPhase, stage: 'waiting',
      waitingSince: performance.now(), startedAt: null,
      ambientStartedAt: null,
    });
    // Coordinated spiel moment + local speech settled (narrator
    // devices: slam sync even if the server estimate ran short) +
    // bed decoded, then the timeline starts: narrator + heartbeat
    // together, slam on "the game is over", pause, reveal.
    await Promise.all([
      waitForSpielMoment(gen),
      narratorRef.current
        ? Promise.race([waitForSpeechSettled(),
          new Promise(r => setTimeout(r, 20000))])
        : Promise.resolve(),
      prepareGameOverBed(),
    ]);
    if (gen !== winSeqGen.current
        || winSeqRef.current?.stage !== 'waiting') return;
    const startedAt = performance.now();
    setWinSeqBoth({ ...winSeqRef.current, stage: 'playing', startedAt });
    if (narratorRef.current) speakNarrator(GAME_OVER_LINE);
    playGameOverBed({ duck: narratorRef.current });
    winSeqTimers.current.push(setTimeout(
      () => revealWinSequence(gen), REVEAL_MS));
  }

  // Tanner / reduced-motion / leader-ended: no interstitial, but
  // the last action's narration still finishes before the winner
  // scene entrance + theme (Aman, Dec 20). Ambient entrance is held
  // at frame 0 (stage 'pre-reveal', no overlay) until speech settles.
  async function startDirectReveal(faction, prevPhase) {
    const gen = ++winSeqGen.current;
    clearWinSeqTimers();
    setWinSeqBoth({
      faction, prevPhase, stage: 'pre-reveal',
      waitingSince: performance.now(),
      startedAt: null, ambientStartedAt: null,
    });
    await Promise.all([
      waitForSpielMoment(gen),
      narratorRef.current
        ? Promise.race([waitForSpeechSettled(),
          new Promise(r => setTimeout(r, 20000))])
        : Promise.resolve(),
    ]);
    if (gen !== winSeqGen.current
        || winSeqRef.current?.stage !== 'pre-reveal') return;
    setWinSeqBoth({
      ...winSeqRef.current, stage: 'revealed',
      ambientStartedAt: performance.now(),
    });
    releaseWinTheme();
  }

  // Keep every player's screen awake while the game is live (especially
  // the narrator's — a sleeping leader phone blocks narration); released
  // in the lobby and at game over. Silent no-op where unsupported.
  const wakeLockActive = useWakeLock(wakeLockWantedForPhase(S?.phase));

  // Kokoro name narrator: on narrator devices only, lazy-load the
  // model and pre-generate every player's name sentences in the
  // background (uniformly, from the lobby on) so dynamic announcements
  // never use browser dictation. Never blocks game start; roster,
  // vanilla-names, or voice changes just enqueue what's missing.
  const rosterKey = (S?.players || []).map(p => p.name).join('\n');
  useEffect(() => {
    if (!narratorOn || !rosterKey) return;
    pregenKokoro(rosterKey.split('\n'), narratorVoice);
  }, [narratorOn, rosterKey, narratorVoice]);

  // Stale-tab guard: a TV tab left open across deploys keeps running
  // the old bundle and its in-memory Kokoro name cache (Vraj sounded
  // like the pre-fix pipeline live, Aman Dec 13). Poll the served
  // index for a newer bundle; reload only in lobby/game-over (or on
  // the home screen), never mid-game, at most once per bundle.
  const phaseRef = useRef(null);
  phaseRef.current = S?.phase || null;
  useEffect(() => {
    const current = document.querySelector(
      'script[src*="assets/index-"]')?.getAttribute('src');
    if (!current) return;
    let stopped = false;
    const check = async () => {
      try {
        const html = await (await fetch('/', { cache: 'no-store' })).text();
        const next = html.match(/assets\/index-[^"]+\.js/)?.[0];
        if (stopped || !next || current.includes(next)) return;
        if (![null, 'lobby', 'over'].includes(phaseRef.current)) return;
        if (sessionStorage.getItem('ww_reloaded_for') === next) return;
        sessionStorage.setItem('ww_reloaded_for', next);
        window.location.reload();
      } catch { /* offline/transient: next poll retries */ }
    };
    const timer = setInterval(check, 60000);
    check();
    return () => { stopped = true; clearInterval(timer); };
  }, []);

  const vanilla = !!S?.settings?.vanillaNames;
  const roleName = id => roleNameFor(vanilla, id);
  const vanillaText = text => vanillaTextFor(vanilla, text);
  const vanillaRef = useRef(vanilla);
  vanillaRef.current = vanilla;

  function toast(icon, text) {
    const id = ++toastId.current;
    setToasts(list => [...list, { id, icon, text, show: false }]);
    setTimeout(() => setToasts(list =>
      list.map(t => (t.id === id ? { ...t, show: true } : t))), 20);
    setTimeout(() => {
      setToasts(list => list.map(t => (t.id === id ? { ...t, show: false } : t)));
      setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), 400);
    }, 6000);
  }

  useEffect(() => {
    const onState = state => {
      const prev = prevRef.current;
      // Latest state visible to the win-sequence gate immediately:
      // it polls endSequence.spielAt from stateRef, and a stale
      // pre-over state would read as "spiel due now".
      stateRef.current = state;
      if (state.endSequence?.spielAt
          && endSeqReceiptRef.current?.spielAt !== state.endSequence.spielAt)
        endSeqReceiptRef.current = {
          spielAt: state.endSequence.spielAt, receivedAt: Date.now() };
      if (prev && (prev.step !== state.step || prev.phase !== state.phase ||
          prev.nightNumber !== state.nightNumber))
        setFirstPick(null);
      // New deal or back to the lobby: reset tabs so the leader lands on
      // Game (hand + ready button) and dead players on Your hand.
      if (prev && prev.phase !== state.phase &&
          ['lobby', 'draft', 'reveal'].includes(state.phase)) {
        setLeaderTab('game');
        setDeadTab('hand');
      }
      if (prev && prev.phase !== state.phase) {
        // Two-tap arms never carry across a phase change.
        setArmedNomination(null); setArmedCutthroat(null);
        setArmedVishvegas(false); setArmedMasonReport(null); setArmedDrunkReport(null);
        // Lobby restart silences stale prompts; game over must not, or the
        // final kill / vote announcement queued just before it is cut off.
        if (state.phase === 'lobby') cancelNarrator();
        if (state.phase === 'reveal' && narratorRef.current) preloadNarratorClips();
        // Game-over reveal: interstitial for faction wins except
        // Tanner (straight to the celebration) and reduced motion
        // (static scene, theme now). Leaving 'over' cancels any
        // running sequence and re-arms the win-theme hold.
        if (state.phase === 'over') {
          window.scrollTo(0, 0);
          const faction = winnerFaction(state.winner);
          if (shouldRunInterstitial(faction, reducedRef.current))
            startWinSequence(faction, prev.phase);
          else startDirectReveal(faction, prev.phase);
        } else if (prev.phase === 'over') {
          cancelWinSequence();
          holdWinTheme();
        }
      } else if (!prev && state.phase === 'over') {
        // Reconnecting to a finished game lands at the room's
        // current stage (Aman, Dec 20): before the coordinated
        // spiel it joins the waiting hold; mid-interstitial it
        // joins playing at the elapsed offset (bed offset, no late
        // narrator line — the room already heard it start); after
        // the reveal, straight to the summary.
        const faction = winnerFaction(state.winner);
        const interstitial =
          shouldRunInterstitial(faction, reducedRef.current);
        const { stage, elapsedMs } =
          reconnectStage(state.endSequence, interstitial);
        if (stage === 'waiting') startWinSequence(faction, 'day');
        else if (stage === 'pre-reveal') startDirectReveal(faction, 'day');
        else if (stage === 'playing') {
          const gen = ++winSeqGen.current;
          clearWinSeqTimers();
          setWinSeqBoth({
            faction, prevPhase: 'day', stage: 'playing',
            waitingSince: performance.now(),
            startedAt: performance.now() - elapsedMs,
            ambientStartedAt: null,
          });
          playGameOverBed({ duck: narratorRef.current,
            offsetSec: elapsedMs / 1000 });
          winSeqTimers.current.push(setTimeout(
            () => revealWinSequence(gen), REVEAL_MS - elapsedMs));
        } else {
          // Long finished: a stale held theme must not fire into
          // the summary.
          discardWinTheme();
          releaseWinTheme();
        }
      }
      // Toasts are private-information pop-ups for seated players; the
      // public TV view never gets them (its state has no `me`).
      if (state.me && prev?.me)
        diffToasts(prev, state, (icon, text) => toast(icon, vanillaTextFor(state.settings?.vanillaNames, text)));
      prevRef.current = state;
      stateRef.current = state;
      setS(state);
    };
    const onSound = name => playSound(name);
    const onSay = rawText => {
      let text = vanillaRef.current ? applyVanillaText(rawText) : rawText;
      if (!narratorRef.current) return;
      // The server's winner announcement must not spoil the
      // interstitial reveal (Aman, Dec 20): the game-over line +
      // theme + headline announce it instead. Tanner (no
      // interstitial) and reduced motion keep the spoken winner.
      // Compound final-action lines (dawn news ending in the winner)
      // still speak — minus the trailing winner sentence — and the
      // interstitial gate waits for them to finish.
      const faction = winnerFaction(text);
      if (faction && faction !== 'tanner' && !reducedRef.current) {
        if (isStandaloneWinnerLine(text)) return;
        text = stripWinnerSuffix(text);
      }
      // Fixed lines play pre-generated voice clips; dynamic sentences
      // (player names) fall back to device text-to-speech.
      speakNarrator(text);
    };
    const onConnect = () => {
      if (spectateCode) {
        socket.emit('spectate', { code: spectateCode }, response => {
          if (response.error) { setWatchError(response.error); setS(null); }
          else setWatchError(null);
        });
        return;
      }
      const saved = JSON.parse(sessionStorage.getItem('ww') || 'null');
      if (saved) socket.emit('join', saved, response => {
        if (response.error) { sessionStorage.removeItem('ww'); setS(null); }
      });
      else setS(null);
    };
    // Removed by the leader during setup: back to the home screen with
    // a notice; the saved session is cleared but the name is retained
    // (ww_name) so rejoining is one tap.
    const onRemoved = () => {
      sessionStorage.removeItem('ww');
      prevRef.current = null; stateRef.current = null;
      setRemovedNotice(true);
      setS(null);
    };
    socket.on('removed', onRemoved);
    socket.on('state', onState);
    socket.on('sound', onSound);
    socket.on('say', onSay);
    socket.on('connect', onConnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off('removed', onRemoved);
      socket.off('state', onState);
      socket.off('sound', onSound);
      socket.off('say', onSay);
      socket.off('connect', onConnect);
    };
  }, [spectateCode]);

  const g = {
    S: displayS, endHold, roleName, vanillaText, watchError,
    spectateCode, removedNotice,
    narratorOn, narratorVoice, soundOn: sound, wakeLockActive,
    winSeq, skipWinSequence, reducedMotion,
    firstPick, setFirstPick,
    armedNomination, armedCutthroat, armedVishvegas, armedMasonReport, armedDrunkReport, armedLeaderAction,
    leaderTab, setLeaderTab, deadTab, setDeadTab,
    goHome: () => setS(null),
    leaveLobby() {
      socket.emit('act', { type: 'leave' }, response => {
        if (response?.error) { alert(response.error); return; }
        sessionStorage.removeItem('ww');
        prevRef.current = null; stateRef.current = null;
        setS(null);
      });
    },
    toggleNarrator() {
      const next = !narratorOn;
      if (S?.spectator) {
        sessionStorage.setItem('ww_tv_narrator', next ? '1' : '0');
        setTvNarratorPref(next ? '1' : '0');
      } else {
        sessionStorage.setItem('ww_narrator', next ? '1' : '0');
        setNarratorPref(next ? '1' : '0');
      }
      cancelNarrator();
      if (next) { preloadNarratorClips(); speakNarrator('Narrator on.'); }
    },
    setNarratorVoice(voice) {
      const next = storeNarratorVoice(voice);
      setNarratorVoiceLib(next);
      setNarratorVoiceState(next);
      // Switching voices stops any queued speech in the old voice and
      // warms only the newly selected pack; preview it when narration
      // is on so the choice is audible immediately.
      cancelNarrator();
      if (narratorOn) { preloadNarratorClips(next); speakNarrator('Narrator on.'); }
    },
    toggleSound() {
      const next = !sound;
      setSound(next);
      setSoundState(next);
    },
    // Two taps to nominate, so a fat finger can't accuse someone by accident.
    nominateTap(id) {
      if (armedNomination === id) { setArmedNomination(null); act('nominate', { target: id }); }
      else setArmedNomination(id);
    },
    cutthroatTap(id) {
      if (armedCutthroat === id) { setArmedCutthroat(null); act('cutthroat', { target: id }); }
      else setArmedCutthroat(id);
    },
    binibroTap() {
      if (armedVishvegas) { setArmedVishvegas(false); act('binibro'); }
      else setArmedVishvegas(true);
    },
    masonReportTap(id) {
      if (armedMasonReport === id) { setArmedMasonReport(null); act('saidMason', { target: id }); }
      else setArmedMasonReport(id);
    },
    drunkReportTap(id) {
      if (armedDrunkReport === id) { setArmedDrunkReport(null); act('drunkTalked', { target: id }); }
      else setArmedDrunkReport(id);
    },
    leaderTap(action) {
      if (armedLeaderAction === action) {
        setArmedLeaderAction(null);
        act(action);
      } else {
        setArmedLeaderAction(action);
        setTimeout(() => setArmedLeaderAction(current =>
          current === action ? null : current), 4000);
      }
    },
  };

  return (
    <>
      {!displayS ? <Home g={g} />
        : displayS.spectator ? <Tv g={g} />
        : displayS.phase === 'lobby' ? <Lobby g={g} />
        : displayS.phase === 'over' ? <EndGame g={g} />
        : <Game g={g} />}
      {winSeq && ['playing', 'revealing'].includes(winSeq.stage) ? (
        <GameOverOverlay tv={!!S?.spectator} stage={winSeq.stage}
          startedAt={winSeq.startedAt}
          onSkip={skipWinSequence} />
      ) : null}
      {winSeq?.stage === 'waiting' ? (
        <button className="end-hold-skip" onClick={skipWinSequence}>
          Tap to skip</button>
      ) : null}
      <div id="toasts">
        {toasts.map(t => (
          <div key={t.id} className={`toast${t.show ? ' show' : ''}`}
            onClick={() => setToasts(list => list.filter(x => x.id !== t.id))}>
            <span className="toast-icon">{t.icon}</span><span>{t.text}</span>
          </div>
        ))}
      </div>
    </>
  );
}
