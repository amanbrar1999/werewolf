import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  designSpace, drawInterstitial, drawShatter, drawWinScene,
  sceneTransform,
} from '../lib/winScenes.js';
import { REVEAL_MS, SHATTER_MS } from '../lib/winSequence.js';

// Canvas layers for the game-over reveal (Aman, Dec 20 2026). The
// ambient winner scene is fixed behind the end-screen content
// (pointer-events none, entrance then subtle loop); the interstitial
// overlay sits above everything, faction-neutral, tap-to-skip.
// Drawing is in the prototype design space, uniformly scaled with
// capped zoom (sceneTransform — cover scaling ballooned the scene
// at compressed widths), DPR capped at 2, rAF paused when hidden.
function useCanvas(tv, draw) {
  const ref = useRef(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let raf = 0;
    let stopped = false;
    const frame = () => {
      if (stopped) return;
      raf = requestAnimationFrame(frame);
      if (document.hidden) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth, h = window.innerHeight;
      if (canvas.width !== Math.round(w * dpr)
          || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const t = sceneTransform(tv, w, h);
      const scale = t.scale * dpr;
      ctx.setTransform(scale, 0, 0, scale,
        t.offsetX * dpr, t.offsetY * dpr);
      drawRef.current(ctx);
    };
    raf = requestAnimationFrame(frame);
    return () => { stopped = true; cancelAnimationFrame(raf); };
  }, [tv]);
  return ref;
}

// Ambient winner scene behind the headline + summary. startedAt is
// the reveal moment (entrance plays from there); reduced motion
// draws one settled frame and stops.
export function WinAmbient({ faction, tv, startedAt, reducedMotion }) {
  const ref = useCanvas(tv, ctx => {
    if (!faction) return;
    // startedAt null = entrance held (last-action narration still
    // playing before a Tanner/reduced-motion reveal): draw frame 0.
    const u = reducedMotion ? 8
      : startedAt == null ? 0
      : Math.max(0, (performance.now() - startedAt) / 1000);
    drawWinScene(ctx, tv, faction, u);
  });
  if (!faction) return null;
  return <canvas ref={ref} className="win-ambient" aria-hidden="true" />;
}

// Full-screen neutral interstitial. stage 'waiting' (prior narrator
// dictation finishing) holds the vignette before the slam; 'playing'
// runs the timeline from startedAt; 'revealing' shatters/fades out
// over the winner scene. Any tap skips straight to the reveal.
export function GameOverOverlay({ tv, stage, startedAt, waitingSince, onSkip }) {
  const ref = useCanvas(tv, ctx => {
    const now = performance.now();
    if (stage === 'waiting') {
      drawInterstitial(ctx, tv,
        Math.min(2.2, (now - waitingSince) / 1000));
    } else if (stage === 'playing') {
      drawInterstitial(ctx, tv, (now - startedAt) / 1000);
    } else { // revealing: interstitial scales/fades, shards fly
      const k = Math.min(1, (now - startedAt - REVEAL_MS) / SHATTER_MS);
      const { H, FULL } = designSpace(tv);
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.translate(FULL / 2, H / 2);
      const s = 1 + k * .22;
      ctx.scale(s, s);
      ctx.translate(-FULL / 2, -H / 2);
      drawInterstitial(ctx, tv, REVEAL_MS / 1000);
      ctx.restore();
      drawShatter(ctx, tv, k);
    }
  });
  // Portal to body: inside the shell's stacking context the toast
  // layer would paint over the interstitial.
  return createPortal(
    <div className="gameover-overlay" role="button" tabIndex={0}
      data-stage={stage}
      aria-label="The game is over. Tap to skip to the winner."
      onClick={onSkip}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onSkip(); }}>
      <canvas ref={ref} aria-hidden="true" />
      {stage === 'waiting'
        ? <p className="gameover-waiting">and the winner is…</p> : null}
      <p className="gameover-skip">Tap to skip</p>
    </div>,
    document.body);
}
