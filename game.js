// ================================================================
//  AREA CLAIM — PewPlay
//  @bg #0a0a18
//  @accent #39d7ff
//  @files art.js
//  Ritaglia il campo come nel classico arcade: parti dal bordo,
//  traccia una linea nell'area libera e chiudila tornando al bordo.
//  La parte senza nemici diventa tua e rivela un quadro dipinto.
//  Il "groviglio" rimbalza nell'area libera e taglia le tue linee,
//  le scintille corrono lungo i bordi. Conquista il 75% per passare.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'area-claim';
  const GW = 120, GH = 78, TARGET = 0.75;
  const FREE = 0, OWN = 1, TRAIL = 2;

  let frozen = false, auto = false;
  let G = null, geo = {};

  function newLevel(lv, keep) {
    const g = new Uint8Array(GW * GH);
    for (let x = 0; x < GW; x++) for (let y = 0; y < GH; y++) if (x === 0 || y === 0 || x === GW - 1 || y === GH - 1) g[y * GW + x] = OWN;
    const sp = 1 + lv * 0.12;
    G = { lv, g, px: GW >> 1, py: GH - 1, dir: null, want: null, trail: [], drawing: false, startCell: null, lives: keep ? keep.lives : 3, score: keep ? keep.score : 0, pct: 0, moveT: 0,
      qix: Array.from({ length: lv >= 4 ? 2 : 1 }, (_, i) => ({ x: GW * (0.35 + i * 0.3), y: GH * 0.4, vx: rand(-1, 1) * 18 * sp, vy: rand(-1, 1) * 14 * sp, a: rand(0, 7), va: rand(1.5, 3), len: 7, hist: [] })),
      sparks: [], sparkT: 2.5, maxSparks: Math.min(4, 1 + Math.floor(lv / 2)), dead: 0, msg: `Level ${lv + 1}`, msgT: 1.6, cleared: false, art: lv % ARTS.length, fx: [], over: false };
    G.mask = null; rebuildMask();
  }
  function prep() { newLevel(0); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }
  const at = (x, y) => (x < 0 || y < 0 || x >= GW || y >= GH ? -1 : G.g[y * GW + x]);
  function isEdge(x, y) { if (at(x, y) !== OWN) return false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy) === FREE) return true; return false; }

  // ── CHIUSURA DI UN'AREA ─────────────────────────
  function close() {
    for (const [x, y] of G.trail) G.g[y * GW + x] = OWN;
    // riempimento a partire dai nemici: ciò che non raggiungono diventa nostro
    const seen = new Uint8Array(GW * GH), st = [];
    for (const q of G.qix) { const i = (q.y | 0) * GW + (q.x | 0); if (G.g[i] === FREE && !seen[i]) { seen[i] = 1; st.push(i); } }
    while (st.length) { const i = st.pop(), x = i % GW, y = (i / GW) | 0; for (const j of [i - 1, i + 1, i - GW, i + GW]) { if (j < 0 || j >= GW * GH || (j % GW === 0 && x === GW - 1) || (x === 0 && j === i - 1)) continue; if (!seen[j] && G.g[j] === FREE) { seen[j] = 1; st.push(j); } } }
    let gained = 0;
    for (let i = 0; i < GW * GH; i++) if (G.g[i] === FREE && !seen[i]) { G.g[i] = OWN; gained++; }
    gained += G.trail.length;
    G.score += Math.round(gained * (1 + G.lv * 0.25)); G.trail = []; G.drawing = false;
    sfx.tone(520, 0.08, 'triangle', 0.1); sfx.tone(780, 0.14, 'triangle', 0.08); sfx.noise(0.15, 0.05, 2400);
    rebuildMask(); G.fillFlash = 0.4;
    // le scintille rimaste dentro l'area conquistata spariscono
    G.sparks = G.sparks.filter(s => isEdge(s.x, s.y));
    if (G.pct >= TARGET) levelDone();
  }
  function rebuildMask() {
    let own = 0; for (let i = 0; i < GW * GH; i++) if (G.g[i] === OWN) own++;
    G.pct = (own - (GW * 2 + GH * 2 - 4)) / ((GW - 2) * (GH - 2));
    G.maskDirty = true;
  }
  function levelDone() {
    G.cleared = true; G.clearT = 0; const bonus = Math.round((G.pct - TARGET) * 10000) + 1000; G.score += bonus;
    G.msg = `${Math.round(G.pct * 100)}% claimed! +${bonus}`; G.msgT = 2.4; sfx.win();
  }
  function die() {
    G.lives--; G.dead = 1; sfx.noise(0.5, 0.2, 300); sfx.tone(140, 0.4, 'sawtooth', 0.08);
    PP.burst(cellPx(G.px, G.py).x, cellPx(G.px, G.py).y, ['#ff5a5a', '#ffd23f'], 30, 260, 3, 0.8, 0);
    if (G.trail.length) { for (const [x, y] of G.trail) G.g[y * GW + x] = FREE; [G.px, G.py] = G.startCell; }
    G.trail = []; G.drawing = false; G.dir = null; G.want = null;
    G.sparks = []; G.sparkT = 3;
    if (G.lives <= 0) { G.over = true; finish(); }
  }
  function finish() {
    const best = store.get('best', 0), rec = G.score > best; if (rec) store.set('best', G.score);
    store.set('maxLv', Math.max(store.get('maxLv', 0), G.lv + 1));
    PP.game.overDelay = 900;
    PP.result({ title: rec ? 'New high score!' : 'Game over', score: G.score, label: 'points', record: rec && best > 0, best: Math.max(best, G.score), stats: [{ label: 'Level reached', value: G.lv + 1 }, { label: 'Claimed', value: `${Math.round(G.pct * 100)}%` }] });
  }

  // ── AGGIORNAMENTO ───────────────────────────────
  const DIRS = { L: [-1, 0], R: [1, 0], U: [0, -1], D: [0, 1] };
  function stepPlayer() {
    let d = G.want || G.dir; if (!d) return;
    const [dx, dy] = DIRS[d], nx = G.px + dx, ny = G.py + dy, c = at(nx, ny);
    if (c < 0) return;
    if (G.drawing) {
      if (c === TRAIL) return; // non si può tornare sulla propria scia
      if (c === OWN) { G.px = nx; G.py = ny; close(); return; }
      G.g[ny * GW + nx] = TRAIL; G.trail.push([nx, ny]); G.px = nx; G.py = ny; return;
    }
    if (c === FREE) { G.drawing = true; G.startCell = [G.px, G.py]; G.g[ny * GW + nx] = TRAIL; G.trail.push([nx, ny]); G.px = nx; G.py = ny; sfx.tone(300, 0.04, 'square', 0.03); return; }
    if (c === OWN && isEdge(nx, ny)) { G.px = nx; G.py = ny; }
  }
  function lineCells(x0, y0, x1, y1, fn) { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 1; for (let k = 0; k <= n; k++) { const t = k / n; if (fn(Math.round(lerp(x0, x1, t)), Math.round(lerp(y0, y1, t)))) return true; } return false; }
  function update(dt) {
    if (!G) return;
    G.msgT -= dt; G.dead = Math.max(0, G.dead - dt); G.fillFlash = Math.max(0, (G.fillFlash || 0) - dt);
    if (frozen || G.over) return;
    if (G.cleared) { G.clearT += dt; if (G.clearT > 2.4) newLevel(G.lv + 1, G); return; }
    dt = Math.min(dt, 1 / 30);
    if (auto) autopilot();
    // giocatore: celle al secondo
    G.moveT += dt * (G.drawing ? 34 : 46);
    while (G.moveT >= 1) { G.moveT -= 1; if (G.want) G.dir = G.want; stepPlayer(); if (G.cleared || G.dead) break; }
    // groviglio
    for (const q of G.qix) {
      q.a += q.va * dt; if (Math.random() < dt * 0.6) { q.vx += rand(-8, 8); q.vy += rand(-8, 8); q.len = clamp(q.len + rand(-2, 2), 4, 12); }
      const sp = Math.hypot(q.vx, q.vy), maxS = 22 + G.lv * 2.5; if (sp > maxS) { q.vx *= maxS / sp; q.vy *= maxS / sp; } if (sp < 8) { q.vx *= 1.2; q.vy *= 1.2; }
      let nx = q.x + q.vx * dt, ny = q.y + q.vy * dt;
      if (at(nx | 0, q.y | 0) !== FREE && at(nx | 0, q.y | 0) !== TRAIL) { q.vx = -q.vx; nx = q.x; }
      if (at(nx | 0, ny | 0) !== FREE && at(nx | 0, ny | 0) !== TRAIL) { q.vy = -q.vy; ny = q.y; }
      q.x = nx; q.y = ny;
      const ex = Math.cos(q.a) * q.len, ey = Math.sin(q.a) * q.len * 0.7;
      q.hist.unshift([q.x - ex, q.y - ey, q.x + ex, q.y + ey]); if (q.hist.length > 9) q.hist.pop();
      // il bastoncino tocca la scia: si perde una vita
      if (G.drawing && lineCells(q.x - ex, q.y - ey, q.x + ex, q.y + ey, (x, y) => at(x, y) === TRAIL || (x === G.px && y === G.py))) { die(); return; }
      // si accorcia contro i bordi conquistati
      if (lineCells(q.x - ex, q.y - ey, q.x + ex, q.y + ey, (x, y) => at(x, y) === OWN)) q.len = Math.max(3, q.len - dt * 20);
    }
    // scintille lungo il bordo
    G.sparkT -= dt;
    if (G.sparkT <= 0 && G.sparks.length < G.maxSparks) { G.sparkT = 5; const edges = []; for (let x = 0; x < GW; x += 3) for (const y of [0, GH - 1]) if (isEdge(x, y) && Math.abs(x - G.px) + Math.abs(y - G.py) > 40) edges.push([x, y]); if (edges.length) { const [x, y] = PP.pick(edges); G.sparks.push({ x, y, px: x, py: y, t: 0, cw: Math.random() < 0.5 }); } }
    for (const s of G.sparks) {
      s.t += dt * (14 + G.lv * 1.5);
      while (s.t >= 1) {
        s.t -= 1;
        const opts = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([dx, dy]) => [s.x + dx, s.y + dy]).filter(([x, y]) => (x !== s.px || y !== s.py) && isEdge(x, y));
        const next = opts.length ? (s.cw ? opts[0] : opts[opts.length - 1]) : [s.px, s.py];
        s.px = s.x; s.py = s.y; [s.x, s.y] = next;
        if (s.x === G.px && s.y === G.py && !G.drawing) { die(); return; }
      }
      if (G.drawing && G.startCell && s.x === G.startCell[0] && s.y === G.startCell[1]) { /* la scintilla aspetta all'inizio della scia */ }
    }
  }
  function autopilot() {
    // demo: piccoli rettangoli dal bordo inferiore
    if (!G.apPlan || !G.apPlan.length) { const w = 6 + Math.floor(Math.random() * 10), h = 6 + Math.floor(Math.random() * 8); G.apPlan = [...'U'.repeat(h), ...'R'.repeat(w), ...'D'.repeat(h + 2)]; }
    G.apT = (G.apT || 0) + 1; if (G.apT % 2) return;
    G.want = G.apPlan.shift();
  }

  // ── ARTE DA RIVELARE ────────────────────────────
  const ARTS = [
    (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1a1040'); g.addColorStop(0.5, '#a83a7a'); g.addColorStop(0.75, '#ff8a5a'); g.addColorStop(1, '#ffd08a'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = '#ffe08a'; c.beginPath(); c.arc(w * 0.5, h * 0.66, h * 0.16, 0, 7); c.fill(); for (let k = 0; k < 3; k++) { c.fillStyle = ['#5a2a6a', '#3a1a4a', '#1a0a2a'][k]; c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 6) c.lineTo(x, h * (0.66 + k * 0.1) - Math.sin(x * (0.01 + k * 0.004) + k) * h * 0.06 - Math.sin(x * 0.03) * h * 0.02); c.lineTo(w, h); c.fill(); } },
    (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0a1a3a'); g.addColorStop(1, '#1a4a6a'); c.fillStyle = g; c.fillRect(0, 0, w, h); const r = A.rng(9); for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(255,255,255,${r()})`; c.fillRect(r() * w, r() * h * 0.6, 1.5, 1.5); } for (let k = 0; k < 4; k++) { const gg = c.createLinearGradient(0, h * 0.15, 0, h * 0.5); gg.addColorStop(0, 'rgba(80,255,160,0)'); gg.addColorStop(0.5, `rgba(${80 + k * 40},255,${160 + k * 20},.35)`); gg.addColorStop(1, 'rgba(80,255,160,0)'); c.fillStyle = gg; c.beginPath(); c.moveTo(0, h * 0.3); for (let x = 0; x <= w; x += 8) c.lineTo(x, h * (0.25 + k * 0.04) + Math.sin(x * 0.01 + k * 2) * h * 0.08); for (let x = w; x >= 0; x -= 8) c.lineTo(x, h * (0.42 + k * 0.04) + Math.sin(x * 0.012 + k) * h * 0.06); c.fill(); } c.fillStyle = '#e8f0f8'; c.beginPath(); c.moveTo(0, h); c.lineTo(w * 0.2, h * 0.62); c.lineTo(w * 0.32, h * 0.72); c.lineTo(w * 0.5, h * 0.55); c.lineTo(w * 0.7, h * 0.74); c.lineTo(w * 0.85, h * 0.64); c.lineTo(w, h * 0.8); c.lineTo(w, h); c.fill(); c.fillStyle = '#0a2a3a'; c.fillRect(0, h * 0.88, w, h * 0.12); },
    (c, w, h) => { c.fillStyle = '#5ab0e8'; c.fillRect(0, 0, w, h); for (let i = 0; i < 5; i++) { c.fillStyle = 'rgba(255,255,255,.8)'; const x = (i * 0.22 + 0.05) * w, y = h * (0.1 + (i % 2) * 0.1); for (let k = 0; k < 5; k++) { c.beginPath(); c.ellipse(x + k * w * 0.025, y, w * 0.04, h * 0.03, 0, 0, 7); c.fill(); } } const sea = c.createLinearGradient(0, h * 0.5, 0, h); sea.addColorStop(0, '#2a8ac8'); sea.addColorStop(1, '#1a4a8a'); c.fillStyle = sea; c.fillRect(0, h * 0.5, w, h); c.fillStyle = '#f2d8a0'; c.beginPath(); c.ellipse(w * 0.62, h * 0.72, w * 0.22, h * 0.08, 0, 0, 7); c.fill(); c.strokeStyle = '#7a5030'; c.lineWidth = w * 0.012; c.beginPath(); c.moveTo(w * 0.6, h * 0.7); c.quadraticCurveTo(w * 0.62, h * 0.5, w * 0.68, h * 0.38); c.stroke(); c.fillStyle = '#2a8a4a'; for (let i = 0; i < 7; i++) { c.save(); c.translate(w * 0.68, h * 0.38); c.rotate(i * 0.9); c.beginPath(); c.ellipse(w * 0.06, 0, w * 0.07, h * 0.015, 0.3, 0, 7); c.fill(); c.restore(); } for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(Math.random() * w, h * 0.5 + Math.random() * h * 0.5, 14, 2); } },
  ];
  function layout() {
    const W = PP.W, H = PP.H, rot = H > W * 1.1;
    const gw = rot ? GH : GW, gh = rot ? GW : GH, cs = Math.min((W - 20) / gw, (H - 120) / gh);
    geo = { W, H, rot, cs, ox: (W - gw * cs) / 2, oy: 66 + (H - 80 - gh * cs) / 2, pw: gw * cs, ph: gh * cs };
  }
  function cellPx(x, y) { if (geo.rot) return { x: geo.ox + (GH - 1 - y + 0.5) * geo.cs, y: geo.oy + (x + 0.5) * geo.cs }; return { x: geo.ox + (x + 0.5) * geo.cs, y: geo.oy + (y + 0.5) * geo.cs }; }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout();
    ctx.fillStyle = '#0a0a18'; ctx.fillRect(0, 0, W, H);
    const { ox, oy, pw, ph, cs, rot } = geo;
    // campo libero: griglia scura con un leggero bagliore
    ctx.fillStyle = '#0e1024'; ctx.fillRect(ox, oy, pw, ph);
    ctx.strokeStyle = 'rgba(57,215,255,.06)'; ctx.lineWidth = 1; for (let x = 0; x <= pw; x += cs * 4) { ctx.beginPath(); ctx.moveTo(ox + x, oy); ctx.lineTo(ox + x, oy + ph); ctx.stroke(); } for (let y = 0; y <= ph; y += cs * 4) { ctx.beginPath(); ctx.moveTo(ox, oy + y); ctx.lineTo(ox + pw, oy + y); ctx.stroke(); }
    // area conquistata: maschera in scala 1:1 con la griglia, sopra il quadro
    if (!G.maskCanvas || G.maskDirty) {
      const m = G.maskCanvas || (G.maskCanvas = A.canvas(GW, GH)), mc = m.getContext('2d'), img = mc.createImageData(GW, GH);
      for (let i = 0; i < GW * GH; i++) if (G.g[i] === OWN) img.data[i * 4 + 3] = 255;
      mc.putImageData(img, 0, 0); G.maskDirty = false;
    }
    const art = A.sprite(`acart${G.art}`, 600, 390, ARTS[G.art]);
    const tmp = A.sprite(`actmp`, Math.round(pw), Math.round(ph), () => {});
    const tc = tmp.getContext('2d'); tc.setTransform(1, 0, 0, 1, 0, 0); tc.clearRect(0, 0, tmp.width, tmp.height);
    const sx = tmp.width / pw; tc.scale(sx, sx);
    tc.imageSmoothingEnabled = false;
    if (rot) { tc.save(); tc.translate(pw, 0); tc.rotate(Math.PI / 2); tc.drawImage(G.maskCanvas, 0, 0, ph, pw); tc.restore(); } else tc.drawImage(G.maskCanvas, 0, 0, pw, ph);
    tc.globalCompositeOperation = 'source-in'; tc.imageSmoothingEnabled = true;
    tc.drawImage(art, 0, 0, pw, ph);
    tc.globalCompositeOperation = 'source-over';
    ctx.drawImage(tmp, ox, oy, pw, ph);
    if (G.fillFlash > 0) { ctx.globalAlpha = G.fillFlash; ctx.drawImage(tmp, ox, oy, pw, ph); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(tmp, ox, oy, pw, ph); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
    // bordo conquistato luminoso
    ctx.fillStyle = 'rgba(160,240,255,.9)';
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (G.g[y * GW + x] === OWN && isEdge(x, y)) { const p = cellPx(x, y); ctx.fillRect(p.x - cs / 2, p.y - cs / 2, cs, cs); }
    // scia
    ctx.fillStyle = '#ff5ac8'; for (const [x, y] of G.trail) { const p = cellPx(x, y); ctx.fillRect(p.x - cs * 0.6, p.y - cs * 0.6, cs * 1.2, cs * 1.2); }
    // groviglio: linee colorate con scia
    for (const q of G.qix) q.hist.forEach((h, k) => {
      const a = cellPx(h[0], h[1]), b = cellPx(h[2], h[3]); ctx.strokeStyle = `hsla(${(PP.time * 120 + k * 22) % 360},100%,62%,${1 - k / 10})`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    });
    // scintille
    for (const s of G.sparks) { const p = cellPx(s.x, s.y); ctx.save(); ctx.globalCompositeOperation = 'lighter'; A.glow(ctx, p.x, p.y, cs * 5, '#ffb030', 0.7); ctx.restore(); ctx.strokeStyle = '#fff3c0'; ctx.lineWidth = 2; for (let k = 0; k < 4; k++) { const a = PP.time * 12 + k * 1.57; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(a) * cs * 2.4, p.y + Math.sin(a) * cs * 2.4); ctx.stroke(); } }
    // giocatore: diamante
    if (!G.dead || Math.floor(G.dead * 12) % 2) { const p = cellPx(G.px, G.py), r = Math.max(5, cs * 2.2); ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.PI / 4); ctx.fillStyle = G.drawing ? '#ff5ac8' : '#39d7ff'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 12; ctx.fillRect(-r / 2, -r / 2, r, r); ctx.shadowBlur = 0; ctx.fillStyle = '#fff'; ctx.fillRect(-r / 5, -r / 5, r / 2.5, r / 2.5); ctx.restore(); }
    ctx.strokeStyle = 'rgba(57,215,255,.5)'; ctx.lineWidth = 2; ctx.strokeRect(ox - 1, oy - 1, pw + 2, ph + 2);
    // HUD
    PP.text(`${G.score}`, 14, 26, 20, '#fff', 'left', 900); PP.text(`Level ${G.lv + 1}`, 14, 46, 11, 'rgba(255,255,255,.6)', 'left', 800);
    const bw = Math.min(220, W - 230), bx = W / 2 - bw / 2;
    if (bw > 60) { ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(bx, 24, bw, 10); ctx.fillStyle = '#39d7ff'; ctx.fillRect(bx, 24, bw * clamp(G.pct / TARGET, 0, 1), 10); ctx.fillStyle = '#ffd23f'; ctx.fillRect(bx + bw - 2, 20, 2, 18); PP.text(`${Math.round(G.pct * 100)}% / 75%`, W / 2, 48, 11, '#cfefff', 'center', 800); }
    for (let i = 0; i < G.lives; i++) { ctx.save(); ctx.translate(W < 560 ? 20 + i * 18 : W - 130 - i * 18, W < 560 ? 64 : 30); ctx.rotate(Math.PI / 4); ctx.fillStyle = '#39d7ff'; ctx.fillRect(-5, -5, 10, 10); ctx.restore(); }
    if (G.msgT > 0) { ctx.globalAlpha = clamp(G.msgT, 0, 1); PP.text(G.msg, W / 2 + 2, oy + ph / 2 + 2, 36, 'rgba(0,0,0,.6)', 'center', 900); PP.text(G.msg, W / 2, oy + ph / 2, 36, '#ffd23f', 'center', 900); ctx.globalAlpha = 1; }
    if (G.pct < 0.02 && !G.drawing && !frozen && !auto) PP.text('Swipe or use arrows to move · leave the edge to draw, return to claim', W / 2, H - 14, 12, 'rgba(255,255,255,.8)', 'center', 750);
    PP.drawFx();
  }

  // ── INPUT ───────────────────────────────────────
  function mapDir(d) { if (!geo.rot) return d; return { L: 'U', R: 'D', U: 'R', D: 'L' }[d]; }
  let sw = null;
  function pointerDown(p) { if (!G || auto) return; sw = { x: p.x, y: p.y }; }
  function pointerMove(p) {
    if (!sw) return;
    const dx = p.x - sw.x, dy = p.y - sw.y;
    if (Math.hypot(dx, dy) > 16) { G.want = mapDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U')); sw = { x: p.x, y: p.y }; }
  }
  function pointerUp() { sw = null; if (G && !G.drawing) { G.want = null; G.dir = null; } }
  const KM = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D', KeyA: 'L', KeyD: 'R', KeyW: 'U', KeyS: 'D' };
  function keyDown(code) { if (G && KM[code] && !auto) G.want = mapDir(KM[code]); }
  function keyUp(code) { if (G && KM[code] && G.want === mapDir(KM[code]) && !G.drawing) { G.want = null; G.dir = null; } }

  function demo(n) {
    start(); frozen = false; auto = false;
    newLevel(n - 1);
    // costruisce aree già conquistate con alcuni rettangoli
    const rects = [[[0, 50, 30, 28], [30, 60, 40, 18], [90, 0, 30, 20]], [[0, 0, 40, 40], [80, 40, 40, 38], [40, 60, 40, 18]], [[0, 0, 60, 30], [0, 30, 30, 48], [60, 50, 60, 28], [95, 0, 25, 50]]][n - 1];
    for (const [x0, y0, w, h] of rects) for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) G.g[y * GW + x] = OWN;
    G.qix.forEach((q, i) => { q.x = 70 + i * 10; q.y = 35; });
    rebuildMask(); G.msgT = 0;
    // una scia in corso
    G.px = 70; G.py = 59; let x = 70, y = 59; G.startCell = [70, 60]; G.drawing = true;
    for (let k = 0; k < (n === 2 ? 22 : 14); k++) { y--; G.g[y * GW + x] = TRAIL; G.trail.push([x, y]); } for (let k = 0; k < 16; k++) { x++; G.g[y * GW + x] = TRAIL; G.trail.push([x, y]); } G.px = x; G.py = y;
    G.sparks = [{ x: 0, y: 49, px: 0, py: 48, t: 0, cw: true }]; G.score = [0, 1240, 6830, 14200][n];
    for (let k = 0; k < 30; k++) for (const q of G.qix) { q.a += 0.2; q.hist.unshift([q.x - Math.cos(q.a) * 8 + k * 0.1, q.y - Math.sin(q.a) * 5, q.x + Math.cos(q.a) * 8, q.y + Math.sin(q.a) * 5]); if (q.hist.length > 9) q.hist.pop(); }
    frozen = true;
  }
  function icon(c, S) {
    c.fillStyle = '#0e1024'; c.fillRect(0, 0, S, S);
    c.save(); c.beginPath(); c.rect(0, S * 0.5, S * 0.55, S * 0.5); c.rect(S * 0.55, S * 0.75, S * 0.45, S * 0.25); c.clip(); ARTS[0](c, S, S); c.restore();
    c.fillStyle = '#a0f0ff'; c.fillRect(0, S * 0.5 - 2, S * 0.55, 4); c.fillRect(S * 0.55 - 2, S * 0.5, 4, S * 0.25); c.fillRect(S * 0.55, S * 0.75 - 2, S * 0.45, 4);
    for (let k = 0; k < 6; k++) { c.strokeStyle = `hsla(${k * 50},100%,62%,${1 - k / 7})`; c.lineWidth = S * 0.02; c.beginPath(); c.moveTo(S * (0.55 + k * 0.02), S * (0.15 + k * 0.03)); c.lineTo(S * (0.85 - k * 0.02), S * (0.4 - k * 0.02)); c.stroke(); }
    c.fillStyle = '#ff5ac8'; c.fillRect(S * 0.3, S * 0.25, S * 0.02, S * 0.25); c.fillRect(S * 0.3, S * 0.25, S * 0.15, S * 0.02);
  }

  PP.run({
    id: GAME_ID,
    title: 'Area Claim',
    intro: 'Leave the safe edge, draw a line through open space and get back to claim the area.\nThe tangle cuts your line, and sparks chase you along the borders.',
    stats: () => [{ label: 'Best', value: store.get('best', 0), hi: true }, { label: 'Top level', value: store.get('maxLv', 0) }],
    playLabel: 'Start',
    pauseText: () => `Level ${G.lv + 1} · ${Math.round(G.pct * 100)}%`,
    start() { auto = false; frozen = false; start(); },
    update, draw, pointerDown, pointerMove, pointerUp, keyDown, keyUp, demo, icon,
  });
})();
