// ================================================================
//  AREA CLAIM — PewPlay
//  @bg #0a0a0f
//  @accent #1f9e89
//  Da soli (Classic / Relaxed): ritaglia il campo come nel classico
//  arcade. Parti dal bordo, traccia una linea nell'area libera e
//  chiudila tornando al bordo: la parte senza il groviglio diventa
//  tua e rivela un quadro. Conquista il 75% per passare.
//  Duello (vs computer, 2 giocatori, online): due giocatori sulla
//  stessa griglia, ognuno con la sua zona. Esci, lascia una scia,
//  torna a casa e l'area chiusa è tua. Chi taglia la scia dell'altro
//  lo elimina dal round; allo scadere del tempo vince chi ha più area.
//  Online: l'host fa da arbitro, l'altro manda solo le svolte.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand, randInt } = PP;
  const GAME_ID = 'area-claim';
  PP.id = GAME_ID;   // prefisso dei salvataggi già prima di PP.run

  const GW = 120, GH = 78, TARGET = 0.75;
  const FREE = 0, OWN = 1, TRAIL = 2;

  // che cosa si sta giocando: 'solo' | 'cpu' | 'duo' | 'online'
  let play = 'solo';
  let relaxed = false, level = 1, frozen = false;
  let G = null;
  const LEVELS = ['Easy', 'Normal', 'Hard'];

  // colori che seguono il tema del sito (chiaro / scuro)
  const THEMES = {
    dark: {
      bg: '#0a0a0f', field: '#1c1c27', edge: '#f2f2f7', frame: '#2c2c3a', text: '#f2f2f7', muted: '#a1a1b3', bar: '#252532', pill: '#14141d',
      tangle: ['#e9b44c', '#ff7a5c', '#2bc2a8'], chip: '#1d1d29', chipLine: '#34344a',
      zone: ['#1d6f63', '#8f3e32'], line: ['#3fd9be', '#ff8a6e'], onLine: '#0a0a0f',
      pingG: '#3ccf8e', pingY: '#e6b422', pingR: '#ff6b6f',
    },
    light: {
      bg: '#f7f7fa', field: '#e4e3ec', edge: '#161622', frame: '#cfcedb', text: '#161622', muted: '#5f5f73', bar: '#e2e1e8', pill: '#ffffff',
      tangle: ['#a8660a', '#d13f24', '#0f7a68'], chip: '#ffffff', chipLine: '#d6d5df',
      zone: ['#93d5c8', '#f2b3a6'], line: ['#0f7a68', '#c63d22'], onLine: '#ffffff',
      pingG: '#16794f', pingY: '#8a6100', pingR: '#c22f33',
    },
  };
  let C = THEMES.dark;
  function applyTheme() { C = THEMES[(window.PewPlayTheme && PewPlayTheme.get()) === 'light' ? 'light' : 'dark']; }
  applyTheme();
  window.addEventListener('pewplay-theme', applyTheme);

  const DIRS = { L: [-1, 0], R: [1, 0], U: [0, -1], D: [0, 1] };
  const OPP = { L: 'R', R: 'L', U: 'D', D: 'U' };
  const SIDE = { L: ['U', 'D'], R: ['U', 'D'], U: ['L', 'R'], D: ['L', 'R'] };

  // ════════════════════════════════════════════════
  //  SPAZIO SULLO SCHERMO
  //  Barra in alto, campo e (sul telefono) le croci direzionali in uno spazio
  //  riservato: si prova ogni disposizione, anche col campo ruotato, e si tiene
  //  quella che dà le celle più grandi.
  // ════════════════════════════════════════════════
  // spazio in alto per i pannelli HUD (in verticale il punteggio sta in seconda fila)
  const topR = () => (PP.W <= 640 ? 144 : PP.H <= 520 ? 90 : 104);
  const EDGE = 22, CTRL_SIDE = 28, CTRL_BOTTOM = 40, GAP = 14, FR = 6;
  let SAFE = { t: 0, r: 0, b: 0, l: 0 };
  function readSafe() {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(d);
    const cs = getComputedStyle(d);
    SAFE = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    d.remove();
  }
  let touchUI = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  function padCount() {
    if (!touchUI || PP.state === 'menu') return 0;
    return play === 'duo' ? 2 : 1;
  }
  function padR() { return clamp(Math.round(Math.min(PP.W, PP.H) * 0.12), 40, 54); }   // piccola e poco invasiva
  const dims = () => (play === 'solo' ? [GW, GH] : [DW, DH]);
  let padPlan = null, planKey = '';
  function plan() {
    const n = padCount();
    const key = `${n}|${PP.W}|${PP.H}|${play}`;
    if (padPlan && key === planKey) return padPlan;
    planKey = key;
    readSafe();
    const W = PP.W, H = PP.H, r = padR(), me = myIdx(), S = SAFE;
    const full = { x: S.l + EDGE, y: topR() + S.t, w: W - S.l - S.r - EDGE * 2, h: H - topR() - S.t - S.b - 18 };
    const cands = [];
    if (!n) cands.push({ area: full, pads: [] });
    else {
      const lab = n === 2 ? 22 : 0;                       // spazio per l'etichetta P1/P2 sopra la croce
      const left = rr => S.l + CTRL_SIDE + rr, right = rr => W - S.r - CTRL_SIDE - rr;
      const bottom = rr => H - S.b - CTRL_BOTTOM - rr;
      const above = (y, rr) => ({ ...full, h: y - rr - lab - GAP - full.y });
      const low = y => Math.max(topR() + S.t + r + lab + 8, y); // in orizzontale le croci stanno in basso, sotto i pollici
      if (n === 1) {
        cands.push({ area: above(bottom(r), r), pads: [{ who: me, x: W / 2, y: bottom(r), r }] });
        const ax = right(r) - r - GAP;
        cands.push({ area: { ...full, w: ax - full.x }, pads: [{ who: me, x: right(r), y: low(bottom(r)), r }] });
      } else {
        // tutte e due sotto: P1 a sinistra, P2 a destra
        const r2 = Math.min(r, Math.floor((W - S.l - S.r - CTRL_SIDE * 2 - 20) / 4));
        if (r2 >= 44) cands.push({ area: above(bottom(r2), r2), pads: [{ who: 0, x: left(r2), y: bottom(r2), r: r2 }, { who: 1, x: right(r2), y: bottom(r2), r: r2 }] });
        // ai due lati del campo
        const x0 = left(r) + r + GAP, x1 = right(r) - r - GAP;
        cands.push({ area: { ...full, x: x0, w: x1 - x0 }, pads: [{ who: 0, x: left(r), y: low(bottom(r)), r }, { who: 1, x: right(r), y: low(bottom(r)), r }] });
      }
    }
    const [gw0, gh0] = dims();
    let best = null;
    for (const c of cands) for (const rot of [false, true]) {
      const gw = rot ? gh0 : gw0, gh = rot ? gw0 : gh0;
      const cs = Math.min((c.area.w - FR * 2) / gw, (c.area.h - FR * 2) / gh);
      if (!best || cs > best.cs + 0.01) best = { ...c, rot, cs };
    }
    best.cs = Math.max(1, best.cs);
    padPlan = best;
    return best;
  }
  const pads = () => plan().pads;
  let geo = { rot: false, cs: 4, ox: 0, oy: 0, pw: 0, ph: 0, gh: GH };
  function layout() {
    const p = plan(), [gw0, gh0] = dims();
    const gw = p.rot ? gh0 : gw0, gh = p.rot ? gw0 : gh0, cs = p.cs;
    const pw = gw * cs, ph = gh * cs, A = p.area;
    geo = { rot: p.rot, cs, pw, ph, ox: A.x + (A.w - pw) / 2, oy: A.y + (A.h - ph) / 2, gh: gh0, W: PP.W, H: PP.H };
  }
  function cellPx(x, y) {
    if (geo.rot) return { x: geo.ox + (geo.gh - 1 - y + 0.5) * geo.cs, y: geo.oy + (x + 0.5) * geo.cs };
    return { x: geo.ox + (x + 0.5) * geo.cs, y: geo.oy + (y + 0.5) * geo.cs };
  }
  // direzione dello schermo → direzione sulla griglia (il campo può essere ruotato)
  function mapDir(d) { return geo.rot ? { L: 'D', R: 'U', U: 'L', D: 'R' }[d] : d; }
  function screenDir(d) { return geo.rot ? { D: 'L', U: 'R', L: 'U', R: 'D' }[d] : d; }
  function screenToCell(sx, sy) {
    const u = (sx - geo.ox) / geo.cs - 0.5, v = (sy - geo.oy) / geo.cs - 0.5;
    const c = geo.rot ? { x: Math.round(v), y: Math.round(geo.gh - 1 - u) } : { x: Math.round(u), y: Math.round(v) };
    return { x: clamp(c.x, 0, GW - 1), y: clamp(c.y, 0, GH - 1) };
  }
  function drawFrame(ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, PP.H);
    bg.addColorStop(0, C.bg); bg.addColorStop(1, C.frame);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, PP.W, PP.H);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
    PP.rr(geo.ox - FR, geo.oy - FR, geo.pw + FR * 2, geo.ph + FR * 2, 10); ctx.fillStyle = C.frame; ctx.fill();
    ctx.restore();
    ctx.fillStyle = C.field; ctx.fillRect(geo.ox, geo.oy, geo.pw, geo.ph);
    // griglia leggera sul campo libero, ogni 10 celle
    const [gw0, gh0] = dims(), step = geo.cs * 10;
    ctx.strokeStyle = C.frame; ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = geo.ox + step; x < geo.ox + geo.pw - 1; x += step) { ctx.moveTo(Math.round(x) + 0.5, geo.oy); ctx.lineTo(Math.round(x) + 0.5, geo.oy + geo.ph); }
    for (let y = geo.oy + step; y < geo.oy + geo.ph - 1; y += step) { ctx.moveTo(geo.ox, Math.round(y) + 0.5); ctx.lineTo(geo.ox + geo.pw, Math.round(y) + 0.5); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }

  // ════════════════════════════════════════════════
  //  DA SOLI (Classic / Relaxed)
  // ════════════════════════════════════════════════
  function newLevel(lv, keep) {
    const g = new Uint8Array(GW * GH);
    for (let x = 0; x < GW; x++) for (let y = 0; y < GH; y++) if (x === 0 || y === 0 || x === GW - 1 || y === GH - 1) g[y * GW + x] = OWN;
    const sp = (relaxed ? 0.8 : 1) + lv * 0.12;
    G = { lv, g, px: GW >> 1, py: GH - 1, dir: null, want: null, trail: [], drawing: false, startCell: null, lives: keep ? keep.lives : 3, score: keep ? keep.score : 0, pct: 0, moveT: 0,
      tangles: Array.from({ length: lv >= 4 ? 2 : 1 }, (_, i) => ({ x: GW * (0.35 + i * 0.3), y: GH * 0.4, vx: rand(-1, 1) * 18 * sp, vy: rand(-1, 1) * 14 * sp, a: rand(0, 7), va: rand(1.5, 3), len: 7, hist: [] })),
      sparks: [], sparkT: 2.5, maxSparks: relaxed ? 0 : Math.min(4, 1 + Math.floor(lv / 2)), dead: 0, msg: `Level ${lv + 1}`, msgT: 1.6, cleared: false, art: lv % ARTS.length, fx: [], over: false };
    G.mask = null; rebuildMask();
  }
  function startSolo() { newLevel(0); store.set('played', store.get('played', 0) + 1); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  const at = (x, y) => (x < 0 || y < 0 || x >= GW || y >= GH ? -1 : G.g[y * GW + x]);
  function isEdge(x, y) { if (at(x, y) !== OWN) return false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(x + dx, y + dy) === FREE) return true; return false; }

  function close() {
    for (const [x, y] of G.trail) G.g[y * GW + x] = OWN;
    // riempimento a partire dai nemici: ciò che non raggiungono diventa nostro
    const seen = new Uint8Array(GW * GH), st = [];
    for (const q of G.tangles) { const i = (q.y | 0) * GW + (q.x | 0); if (G.g[i] === FREE && !seen[i]) { seen[i] = 1; st.push(i); } }
    while (st.length) { const i = st.pop(), x = i % GW; for (const j of [i - 1, i + 1, i - GW, i + GW]) { if (j < 0 || j >= GW * GH || (j % GW === 0 && x === GW - 1) || (x === 0 && j === i - 1)) continue; if (!seen[j] && G.g[j] === FREE) { seen[j] = 1; st.push(j); } } }
    let gained = 0;
    for (let i = 0; i < GW * GH; i++) if (G.g[i] === FREE && !seen[i]) { G.g[i] = OWN; gained++; }
    gained += G.trail.length;
    G.score += Math.round(gained * (1 + G.lv * 0.25)); G.trail = []; G.drawing = false;
    sfx.tone(520, 0.08, 'triangle', 0.1); sfx.tone(780, 0.14, 'triangle', 0.08); sfx.noise(0.15, 0.05, 2400);
    rebuildMask(); G.fillFlash = 0.4;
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
    if (!relaxed) G.lives--;
    G.dead = 1; G.tapGoal = null; sfx.noise(0.5, 0.2, 300); sfx.tone(140, 0.4, 'sawtooth', 0.08);
    const p = cellPx(G.px, G.py);
    PP.burst(p.x, p.y, [P.tomato, P.mustard, P.ink], 30, 260, 3, 0.8, 0);
    if (G.trail.length) { for (const [x, y] of G.trail) G.g[y * GW + x] = FREE; [G.px, G.py] = G.startCell; }
    G.trail = []; G.drawing = false; G.dir = null; G.want = null;
    G.sparks = []; G.sparkT = 3;
    if (G.lives <= 0) { G.over = true; finish(); }
  }
  function finish() {
    const best = store.get('best', 0), rec = G.score > best; if (rec) store.set('best', G.score);
    store.set('maxLv', Math.max(store.get('maxLv', 0), G.lv + 1));
    PP.over(rec && best > 0 ? 'New high score' : 'Game over', `${fmt(G.score)} points · level ${G.lv + 1}\nBest: ${fmt(Math.max(best, G.score))}`, 900);
  }

  function stepPlayer() {
    const d = G.want || G.dir; if (!d) return;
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
  // tocco: il giocatore va verso il punto toccato e si ferma lì se è sul bordo
  function tapReached() {
    const t = G.tapGoal, d = G.dir; if (!t || !d || G.drawing) return;
    if ((d === 'R' && G.px >= t.x) || (d === 'L' && G.px <= t.x) || (d === 'D' && G.py >= t.y) || (d === 'U' && G.py <= t.y)) { G.dir = null; G.want = null; G.tapGoal = null; }
  }
  function lineCells(x0, y0, x1, y1, fn) { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 1; for (let k = 0; k <= n; k++) { const t = k / n; if (fn(Math.round(lerp(x0, x1, t)), Math.round(lerp(y0, y1, t)))) return true; } return false; }
  function updateSolo(dt) {
    if (!G) return;
    G.msgT -= dt; G.dead = Math.max(0, G.dead - dt); G.fillFlash = Math.max(0, (G.fillFlash || 0) - dt);
    if (frozen || G.over) return;
    if (G.cleared) { G.clearT += dt; if (G.clearT > 2.4) newLevel(G.lv + 1, G); return; }
    dt = Math.min(dt, 1 / 30);
    G.moveT += dt * (G.drawing ? 34 : 46);
    while (G.moveT >= 1) { G.moveT -= 1; if (G.want) G.dir = G.want; stepPlayer(); tapReached(); if (G.cleared || G.dead) break; }
    for (const q of G.tangles) {
      q.a += q.va * dt; if (Math.random() < dt * 0.6) { q.vx += rand(-8, 8); q.vy += rand(-8, 8); q.len = clamp(q.len + rand(-2, 2), 4, 12); }
      const sp = Math.hypot(q.vx, q.vy), maxS = 22 + G.lv * 2.5; if (sp > maxS) { q.vx *= maxS / sp; q.vy *= maxS / sp; } if (sp < 8) { q.vx *= 1.2; q.vy *= 1.2; }
      let nx = q.x + q.vx * dt, ny = q.y + q.vy * dt;
      if (at(nx | 0, q.y | 0) !== FREE && at(nx | 0, q.y | 0) !== TRAIL) { q.vx = -q.vx; nx = q.x; }
      if (at(nx | 0, ny | 0) !== FREE && at(nx | 0, ny | 0) !== TRAIL) { q.vy = -q.vy; ny = q.y; }
      q.x = nx; q.y = ny;
      const ex = Math.cos(q.a) * q.len, ey = Math.sin(q.a) * q.len * 0.7;
      q.hist.unshift([q.x - ex, q.y - ey, q.x + ex, q.y + ey]); if (q.hist.length > 9) q.hist.pop();
      if (G.drawing && lineCells(q.x - ex, q.y - ey, q.x + ex, q.y + ey, (x, y) => at(x, y) === TRAIL || (x === G.px && y === G.py))) { die(); return; }
      if (lineCells(q.x - ex, q.y - ey, q.x + ex, q.y + ey, (x, y) => at(x, y) === OWN)) q.len = Math.max(3, q.len - dt * 20);
    }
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
    }
  }

  // ── ARTE DA RIVELARE: manifesti piatti in stile stampa, solo forme e colori pieni ──
  const P = { ink: '#23201c', paper: '#f7f1e3', mustard: '#e9b44c', teal: '#1f9e89', tomato: '#e8553d', sky: '#8fc6d8', navy: '#171724', blue: '#4f7cac', sand: '#e6caa0', green: '#5e8c4a', plum: '#7b3f61' };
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
      for (let i = 0; i < 12; i++) { const x = w * (0.04 + i * 0.085); poly(c, [[x, h * 0.8], [x - w * 0.025, h * 0.92], [x + w * 0.025, h * 0.92]], P.green); }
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

  function drawSolo(ctx, W) {
    drawFrame(ctx);
    const { ox, oy, pw, ph, cs, rot } = geo;
    if (!G.maskCanvas || G.maskDirty) {
      const m = G.maskCanvas || (G.maskCanvas = makeCanvas(GW, GH)), mc = m.getContext('2d'), img = mc.createImageData(GW, GH);
      for (let i = 0; i < GW * GH; i++) { const x = i % GW, y = (i / GW) | 0; if (G.g[i] === OWN && x > 0 && y > 0 && x < GW - 1 && y < GH - 1) img.data[i * 4 + 3] = 255; }
      mc.putImageData(img, 0, 0); G.maskDirty = false;
    }
    const art = sprite(`acart${G.art}`, 600, 390, ARTS[G.art]);
    const tmp = sprite('actmp', Math.max(1, Math.round(pw * PP.dpr)), Math.max(1, Math.round(ph * PP.dpr)), () => {});
    const tc = tmp.getContext('2d'); tc.setTransform(1, 0, 0, 1, 0, 0); tc.clearRect(0, 0, tmp.width, tmp.height);
    const sx = tmp.width / pw; tc.scale(sx, sx);
    tc.imageSmoothingEnabled = false;
    if (rot) { tc.save(); tc.translate(pw, 0); tc.rotate(Math.PI / 2); tc.drawImage(G.maskCanvas, 0, 0, ph, pw); tc.restore(); } else tc.drawImage(G.maskCanvas, 0, 0, pw, ph);
    tc.globalCompositeOperation = 'source-in'; tc.imageSmoothingEnabled = true;
    tc.drawImage(art, 0, 0, pw, ph);
    tc.globalCompositeOperation = 'source-over';
    ctx.drawImage(tmp, ox, oy, pw, ph);
    if (G.fillFlash > 0) { ctx.globalAlpha = G.fillFlash * 1.5; ctx.fillStyle = P.paper; ctx.fillRect(ox, oy, pw, ph); ctx.globalAlpha = 1; }
    // bordo conquistato: filo sottile del colore del testo
    ctx.fillStyle = C.edge;
    const lw = Math.max(2, Math.min(3, cs * 0.45)), hw = lw / 2;
    ctx.beginPath();
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (G.g[y * GW + x] === OWN && isEdge(x, y)) {
      const p = cellPx(x, y); ctx.rect(p.x - hw, p.y - hw, lw, lw);
      for (const [nx, ny] of [[x + 1, y], [x, y + 1]]) if (at(nx, ny) === OWN && isEdge(nx, ny)) { const q = cellPx(nx, ny); ctx.rect(Math.min(p.x, q.x) - hw, Math.min(p.y, q.y) - hw, Math.abs(q.x - p.x) + lw, Math.abs(q.y - p.y) + lw); }
    }
    ctx.fill('nonzero');
    ctx.fillStyle = P.tomato; for (const [x, y] of G.trail) { const p = cellPx(x, y); ctx.fillRect(p.x - cs * 0.6, p.y - cs * 0.6, cs * 1.2, cs * 1.2); }
    for (const q of G.tangles) q.hist.forEach((h, k) => {
      if (k > 4) return;
      const a = cellPx(h[0], h[1]), b = cellPx(h[2], h[3]); ctx.strokeStyle = C.tangle[(k + Math.floor(PP.time * 6)) % 3]; ctx.globalAlpha = 1 - k / 5; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.globalAlpha = 1;
    });
    for (const s of G.sparks) { const p = cellPx(s.x, s.y); ctx.fillStyle = P.mustard; ctx.beginPath(); ctx.arc(p.x, p.y, cs * 1.4, 0, 7); ctx.fill(); ctx.strokeStyle = P.mustard; ctx.lineWidth = 2.5; ctx.lineCap = 'round'; for (let k = 0; k < 4; k++) { const a = PP.time * 12 + k * 1.57; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(a) * cs * 2.4, p.y + Math.sin(a) * cs * 2.4); ctx.stroke(); } }
    if (!G.dead || Math.floor(G.dead * 12) % 2) { const p = cellPx(G.px, G.py), r = Math.max(7, cs * 2.2); ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.PI / 4); ctx.fillStyle = G.drawing ? P.tomato : P.teal; ctx.fillRect(-r / 2, -r / 2, r, r); ctx.fillStyle = P.paper; ctx.fillRect(-r / 5, -r / 5, r / 2.5, r / 2.5); ctx.restore(); }
    PP.drawFx();
    syncHud();
    if (G.msgT > 0) {
      ctx.globalAlpha = clamp(G.msgT, 0, 1);
      const fs = W < 500 ? 20 : 26; ctx.font = `800 ${fs}px ${PP.FONT}`; const mw = Math.min(pw - 16, ctx.measureText(G.msg).width + 36);
      const cx = ox + pw / 2, cy = oy + ph / 2;
      ctx.fillStyle = C.pill; PP.rr(cx - mw / 2, cy - fs, mw, fs * 2, 8); ctx.fill(); ctx.strokeStyle = C.frame; ctx.lineWidth = 1; ctx.stroke();
      PP.text(G.msg, cx, cy + 1, fs, C.text, 'center', 800); ctx.globalAlpha = 1;
    }
  }

  // ════════════════════════════════════════════════
  //  DUELLO (vs computer, 2 giocatori, online)
  //  own[i]: 0 libero, 1 zona di P1, 2 zona di P2
  //  tr[i]:  0 niente, 1 scia di P1, 2 scia di P2 (la testa fuori zona è scia)
  // ════════════════════════════════════════════════
  const DW = 44, DH = 30, N = DW * DH;
  const ROUND_TIME = 90, WIN_ROUNDS = 2, COUNTDOWN = 1.6, STEP = 0.1;
  let D = null;

  function makePlayer(i) {
    return { x: i ? DW - 9 : 8, y: i ? 7 : DH - 8, dir: i ? 'D' : 'U', queue: [], trail: [], start: null, alive: true, deadT: 0, area: 0, ai: null };
  }
  function newMatch() {
    D = { wins: [0, 0], round: 0, rid: (D ? D.rid : 0) + 1, over: -2 };
    newRound();
  }
  function newRound() {
    D.round++;
    D.rid = (D.rid || 0) + 1;
    D.own = new Uint8Array(N); D.tr = new Uint8Array(N);
    D.p = [makePlayer(0), makePlayer(1)];
    D.p.forEach((p, i) => { for (let y = p.y - 2; y <= p.y + 2; y++) for (let x = p.x - 2; x <= p.x + 2; x++) D.own[y * DW + x] = i + 1; });
    countAreas();
    D.k = 0; D.acc = 0; D.left = ROUND_TIME; D.cd = COUNTDOWN; D.end = null;
  }
  function countAreas() {
    let a = 0, b = 0;
    for (let i = 0; i < N; i++) { if (D.own[i] === 1) a++; else if (D.own[i] === 2) b++; }
    D.p[0].area = a; D.p[1].area = b;
  }
  const pct = i => Math.round((D.p[i].area / N) * 1000) / 10;
  const inb = (x, y) => x >= 0 && y >= 0 && x < DW && y < DH;
  function duelTurn(p, d) {
    const lastDir = p.queue.length ? p.queue[p.queue.length - 1] : p.dir;
    if (d === lastDir || d === OPP[lastDir]) return;
    if (p.queue.length < 3) p.queue.push(d);
  }

  // chiusura: la scia diventa zona e tutto ciò che resta chiuso dentro (anche la zona dell'altro) è tuo
  function duelClose(i) {
    const p = D.p[i], v = i + 1;
    for (const [x, y] of p.trail) { const id = y * DW + x; D.tr[id] = 0; D.own[id] = v; }
    p.trail = []; p.start = null;
    const seen = new Uint8Array(N), st = [];
    const seed = id => { if (!seen[id] && D.own[id] !== v) { seen[id] = 1; st.push(id); } };
    for (let x = 0; x < DW; x++) { seed(x); seed((DH - 1) * DW + x); }
    for (let y = 0; y < DH; y++) { seed(y * DW); seed(y * DW + DW - 1); }
    while (st.length) {
      const id = st.pop(), x = id % DW, y = (id / DW) | 0;
      if (x > 0) seed(id - 1); if (x < DW - 1) seed(id + 1); if (y > 0) seed(id - DW); if (y < DH - 1) seed(id + DW);
    }
    let gained = 0;
    for (let id = 0; id < N; id++) if (!seen[id] && D.own[id] !== v) { D.own[id] = v; gained++; }
    return gained;
  }

  function duelStep() {
    const S = D.p;
    if (play === 'cpu') aiChoose(1);
    const nx = S.map(p => { if (p.queue.length) p.dir = p.queue.shift(); const [dx, dy] = DIRS[p.dir]; return { x: p.x + dx, y: p.y + dy }; });
    const dies = [false, false], why = ['', ''];
    S.forEach((p, i) => {
      const n = nx[i];
      if (!inb(n.x, n.y)) { dies[i] = true; why[i] = 'out'; return; }
      const t = D.tr[n.y * DW + n.x];
      if (t === i + 1) { dies[i] = true; why[i] = 'self'; } else if (t === 2 - i) { dies[1 - i] = true; why[1 - i] = why[1 - i] || 'cut'; }
    });
    // testa contro testa (stessa cella, o i due che si passano attraverso): chi è a casa sua vince
    const same = nx[0].x === nx[1].x && nx[0].y === nx[1].y;
    const swap = nx[0].x === S[1].x && nx[0].y === S[1].y && nx[1].x === S[0].x && nx[1].y === S[0].y;
    if ((same || swap) && !dies[0] && !dies[1]) {
      const o = same ? D.own[nx[0].y * DW + nx[0].x] : 0;
      const out = [S[0].trail.length > 0, S[1].trail.length > 0];
      let lose = [true, true];
      if (o) lose = [o !== 1, o !== 2];
      else if (out[0] !== out[1]) lose = [out[0], out[1]];
      lose.forEach((l, i) => { if (l) { dies[i] = true; why[i] = 'crash'; } });
    }
    D.k++;
    S.forEach((p, i) => {
      if (dies[i]) { p.alive = false; p.deadT = 0; return; }
      const n = nx[i], id = n.y * DW + n.x;
      const wasX = p.x, wasY = p.y;
      p.x = n.x; p.y = n.y;
      if (D.own[id] === i + 1) {
        if (p.trail.length) {
          const g = duelClose(i);
          const c = cellPx(p.x, p.y);
          PP.burst(c.x, c.y, [C.line[colorOf(i)], '#ffffff'], 10 + Math.min(20, g >> 2), 150, 3, 0.5, 0);
          if (hearsOf(i)) { sfx.tone(520, 0.08, 'triangle', 0.1); sfx.tone(780, 0.14, 'triangle', 0.08); }
        }
      } else {
        if (!p.trail.length) p.start = [wasX, wasY];
        D.tr[id] = i + 1; p.trail.push([n.x, n.y]);
      }
    });
    countAreas();
    S.forEach((p, i) => { if (p.alive && !dies[i] && p.area === 0) { dies[i] = true; why[i] = 'zone'; p.alive = false; p.deadT = 0; } });
    if (dies[0] || dies[1]) {
      const w = dies[0] && dies[1] ? -1 : dies[0] ? 1 : 0;
      endRound(w, w < 0 ? why[0] : why[1 - w]);
    }
  }

  function endRound(w, why) {
    if (D.end) return;
    if (w >= 0) D.wins[w]++;
    D.end = { w, t: 0, why };
    roundFx();
  }
  function roundFx() {
    const w = D.end.w;
    PP.shake = D.end.why === 'time' ? 0 : 7;
    D.p.forEach((p, i) => {
      if (p.alive) return;
      const c = cellPx(p.x, p.y);
      PP.burst(c.x, c.y, [C.line[colorOf(i)], '#ffffff'], 30, 240, 4, 0.8, 0);
    });
    if (w < 0) sfx.noise(0.3, 0.25, 900);
    else if (play === 'duo' || isMine(w)) sfx.chord([523, 659, 784], 0.18, 'triangle', 0.14, 0.06);
    else { sfx.noise(0.3, 0.25, 900); sfx.lose(); }
  }

  // un round: conto alla rovescia → gioco → fine (pausa breve) → round successivo o fine partita
  function updateDuel(dt) {
    if (!D) return;
    for (const p of D.p) if (!p.alive) p.deadT += dt;
    if (D.over > -2 || frozen) return;
    if (D.end) {
      D.end.t += dt;
      if (D.end.t > 2.2) {
        if (D.wins[0] >= WIN_ROUNDS || D.wins[1] >= WIN_ROUNDS) { D.over = D.wins[0] > D.wins[1] ? 0 : 1; matchOver(); }
        else newRound();
        if (net && net.host) hostSend(true);
      }
      return;
    }
    if (D.cd > 0) { D.cd -= dt; if (D.cd <= 0) sfx.tone(880, 0.09, 'triangle', 0.12); return; }
    D.left -= dt;
    if (D.left <= 0) {
      D.left = 0;
      const a = D.p[0].area, b = D.p[1].area;
      endRound(a === b ? -1 : a > b ? 0 : 1, 'time');
      if (net && net.host) hostSend(true);
      return;
    }
    D.acc += dt;
    while (D.acc >= STEP && !D.end) { D.acc -= STEP; duelStep(); if (net && net.host) hostSend(true); }
  }

  // ── IA: esce a fare piccoli rettangoli e torna, scappa a casa se l'altro si avvicina
  //    alla sua scia, prova a tagliare la scia dell'altro quando è vicina.
  //    Livelli: grandezza dei giri, prontezza, raggio d'attacco ed errori. ──
  const AIL = [
    { depth: [2, 4], side: [3, 6], err: 0.05, margin: 0, react: 0.5, attack: 3, wary: 0 },
    { depth: [2, 5], side: [3, 8], err: 0.015, margin: 2, react: 0.85, attack: 7, wary: 6 },
    { depth: [3, 6], side: [4, 10], err: 0, margin: 3, react: 1, attack: 12, wary: 9 },
  ];
  function bfs(sources, pass) {
    const dist = new Int16Array(N).fill(-1), q = new Int32Array(N);
    let qh = 0, qt = 0;
    for (const id of sources) if (dist[id] < 0) { dist[id] = 0; q[qt++] = id; }
    while (qh < qt) {
      const id = q[qh++], x = id % DW, y = (id / DW) | 0, d = dist[id] + 1;
      const go = j => { if (dist[j] < 0 && pass(j)) { dist[j] = d; q[qt++] = j; } };
      if (x > 0) go(id - 1); if (x < DW - 1) go(id + 1); if (y > 0) go(id - DW); if (y < DH - 1) go(id + DW);
    }
    return dist;
  }
  function aiChoose(i) {
    const me = D.p[i], op = D.p[1 - i], v = i + 1, ov = 2 - i, L = AIL[level];
    if (!me.alive) return;
    const pass = j => D.tr[j] !== v;
    const homes = []; for (let id = 0; id < N; id++) if (D.own[id] === v) homes.push(id);
    const home = bfs(homes, pass);
    const opts = [];
    for (const d of ['U', 'R', 'D', 'L']) {
      if (d === OPP[me.dir]) continue;
      const [dx, dy] = DIRS[d], x = me.x + dx, y = me.y + dy;
      if (!inb(x, y) || D.tr[y * DW + x] === v) continue;
      const id = y * DW + x;
      // non andare a sbattere contro la testa dell'altro fuori casa
      const near = Math.abs(x - op.x) + Math.abs(y - op.y) <= 1 && D.own[id] !== v;
      opts.push({ d, id, x, y, near });
    }
    if (!opts.length) return;
    const outside = me.trail.length > 0;
    const pick = d => { if (d !== me.dir) me.queue = [d]; else me.queue = []; };
    const toward = dist => {
      let best = null;
      for (const o of opts) { const s = (dist[o.id] < 0 ? 999 : dist[o.id]) + (o.near && level ? 50 : 0) - (o.d === me.dir ? 0.1 : 0); if (!best || s < best.s) best = { ...o, s }; }
      return best;
    };
    if (Math.random() < L.err) { pick(PP.pick(opts).d); return; }
    const ai = me.ai || (me.ai = { phase: 'roam', n: randInt(1, 3) });
    // pericolo: l'altro può arrivare alla mia scia prima che io torni a casa
    let danger = false;
    if (outside && op.alive && Math.random() < L.react) {
      const opd = bfs([op.y * DW + op.x], j => D.tr[j] !== ov);
      let dOp = 999; for (const [x, y] of me.trail) { const dd = opd[y * DW + x]; if (dd >= 0 && dd < dOp) dOp = dd; }
      const myHome = home[me.y * DW + me.x];
      if (myHome >= 0 && dOp - myHome <= L.margin + 1) danger = true;
    }
    if (danger) { ai.phase = 'home'; const b = toward(home); if (b) pick(b.d); return; }
    // attacco: la scia dell'altro è vicina
    if (op.alive && op.trail.length) {
      const targets = op.trail.map(([x, y]) => y * DW + x);
      const tdist = bfs(targets, pass);
      const mine = tdist[me.y * DW + me.x];
      if (mine >= 0 && mine <= L.attack) {
        let safe = true;
        if (outside) {
          const opd = bfs([op.y * DW + op.x], j => D.tr[j] !== ov);
          for (const [x, y] of me.trail) { const dd = opd[y * DW + x]; if (dd >= 0 && dd <= mine) { safe = false; break; } }
        }
        if (safe) { const b = toward(tdist); if (b) { pick(b.d); return; } }
      }
    }
    // giro a rettangolo: esce dritto, fa un lato, torna a casa per la via più corta
    const straight = opts.find(o => o.d === me.dir && !o.near);
    const centerDir = (ds) => {
      const cand = opts.filter(o => ds.includes(o.d) && !o.near);
      if (!cand.length) return null;
      const sc = o => Math.abs(o.x - DW / 2) + Math.abs(o.y - DH / 2) - (level ? 0.6 * (Math.abs(o.x - op.x) + Math.abs(o.y - op.y)) : 0);
      cand.sort((a, b) => sc(a) - sc(b) + rand(-3, 3));
      return cand[0];
    };
    // l'altro è vicino: resta dentro la tua zona finché si allontana
    if (!outside && L.wary && Math.abs(me.x - op.x) + Math.abs(me.y - op.y) < L.wary) {
      const inside = opts.filter(o => D.own[o.id] === v && !o.near);
      if (inside.length) { pick((inside.find(o => o.d === me.dir) || PP.pick(inside)).d); ai.phase = 'roam'; ai.n = 0; return; }
    }
    if (!outside && ai.phase !== 'exit') {
      if (ai.phase !== 'roam') { ai.phase = 'roam'; ai.n = randInt(0, 3); }
      if (ai.n-- > 0 && straight) { pick(me.dir); return; }
      ai.phase = 'exit';
      const b = centerDir(['U', 'D', 'L', 'R']) || opts[0]; pick(b.d); return;
    }
    if (ai.phase === 'exit') {
      if (outside) {
        // giri più piccoli quando l'altro è vicino
        const far = Math.abs(me.x - op.x) + Math.abs(me.y - op.y);
        ai.phase = 'out'; ai.n = Math.min(randInt(L.depth[0], L.depth[1]), Math.max(1, Math.floor(far / 5)));
        ai.side = Math.min(randInt(L.side[0], L.side[1]), Math.max(2, Math.floor(far / 3)));
      }
      else { const b = straight || centerDir(SIDE[me.dir]) || opts[0]; pick(b.d); return; }
    }
    if (ai.phase === 'out') {
      if (ai.n-- > 0 && straight && inb(straight.x + DIRS[me.dir][0] * 2, straight.y + DIRS[me.dir][1] * 2)) { pick(me.dir); return; }
      ai.phase = 'side'; ai.n = ai.side || randInt(L.side[0], L.side[1]);
      const b = centerDir(SIDE[me.dir]); if (b) { pick(b.d); return; }
    }
    if (ai.phase === 'side') {
      if (ai.n-- > 0 && straight && inb(straight.x + DIRS[me.dir][0] * 2, straight.y + DIRS[me.dir][1] * 2)) { pick(me.dir); return; }
      ai.phase = 'home';
    }
    const b = toward(home); if (b) pick(b.d);
  }

  // ── chi è chi ──
  const myIdx = () => (play === 'online' && net && !net.host ? 1 : 0);
  const isMine = i => (play === 'online' ? i === myIdx() : play === 'cpu' ? i === 0 : false);
  const hearsOf = i => play === 'duo' || isMine(i);
  // online io ho sempre lo stesso colore (verde acqua)
  const colorOf = i => (play === 'online' && net && !net.host ? 1 - i : i);
  const ord = () => (play === 'online' && myIdx() === 1 ? [1, 0] : [0, 1]);   // "You" sempre per primo
  function pname(i) {
    if (play === 'duo') return `Player ${i + 1}`;
    if (play === 'cpu') return i === 0 ? 'You' : 'CPU';
    return i === myIdx() ? 'You' : 'Rival';
  }
  const scoreLine = () => ord().map(i => `${pname(i)} ${D.wins[i]}`).join(' · ');

  function matchOver() {
    PP.state = 'over';
    const w = D.over;
    let title;
    if (play === 'duo') title = `${pname(w)} wins the match!`;
    else title = isMine(w) ? 'You win the match!' : play === 'cpu' ? 'The computer wins' : 'Your rival wins';
    let txt = `Rounds: ${scoreLine()}`;
    if (play === 'cpu') {
      const st = store.get('duel-' + level, { w: 0, l: 0 });
      if (w === 0) st.w++; else st.l++;
      store.set('duel-' + level, st);
      txt += `\n${LEVELS[level]}: ${st.w} won · ${st.l} lost`;
    }
    if (play === 'duo' || isMine(w)) sfx.win(); else sfx.lose();
    setTimeout(() => {
      if (PP.state !== 'over') return;
      if (play === 'online') matchOverPanel('Match over', `${title}\n${txt}`);
      else PP.panel('Match over', `${title}\n${txt}`, [
        { label: 'Play again', primary: true, onClick: PP.restart },
        { label: 'Main menu', onClick: PP.showMain },
      ]);
    }, 600);
  }

  // ════════════════════════════════════════════════
  //  ONLINE
  //  L'host (P1) calcola tutto: passi, chiusure, round. L'ospite manda solo
  //  le sue svolte (messaggio affidabile) e disegna lo stato dell'host
  //  facendo scivolare le teste fino al passo successivo.
  // ════════════════════════════════════════════════
  let room = null, net = null;
  const NET_HZ_DIRECT = 60, NET_HZ = 30, WAIT_AFTER = 4000, GIVE_UP_AFTER = 15000;

  function startOnline(r) {
    room = r;
    play = 'online';
    net = {
      host: r.isHost, acc: 0, seq: 0, again: new Set(), last: null, lastSeen: performance.now(), waiting: false,
      mineSeq: 0, sentAt: {}, rtt: 0, peerSeq: 0, direct: !!r.direct, ended: false, hiddenAt: 0,
    };
    PP.clearFx();
    PP.hidePanel();
    document.getElementById('start').classList.add('hidden');
    PP.state = 'playing';
    frozen = false; swipes.clear(); padHeld.clear();
    D = null; newMatch();
    if (!net.host) D.rid = -1;        // aspetta lo stato dell'host
    if (net.host) r.markPlaying().catch(() => {});

    const onMine = d => {
      if (!net || !net.host || !d) return;
      if (typeof d.n === 'number') { if (d.n <= net.peerSeq) return; net.peerSeq = d.n; }
      heard();
      if (typeof d.e === 'number') rttSample(d.e);
    };
    const onTurn = d => {
      if (!net || !net.host || !d || !D || d.r !== D.rid || !DIRS[d.d]) return;
      heard();
      if (D.p[1].alive) duelTurn(D.p[1], d.d);
    };
    r.on('players-data', all => { for (const uid in all) if (uid !== r.uid && all[uid]) onMine(all[uid]); });
    r.on('state', s => { if (net && !net.host && s) guestState(s); });
    r.on('direct-message', m => {
      if (!net || !m) return;
      if (m.k === 's' && !net.host && m.s) guestState(m.s);
      else if (m.k === 'm' && net.host) onMine(m.d);
      else if (m.k === 't' && net.host) onTurn(m.d);
    });
    r.on('direct', open => { if (net) net.direct = open; });
    r.on('event', e => {
      if (!net) return;
      if (e.type === 'turn' && !e.mine) onTurn(e.d);
      if (e.type === 'again' && net.host) {
        net.again.add(e.from);
        if (net.again.size >= 2) { net.again.clear(); PP.hidePanel(); PP.state = 'playing'; newMatch(); hostSend(true); }
      }
    });
    r.on('player-left', () => leftAlone('Your rival left the match.'));
    r.on('closed', ev => { if (ev && ev.reason !== 'left') leftAlone('The match was closed.'); });
  }

  const arr = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).sort((a, b) => a - b).map(k => v[k]) : []);
  // zone in poche lettere: a/b/c = libero/P1/P2 seguito dalla lunghezza del tratto
  function packOwn() {
    let s = '', cur = D.own[0], n = 0;
    for (let i = 0; i <= N; i++) {
      const v = i < N ? D.own[i] : -1;
      if (v === cur) { n++; continue; }
      s += 'abc'[cur] + n; cur = v; n = 1;
    }
    return s;
  }
  function unpackOwn(s) {
    const out = new Uint8Array(N); let i = 0;
    const re = /([abc])(\d+)/g; let m;
    while ((m = re.exec(s)) && i < N) { const v = 'abc'.indexOf(m[1]); for (let k = 0; k < +m[2] && i < N; k++) out[i++] = v; }
    return out;
  }
  const packTrail = p => { if (!p.trail.length || !p.start) return []; const a = [p.start[0], p.start[1]]; for (const [x, y] of p.trail) a.push(x, y); return a; };
  function packState() {
    const S = D.p;
    return {
      n: net.seq, e: net.peerSeq, r: D.rid, k: D.k, ph: Math.round(clamp(D.acc / STEP, 0, 1) * 100),
      o: packOwn(), t0: packTrail(S[0]), t1: packTrail(S[1]),
      h: [S[0].x, S[0].y, S[1].x, S[1].y], d: S[0].dir + S[1].dir, a: [S[0].alive ? 1 : 0, S[1].alive ? 1 : 0],
      w: D.wins.slice(), rd: D.round, lf: Math.round(D.left * 10), cd: Math.round(Math.max(0, D.cd) * 10),
      en: D.end ? D.end.w : -9, ew: D.end ? D.end.why : '', ov: D.over,
    };
  }
  function hostSend(force) {
    if (!net || !room || !D) return;
    if (!force && performance.now() - (net.sentT || 0) < 1000 / (net.direct ? NET_HZ_DIRECT : NET_HZ)) return;
    net.sentT = performance.now();
    net.seq++;
    net.sentAt[net.seq % 128] = { n: net.seq, t: performance.now() };
    const st = packState();
    if (!room.sendDirect({ k: 's', s: st })) room.replaceState(st).catch(() => {});
    else if (net.seq % 30 === 0) room.replaceState(st).catch(() => {});
  }
  function guestState(s) {
    if (!s || typeof s.r !== 'number' || typeof s.o !== 'string') return;
    if (net.last && typeof s.n === 'number' && s.n <= net.last.n && s.n > net.last.n - 1000) return;
    net.last = s;
    heard();
    if (typeof s.e === 'number') rttSample(s.e);
    const newR = s.r !== D.rid;
    const prevEnd = D.end ? D.end.w : -9, prevOver = D.over;
    const myBefore = newR ? -1 : D.p[1].area;
    D.rid = s.r; D.round = s.rd; D.left = s.lf / 10; D.cd = s.cd / 10;
    D.own = unpackOwn(s.o);
    D.tr = new Uint8Array(N);
    const h = arr(s.h), al = arr(s.a), dd = String(s.d || 'UD');
    D.p.forEach((p, i) => {
      const t = arr(i ? s.t1 : s.t0);
      p.start = t.length >= 2 ? [t[0], t[1]] : null;
      p.trail = [];
      for (let k = 2; k + 1 < t.length; k += 2) { p.trail.push([t[k], t[k + 1]]); if (inb(t[k], t[k + 1])) D.tr[t[k + 1] * DW + t[k]] = i + 1; }
      p.x = h[i * 2] | 0; p.y = h[i * 2 + 1] | 0;
      p.dir = DIRS[dd[i]] ? dd[i] : p.dir;
      const alive = al[i] === 1;
      if (!alive && p.alive) p.deadT = 0;
      p.alive = alive;
    });
    countAreas();
    if (myBefore >= 0 && D.p[1].area > myBefore + 1 && !D.p[1].trail.length) {
      const c = cellPx(D.p[1].x, D.p[1].y);
      PP.burst(c.x, c.y, [C.line[colorOf(1)], '#ffffff'], 14, 150, 3, 0.5, 0);
      sfx.tone(520, 0.08, 'triangle', 0.1); sfx.tone(780, 0.14, 'triangle', 0.08);
    }
    const w = arr(s.w); D.wins = [w[0] || 0, w[1] || 0];
    if (s.k !== D.k) { D.k = s.k; net.phase = s.ph / 100; net.phaseAt = performance.now(); }
    if (s.en !== -9) {
      if (!D.end || newR) { D.end = { w: s.en, t: 0, why: s.ew || '' }; if (prevEnd === -9 || newR) roundFx(); }
    } else D.end = null;
    D.over = typeof s.ov === 'number' ? s.ov : -2;
    if (D.over > -2 && prevOver === -2 && !net.ended) { net.ended = true; matchOver(); }
    if (D.over === -2 && net.ended) { net.ended = false; PP.hidePanel(); PP.state = 'playing'; }
  }
  // l'ospite: tiene vivo il collegamento (battito per il ping) e manda le svolte
  function guestTick(dt) {
    net.acc += dt;
    if (net.acc >= 0.2) {
      net.acc = 0;
      net.mineSeq++;
      net.sentAt[net.mineSeq % 128] = { n: net.mineSeq, t: performance.now() };
      const mine = { n: net.mineSeq, e: net.last ? net.last.n : 0 };
      if (!room.sendDirect({ k: 'm', d: mine }) || net.mineSeq % 30 === 0) room.setMine(mine).catch(() => {});
    }
  }
  function guestTurn(d) {
    if (!D || D.rid < 0 || D.end || D.over > -2) return;
    const m = { r: D.rid, d };
    if (!room.sendDirect({ k: 't', d: m }, { reliable: true })) room.send('turn', m).catch(() => {});
  }
  function matchOverPanel(eyebrow, txt) {
    PP.panel(eyebrow, txt, [
      { label: 'Rematch', primary: true, onClick: askRematch },
      { label: 'Leave', onClick: () => { leaveOnline(); PP.showMain(); } },
    ]);
  }
  function askRematch() {
    if (!room) return;
    room.send('again', null).catch(() => {});
    PP.panel('Match over', 'Waiting for your rival…', [
      { label: 'Leave', onClick: () => { leaveOnline(); PP.showMain(); } },
    ]);
  }
  function rttSample(seq) {
    const rec = net.sentAt[seq % 128];
    if (!rec || rec.n !== seq || rec.used) return;
    rec.used = true;
    const ms = performance.now() - rec.t;
    if (ms > 0 && ms < 3000) net.rtt = net.rtt ? net.rtt * 0.85 + ms * 0.15 : ms;
  }
  function heard() {
    if (!net) return;
    net.lastSeen = performance.now();
    if (net.waiting) {
      net.waiting = false;
      if (net.restore) net.restore(); else PP.hidePanel();
    }
  }
  function watchdog() {
    if (!net) return;
    const silent = performance.now() - net.lastSeen;
    if (silent > GIVE_UP_AFTER) { leftAlone('Your rival lost the connection or closed the game.'); return; }
    if (silent > WAIT_AFTER && !net.waiting) {
      net.waiting = true;
      const wasOpen = PP.overlayOpen;
      const eyebrow = document.getElementById('ov-title').textContent, txt = document.getElementById('ov-text').textContent;
      net.restore = wasOpen && PP.state === 'over' ? () => matchOverPanel(eyebrow, txt) : null;
      PP.panel('Connection', 'Waiting for your rival…\nThe match ends if they do not come back.', [
        { label: 'Leave match', primary: true, onClick: () => { leaveOnline(); PP.showMain(); } },
      ]);
    }
  }
  function leftAlone(msg) {
    if (!net) return;
    leaveOnline();
    PP.state = 'over';
    PP.panel('Match over', msg, [{ label: 'Main menu', primary: true, onClick: PP.showMain }]);
  }
  function leaveOnline() {
    const r = room;
    net = null; room = null;
    if (r) r.leave().catch(() => {});
  }
  function onlinePause() {
    padHeld.clear(); swipes.clear();
    PP.panel('Online match', 'The match keeps running while this is open.', [
      { label: 'Back to the game', primary: true, onClick: () => PP.hidePanel() },
      { label: 'Leave match', onClick: () => { leaveOnline(); PP.showMain(); } },
    ]);
  }

  // ── DISEGNO DEL DUELLO ──
  function duelPhase() {
    if (!D || D.end || D.cd > 0 || D.over > -2 || frozen) return 0;
    if (play === 'online' && net && !net.host) {
      if (net.phaseAt === undefined) return 0;
      return clamp(net.phase + ((performance.now() - net.phaseAt) / 1000 + (net.rtt || 0) / 2000) / STEP, 0, 1);
    }
    return clamp(D.acc / STEP, 0, 1);
  }
  function runRect(ctx, x0, x1, y) {
    const a = cellPx(x0, y), b = cellPx(x1, y), h = geo.cs / 2;
    ctx.rect(Math.min(a.x, b.x) - h, Math.min(a.y, b.y) - h, Math.abs(b.x - a.x) + geo.cs + 0.4, Math.abs(b.y - a.y) + geo.cs + 0.4);
  }
  function headPos(p) {
    const c = cellPx(p.x, p.y), t = p.alive ? duelPhase() : 0;
    if (!t) return c;
    const [dx, dy] = DIRS[p.dir];
    if (!inb(p.x + dx, p.y + dy)) return c;
    const n = cellPx(p.x + dx, p.y + dy);
    return { x: lerp(c.x, n.x, t), y: lerp(c.y, n.y, t) };
  }
  function diamond(ctx, x, y, r, col) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = col; ctx.fillRect(-r / 2, -r / 2, r, r);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-r / 5, -r / 5, r / 2.5, r / 2.5);
    ctx.restore();
  }
  function drawDuel(ctx) {
    drawFrame(ctx);
    const cs = geo.cs;
    // zone: tratti per riga
    for (const v of [1, 2]) {
      ctx.fillStyle = C.zone[colorOf(v - 1)];
      ctx.beginPath();
      for (let y = 0; y < DH; y++) {
        let x0 = -1;
        for (let x = 0; x <= DW; x++) {
          const on = x < DW && D.own[y * DW + x] === v;
          if (on && x0 < 0) x0 = x;
          if (!on && x0 >= 0) { runRect(ctx, x0, x - 1, y); x0 = -1; }
        }
      }
      ctx.fill();
    }
    // scie: linea dalla cella di partenza fino alla testa
    const order = [0, 1].sort((a, b) => (isMine(a) ? 1 : 0) - (isMine(b) ? 1 : 0));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const i of order) {
      const p = D.p[i];
      if (!p.trail.length) continue;
      ctx.strokeStyle = C.line[colorOf(i)]; ctx.lineWidth = Math.max(3, cs * 0.6);
      ctx.globalAlpha = p.alive ? 1 : Math.max(0.3, 1 - p.deadT * 1.4);
      ctx.beginPath();
      const s = p.start ? cellPx(p.start[0], p.start[1]) : cellPx(p.trail[0][0], p.trail[0][1]);
      ctx.moveTo(s.x, s.y);
      for (const [x, y] of p.trail) { const c = cellPx(x, y); ctx.lineTo(c.x, c.y); }
      const hp = headPos(p); ctx.lineTo(hp.x, hp.y);
      ctx.stroke(); ctx.globalAlpha = 1;
    }
    for (const i of order) {
      const p = D.p[i], hp = headPos(p);
      if (!p.alive && Math.floor(p.deadT * 10) % 2) continue;
      diamond(ctx, hp.x, hp.y, Math.max(8, cs * 1.5), C.line[colorOf(i)]);
      if (D.cd > 0 || (D.k < 12 && !D.end)) chip(ctx, play === 'duo' ? `P${i + 1}` : pname(i), hp.x, hp.y - Math.max(16, cs * 1.8), C.line[colorOf(i)]);
    }
    PP.drawFx();
    syncHud();
    drawBanner(ctx);
  }
  function chip(ctx, label, x, y, color) {
    ctx.font = `800 12px ${PP.FONT}`;
    const w = ctx.measureText(label).width + 16;
    PP.rr(x - w / 2, y - 11, w, 22, 6); ctx.fillStyle = C.chip; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.stroke();
    PP.text(label, x, y + 1, 12, C.text, 'center', 800);
  }
  // HUD in pagina (come Beach Volley): modalità in alto a sinistra, punteggio
  // grande in alto al centro, ping mini in basso a sinistra solo online.
  const hudMode = document.getElementById('hud-mode'), hudName = document.getElementById('hud-mode-name'),
        hudSub = document.getElementById('hud-mode-sub'), sb = document.getElementById('scoreboard'),
        sbNL = document.getElementById('sb-name-l'), sbSL = document.getElementById('sb-score-l'),
        sbNR = document.getElementById('sb-name-r'), sbSR = document.getElementById('sb-score-r'),
        sbBig = document.getElementById('sb-mid-big'), sbSmall = document.getElementById('sb-mid-small'),
        claimFill = document.getElementById('claim-fill'),
        pingEl = document.getElementById('ping'), pingMs = document.getElementById('ping-ms');
  let hudCache = '';
  function syncHud() {
    const show = PP.state !== 'menu' && ((play === 'solo' && G) || (play !== 'solo' && D));
    hudMode.classList.toggle('hidden', !show);
    sb.classList.toggle('hidden', !show);
    const online = show && play === 'online' && net && net.rtt;
    pingEl.classList.toggle('hidden', !online);
    if (online) {
      const ms = Math.round(net.rtt);
      pingMs.textContent = ms + ' ms' + (net.direct ? ' · direct' : '');
      pingEl.className = ms <= 100 ? '' : ms <= 200 ? 'warn' : 'bad';
    }
    if (!show) return;
    let key;
    if (play === 'solo') {
      key = ['solo', relaxed, G.lv, G.score, G.lives, Math.round(G.pct * 1000)].join('|');
      if (key === hudCache) return; hudCache = key;
      hudName.textContent = relaxed ? 'Solo · Relaxed' : 'Solo · Classic';
      hudSub.innerHTML = relaxed ? 'No lives to lose · no sparks'
        : `<span class="lives">${'◆'.repeat(Math.max(0, G.lives))}</span> ${G.lives} ${G.lives === 1 ? 'life' : 'lives'}`;
      sbNL.textContent = 'Score'; sbSL.textContent = fmt(G.score);
      sbNR.textContent = 'Claimed'; sbSR.textContent = Math.round(G.pct * 100) + '%';
      sbBig.textContent = `Level ${G.lv + 1}`; sbSmall.textContent = 'Claim 75%';
      claimFill.style.width = Math.round(clamp(G.pct / TARGET, 0, 1) * 100) + '%';
      claimFill.style.background = '#1f9e89';
    } else {
      const secs = Math.ceil(D.left), tl = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
      const [i0, i1] = ord();
      key = [play, level, D.round, D.wins.join('-'), tl, pct(i0).toFixed(0), pct(i1).toFixed(0), pname(i0), pname(i1)].join('|');
      if (key === hudCache) return; hudCache = key;
      hudName.textContent = play === 'cpu' ? `vs Computer · ${LEVELS[level]}` : play === 'duo' ? '2 players' : 'Online duel';
      hudSub.textContent = `Round ${D.round} · rounds ${D.wins[i0]}–${D.wins[i1]} · first to 2`;
      sbNL.textContent = pname(i0); sbSL.textContent = pct(i0).toFixed(0) + '%';
      sbNR.textContent = pname(i1); sbSR.textContent = pct(i1).toFixed(0) + '%';
      sbBig.textContent = tl; sbSmall.textContent = `Round ${D.round} · land wins`;
      const tot = Math.max(1, D.p[i0].area + D.p[i1].area);
      claimFill.style.width = Math.round(D.p[i0].area / tot * 100) + '%';
      claimFill.style.background = colorOf(i0) === 0 ? '#1f9e89' : '#e8553d';
    }
  }
  function reasonText(loser, why) {
    const you = !(play === 'duo') && isMine(loser), n = pname(loser);
    if (why === 'cut') return you ? 'Your line was cut' : `${n}'s line was cut`;
    if (why === 'self') return you ? 'You crossed your own line' : `${n} crossed their own line`;
    if (why === 'out') return you ? 'You left the field' : `${n} left the field`;
    if (why === 'zone') return you ? 'You lost all your land' : `${n} lost all their land`;
    if (why === 'crash') return 'Head-on crash';
    return '';
  }
  function drawBanner(ctx) {
    if (D.over > -2) return;
    let msg = null, sub = '';
    if (D.end) {
      const w = D.end.w;
      if (w < 0) msg = D.end.why === 'time' ? 'Time is up: draw' : 'Draw!';
      else if (play === 'duo') msg = `${pname(w)} wins the round`;
      else msg = isMine(w) ? 'You win the round!' : play === 'cpu' ? 'The computer wins the round' : 'Your rival wins the round';
      if (D.end.why === 'time' && w >= 0) { msg = 'Time is up: ' + msg.charAt(0).toLowerCase() + msg.slice(1); sub = 'More land wins'; }
      else if (w >= 0) sub = reasonText(1 - w, D.end.why);
      else if (D.end.why === 'crash') sub = 'Head-on crash';
      else if (D.end.why) sub = 'Both out at the same time';
    } else if (D.cd > 0) msg = D.cd > 0.6 ? `Round ${D.round}` : 'Go!';
    if (!msg) return;
    ctx.font = `800 18px ${PP.FONT}`;
    let w = ctx.measureText(msg).width + 40;
    ctx.font = `700 13px ${PP.FONT}`;
    if (sub) w = Math.max(w, ctx.measureText(sub).width + 40);
    w = Math.min(geo.pw - 16, w);
    const hh = sub ? 66 : 48, cx = geo.ox + geo.pw / 2, cy = geo.oy + geo.ph / 2;
    PP.rr(cx - w / 2, cy - hh / 2, w, hh, 8); ctx.fillStyle = C.chip; ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = C.chipLine; ctx.stroke();
    let fs = 18; ctx.font = `800 ${fs}px ${PP.FONT}`;
    while (fs > 12 && ctx.measureText(msg).width > w - 20) { fs--; ctx.font = `800 ${fs}px ${PP.FONT}`; }
    PP.text(msg, cx, cy + (sub ? -10 : 1), fs, C.text, 'center', 800);
    if (sub) PP.text(sub, cx, cy + 15, 13, C.muted, 'center', 700);
  }

  // ── CROCI DIREZIONALI ──
  const padHeld = new Map();             // who → direzione premuta sullo schermo (per disegnarla)
  function drawPads(ctx) {
    for (const pd of pads()) {
      const c = C.line[play === 'solo' ? 0 : colorOf(pd.who)];
      const held = padHeld.get(pd.who);
      ctx.globalAlpha = held ? 0.92 : 0.42;   // poco invasiva a riposo
      PP.circle(pd.x, pd.y, pd.r, C.chip);
      ctx.lineWidth = 2; ctx.strokeStyle = play === 'duo' ? c : C.chipLine;
      ctx.beginPath(); ctx.arc(pd.x, pd.y, pd.r, 0, Math.PI * 2); ctx.stroke();
      for (const d of ['U', 'R', 'D', 'L']) {
        const [dx, dy] = DIRS[d];
        const on = held === d;
        const cx = pd.x + dx * pd.r * 0.58, cy = pd.y + dy * pd.r * 0.58;
        if (on) PP.circle(cx, cy, pd.r * 0.36, c);
        const a = pd.r * 0.2;
        ctx.fillStyle = on ? C.onLine : C.muted;
        ctx.beginPath();
        ctx.moveTo(cx + dx * a, cy + dy * a);
        ctx.lineTo(cx - dx * a * 0.6 - dy * a, cy - dy * a * 0.6 + dx * a);
        ctx.lineTo(cx - dx * a * 0.6 + dy * a, cy - dy * a * 0.6 - dx * a);
        ctx.closePath(); ctx.fill();
      }
      PP.circle(pd.x, pd.y, pd.r * 0.16, c);
      ctx.globalAlpha = 1;
      if (play === 'duo') chip(ctx, `P${pd.who + 1}`, pd.x, pd.y - pd.r - 16, c);
    }
  }

  function draw(ctx, W) {
    layout();
    if (PP.state === 'menu' || (play === 'solo' && !G) || (play !== 'solo' && !D)) { syncHud(); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, PP.W, PP.H); return; }
    if (play === 'solo') drawSolo(ctx, W); else drawDuel(ctx);
    drawPads(ctx);
  }

  // ════════════════════════════════════════════════
  //  INPUT
  // ════════════════════════════════════════════════
  const KM = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D', KeyA: 'L', KeyD: 'R', KeyW: 'U', KeyS: 'D' };
  // who: giocatore; d: direzione sulla griglia
  function steer(who, d) {
    if (!D || D.end || D.over > -2) return;
    if (play === 'online' && net && !net.host) { guestTurn(d); return; }
    const p = D.p[who];
    if (p && p.alive) duelTurn(p, d);
  }
  function soloPress(d) { if (!G) return; G.tapGoal = null; G.want = d; }
  function soloRelease() { if (G && !G.drawing) { G.want = null; G.dir = null; } }
  function keyDown(code) {
    const k = KM[code]; if (!k) return;
    if (play === 'solo') { soloPress(mapDir(k)); return; }
    let who = myIdx();
    if (play === 'duo') who = code.startsWith('Arrow') ? 1 : 0;
    steer(who, mapDir(k));
  }
  function keyUp(code) {
    if (play !== 'solo' || !G || !KM[code] || PP.state !== 'playing') return;
    if (G.want === mapDir(KM[code])) soloRelease();
  }
  const swipes = new Map();
  function padDir(pd, p) {
    const dx = p.x - pd.x, dy = p.y - pd.y;
    if (Math.hypot(dx, dy) < pd.r * 0.18) return null;
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U');
  }
  function padAt(p) { return pads().find(pd => Math.hypot(p.x - pd.x, p.y - pd.y) <= pd.r * 1.3); }
  function padPress(who, d) {
    padHeld.set(who, d);
    if (play === 'solo') soloPress(mapDir(d)); else steer(who, mapDir(d));
  }
  // in due sullo stesso schermo: metà sinistra P1, metà destra P2 (come le croci)
  const sideOf = p => (play === 'duo' ? (p.x < PP.W / 2 ? 0 : 1) : myIdx());
  function pointerDown(p) {
    if (p.type === 'touch' && !touchUI) { touchUI = true; padPlan = null; }
    const pd = padAt(p);
    if (pd) {
      const d = padDir(pd, p);
      swipes.set(p.id, { pad: pd, last: d });
      if (d) padPress(pd.who, d);
      return;
    }
    swipes.set(p.id, { x: p.x, y: p.y, sx: p.x, sy: p.y, who: sideOf(p), moved: false });
  }
  function pointerMove(p) {
    const sw = swipes.get(p.id);
    if (!sw) return;
    if (sw.pad) {
      const d = padDir(sw.pad, p);
      if (d && d !== sw.last) { sw.last = d; padPress(sw.pad.who, d); }
      return;
    }
    const dx = p.x - sw.x, dy = p.y - sw.y;
    if (Math.hypot(dx, dy) < (play === 'solo' ? 16 : 24)) return;
    const d = mapDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
    if (play === 'solo') soloPress(d); else steer(sw.who, d);
    sw.x = p.x; sw.y = p.y; sw.moved = true;   // più svolte nello stesso trascinamento
  }
  function pointerUp(p) {
    const sw = swipes.get(p.id);
    swipes.delete(p.id);
    if (!sw) return;
    if (sw.pad) {
      padHeld.delete(sw.pad.who);
      if (play === 'solo' && ![...swipes.values()].some(s => s.pad)) soloRelease();
      return;
    }
    if (play === 'solo') {
      if (!G) return;
      if (sw.moved) { soloRelease(); return; }
      // tocco: direzione verso il punto toccato, fermata sul punto se si è sul bordo
      const me = cellPx(G.px, G.py), dx = p.x - me.x, dy = p.y - me.y;
      if (Math.hypot(dx, dy) < geo.cs * 2) { G.tapGoal = null; soloRelease(); return; }
      G.want = mapDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
      G.tapGoal = screenToCell(p.x, p.y);
      return;
    }
    if (sw.moved || Math.hypot(p.x - sw.sx, p.y - sw.sy) >= 12 || !D) return;
    // tocco nel duello: gira verso il punto toccato, rispetto alla testa
    const pl = D.p[sw.who], h = cellPx(pl.x, pl.y), dx = p.x - h.x, dy = p.y - h.y;
    const sd = screenDir(pl.dir);
    const d = sd === 'L' || sd === 'R' ? (dy > 0 ? 'D' : 'U') : (dx > 0 ? 'R' : 'L');
    steer(sw.who, mapDir(d));
  }

  // ════════════════════════════════════════════════
  //  SCREENSHOT E PROVE
  // ════════════════════════════════════════════════
  function demo(n) {
    frozen = false;
    if (play !== 'solo') {
      // duello a metà round: due computer giocano per qualche secondo
      const keep = play; play = 'cpu';
      const lv = level; level = 2;
      D.cd = 0; D.round = 2; D.wins = [1, 0];
      for (let k = 0; k < 160 + n * 40; k++) {
        aiChoose(0); duelStep();
        if (D.end) { const w = D.wins.slice(), r = D.round; newRound(); D.wins = w; D.round = r; D.cd = 0; }
      }
      PP.clearFx();
      play = keep; level = lv; D.left = 47; D.acc = 0; D.wins = [1, 0]; D.round = 2; D.end = null; frozen = true;
      return;
    }
    newLevel(n - 1);
    const rects = [[[0, 50, 30, 28], [30, 60, 40, 18], [90, 0, 30, 20]], [[0, 0, 40, 40], [80, 40, 40, 38], [40, 60, 40, 18]], [[0, 0, 60, 30], [0, 30, 30, 48], [60, 50, 60, 28], [95, 0, 25, 50]]][(n - 1) % 3];
    for (const [x0, y0, w, h] of rects) for (let x = x0; x < x0 + w; x++) for (let y = y0; y < y0 + h; y++) G.g[y * GW + x] = OWN;
    G.tangles.forEach((q, i) => { q.x = 70 + i * 10; q.y = 35; });
    rebuildMask(); G.msgT = 0;
    G.px = 70; G.py = 59; let x = 70, y = 59; G.startCell = [70, 60]; G.drawing = true;
    for (let k = 0; k < (n === 2 ? 22 : 14); k++) { y--; G.g[y * GW + x] = TRAIL; G.trail.push([x, y]); } for (let k = 0; k < 16; k++) { x++; G.g[y * GW + x] = TRAIL; G.trail.push([x, y]); } G.px = x; G.py = y;
    G.sparks = [{ x: 0, y: 49, px: 0, py: 48, t: 0, cw: true }]; G.score = [0, 1240, 6830, 14200][n] || 0;
    for (let k = 0; k < 30; k++) for (const q of G.tangles) { q.a += 0.2; q.hist.unshift([q.x - Math.cos(q.a) * 8 + k * 0.1, q.y - Math.sin(q.a) * 5, q.x + Math.cos(q.a) * 8, q.y + Math.sin(q.a) * 5]); if (q.hist.length > 9) q.hist.pop(); }
    frozen = true;
  }

  // ════════════════════════════════════════════════
  //  SCHERMATA INIZIALE
  // ════════════════════════════════════════════════
  const recordEl = document.getElementById('record');
  const soloBtns = Array.from(document.querySelectorAll('[data-solo]'));
  const levelBtns = Array.from(document.querySelectorAll('[data-level]'));
  function paintMenu() {
    soloBtns.forEach(b => b.setAttribute('aria-pressed', String((b.dataset.solo === 'relaxed') === relaxed)));
    levelBtns.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.level) === level)));
    const parts = [];
    const b = store.get('best', 0);
    if (b) parts.push(`Classic best ${fmt(b)} · top level ${store.get('maxLv', 1)}`);
    const st = store.get('duel-' + level, { w: 0, l: 0 });
    if (st.w + st.l) parts.push(`vs ${LEVELS[level]}: ${st.w} won · ${st.l} lost`);
    recordEl.textContent = parts.join('  ·  ');
  }
  const onPick = (list, fn) => list.forEach(b => b.addEventListener('click', () => { b.blur(); sfx.click(); fn(b); paintMenu(); }));
  onPick(soloBtns, b => { relaxed = b.dataset.solo === 'relaxed'; store.set('relaxed', relaxed); });
  onPick(levelBtns, b => { level = Number(b.dataset.level); store.set('level', level); });
  const go = (id, opts) => document.getElementById(id).addEventListener('click', e => { e.currentTarget.blur(); PP.start(opts); });
  go('btn-solo', { play: 'solo' });
  go('btn-cpu', { play: 'cpu' });
  go('btn-duo', { play: 'duo' });
  document.getElementById('btn-online').addEventListener('click', e => {
    e.currentTarget.blur();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Area Claim', onReady: startOnline, onCancel: PP.showMain });
  });

  // chi tiene il gioco nascosto per 15 s esce dalla partita online
  document.addEventListener('visibilitychange', () => {
    if (!net) return;
    net.hiddenAt = document.hidden ? performance.now() : 0;
  });
  window.addEventListener('pagehide', () => leaveOnline());
  window.addEventListener('beforeunload', () => leaveOnline());

  const game = {
    id: GAME_ID,
    lastOpts: { play: 'solo' },
    menu() { leaveOnline(); if (play === 'online') play = 'solo'; swipes.clear(); padHeld.clear(); padPlan = null; paintMenu(); },
    pauseText() {
      if (play === 'solo') return `${fmt(G.score)} points · level ${G.lv + 1} · ${Math.round(G.pct * 100)}% claimed`;
      return `Round ${D.round} · rounds won: ${scoreLine()}`;
    },
    pause() {
      swipes.clear(); padHeld.clear();
      if (play === 'solo') soloRelease();
      if (play !== 'online') return false;
      onlinePause();
      return true;
    },
    init() {
      relaxed = !!store.get('relaxed', false);
      level = clamp(store.get('level', 1), 0, 2);
    },
    start(opts) {
      leaveOnline();
      frozen = false;
      if (opts && opts.play) { play = opts.play; game.lastOpts = opts; }
      swipes.clear(); padHeld.clear(); padPlan = null;
      if (play === 'solo') { D = null; startSolo(); }
      else { G = null; D = null; newMatch(); }
      layout();
    },
    resize() { padPlan = null; },
    update(dt) {
      if (play === 'solo') updateSolo(dt);
      else if (play === 'online') { if (net && net.host && !net.waiting) updateDuel(dt); }
      else updateDuel(dt);
    },
    tick(dt) {
      if (play !== 'online' || !net) return;
      if (net.hiddenAt && performance.now() - net.hiddenAt > 15000) {
        leaveOnline();
        PP.state = 'over';
        PP.panel('Match over', 'You were away too long and left the online match.', [{ label: 'Main menu', primary: true, onClick: PP.showMain }]);
        return;
      }
      if (net.host) {
        if (PP.state !== 'playing' || net.waiting) { for (const p of D.p) if (!p.alive) p.deadT += dt; }
        hostSend(false);
      } else {
        for (const p of D.p) if (!p.alive) p.deadT += dt;
        guestTick(dt);
      }
      watchdog();
    },
    draw, keyDown, keyUp, pointerDown, pointerMove, pointerUp, demo,
  };
  PP.run(game);
})();
