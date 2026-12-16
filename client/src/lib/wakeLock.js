// Screen Wake Lock: keep phones awake while a game is in progress so the
// leader's (narrator's) phone sleeping can't block narration, and no
// player's screen dims mid-night. Held for every player in an active
// game phase — narrator on or off — and released in the lobby, at game
// over, and on unmount. Unsupported browsers (older Safari) and rejected
// requests (hidden tab, low battery, permissions policy) are a silent
// no-op: the game must never break because the screen may sleep.
import { useEffect, useRef, useState } from 'react';

// Phases where the game is live. Lobby / over / no state: let it sleep.
export const WAKE_LOCK_PHASES = ['draft', 'reveal', 'night', 'day', 'vote'];
export function wakeLockWantedForPhase(phase) {
  return WAKE_LOCK_PHASES.includes(phase);
}

// Framework-free controller (unit-testable with fake navigator/document).
// The system auto-releases the lock when the tab hides, so re-acquire on
// visibilitychange -> visible while still wanted.
export function createWakeLockController(env = {}) {
  const nav = env.navigator ?? globalThis.navigator;
  const doc = env.document ?? globalThis.document;
  const onChange = env.onChange || (() => {});
  let wanted = false;
  let sentinel = null;
  let requesting = false;
  let disposed = false;

  async function acquire() {
    if (!wanted || disposed || sentinel || requesting) return;
    if (!nav?.wakeLock?.request) return; // unsupported: no-op
    if (doc?.visibilityState && doc.visibilityState !== 'visible') return;
    requesting = true;
    try {
      const next = await nav.wakeLock.request('screen');
      if (!wanted || disposed) {
        // Phase moved on (or unmounted) while the request was in flight.
        try { await next.release(); } catch { /* already gone */ }
        return;
      }
      sentinel = next;
      next.addEventListener?.('release', () => {
        if (sentinel === next) { sentinel = null; onChange(false); }
      });
      onChange(true);
    } catch {
      // Rejected (hidden, battery saver, policy): stay asleep-able; a
      // later visibilitychange -> visible retries while still wanted.
    } finally {
      requesting = false;
    }
  }

  async function release() {
    const held = sentinel;
    sentinel = null;
    if (!held) return;
    onChange(false);
    try { await held.release(); } catch { /* already released */ }
  }

  const onVisibility = () => {
    if (doc?.visibilityState === 'visible') acquire();
  };
  doc?.addEventListener?.('visibilitychange', onVisibility);

  return {
    setWanted(next) {
      wanted = !!next;
      if (wanted) acquire(); else release();
    },
    dispose() {
      disposed = true;
      wanted = false;
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      release();
    },
    get active() { return !!sentinel; },
    get wanted() { return wanted; },
  };
}

// React hook: hold the lock while `wanted`, release on unmount.
// Returns whether the lock is currently held (for a subtle indicator).
export function useWakeLock(wanted) {
  const [active, setActive] = useState(false);
  const controllerRef = useRef(null);
  useEffect(() => {
    const controller = createWakeLockController({ onChange: setActive });
    controllerRef.current = controller;
    return () => { controller.dispose(); controllerRef.current = null; };
  }, []);
  useEffect(() => {
    controllerRef.current?.setWanted(wanted);
  }, [wanted]);
  return active;
}
