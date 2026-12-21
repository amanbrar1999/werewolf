// Win-screen scenes (Aman, Dec 20 2026): canvas port of the
// auditioned prototype (rounds 1-6). Deterministic draw(t) per
// faction in a design space the caller cover-scales to the viewport:
// phone 430x932, TV 1280x720 with the scene hero in the left 880px
// (summary panel sits right in the prototype framing). The winner
// headline/summary are DOM above this layer; the canvas is ambient
// only (pointer-events none in WinAnimation.jsx) — entrance, then a
// subtle loop that never blocks reading or tapping.
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => 1 - Math.pow(1 - clamp(t), 3);
function rng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
const R = rng(12345);
const P = Array.from({ length: 220 },
  () => ({ x: R(), y: R(), s: .4 + R(), p: R() * 6.28, v: .5 + R() }));

export function designSpace(tv) {
  return tv ? { W: 880, H: 720, FULL: 1280 } : { W: 430, H: 932, FULL: 430 };
}

// Uniform scene transform for a viewport (Aman, Dec 20: compressed
// web view ballooned the werewolves moon into a giant pale ellipse
// washing out the text). Pure cover scaling (max of width/height
// ratios) zooms the whole composition up on any viewport wider than
// the design aspect — a 600px-wide window scaled the 430-wide phone
// scene 1.4x. Cap the zoom at 1.25x the height fit instead: wider
// viewports get side margins (the background gradient extends to
// fill them, see bg below) and the composition keeps its approved
// prototype proportions at phone widths and compressed desktop.
export function sceneTransform(tv, w, h) {
  const { H, FULL } = designSpace(tv);
  const scale = Math.min(w / FULL, (h / H) * 1.25);
  const scaledW = FULL * scale, scaledH = H * scale;
  return {
    scale,
    // Center horizontally; vertically crop more from the bottom
    // (scene hero sits in the top ~60%) or sit slightly high when
    // the viewport is taller than the scaled scene.
    offsetX: (w - scaledW) / 2,
    offsetY: scaledH > h ? -(scaledH - h) * .35 : (h - scaledH) * .25,
  };
}

// Drawing context bundle so the scene code below reads like the
// prototype (W/H/FULL + helpers closing over ctx).
function makeKit(ctx, tv) {
  const { W, H, FULL } = designSpace(tv);
  const bg = stops => {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    stops.forEach(([o, c]) => g.addColorStop(o, c));
    ctx.fillStyle = g; ctx.fillRect(-FULL, -H, FULL * 3, H * 3);
  };
  const glow = (x, y, r, color, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = a; ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1;
  };
  const heart = (x, y, s, color, a = 1) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.globalAlpha = a; ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.bezierCurveTo(-26, -6, -14, -30, 0, -16);
    ctx.bezierCurveTo(14, -30, 26, -6, 0, 14);
    ctx.fill(); ctx.restore();
  };
  const pine = (x, y, s, color) => {
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x, y - 90 * s); ctx.lineTo(x - 26 * s, y);
    ctx.lineTo(x + 26 * s, y); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, y - 120 * s);
    ctx.lineTo(x - 19 * s, y - 45 * s); ctx.lineTo(x + 19 * s, y - 45 * s);
    ctx.closePath(); ctx.fill(); ctx.fillRect(x - 3 * s, y, 6 * s, 16 * s);
  };
  const bird = (x, y, s, flap, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 14 * s, y + Math.sin(flap) * 6 * s);
    ctx.quadraticCurveTo(x - 5 * s, y - 6 * s, x, y);
    ctx.quadraticCurveTo(x + 5 * s, y - 6 * s, x + 14 * s, y + Math.sin(flap) * 6 * s);
    ctx.stroke();
  };
  return { ctx, tv, W, H, FULL, bg, glow, heart, pine, bird };
}

