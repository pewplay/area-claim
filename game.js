// ================================================================
//  AREA CLAIM — PewPlay
//  @bg #efe6d2
//  @accent #e8553d
//  Ritaglia il campo come nel classico arcade: parti dal bordo,
//  traccia una linea nell'area libera e chiudila tornando al bordo.
//  La parte senza nemici diventa tua e rivela un quadro dipinto.
//  Il "groviglio" rimbalza nell'area libera e taglia le tue linee,
//  le scintille corrono lungo i bordi. Conquista il 75% per passare.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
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
      tangles: Array.from({ length: lv >= 4 ? 2 : 1 }, (_, i) => ({ x: GW * (0.35 + i * 0.3), y: GH * 0.4, vx: rand(-1, 1) * 18 * sp, vy: rand(-1, 1) * 14 * sp, a: rand(0, 7), va: rand(1.5, 3), len: 7, hist: [] })),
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
    for (const q of G.tangles) { const i = (q.y | 0) * GW + (q.x | 0); if (G.g[i] === FREE && !seen[i]) { seen[i] = 1; st.push(i); } }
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
    PP.burst(cellPx(G.px, G.py).x, cellPx(G.px, G.py).y, [P.tomato, P.mustard, P.ink], 30, 260, 3, 0.8, 0);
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
    for (const q of G.tangles) {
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

  // ── ARTE DA RIVELARE: manifesti piatti in stile stampa, solo forme e colori pieni ──
  const P = { ink: '#23201c', paper: '#f7f1e3', mustard: '#e9b44c', teal: '#1f9e89', tomato: '#e8553d', sky: '#8fc6d8', navy: '#23324a', blue: '#4f7cac', sand: '#e6caa0', green: '#5e8c4a', plum: '#7b3f61' };
  const sprites = {};
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }
  function sprite(key, w, h, paint) {
    let e = sprites[key];
    if (!e || e.width !== w || e.height !== h) { e = sprites[key] = makeCanvas(w, h); paint(e.getContext('2d'), w, h); }
    return e;
  }
  function poly(c, pts, col) { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); }
  const ARTS = [
    // tramonto sulle colline
    (c, w, h) => {
      [P.mustard, '#efa24a', P.tomato, P.plum].forEach((col, i) => { c.fillStyle = col; c.fillRect(0, (h * 0.6 * i) / 4, w, h * 0.15 + 1); });
      c.fillStyle = P.paper; c.beginPath(); c.arc(w * 0.5, h * 0.6, h * 0.22, Math.PI, 0); c.fill();
      for (let i = 0; i < 3; i++) { c.fillStyle = P.plum; c.fillRect(w * 0.28, h * (0.45 + i * 0.05), w * 0.44, h * 0.012); }
      poly(c, [[0, h], [0, h * 0.62], [w * 0.25, h * 0.5], [w * 0.55, h * 0.66], [w * 0.8, h * 0.55], [w, h * 0.62], [w, h]], P.teal);
      poly(c, [[0, h], [0, h * 0.78], [w * 0.35, h * 0.68], [w * 0.7, h * 0.8], [w, h * 0.72], [w, h]], P.blue);
      for (let i = 0; i < 7; i++) { const x = w * (0.08 + i * 0.13), y = h * (0.82 + (i % 2) * 0.05); poly(c, [[x, y - h * 0.08], [x - w * 0.02, y], [x + w * 0.02, y]], P.green); }
    },
    // barca a vela
    (c, w, h) => {
      c.fillStyle = P.sky; c.fillRect(0, 0, w, h * 0.55);
      c.fillStyle = P.paper; for (const [x, y, r] of [[0.15, 0.15, 0.05], [0.22, 0.17, 0.07], [0.3, 0.15, 0.045], [0.7, 0.25, 0.05], [0.78, 0.23, 0.06]]) { c.beginPath(); c.arc(w * x, h * y, h * r, 0, 7); c.fill(); }
      c.fillStyle = P.mustard; c.beginPath(); c.arc(w * 0.85, h * 0.1, h * 0.07, 0, 7); c.fill();
      for (let i = 0; i < 5; i++) { c.fillStyle = i % 2 ? P.teal : P.blue; c.fillRect(0, h * (0.55 + i * 0.09), w, h * 0.09 + 1); }
      poly(c, [[w * 0.36, h * 0.66], [w * 0.64, h * 0.66], [w * 0.58, h * 0.74], [w * 0.42, h * 0.74]], P.tomato);
      c.fillStyle = P.ink; c.fillRect(w * 0.495, h * 0.2, w * 0.01, h * 0.46);
      poly(c, [[w * 0.51, h * 0.22], [w * 0.51, h * 0.63], [w * 0.66, h * 0.63]], P.paper);
      poly(c, [[w * 0.49, h * 0.3], [w * 0.49, h * 0.63], [w * 0.38, h * 0.63]], P.sand);
      c.fillStyle = 'rgba(247,241,227,.6)'; for (let i = 0; i < 9; i++) c.fillRect(w * ((i * 0.137) % 1), h * (0.6 + ((i * 0.31) % 0.4)), w * 0.06, h * 0.008);
    },
    // montagne e luna
    (c, w, h) => {
      c.fillStyle = P.blue; c.fillRect(0, 0, w, h);
      c.fillStyle = P.paper; c.beginPath(); c.arc(w * 0.72, h * 0.25, h * 0.12, 0, 7); c.fill();
      c.fillStyle = P.blue; c.beginPath(); c.arc(w * 0.76, h * 0.22, h * 0.1, 0, 7); c.fill();
      c.fillStyle = P.mustard; for (let i = 0; i < 30; i++) c.fillRect(w * ((i * 0.377) % 1), h * ((i * 0.193) % 0.45), 3, 3);
      poly(c, [[0, h], [w * 0.22, h * 0.38], [w * 0.4, h * 0.62], [w * 0.58, h * 0.32], [w * 0.85, h * 0.66], [w, h * 0.5], [w, h]], P.teal);
      poly(c, [[w * 0.22, h * 0.38], [w * 0.17, h * 0.47], [w * 0.21, h * 0.45], [w * 0.25, h * 0.49], [w * 0.28, h * 0.46]], P.paper);
      poly(c, [[w * 0.58, h * 0.32], [w * 0.52, h * 0.42], [w * 0.57, h * 0.4], [w * 0.61, h * 0.44], [w * 0.65, h * 0.41]], P.paper);
      poly(c, [[0, h], [0, h * 0.78], [w * 0.3, h * 0.66], [w * 0.62, h * 0.82], [w, h * 0.7], [w, h]], P.ink);
      c.fillStyle = P.green; for (let i = 0; i < 12; i++) { const x = w * (0.04 + i * 0.085); poly(c, [[x, h * 0.8], [x - w * 0.025, h * 0.92], [x + w * 0.025, h * 0.92]], P.green); }
    },
    // città di notte
    (c, w, h) => {
      c.fillStyle = P.plum; c.fillRect(0, 0, w, h); c.fillStyle = P.tomato; c.fillRect(0, h * 0.45, w, h * 0.2);
      c.fillStyle = P.mustard; c.beginPath(); c.arc(w * 0.2, h * 0.3, h * 0.1, 0, 7); c.fill();
      let x = 0, k = 0;
      while (x < w) { const bw = w * (0.06 + ((k * 0.37) % 0.06)), bh = h * (0.3 + ((k * 0.53) % 0.35)); c.fillStyle = k % 2 ? P.blue : P.ink; c.fillRect(x, h - bh, bw, bh);
        c.fillStyle = P.mustard; for (let yy = h - bh + h * 0.04; yy < h - h * 0.05; yy += h * 0.06) for (let xx = x + bw * 0.2; xx < x + bw * 0.8; xx += bw * 0.3) if (((xx + yy) | 0) % 3) c.fillRect(xx, yy, bw * 0.12, h * 0.025);
        x += bw + w * 0.01; k++; }
      c.fillStyle = P.teal; c.fillRect(0, h * 0.94, w, h * 0.06);
    },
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
    ctx.fillStyle = P.paper; ctx.fillRect(0, 0, W, H); ctx.fillStyle = 'rgba(35,32,28,.05)'; for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 1);
    const { ox, oy, pw, ph, cs, rot } = geo;
    // campo libero: blu ardesia a tratteggio diagonale, cornice con ombra da stampa
    ctx.fillStyle = P.ink; ctx.fillRect(ox + 6, oy + 6, pw, ph);
    ctx.fillStyle = P.navy; ctx.fillRect(ox, oy, pw, ph);
    ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, pw, ph); ctx.clip(); ctx.strokeStyle = 'rgba(247,241,227,.06)'; ctx.lineWidth = 2; for (let d = -ph; d < pw; d += 10) { ctx.beginPath(); ctx.moveTo(ox + d, oy + ph); ctx.lineTo(ox + d + ph, oy); ctx.stroke(); } ctx.restore();
    // area conquistata: maschera in scala 1:1 con la griglia, sopra il quadro
    if (!G.maskCanvas || G.maskDirty) {
      const m = G.maskCanvas || (G.maskCanvas = makeCanvas(GW, GH)), mc = m.getContext('2d'), img = mc.createImageData(GW, GH);
      for (let i = 0; i < GW * GH; i++) if (G.g[i] === OWN) img.data[i * 4 + 3] = 255;
      mc.putImageData(img, 0, 0); G.maskDirty = false;
    }
    const art = sprite(`acart${G.art}`, 600, 390, ARTS[G.art]);
    const tmp = sprite(`actmp`, Math.round(pw * PP.dpr), Math.round(ph * PP.dpr), () => {});
    const tc = tmp.getContext('2d'); tc.setTransform(1, 0, 0, 1, 0, 0); tc.clearRect(0, 0, tmp.width, tmp.height);
    const sx = tmp.width / pw; tc.scale(sx, sx);
    tc.imageSmoothingEnabled = false;
    if (rot) { tc.save(); tc.translate(pw, 0); tc.rotate(Math.PI / 2); tc.drawImage(G.maskCanvas, 0, 0, ph, pw); tc.restore(); } else tc.drawImage(G.maskCanvas, 0, 0, pw, ph);
    tc.globalCompositeOperation = 'source-in'; tc.imageSmoothingEnabled = true;
    tc.drawImage(art, 0, 0, pw, ph);
    tc.globalCompositeOperation = 'source-over';
    ctx.drawImage(tmp, ox, oy, pw, ph);
    if (G.fillFlash > 0) { ctx.globalAlpha = G.fillFlash * 1.5; ctx.fillStyle = P.paper; ctx.fillRect(ox, oy, pw, ph); ctx.globalAlpha = 1; }
    // bordo conquistato: filo crema
    ctx.fillStyle = P.paper;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (G.g[y * GW + x] === OWN && isEdge(x, y)) { const p = cellPx(x, y); ctx.fillRect(p.x - cs / 2 - 0.3, p.y - cs / 2 - 0.3, cs + 0.6, cs + 0.6); }
    // scia
    ctx.fillStyle = P.tomato; for (const [x, y] of G.trail) { const p = cellPx(x, y); ctx.fillRect(p.x - cs * 0.6, p.y - cs * 0.6, cs * 1.2, cs * 1.2); }
    // groviglio: linee colorate con scia
    for (const q of G.tangles) q.hist.forEach((h, k) => {
      const a = cellPx(h[0], h[1]), b = cellPx(h[2], h[3]); ctx.strokeStyle = [P.mustard, P.tomato, P.teal][(k + Math.floor(PP.time * 6)) % 3]; ctx.globalAlpha = 1 - k / 10; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.globalAlpha = 1;
    });
    // scintille
    for (const s of G.sparks) { const p = cellPx(s.x, s.y); ctx.fillStyle = P.mustard; ctx.beginPath(); ctx.arc(p.x, p.y, cs * 1.4, 0, 7); ctx.fill(); ctx.strokeStyle = P.mustard; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; for (let k = 0; k < 4; k++) { const a = PP.time * 12 + k * 1.57; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(a) * cs * 2.4, p.y + Math.sin(a) * cs * 2.4); ctx.stroke(); } }
    // giocatore: diamante
    if (!G.dead || Math.floor(G.dead * 12) % 2) { const p = cellPx(G.px, G.py), r = Math.max(5, cs * 2.2); ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.PI / 4); ctx.fillStyle = P.ink; ctx.fillRect(-r / 2 - 2, -r / 2 - 2, r + 4, r + 4); ctx.fillStyle = G.drawing ? P.tomato : P.teal; ctx.fillRect(-r / 2, -r / 2, r, r); ctx.fillStyle = P.paper; ctx.fillRect(-r / 5, -r / 5, r / 2.5, r / 2.5); ctx.restore(); }
    ctx.strokeStyle = P.ink; ctx.lineWidth = 3; ctx.strokeRect(ox - 1.5, oy - 1.5, pw + 3, ph + 3);
    // HUD
    PP.text(`${G.score}`, 14, 26, 22, P.ink, 'left', 900); PP.text(`LEVEL ${G.lv + 1}`, 14, 46, 11, P.tomato, 'left', 800);
    const bw = Math.min(220, W - 230), bx = W / 2 - bw / 2;
    if (bw > 60) { ctx.fillStyle = P.ink; ctx.fillRect(bx - 2, 22, bw + 4, 14); ctx.fillStyle = P.sand; ctx.fillRect(bx, 24, bw, 10); ctx.fillStyle = P.teal; ctx.fillRect(bx, 24, bw * clamp(G.pct / TARGET, 0, 1), 10); PP.text(`${Math.round(G.pct * 100)}% of 75%`, W / 2, 48, 11, P.ink, 'center', 800); }
    for (let i = 0; i < G.lives; i++) { ctx.save(); ctx.translate(W < 560 ? 20 + i * 18 : W - 130 - i * 18, W < 560 ? 64 : 30); ctx.rotate(Math.PI / 4); ctx.fillStyle = P.ink; ctx.fillRect(-6, -6, 12, 12); ctx.fillStyle = P.teal; ctx.fillRect(-4, -4, 8, 8); ctx.restore(); }
    if (G.msgT > 0) { ctx.globalAlpha = clamp(G.msgT, 0, 1); PP.text(G.msg, W / 2 + 3, oy + ph / 2 + 3, 36, P.ink, 'center', 900); PP.text(G.msg, W / 2, oy + ph / 2, 36, P.mustard, 'center', 900); ctx.globalAlpha = 1; }
    if (G.pct < 0.02 && !G.drawing && !frozen && !auto) PP.text(W < 620 ? 'Swipe to move · leave the edge, come back to claim' : 'Swipe or use arrows to move · leave the edge to draw, return to claim', W / 2, H - 14, W < 620 ? 11 : 12, P.ink, 'center', 750);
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
    G.tangles.forEach((q, i) => { q.x = 70 + i * 10; q.y = 35; });
    rebuildMask(); G.msgT = 0;
    // una scia in corso
    G.px = 70; G.py = 59; let x = 70, y = 59; G.startCell = [70, 60]; G.drawing = true;
    for (let k = 0; k < (n === 2 ? 22 : 14); k++) { y--; G.g[y * GW + x] = TRAIL; G.trail.push([x, y]); } for (let k = 0; k < 16; k++) { x++; G.g[y * GW + x] = TRAIL; G.trail.push([x, y]); } G.px = x; G.py = y;
    G.sparks = [{ x: 0, y: 49, px: 0, py: 48, t: 0, cw: true }]; G.score = [0, 1240, 6830, 14200][n];
    for (let k = 0; k < 30; k++) for (const q of G.tangles) { q.a += 0.2; q.hist.unshift([q.x - Math.cos(q.a) * 8 + k * 0.1, q.y - Math.sin(q.a) * 5, q.x + Math.cos(q.a) * 8, q.y + Math.sin(q.a) * 5]); if (q.hist.length > 9) q.hist.pop(); }
    frozen = true;
  }
  function icon(c, S) {
    c.fillStyle = P.navy; c.fillRect(0, 0, S, S);
    c.save(); c.beginPath(); c.rect(0, S * 0.5, S * 0.55, S * 0.5); c.rect(S * 0.55, S * 0.75, S * 0.45, S * 0.25); c.clip(); ARTS[0](c, S, S); c.restore();
    c.fillStyle = P.paper; c.fillRect(0, S * 0.5 - 2, S * 0.55, 4); c.fillRect(S * 0.55 - 2, S * 0.5, 4, S * 0.25); c.fillRect(S * 0.55, S * 0.75 - 2, S * 0.45, 4);
    c.lineCap = 'round';
    for (let k = 0; k < 6; k++) { c.strokeStyle = [P.mustard, P.tomato, P.teal][k % 3]; c.globalAlpha = 1 - k / 7; c.lineWidth = S * 0.025; c.beginPath(); c.moveTo(S * (0.55 + k * 0.02), S * (0.15 + k * 0.03)); c.lineTo(S * (0.85 - k * 0.02), S * (0.4 - k * 0.02)); c.stroke(); }
    c.globalAlpha = 1;
    c.fillStyle = P.tomato; c.fillRect(S * 0.3, S * 0.25, S * 0.025, S * 0.25); c.fillRect(S * 0.3, S * 0.25, S * 0.15, S * 0.025);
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
