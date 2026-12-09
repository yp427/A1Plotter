// ---------- Fill patterns other than hatching ----------
// Each shape is rasterised into a distance field: for every cell inside the shape (minus shapes painted on top),
// the distance in mm to the nearest edge. "Inside with inset" is then just field >= inset, for any outline,
// holes and overlaps included. Patterns are drawn over the shape and clipped by the field.
const Patterns = (() => {
  const MAX_CELLS = 3.2e6;

  // ---- distance field ----
  // own / occ: {type:'rings'|'pieces', R:[[{x,y}]]}. Returns { sample(x,y), inside(x,y,d), bb, res, grid, W, H, x0, y0 }
  function field(own, occ, wantRes) {
    const G = new Fill.Region(own.type, own.R, 0.5);
    const bb = G.bb, pad = 2 * wantRes;
    let res = wantRes;
    const span = (bb.x1 - bb.x0 + 2 * pad) * (bb.y1 - bb.y0 + 2 * pad);
    if (span / (res * res) > MAX_CELLS) res = Math.sqrt(span / MAX_CELLS);
    const x0 = bb.x0 - pad, y0 = bb.y0 - pad;
    const W = Math.max(2, Math.ceil((bb.x1 - bb.x0 + 2 * pad) / res)), H = Math.max(2, Math.ceil((bb.y1 - bb.y0 + 2 * pad) / res));
    const ok = new Uint8Array(W * H);
    const O = occ.map(g => new Fill.Region(g.type, g.R, 0.5)).filter(r => r.bb.x0 <= bb.x1 && r.bb.x1 >= bb.x0 && r.bb.y0 <= bb.y1 && r.bb.y1 >= bb.y0);
    for (let j = 0; j < H; j++) {
      const y = y0 + (j + 0.5) * res, row = j * W;
      for (const [a, b] of G.intervals(y, 0)) {
        const i0 = Math.max(0, Math.ceil((a.x - x0) / res - 0.5)), i1 = Math.min(W - 1, Math.floor((b.x - x0) / res - 0.5));
        for (let i = i0; i <= i1; i++) ok[row + i] = 1;
      }
      for (const R of O) for (const [a, b] of R.intervals(y, 0)) {
        const i0 = Math.max(0, Math.ceil((a.x - x0) / res - 0.5)), i1 = Math.min(W - 1, Math.floor((b.x - x0) / res - 0.5));
        for (let i = i0; i <= i1; i++) ok[row + i] = 0;
      }
    }
    const d = edt(ok, W, H);
    const grid = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) grid[k] = ok[k] ? Math.sqrt(d[k]) * res - res / 2 : -res;
    const sample = (x, y) => {
      const fx = (x - x0) / res - 0.5, fy = (y - y0) / res - 0.5;
      const i = Math.floor(fx), j = Math.floor(fy);
      if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return -res;
      const u = fx - i, v = fy - j, k = j * W + i;
      return (grid[k] * (1 - u) + grid[k + 1] * u) * (1 - v) + (grid[k + W] * (1 - u) + grid[k + W + 1] * u) * v;
    };
    return { sample, inside: (x, y, ins) => sample(x, y) >= ins, bb, res, grid, W, H, x0, y0 };
  }
  // exact squared Euclidean distance transform (Felzenszwalb), in cells, to the nearest 0 cell
  function edt(ok, W, H) {
    const INF = 1e20, f = new Float64Array(Math.max(W, H)), out = new Float64Array(W * H);
    const v = new Int32Array(Math.max(W, H)), z = new Float64Array(Math.max(W, H) + 1), dd = new Float64Array(Math.max(W, H));
    const pass = n => {
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < n; q++) {
        let s;
        while (true) { s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); if (s <= z[k] && k > 0) k--; else break; }
        if (s <= z[k]) { v[0] = q; z[0] = -INF; z[1] = INF; k = 0; continue; }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; dd[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
    };
    for (let i = 0; i < W; i++) { for (let j = 0; j < H; j++) f[j] = ok[j * W + i] ? INF : 0; pass(H); for (let j = 0; j < H; j++) out[j * W + i] = dd[j]; }
    for (let j = 0; j < H; j++) { for (let i = 0; i < W; i++) f[i] = out[j * W + i]; pass(W); for (let i = 0; i < W; i++) out[j * W + i] = dd[i]; }
    return out;
  }

  // ---- helpers ----
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    if (dist(pts[0], pts.at(-1)) < 1e-9 && pts.length > 3) {     // closed loop: split at the farthest point
      let fi = 1, fd = -1; pts.forEach((p, i) => { const dd = dist(p, pts[0]); if (dd > fd) { fd = dd; fi = i; } });
      return [...simplify(pts.slice(0, fi + 1), tol).slice(0, -1), ...simplify(pts.slice(fi), tol)];
    }
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const st = [[0, pts.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = -1, mi = -1;
      const A = pts[a], B = pts[b], L = dist(A, B) || 1e-12;
      for (let i = a + 1; i < b; i++) { const P = pts[i], dd = Math.abs((B.x - A.x) * (A.y - P.y) - (A.x - P.x) * (B.y - A.y)) / L; if (dd > md) { md = dd; mi = i; } }
      if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  // clip a polyline to field >= ins: returns pieces. Long segments are walked in steps of the field resolution.
  function clip(pts, F, ins, minLen = 0) {
    const out = [], step = F.res * 0.7;
    let run = null;
    const isIn = p => F.sample(p.x, p.y) >= ins;
    const edge = (a, b) => {   // a inside, b outside: binary search the crossing
      let lo = 0, hi = 1;
      for (let k = 0; k < 10; k++) { const m = (lo + hi) / 2, q = { x: a.x + (b.x - a.x) * m, y: a.y + (b.y - a.y) * m }; if (isIn(q)) lo = m; else hi = m; }
      return { x: a.x + (b.x - a.x) * lo, y: a.y + (b.y - a.y) * lo };
    };
    const flush = () => { if (run && run.length > 1) { const s = simplify(run, F.res * 0.15); let L = 0; for (let i = 1; i < s.length; i++) L += dist(s[i - 1], s[i]); if (L >= minLen) out.push(s); } run = null; };
    let prev = pts[0], pin = isIn(prev);
    if (pin) run = [prev];
    for (let i = 1; i < pts.length; i++) {
      const b = pts[i], n = Math.max(1, Math.ceil(dist(prev, b) / step));
      let a = prev;
      for (let m = 1; m <= n; m++) {
        const q = m === n ? b : { x: prev.x + (b.x - prev.x) * m / n, y: prev.y + (b.y - prev.y) * m / n };
        const qin = isIn(q);
        if (qin && !pin) run = [edge(q, a)];
        if (!qin && pin) { run.push(edge(a, q)); flush(); }
        if (qin) run.push(q);
        a = q; pin = qin;
      }
      prev = b;
    }
    flush();
    return out;
  }
  // link pieces row by row (back and forth): the pen stays down if the join is short and stays inside the shape
  function linkRows(rows, F, maxD, oneWay) {
    const linkOk = (p, q) => { const n = Math.max(2, Math.ceil(dist(p, q) / (F.res * 0.7))); for (let i = 1; i < n; i++) { const t = i / n; if (F.sample(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t) < 0) return false; } return true; };
    if (oneWay || !(maxD > 0)) return rows.flat();
    const used = rows.map(r => r.map(() => false)), paths = [];
    let left = rows.reduce((s, r) => s + r.length, 0), r0 = 0, pos = null;
    while (left) {
      while (used[r0].every(Boolean)) r0++;
      let best = -1, bd = Infinity;
      rows[r0].forEach((pc, k) => { if (used[r0][k]) return; const dd = pos ? Math.min(dist(pos, pc[0]), dist(pos, pc.at(-1))) : pc[0].x; if (dd < bd) { bd = dd; best = k; } });
      let path = rows[r0][best].slice();
      if (pos && dist(pos, path.at(-1)) < dist(pos, path[0])) path.reverse();
      used[r0][best] = true; left--;
      for (let r = r0 + 1; r < rows.length; r++) {
        let pick = null;
        rows[r].forEach((pc, k) => {
          if (used[r][k]) return;
          for (const rev of [false, true]) { const e = rev ? pc.at(-1) : pc[0], dd = dist(path.at(-1), e); if (dd <= maxD && (!pick || dd < pick.dd) && linkOk(path.at(-1), e)) pick = { dd, k, rev }; }
        });
        if (!pick) break;
        used[r][pick.k] = true; left--;
        const pc = pick.rev ? rows[r][pick.k].slice().reverse() : rows[r][pick.k];
        path = path.concat(pc);
      }
      paths.push(path); pos = path.at(-1);
    }
    return paths;
  }
  // seeded random + smooth value noise
  function rng(seed) { let a = (seed >>> 0) || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function noise2(seed) {
    const P = new Uint8Array(512), R = rng(seed), V = new Float32Array(256);
    for (let i = 0; i < 256; i++) { P[i] = i; V[i] = R(); }
    for (let i = 255; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; }
    for (let i = 0; i < 256; i++) P[i + 256] = P[i];
    const s = t => t * t * (3 - 2 * t), h = (i, j) => V[P[(P[i & 255] + j) & 255]];
    return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = s(x - i), v = s(y - j);
      return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v; };
  }
  const rotP = (p, c, s) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });

  // ---- marching squares: iso-lines of the field at level L -> polylines (loops closed by repeating the first point)
  function iso(F, L) {
    const { grid, W, H, x0, y0, res } = F, segs = new Map(), key = (i, j, e) => `${i},${j},${e}`;
    const P = (i, j) => ({ x: x0 + (i + 0.5) * res, y: y0 + (j + 0.5) * res });
    const lerp = (a, b, va, vb) => { const t = (L - va) / (vb - va); return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; };
    const adj = new Map(), pts = new Map();
    const addSeg = (ka, pa, kb, pb) => { pts.set(ka, pa); pts.set(kb, pb); (adj.get(ka) || adj.set(ka, []).get(ka)).push(kb); (adj.get(kb) || adj.set(kb, []).get(kb)).push(ka); };
    for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = grid[j * W + i], b = grid[j * W + i + 1], c = grid[(j + 1) * W + i + 1], d = grid[(j + 1) * W + i];
      const idx = (a >= L) | ((b >= L) << 1) | ((c >= L) << 2) | ((d >= L) << 3);
      if (idx === 0 || idx === 15) continue;
      const pa = P(i, j), pb = P(i + 1, j), pc = P(i + 1, j + 1), pd = P(i, j + 1);
      const E = { b: [key(i, j, "h"), () => lerp(pa, pb, a, b)], r: [key(i + 1, j, "v"), () => lerp(pb, pc, b, c)],
                  t: [key(i, j + 1, "h"), () => lerp(pd, pc, d, c)], l: [key(i, j, "v"), () => lerp(pa, pd, a, d)] };
      const S = (e1, e2) => addSeg(E[e1][0], E[e1][1](), E[e2][0], E[e2][1]());
      switch (idx) {
        case 1: case 14: S("l", "b"); break; case 2: case 13: S("b", "r"); break; case 3: case 12: S("l", "r"); break;
        case 4: case 11: S("r", "t"); break; case 6: case 9: S("b", "t"); break; case 7: case 8: S("l", "t"); break;
        case 5: S("l", "t"); S("b", "r"); break; case 10: S("l", "b"); S("r", "t"); break;
      }
    }
    const seen = new Set(), lines = [];
    const walk = k0 => {
      const line = [pts.get(k0)]; seen.add(k0);
      let cur = k0;
      while (true) {
        const nx = adj.get(cur).find(k => !seen.has(k));
        if (nx === undefined) { if (cur !== k0 && line.length > 2 && adj.get(cur).includes(k0)) line.push(pts.get(k0)); break; }
        seen.add(nx); line.push(pts.get(nx)); cur = nx;
      }
      if (line.length > 1) lines.push(simplify(line, res * 0.1));
    };
    for (const k of adj.keys()) if (!seen.has(k) && adj.get(k).length === 1) walk(k);   // open chains from their ends
    for (const k of adj.keys()) if (!seen.has(k)) walk(k);                              // then closed loops
    return lines;
  }

  // ---- the patterns ----
  // o: { spacing, inset, penW, angle, oneWay, maxLink(mm), opts:{...pattern values} }
  function fill(own, occ, pattern, o) {
    const sp = o.spacing, p = o.opts || {};
    const res = Math.max(0.02, Math.min(sp / 3, 0.25));
    const F = field(own, occ, res);
    const ins = Math.max(o.inset, 0);
    const bb = F.bb, cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2, R = Math.hypot(bb.x1 - bb.x0, bb.y1 - bb.y0) / 2 + sp;
    const c = Math.cos(o.angle * Math.PI / 180), s = Math.sin(o.angle * Math.PI / 180);
    const toBed = q => { const r = rotP(q, c, s); return { x: r.x + cx, y: r.y + cy }; };
    const rowsOf = rowFn => {   // rows in the rotated frame, centred on the shape
      const n = Math.ceil(R / sp), rows = [];
      for (let k = -n; k <= n; k++) rows.push(clip(rowFn(k * sp, k).map(toBed), F, ins, sp * 0.5));
      return rows.filter(r => r.length);
    };
    const maxD = o.maxLink;
    if (pattern === "zigzag") {
      const h = Math.max(sp, (p.zigH || 4) * o.penW);
      const rows = rowsOf(y0 => { const pts = []; let i = 0; for (let x = -R - h; x <= R + h; x += h, i++) pts.push({ x, y: y0 + (i % 2 ? h / 2 : -h / 2) }); return pts; });
      return linkRows(rows, F, maxD * 1.5 + h, o.oneWay);
    }
    if (pattern === "waves") {
      const A = (p.waveH || 3) * o.penW / 2, lam = Math.max(sp * 2, p.waveL || 5), shift = p.waveShift || 0;
      const st = Math.min(lam / 24, sp);
      const rows = rowsOf((y0, k) => { const pts = []; for (let x = -R - lam; x <= R + lam; x += st) pts.push({ x, y: y0 + A * Math.sin(2 * Math.PI * (x + k * shift) / lam) }); return pts; });
      return linkRows(rows, F, maxD * 1.5 + A, o.oneWay);
    }
    if (pattern === "concentric") {
      const loops = [];
      for (let L = ins + 1e-6, k = 0; k < 4000; L += sp, k++) { const ls = iso(F, L); if (!ls.length) break; loops.push(ls); }
      const flat = loops.flat().filter(l => l.length > 2);
      if (p.concMode !== "spiral") return flat;
      // one continuous line: from each ring step to the nearest ring one level in, opened at the point nearest the pen
      const left = loops.map(ls => ls.filter(l => l.length > 2).map(l => ({ l, used: false })));
      const out = [];
      const nearestOn = (ring, q) => { let bi = 0, bd = Infinity; ring.forEach((pt, i) => { const dd = dist(pt, q); if (dd < bd) { bd = dd; bi = i; } }); return { bi, bd }; };
      const openAt = (ring, i) => dist(ring[0], ring.at(-1)) < 1e-6 ? [...ring.slice(i, -1), ...ring.slice(0, i + 1)] : ring;
      for (let lv = 0; lv < left.length; lv++) for (const st of left[lv]) {
        if (st.used) continue;
        st.used = true; let cur = st.l.slice(), L = lv;
        while (L + 1 < left.length) {
          let pick = null;
          for (const c2 of left[L + 1]) { if (c2.used) continue; const nn = nearestOn(c2.l, cur.at(-1)); if (nn.bd <= sp * 1.8 && (!pick || nn.bd < pick.nn.bd)) pick = { c2, nn }; }
          if (!pick) break;
          const r = openAt(pick.c2.l, pick.nn.bi);
          if (linkRows([[cur], [r]], F, sp * 1.8, false).length !== 1) break;
          pick.c2.used = true; cur = cur.concat(r); L++;
        }
        out.push(cur);
      }
      return out;
    }
    if (pattern === "spiral") {
      const ccx = bb.x0 + (bb.x1 - bb.x0) * (0.5 + (p.spCx || 0) / 100), ccy = bb.y0 + (bb.y1 - bb.y0) * (0.5 + (p.spCy || 0) / 100);
      const Rm = Math.max(...[[bb.x0, bb.y0], [bb.x1, bb.y0], [bb.x0, bb.y1], [bb.x1, bb.y1]].map(([x, y]) => Math.hypot(x - ccx, y - ccy))) + sp;
      const dir = p.spDir === "ccw" ? 1 : -1, pts = [];
      for (let th = 0; ; ) { const r = sp * th / (2 * Math.PI); if (r > Rm) break; pts.push({ x: ccx + r * Math.cos(dir * th), y: ccy + r * Math.sin(dir * th) }); th += Math.min(0.3, Math.max(F.res, sp * 0.3) / Math.max(r, sp)); }
      return clip(pts, F, ins, sp * 0.3);
    }
    if (pattern === "hilbert") {
      let n = 1; while ((1 << n) * sp < 2 * R) n++;
      const N = 1 << n, pts = [];
      for (let d = 0; d < N * N; d++) {
        let x = 0, y = 0, t = d;
        for (let s2 = 1; s2 < N; s2 *= 2) { const rx = 1 & (t / 2), ry = 1 & (t ^ rx); if (ry === 0) { if (rx === 1) { x = s2 - 1 - x; y = s2 - 1 - y; } [x, y] = [y, x]; } x += s2 * rx; y += s2 * ry; t = Math.floor(t / 4); }
        pts.push(toBed({ x: (x - (N - 1) / 2) * sp, y: (y - (N - 1) / 2) * sp }));
      }
      return clip(pts, F, ins, sp * 0.5);
    }
    if (pattern === "swirl") return swirl(F, ins, sp, p.swScale || 20, p.swSeed || 1);
    if (pattern === "stipple") {
      const gap = Math.max(o.penW, (p.stDens || 3) * o.penW), R2 = rng(p.stSeed || 1), dots = [];
      const ny = Math.ceil((bb.y1 - bb.y0) / gap) + 1, nx = Math.ceil((bb.x1 - bb.x0) / gap) + 1;
      for (let j = 0; j < ny; j++) {
        const row = [];
        for (let i = 0; i < nx; i++) {
          const q = { x: bb.x0 + (i + 0.5 + (R2() - 0.5) * 0.8) * gap, y: bb.y0 + (j + 0.5 + (R2() - 0.5) * 0.8) * gap };
          if (F.sample(q.x, q.y) >= ins) row.push(q);
        }
        if (j % 2) row.reverse();
        for (const q of row) dots.push(p.stDot === "circle" ? circle(q, o.penW * 0.75) : [q, { ...q }]);
      }
      return dots;
    }
    return [];
  }
  function circle(q, r) { const n = Math.max(8, Math.ceil(2 * Math.PI * r / 0.1)), pts = []; for (let i = 0; i <= n; i++) pts.push({ x: q.x + r * Math.cos(2 * Math.PI * i / n), y: q.y + r * Math.sin(2 * Math.PI * i / n) }); return pts; }
  // evenly spaced flow lines (Jobard-Lefer style): lines stop when they come within half a spacing of another line
  function swirl(F, ins, sp, scale, seed) {
    const nz = noise2(seed), ang = (x, y) => nz(x / scale, y / scale) * Math.PI * 4;
    const bb = F.bb, cell = sp / 2, gw = Math.ceil((bb.x1 - bb.x0) / cell) + 3, gh = Math.ceil((bb.y1 - bb.y0) / cell) + 3;
    const occ = Array.from({ length: gw * gh }, () => null);
    const gi = (x, y) => { const i = Math.floor((x - bb.x0) / cell) + 1, j = Math.floor((y - bb.y0) / cell) + 1; return i < 0 || j < 0 || i >= gw || j >= gh ? -1 : j * gw + i; };
    const near = (x, y, d, own) => {
      const i = Math.floor((x - bb.x0) / cell) + 1, j = Math.floor((y - bb.y0) / cell) + 1, r = Math.ceil(d / cell);
      for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) {
        if (a < 0 || b < 0 || a >= gw || b >= gh) continue;
        const L = occ[b * gw + a]; if (!L) continue;
        for (const q of L) if (q.id !== own && Math.hypot(q.x - x, q.y - y) < d) return true;
      }
      return false;
    };
    const lines = [], R = rng(seed + 7), step = Math.max(F.res, sp / 3);
    const seeds = [];
    for (let y = bb.y0 + sp / 2; y < bb.y1; y += sp) for (let x = bb.x0 + sp / 2; x < bb.x1; x += sp) seeds.push({ x: x + (R() - 0.5) * sp * 0.5, y: y + (R() - 0.5) * sp * 0.5 });
    for (let i = seeds.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [seeds[i], seeds[j]] = [seeds[j], seeds[i]]; }
    let id = 0;
    for (const s0 of seeds) {
      if (F.sample(s0.x, s0.y) < ins || near(s0.x, s0.y, sp * 0.95, -1)) continue;
      id++;
      const trace = sign => { const pts = []; let x = s0.x, y = s0.y;
        for (let k = 0; k < 4000; k++) { const a = ang(x, y), nx = x + sign * step * Math.cos(a), ny = y + sign * step * Math.sin(a);
          if (F.sample(nx, ny) < ins || near(nx, ny, sp * 0.5, -1)) break;
          if (pts.length > 3 && pts.slice(0, -3).some(q => Math.hypot(q.x - nx, q.y - ny) < sp * 0.5)) break;
          pts.push({ x: nx, y: ny }); x = nx; y = ny; }
        return pts; };
      const line = [...trace(-1).reverse(), { ...s0 }, ...trace(1)];
      let L = 0; for (let k = 1; k < line.length; k++) L += dist(line[k - 1], line[k]);
      if (L < sp * 2) continue;
      for (const q of line) { const k = gi(q.x, q.y); if (k >= 0) (occ[k] || (occ[k] = [])).push({ x: q.x, y: q.y, id }); }
      lines.push(simplify(line, F.res * 0.1));
    }
    return lines;
  }

  return { field, fill, clip, iso, simplify, rng, noise2, circle, edt };
})();