// Standing howling wolf silhouette (approved "good enough", Dec 20):
// deep torso, thick neck + ruff, blunt tapered muzzle thrown back,
// pointed ears, four defined legs, bushy tail along the hind leg.
function wolf(k, x, y, s) {
  const { ctx } = k;
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  ctx.fillStyle = '#3d372c';
  ctx.beginPath(); // far front leg
  ctx.moveTo(18, -68); ctx.lineTo(34, -68);
  ctx.bezierCurveTo(35, -42, 36, -20, 37, 0);
  ctx.lineTo(58, 0); ctx.bezierCurveTo(51, -23, 47, -46, 46, -68);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); // far hind leg
  ctx.moveTo(-66, -74); ctx.bezierCurveTo(-56, -50, -52, -27, -54, -10);
  ctx.lineTo(-56, 0); ctx.lineTo(-33, 0);
  ctx.bezierCurveTo(-37, -25, -39, -50, -40, -74);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#211d16';
  ctx.beginPath();
  ctx.moveTo(117, -187);                                   // nose tip, raised
  ctx.bezierCurveTo(97, -181, 82, -174, 72, -166);         // muzzle bridge
  ctx.lineTo(65, -200); ctx.lineTo(53, -168);              // front ear
  ctx.lineTo(40, -194); ctx.lineTo(34, -164);              // rear ear
  ctx.bezierCurveTo(26, -154, 20, -146, 15, -138);         // back of head
  ctx.lineTo(2, -131); ctx.lineTo(10, -121);
  ctx.lineTo(-3, -113); ctx.lineTo(6, -104);               // neck ruff
  ctx.bezierCurveTo(-16, -107, -38, -110, -60, -110);      // withers, level back
  ctx.bezierCurveTo(-78, -110, -91, -106, -100, -100);     // back to hips
  ctx.bezierCurveTo(-120, -98, -133, -80, -131, -52);      // bushy tail outer
  ctx.lineTo(-120, -47); ctx.lineTo(-130, -29); ctx.lineTo(-118, -23);
  ctx.bezierCurveTo(-118, -11, -109, -4, -100, -8);        // tail tip
  ctx.bezierCurveTo(-97, -28, -94, -47, -92, -62);         // tail inner edge
  ctx.bezierCurveTo(-90, -41, -88, -19, -88, -6);          // hindquarter
  ctx.lineTo(-90, 0); ctx.lineTo(-57, 0);                  // hind paw
  ctx.bezierCurveTo(-62, -13, -59, -25, -52, -35);         // hock + gaskin
  ctx.bezierCurveTo(-42, -53, -31, -64, -16, -68);         // thigh, tucked belly
  ctx.bezierCurveTo(7, -72, 27, -71, 40, -67);             // belly to chest
  ctx.lineTo(43, -33); ctx.bezierCurveTo(44, -19, 45, -9, 46, 0);
  ctx.lineTo(73, 0);                                       // near front paw
  ctx.bezierCurveTo(67, -23, 64, -46, 64, -68);
  ctx.lineTo(80, -80); ctx.lineTo(67, -90);
  ctx.lineTo(82, -102); ctx.lineTo(69, -111);              // chest fluff
  ctx.bezierCurveTo(73, -124, 79, -136, 85, -144);         // throat to jaw
  ctx.lineTo(100, -147);                                   // lower jaw tip
  ctx.lineTo(91, -157);                                    // mouth notch
  ctx.bezierCurveTo(103, -160, 113, -164, 118, -169);      // muzzle underside
  ctx.bezierCurveTo(121, -174, 121, -182, 117, -187);      // blunt nose
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(239,234,221,.26)';
  ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(51, -76);
  ctx.bezierCurveTo(44, -54, 42, -33, 45, -14); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-79, -83);
  ctx.bezierCurveTo(-67, -61, -61, -41, -62, -23); ctx.stroke();
  ctx.fillStyle = 'rgba(253,250,240,.95)';
  ctx.beginPath(); ctx.ellipse(63, -161, 3.2, 2, -.5, 0, 7); ctx.fill();
  ctx.restore();
}

// Neutral interstitial: no faction leak until the reveal. Slam at
// t=2.28 (narrator: "the game is over"), suspense pause with
// heartbeat rings, shatter handled by the caller fading this layer.
export function drawInterstitial(ctx, tv, t) {
  const k = makeKit(ctx, tv);
  const { W, H, FULL, bg, glow } = k;
  const cx = FULL / 2, cy = H * (tv ? .44 : .42);
  bg([[0, '#0a0a12'], [.6, '#050508'], [1, '#000']]);
  const v = ease(t / 2.25);
  const breathe = t > 3.38
    ? Math.sin((t - 3.38) * 2.4) * (tv ? 34 : 22) * clamp((t - 3.38) / .6) : 0;
  const g = ctx.createRadialGradient(cx, cy, tv ? 80 : 60, cx, cy,
    lerp(tv ? 900 : 620, tv ? 430 : 300, v) + breathe);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.92)');
  ctx.fillStyle = g; ctx.fillRect(-FULL, -H, FULL * 3, H * 3);
  ctx.fillStyle = 'rgba(230,220,190,.5)';
  for (let i = 0; i < 60; i++) {
    const p = P[i];
    const y = ((p.y - t * .02 * p.v) % 1 + 1) % 1 * H;
    ctx.globalAlpha = .12 + .25 * Math.abs(Math.sin(t + p.p));
    ctx.beginPath(); ctx.arc(p.x * FULL, y, (tv ? 1.8 : 1.4) * p.s, 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const slam = ease((t - 2.28) / .32);
  const shake = t > 2.28 && t < 2.58 ? (1 - (t - 2.28) / .3) * 5 : 0;
  const dx = Math.sin(t * 90) * shake, dy = Math.cos(t * 110) * shake;
  const ring = (start, dur, alpha) => {
    if (t <= start) return;
    const rt = (t - start) / dur;
    if (rt >= 1) return;
    ctx.strokeStyle = `rgba(232,201,122,${alpha * (1 - rt)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 40 + rt * (tv ? 560 : 330),
      (40 + rt * (tv ? 560 : 330)) * (tv ? .55 : .62), 0, 0, 7);
    ctx.stroke();
  };
  ring(2.28, 1.1, .55); ring(3.05, .55, .4);
  ring(3.85, .8, .32); ring(4.6, .8, .32); // pause heartbeat rings
  if (t > 2.28 && t < 2.68) { // lightning crack accent at the slam
    ctx.strokeStyle = `rgba(255,244,200,${.9 - (t - 2.28) * 2})`;
    ctx.lineWidth = 2; ctx.beginPath();
    let x = FULL * .78, y = 0; ctx.moveTo(x, y);
    const rr = rng(7);
    while (y < H * .34) { x += (rr() - .6) * 36; y += 34; ctx.lineTo(x, y); }
    ctx.stroke();
    glow(FULL * .72, 120, tv ? 300 : 220, 'rgba(255,240,190,.8)',
      .35 * (1 - (t - 2.28) / .4));
  }
  ctx.save();
  ctx.translate(cx + dx, cy + dy);
  ctx.scale(lerp(2.6, 1, slam), lerp(2.6, 1, slam));
  ctx.globalAlpha = clamp((t - 2.23) / .12);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8c97a';
  ctx.font = `600 ${tv ? 22 : 15}px Georgia,serif`;
  ctx.fillText('T H E   C A R D S   A R E   R E V E A L E D', 0, tv ? -104 : -64);
  ctx.fillStyle = '#f5eedd';
  ctx.font = `900 ${tv ? 92 : 47}px Georgia,serif`;
  ctx.shadowColor = 'rgba(232,201,122,.65)'; ctx.shadowBlur = 26;
  if (tv) ctx.fillText('THE GAME IS OVER', 0, 34);
  else { ctx.fillText('THE GAME', 0, -6); ctx.fillText('IS OVER', 0, 48); }
  ctx.restore();
  const uw = ease((t - 2.58) / .45) * (tv ? 520 : 250);
  ctx.fillStyle = '#e8c97a'; ctx.globalAlpha = .85;
  ctx.fillRect(cx - uw / 2, cy + (tv ? 84 : 78), uw, tv ? 3.5 : 2.5);
  ctx.globalAlpha = 1;
  if (t > 2.98) {
    ctx.globalAlpha = clamp((t - 2.98) / .4) * (.62 + .18 * Math.sin(t * 2.4));
    ctx.fillStyle = '#cfc4a8'; ctx.textAlign = 'center';
    ctx.font = `italic ${tv ? 26 : 16}px Georgia,serif`;
    ctx.fillText('and the winner is…', cx, cy + (tv ? 140 : 122));
    ctx.globalAlpha = 1;
  }
  void W;
}

// Shatter shards over the reveal transition (k = 0..1).
export function drawShatter(ctx, tv, k) {
  const { H, FULL } = designSpace(tv);
  const cx = FULL / 2, cy = H * (tv ? .44 : .42);
  ctx.strokeStyle = `rgba(255,244,210,${.7 * (1 - k)})`;
  ctx.lineWidth = 2;
  const sr = rng(31);
  for (let i = 0; i < 12; i++) {
    const a = sr() * 6.28;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * k * 60, cy + Math.sin(a) * k * 60);
    ctx.lineTo(cx + Math.cos(a) * (60 + k * 340),
      cy + Math.sin(a) * (60 + k * 340));
    ctx.stroke();
  }
}

// Winner scene, u = seconds since reveal (entrance -> ambient loop).
export function drawWinScene(ctx, tv, faction, u) {
  const k = makeKit(ctx, tv);
  const { W, H, bg, glow, heart, pine, bird } = k;
  if (faction === 'villagers') {
    bg([[0, '#16365a'], [.55, '#2a5d8f'], [1, '#0b1e33']]);
    const sy = lerp(560, 330, ease(u / 3.2));
    glow(W / 2, sy, 330, 'rgba(255,205,120,.9)', .75);
    ctx.save(); ctx.translate(W / 2, sy); ctx.rotate(u * .05);
    ctx.fillStyle = 'rgba(255,214,140,.16)';
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.lineTo(430, -26); ctx.lineTo(430, 26); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#ffd98c';
    ctx.beginPath(); ctx.arc(W / 2, sy, 52, 0, 7); ctx.fill();
    for (let i = 0; i < 7; i++) {
      const bx = ((u * 46 + i * 95) % 560) - 70;
      const by = 150 + i * 34 + Math.sin(u * 2 + i) * 8;
      bird(bx, by, .9, u * 9 + i * 2, 'rgba(10,25,45,.85)');
    }
    ctx.fillStyle = '#0a1a2e';
    const houses = tv
      ? [[0, 492, 150], [130, 524, 140], [255, 486, 160], [395, 518, 150],
        [530, 490, 160], [675, 522, 205]]
      : [[0, 492, 120], [95, 520, 110], [185, 486, 130], [300, 516, 130]];
    for (const [x, y, w] of houses) {
      ctx.fillRect(x, y, w, H - y); ctx.beginPath();
      ctx.moveTo(x - 8, y); ctx.lineTo(x + w / 2, y - 58);
      ctx.lineTo(x + w + 8, y); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,196,96,.95)';
    for (let i = 0; i < 26; i++) {
      const p = P[i];
      ctx.globalAlpha = clamp(u * 1.2 - p.p * .35)
        * (.65 + .35 * Math.sin(u * 2 + p.p));
      ctx.fillRect(18 + p.x * (W - 36), 512 + p.y * (tv ? 110 : 52),
        tv ? 10 : 9, tv ? 13 : 12);
    }
    ctx.globalAlpha = 1;
    const sw = ((u * .16) % 1.4) * W * 1.6 - W * .3;
    const g = ctx.createLinearGradient(sw - 90, 0, sw + 90, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(.5, 'rgba(255,240,200,.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  if (faction === 'werewolves') {
    bg([[0, '#2a0606'], [.6, '#450d0b'], [1, '#160303']]);
    const my = lerp(tv ? 560 : 520, tv ? 322 : 250, ease(u / 3));
    glow(W / 2, my, 300, 'rgba(255,120,90,.8)', .55);
    ctx.fillStyle = '#f6d9c8';
    ctx.beginPath(); ctx.arc(W / 2, my, 74, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(190,120,100,.35)';
    [[-24, -14, 13], [20, 18, 10], [6, -36, 8]].forEach(([x, y, r]) => {
      ctx.beginPath(); ctx.arc(W / 2 + x, my + y, r, 0, 7); ctx.fill();
    });
    for (let i = 0; i < (tv ? 17 : 9); i++)
      pine(i * 56 - 10, 548 + ((i * 37) % 26),
        1.15 + ((i * 29) % 40) / 60, '#120202');
    ctx.fillStyle = '#0d0101';
    ctx.fillRect(0, 560, W, tv ? H - 560 : 26);
    for (let i = 0; i < 8; i++) { // glowing eyes blink in the dark
      const p = P[i + 40];
      const ex = 30 + p.x * (W - 60), ey = 428 + p.y * 108;
      const blink = Math.pow(Math.abs(Math.sin(u * .7 + p.p * 3)), 14);
      const a = clamp(u - 1 - i * .35) * (.25 + .75 * blink);
      if (a <= 0) continue;
      ctx.fillStyle = `rgba(255,176,66,${a})`;
      ctx.shadowColor = '#ff9a3c'; ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.ellipse(ex - 9, ey, 5, 3.2, 0, 0, 7);
      ctx.ellipse(ex + 9, ey, 5, 3.2, 0, 0, 7);
      ctx.fill(); ctx.shadowBlur = 0;
    }
    for (let i = 0; i < 4; i++) {
      const fx = ((u * 22 * (i + 1)) % (W + 320)) - 160;
      glow(fx, 492 + i * 24, 190, 'rgba(200,120,100,.5)', .10);
    }
    if (u > 1 && u < 3.4) { // claw slash across the headline area
      const s = ease((u - 1) / .34);
      ctx.strokeStyle = `rgba(255,220,200,${.95 - clamp((u - 2.2) / 1.2) * .75})`;
      ctx.lineWidth = 6; ctx.lineCap = 'round';
      const x0 = tv ? 190 : 88, dx = tv ? 62 : 36;
      const y0 = tv ? 104 : 248, dy = tv ? 8 : 6, len = tv ? 270 : 150;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(x0 + i * dx, y0 + i * dy);
        ctx.lineTo(x0 + i * dx + len * s, y0 + 88 + i * dy + (tv ? 20 : 0));
        ctx.stroke();
      }
    }
  }
  if (faction === 'tanner') {
    bg([[0, '#f4e4cf'], [.6, '#e9d2b6'], [1, '#d9ba92']]);
    ctx.fillStyle = '#8a5a34';
    ctx.fillRect(0, 548, W, tv ? H - 548 : 40);
    ctx.fillStyle = 'rgba(90,55,25,.35)';
    for (let i = 0; i < 6; i++) ctx.fillRect(0, 556 + i * 9, W, 2);
    const ang = Math.sin(u * 1.1) * .5;
    ctx.save(); ctx.translate(W / 2, -30); ctx.rotate(ang);
    const g = ctx.createLinearGradient(0, 0, 0, 860);
    g.addColorStop(0, 'rgba(255,244,190,.75)');
    g.addColorStop(1, 'rgba(255,244,190,.05)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(tv ? -300 : -170, tv ? 620 : 580);
    ctx.lineTo(tv ? 300 : 170, tv ? 620 : 580); ctx.fill(); ctx.restore();
    glow(W / 2 + Math.sin(ang) * 460, 552, 220, 'rgba(255,240,180,.9)', .5);
    if (u > .6) { // starburst behind the title pop
      ctx.save(); ctx.translate(W / 2, tv ? 150 : 158);
      ctx.rotate(u * .35); ctx.globalAlpha = .16;
      ctx.fillStyle = '#c9862f';
      for (let i = 0; i < 16; i++) {
        ctx.rotate(Math.PI / 8); ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.lineTo(tv ? 400 : 240, tv ? -22 : -15);
        ctx.lineTo(tv ? 400 : 240, tv ? 22 : 15); ctx.fill();
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
    const open = ease(u / 1.6) * (tv ? 235 : 150);
    for (const s of [-1, 1]) { // curtains opening
      ctx.fillStyle = '#9c2f2f'; ctx.beginPath();
      const x0 = s < 0 ? 0 : W;
      if (tv) {
        ctx.moveTo(x0, 0); ctx.lineTo(x0 + s * (260 - open), 0);
        ctx.bezierCurveTo(x0 + s * (215 - open), 340,
          x0 + s * (285 - open), 640, x0 + s * (160 - open * .6), 720);
        ctx.lineTo(x0, 720);
      } else {
        ctx.moveTo(x0, 0); ctx.lineTo(x0 + s * (150 - open), 0);
        ctx.bezierCurveTo(x0 + s * (120 - open), 300,
          x0 + s * (165 - open), 560, x0 + s * (95 - open * .6), 560);
        ctx.lineTo(x0, 560);
      }
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.18)';
      const folds = tv ? 6 : 5;
      for (let i = 1; i < folds; i++)
        ctx.fillRect(x0 + s * i * ((tv ? 44 : 30) - open / folds) - 3, 0,
          tv ? 7 : 6, tv ? 716 : 556);
    }
    ctx.fillStyle = '#7c2222'; ctx.fillRect(0, 0, W, 54);
    for (let i = 0; i < (tv ? 28 : 14); i++) { // marquee bulbs
      const on = Math.sin(u * 7 + i * 2.2) > 0;
      ctx.fillStyle = on ? '#ffd76a' : '#b98a3e';
      ctx.shadowColor = '#ffcf5e'; ctx.shadowBlur = on ? 14 : 0;
      ctx.beginPath();
      ctx.arc(18 + i * (tv ? 31 : 30.5), 27, tv ? 6.5 : 6, 0, 7); ctx.fill();
    }
    ctx.shadowBlur = 0;
    const ra = Math.sin(u * 1.7) * .34 * clamp(u);
    ctx.save(); ctx.translate(W / 2 + (tv ? 190 : 105), 54); ctx.rotate(ra);
    ctx.strokeStyle = '#7a5a34'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 190); ctx.stroke();
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.ellipse(0, 238, 30, 46, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = '#7a5a34'; ctx.fillRect(-11, 182, 22, 18);
    ctx.restore();
    const cols = ['#c94f4f', '#e8a13a', '#4f8fc9', '#6ab04c', '#9b59b6'];
    for (let i = 0; i < 90; i++) { // confetti
      const p = P[i + 80];
      const fall = ((p.y + u * .14 * p.v) % 1) * H;
      ctx.save();
      ctx.translate(p.x * W + Math.sin(u * 2 + p.p) * 16, fall);
      ctx.rotate(u * 3 + p.p);
      ctx.fillStyle = cols[i % 5]; ctx.globalAlpha = .9;
      ctx.fillRect(-5, -2, 10, 4); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  if (faction === 'piedpiper') {
    bg([[0, '#0d4f45'], [.6, '#083a33'], [1, '#041f1b']]);
    glow(W / 2, 300, 320, 'rgba(90,230,200,.7)', .4);
    ctx.fillStyle = '#052e28'; ctx.beginPath(); ctx.moveTo(0, 540);
    ctx.quadraticCurveTo(W / 2, 478, W, 540);
    ctx.lineTo(W, tv ? H : 586); ctx.lineTo(0, tv ? H : 586); ctx.fill();
    ctx.textAlign = 'center';
    for (let i = 0; i < 34; i++) { // spiral note trail
      const s = i / 34, a = u * .9 + s * 9.5, rad = 26 + s * 185;
      const x = W / 2 + Math.cos(a) * rad;
      const y = 330 + Math.sin(a) * rad * .78;
      ctx.globalAlpha = clamp(u * 1.4 - s * 1.2) * (.35 + .65 * s);
      ctx.fillStyle = i % 3 ? '#a9f2dd' : '#ffe9a8';
      ctx.font = `${15 + s * 30}px Georgia,serif`;
      ctx.fillText(i % 2 ? '♪' : '♫', x, y);
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 7; i++) { // rats marching
      const rx = ((u * 58 + i * 86) % (W + 190)) - 95;
      const ry = 522 + Math.sin(u * 10 + i * 2) * 3.5;
      ctx.fillStyle = '#0a1512';
      ctx.beginPath(); ctx.ellipse(rx, ry, 26, 13, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(rx + 26, ry - 4, 11, 8, -.3, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(rx + 19, ry - 13, 6, 0, 7); ctx.fill();
      ctx.strokeStyle = '#0a1512'; ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(rx - 25, ry + 2);
      ctx.quadraticCurveTo(rx - 48, ry - 8 + Math.sin(u * 8 + i) * 5, rx - 62, ry + 4);
      ctx.stroke();
      ctx.lineWidth = 3;
      for (const lx of [-14, 12]) {
        ctx.beginPath(); ctx.moveTo(rx + lx, ry + 10);
        ctx.lineTo(rx + lx + Math.sin(u * 12 + i * 2 + lx) * 6, ry + 22);
        ctx.stroke();
      }
      ctx.fillStyle = '#7fe3c8';
      ctx.beginPath(); ctx.arc(rx + 29, ry - 6, 2.2, 0, 7); ctx.fill();
    }
  }
  if (faction === 'lovers') {
    bg([[0, '#571a30'], [.6, '#451227'], [1, '#260812']]);
    glow(W / 2, 340, 320, 'rgba(255,140,175,.8)', .45);
    for (let i = 0; i < 55; i++) { // petals
      const p = P[i + 30];
      const y = ((p.y + u * .07 * p.v) % 1) * H;
      ctx.save();
      ctx.translate(p.x * W + Math.sin(u * 1.4 + p.p) * 26, y);
      ctx.rotate(u * 1.6 + p.p);
      ctx.fillStyle = i % 3 ? 'rgba(255,179,198,.75)' : 'rgba(255,220,230,.8)';
      ctx.beginPath(); ctx.ellipse(0, 0, 8 * p.s, 4.5 * p.s, 0, 0, 7);
      ctx.fill(); ctx.restore();
    }
    const merge = ease((u - 2.2) / 1.4), orb = (1 - merge) * 118;
    const ang = u * 1.55;
    const pulse = 1 + Math.sin(u * 4.4) * .045 * (0.4 + merge);
    heart(W / 2 + Math.cos(ang) * orb, 340 + Math.sin(ang) * orb * .62,
      (1.15 + merge * .75) * pulse, '#ff7d9c');
    heart(W / 2 - Math.cos(ang) * orb, 340 - Math.sin(ang) * orb * .62,
      (1.15 + merge * .75) * pulse, '#ffb3c6', .92);
    if (merge > 0) {
      ctx.strokeStyle = `rgba(255,200,215,${.5 * merge})`;
      ctx.lineWidth = 2.5; ctx.beginPath();
      ctx.ellipse(W / 2, 340, 95 + Math.sin(u * 2.2) * 7,
        95 + Math.sin(u * 2.2) * 7, 0, 0, 7);
      ctx.stroke();
      for (let i = 0; i < 10; i++) {
        const a = u * .8 + i * .63;
        heart(W / 2 + Math.cos(a) * 128, 340 + Math.sin(a) * 104,
          .34, '#ffd3de', .8);
      }
    }
  }
  if (faction === 'angel') {
    bg([[0, '#faf0d2'], [.6, '#f2e2b8'], [1, '#e3cd96']]);
    const bw = lerp(30, 215, ease(u / 1.8));
    const beamBottom = tv ? H : 586;
    const g = ctx.createLinearGradient(0, 0, 0, 760);
    g.addColorStop(0, 'rgba(255,252,230,.95)');
    g.addColorStop(1, 'rgba(255,240,190,.12)');
    ctx.fillStyle = g; ctx.beginPath();
    ctx.moveTo(W / 2 - 26, 0); ctx.lineTo(W / 2 + 26, 0);
    ctx.lineTo(W / 2 + bw, beamBottom); ctx.lineTo(W / 2 - bw, beamBottom);
    ctx.fill();
    glow(W / 2, tv ? 640 : 566, tv ? 300 : 260, 'rgba(255,246,200,.95)', .65);
    const draw = ease(u / 1.7), hy = 318 + Math.sin(u * 1.5) * 9;
    ctx.strokeStyle = '#c9972f'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(220,170,60,.8)'; ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.ellipse(W / 2, hy, 104, 34, 0, -Math.PI / 2,
      -Math.PI / 2 + draw * Math.PI * 2);
    ctx.stroke(); ctx.shadowBlur = 0;
    for (let i = 0; i < 26; i++) { // feathers
      const p = P[i + 60];
      const y = ((p.y + u * .055 * p.v) % 1) * H;
      ctx.save();
      ctx.translate(p.x * W + Math.sin(u * 1.2 + p.p) * 34, y);
      ctx.rotate(Math.sin(u + p.p) * .7);
      ctx.fillStyle = 'rgba(255,253,246,.92)';
      ctx.beginPath(); ctx.ellipse(0, 0, 7 * p.s, 17 * p.s, 0, 0, 7);
      ctx.fill();
      ctx.strokeStyle = 'rgba(180,150,90,.7)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(0, -15 * p.s);
      ctx.lineTo(0, 19 * p.s); ctx.stroke(); ctx.restore();
    }
    for (let i = 0; i < 36; i++) {
      const p = P[i + 120];
      ctx.globalAlpha = .3 + .7 * Math.abs(Math.sin(u * 2.4 + p.p));
      ctx.fillStyle = '#e8bc55';
      ctx.beginPath(); ctx.arc(p.x * W, p.y * H, 2 * p.s, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (faction === 'whitewolf') {
    bg([[0, '#efeadd'], [.55, '#e6ddcb'], [1, '#cfc3ab']]);
    const my = lerp(470, 238, ease(u / 3));
    glow(W / 2, my, 300, 'rgba(255,252,240,.95)', .8);
    ctx.fillStyle = '#fdfaf0';
    ctx.beginPath(); ctx.arc(W / 2, my, 88, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(200,190,165,.4)';
    [[-30, -18, 15], [26, 24, 12]].forEach(([x, y, r]) => {
      ctx.beginPath(); ctx.arc(W / 2 + x, my + y, r, 0, 7); ctx.fill();
    });
    ctx.fillStyle = '#4a4438'; ctx.beginPath();
    if (tv) {
      ctx.moveTo(0, H); ctx.lineTo(150, 540); ctx.lineTo(330, 505);
      ctx.lineTo(470, 492); ctx.lineTo(640, 535); ctx.lineTo(W, 575);
      ctx.lineTo(W, H); ctx.lineTo(0, H);
    } else {
      ctx.moveTo(0, 586); ctx.lineTo(120, 512); ctx.lineTo(255, 492);
      ctx.lineTo(360, 532); ctx.lineTo(W, 562); ctx.lineTo(W, 586);
      ctx.lineTo(0, 586);
    }
    ctx.fill();
    wolf(k, tv ? 468 : 222, 492, tv ? 1.15 : 0.92);
    for (let i = 0; i < 3; i++) { // breath mist puffs
      const ph = ((u * .55 + i / 3) % 1);
      glow((tv ? 614 : 340) + ph * 56, (tv ? 276 : 318) - ph * 34,
        16 + ph * 44, 'rgba(255,255,255,.85)', .34 * (1 - ph));
    }
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    for (let i = 0; i < 110; i++) { // snow
      const p = P[i + 10];
      const y = ((p.y + u * .09 * p.v) % 1) * H;
      ctx.globalAlpha = .45 + .55 * p.s;
      ctx.beginPath();
      ctx.arc((p.x * W + Math.sin(u + p.p) * 22 + W) % W, y, 2.4 * p.s, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (faction === 'draw') {
    bg([[0, '#333'], [.6, '#262626'], [1, '#141414']]);
    for (let i = 0; i < 6; i++) { // slow clouds
      const cx = ((u * 13 * (1 + i * .24) + i * 150) % (W + 340)) - 170;
      const cy = 110 + i * 72;
      ctx.fillStyle = `rgba(${58 + i * 5},${58 + i * 5},${58 + i * 5},.85)`;
      for (const [ox, oy, r] of [[0, 0, 52], [44, 8, 40], [-46, 10, 38], [8, -20, 42]]) {
        ctx.beginPath(); ctx.arc(cx + ox, cy + oy, r, 0, 7); ctx.fill();
      }
    }
    ctx.strokeStyle = 'rgba(190,200,210,.42)'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 120; i++) { // rain
      const p = P[i];
      const y = ((p.y + u * .55 * p.v) % 1) * H;
      const x = (p.x * W + y * .06) % W;
      ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 17);
    }
    ctx.stroke();
    ctx.fillStyle = '#191919';
    ctx.fillRect(0, 552, W, tv ? H - 552 : 34);
    ctx.strokeStyle = 'rgba(200,210,220,.35)';
    for (let i = 0; i < 9; i++) { // puddle ripples
      const p = P[i + 90], ph = ((u * .7 + p.p) % 1);
      ctx.globalAlpha = .5 * (1 - ph);
      ctx.beginPath();
      ctx.ellipse(p.x * W, 560 + p.y * 20, 6 + ph * 30, (6 + ph * 30) * .3,
        0, 0, 7);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const tx = ((u * 66) % (W + 240)) - 120; // tumbleweed, anticlimax
    const ty = 518 - Math.abs(Math.sin(u * 3.4)) * 26;
    ctx.save(); ctx.translate(tx, ty); ctx.rotate(u * 2.1);
    ctx.strokeStyle = 'rgba(168,140,96,.9)'; ctx.lineWidth = 2;
    const tr = rng(99);
    for (let i = 0; i < 26; i++) {
      const a = tr() * 6.28, r1 = 8 + tr() * 24;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 9, Math.sin(a) * 9, r1, a, a + 2.2);
      ctx.stroke();
    }
    ctx.restore();
  }
}
