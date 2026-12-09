// ---------- Fill engine: shapes (mm, pen coords) -> strokes ----------
// Inset is applied per hatch line: each line is trimmed back from every edge it crosses,
// so holes and overlapping shapes need no polygon offsetting.
// Shapes follow SVG paint order: a later shape hides what's under it. Paper shapes (light colours)
// get no ink but still hide what's under them.
const Fill = (() => {
  const rot = (p, c, s) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });
  const rotAll = (R, deg) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return R.map(r => r.map(p => rot(p, c, s))); };

  // A region: type "rings" (even-odd over all rings) or "pieces" (union of polygons).
  // Edges are bucketed by y so a hatch line or a point test only looks at nearby edges.
  class Region {
    constructor(type, R, bucket) {
      this.type = type;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const E = [];
      R.forEach((r, k) => {
        for (let j = 0, n = r.length; j < n; j++) {
          const a = r[j === 0 ? n - 1 : j - 1], b = r[j];
          if (a.y === b.y) continue;
          E.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, k });
        }
        for (const p of r) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      });
      this.bb = { x0, y0, x1, y1 };
      this.E = E;
      this.B = Math.max(bucket, (y1 - y0) / 4000 || 1e-3);
      const nb = Math.max(1, Math.ceil((y1 - y0) / this.B) + 1);
      this.buckets = Array.from({ length: nb }, () => []);
      E.forEach((e, i) => {
        const lo = Math.floor((Math.min(e.ay, e.by) - y0) / this.B), hi = Math.floor((Math.max(e.ay, e.by) - y0) / this.B);
        for (let b = Math.max(0, lo); b <= Math.min(nb - 1, hi); b++) this.buckets[b].push(i);
      });
    }
    near(y) { const b = Math.floor((y - this.bb.y0) / this.B); return b >= 0 && b < this.buckets.length ? this.buckets[b] : []; }
    // intervals on line y; each end carries the trim length that equals d perpendicular to its edge
    intervals(y, d) {
      if (y <= this.bb.y0 || y >= this.bb.y1) return [];
      const xs = [];
      for (const i of this.near(y)) {
        const e = this.E[i];
        if ((e.ay > y) !== (e.by > y)) {
          const x = e.ax + (y - e.ay) * (e.bx - e.ax) / (e.by - e.ay);
          const sin = Math.abs(e.by - e.ay) / Math.hypot(e.bx - e.ax, e.by - e.ay);
          xs.push({ x, t: Math.min(d / Math.max(sin, 1e-6), 3 * d), k: e.k });   // cap: near-parallel edges would over-trim
        }
      }
      if (this.type === "rings") {
        xs.sort((p, q) => p.x - q.x);
        const iv = [];
        for (let k = 0; k + 1 < xs.length; k += 2) iv.push([xs[k], xs[k + 1]]);
        return iv;
      }
      const by = new Map();
      for (const c of xs) { if (!by.has(c.k)) by.set(c.k, []); by.get(c.k).push(c); }
      const raw = [];
      for (const cs of by.values()) { cs.sort((p, q) => p.x - q.x); for (let k = 0; k + 1 < cs.length; k += 2) raw.push([cs[k], cs[k + 1]]); }
      raw.sort((p, q) => p[0].x - q[0].x);
      const out = [];
      for (const iv of raw) {
        const last = out[out.length - 1];
        if (last && iv[0].x <= last[1].x + 1e-4) { if (iv[1].x > last[1].x) last[1] = iv[1]; }
        else out.push([iv[0], iv[1]]);
      }
      return out;
    }
    inside(x, y) {
      const b = this.bb;
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) return false;
      if (this.type === "rings") {
        let c = false;
        for (const i of this.near(y)) { const e = this.E[i]; if ((e.ay > y) !== (e.by > y) && x < e.ax + (y - e.ay) * (e.bx - e.ax) / (e.by - e.ay)) c = !c; }
        return c;
      }
      const par = new Map();
      for (const i of this.near(y)) { const e = this.E[i]; if ((e.ay > y) !== (e.by > y) && x < e.ax + (y - e.ay) * (e.bx - e.ax) / (e.by - e.ay)) par.set(e.k, !par.get(e.k)); }
      for (const v of par.values()) if (v) return true;
      return false;
    }
    // does segment p-q properly cross any edge?
    crosses(p, q) {
      const ylo = Math.min(p.y, q.y), yhi = Math.max(p.y, q.y);
      const b0 = Math.max(0, Math.floor((ylo - this.bb.y0) / this.B)), b1 = Math.min(this.buckets.length - 1, Math.floor((yhi - this.bb.y0) / this.B));
      const seen = new Set(), dx = q.x - p.x, dy = q.y - p.y;
      for (let b = b0; b <= b1; b++) for (const i of this.buckets[b]) {
        if (seen.has(i)) continue; seen.add(i);
        const e = this.E[i], ex = e.bx - e.ax, ey = e.by - e.ay, den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-15) continue;
        const t = ((e.ax - p.x) * ey - (e.ay - p.y) * ex) / den, u = ((e.ax - p.x) * dy - (e.ay - p.y) * dx) / den;
        if (t > 1e-9 && t < 1 - 1e-9 && u > -1e-9 && u < 1 + 1e-9) return true;
      }
      return false;
    }
  }
  const overlap = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

  // subtract union of intervals `cut` from list `keep` (all [a,b] numeric, sorted)
  function subtract(keep, cut) {
    if (!cut.length) return keep;
    cut.sort((p, q) => p[0] - q[0]);
    const u = [];
    for (const c of cut) { if (u.length && c[0] <= u[u.length - 1][1]) u[u.length - 1][1] = Math.max(u[u.length - 1][1], c[1]); else u.push([...c]); }
    const out = [];
    for (const [a, b] of keep) {
      let s = a;
      for (const [c0, c1] of u) {
        if (c1 <= s || c0 >= b) continue;
        if (c0 > s) out.push([s, c0]);
        s = Math.max(s, c1);
        if (s >= b) break;
      }
      if (s < b) out.push([s, b]);
    }
    return out;
  }

  // Hatch one region at one angle. own / occ: {type, R} in bed coords (occ = shapes painted on top).
  const asRegion = g => Array.isArray(g) ? { type: "rings", R: g } : g;
  function hatchRegion(own, occ, angle, o) {
    const sp = o.spacing;
    const ownR = asRegion(own);
    const G = new Region(ownR.type, rotAll(ownR.R, -angle), sp);
    const bb = G.bb, H = bb.y1 - bb.y0;
    if (!(H > 0)) return [];
    const O = [];
    for (const g of occ) { const r = asRegion(g), reg = new Region(r.type, rotAll(r.R, -angle), sp); if (overlap(reg.bb, bb)) O.push(reg); }
    const n = o.mid ? 0 : Math.floor(H / sp + 1e-9), off = o.mid ? H / 2 : (H - n * sp) / 2;
    const rows = [];
    for (let i = 0; i <= n; i++) {
      let y = bb.y0 + off + i * sp;
      y = Math.min(Math.max(y, bb.y0 + 1e-6), bb.y1 - 1e-6);
      let keep = G.intervals(y, o.mid ? Math.min(o.inset, H / 4) : o.inset).map(([a, b]) => [a.x + a.t, b.x - b.t]).filter(([a, b]) => b > a);
      const cut = [];
      for (const oc of O) { if (y <= oc.bb.y0 || y >= oc.bb.y1) continue; for (const [a, b] of oc.intervals(y, o.inset)) cut.push([a.x - a.t, b.x + b.t]); }
      keep = subtract(keep, cut).filter(([a, b]) => b - a >= (o.mid ? 0.05 : o.minPiece));
      rows.push(keep.map(([a, b]) => [{ x: a, y }, { x: b, y }]));
    }
    // link: straight move crosses no edge of the shape or of anything on top (its ends are inside the shape, outside the rest)
    const linkOk = (p, q) => !G.crosses(p, q) && !O.some(oc => overlap(oc.bb, { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), y0: Math.min(p.y, q.y), y1: Math.max(p.y, q.y) }) && oc.crosses(p, q));
    const paths = [];
    if (o.oneWay) {
      for (const row of rows) for (const [a, b] of row) paths.push([a, b]);
    } else {
      const used = rows.map(r => r.map(() => false));
      let left = rows.reduce((s, r) => s + r.length, 0), pos = null, rStart = 0;
      const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
      while (left) {
        while (rows[rStart].every((_, k) => used[rStart][k])) rStart++;
        let r = rStart, best = -1, bd = Infinity;
        rows[r].forEach((seg, k) => {
          if (used[r][k]) return;
          const dd = pos ? Math.min(d(pos, seg[0]), d(pos, seg[1])) : seg[0].x;
          if (dd < bd) { bd = dd; best = k; }
        });
        let [a, b] = rows[r][best];
        if (pos && d(pos, b) < d(pos, a)) [a, b] = [b, a];
        used[r][best] = true; left--;
        const path = [a, b];
        while (r + 1 < rows.length) {
          let pick = null;
          rows[r + 1].forEach((seg, k) => {
            if (used[r + 1][k]) return;
            for (const [e0, e1] of [[seg[0], seg[1]], [seg[1], seg[0]]]) {
              const dd = d(path[path.length - 1], e0);
              if (dd <= o.maxLink * sp && (!pick || dd < pick.dd) && linkOk(path[path.length - 1], e0)) pick = { dd, k, e0, e1 };
            }
          });
          if (!pick) break;
          used[r + 1][pick.k] = true; left--;
          path.push(pick.e0, pick.e1);
          r++;
        }
        paths.push(path);
        pos = path[path.length - 1];
      }
    }
    const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180);
    return paths.map(p => p.map(q => rot(q, c, s)));
  }

  // nearest-neighbour ordering; open paths may be reversed, closed ones keep their start
  function orderStrokes(strokes, start) {
    if (strokes.length > 1500) return orderGrid(strokes, start);
    const out = [], left = strokes.slice();
    let pos = start;
    while (left.length) {
      let bi = 0, bd = Infinity, rev = false;
      for (let i = 0; i < left.length; i++) {
        const s = left[i], a = s.pts[0], b = s.pts[s.pts.length - 1];
        const da = (a.x - pos.x) ** 2 + (a.y - pos.y) ** 2;
        if (da < bd) { bd = da; bi = i; rev = false; }
        if (!s.closed) { const db = (b.x - pos.x) ** 2 + (b.y - pos.y) ** 2; if (db < bd) { bd = db; bi = i; rev = true; } }
      }
      const s = left.splice(bi, 1)[0];
      const pts = rev ? s.pts.slice().reverse() : s.pts;
      out.push({ ...s, pts });
      pos = pts[pts.length - 1];
    }
    return out;
  }

  // the same nearest-neighbour ordering with stroke ends bucketed on a grid (tens of thousands of dots)
  function orderGrid(strokes, start) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const ends = [];
    strokes.forEach((s, i) => {
      const a = s.pts[0], b = s.pts[s.pts.length - 1];
      ends.push({ i, p: a, rev: false }); if (!s.closed && (a.x !== b.x || a.y !== b.y)) ends.push({ i, p: b, rev: true });
      for (const q of [a, b]) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
    });
    const cs = Math.max((x1 - x0 + y1 - y0) / Math.sqrt(strokes.length) / 2, 1e-3);
    const gw = Math.floor((x1 - x0) / cs) + 1, gh = Math.floor((y1 - y0) / cs) + 1, grid = new Map();
    for (const e of ends) { const k = Math.floor((e.p.y - y0) / cs) * gw + Math.floor((e.p.x - x0) / cs); (grid.get(k) || grid.set(k, []).get(k)).push(e); }
    const used = new Uint8Array(strokes.length), out = [];
    let pos = start;
    for (let n = 0; n < strokes.length; n++) {
      const ci = Math.min(gw - 1, Math.max(0, Math.floor((pos.x - x0) / cs))), cj = Math.min(gh - 1, Math.max(0, Math.floor((pos.y - y0) / cs)));
      let best = null, bd = Infinity;
      for (let r = 0; r <= Math.max(gw, gh); r++) {
        if (best && (r - 1) * cs > Math.sqrt(bd)) break;
        for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= gw || j >= gh) continue;
          const L = grid.get(j * gw + i); if (!L) continue;
          for (let k = L.length - 1; k >= 0; k--) {
            const e = L[k]; if (used[e.i]) { L.splice(k, 1); continue; }
            const d = (e.p.x - pos.x) ** 2 + (e.p.y - pos.y) ** 2;
            if (d < bd) { bd = d; best = e; }
          }
        }
      }
      if (!best) break;
      used[best.i] = 1;
      const s = strokes[best.i], pts = best.rev ? s.pts.slice().reverse() : s.pts;
      out.push({ ...s, pts }); pos = pts[pts.length - 1];
    }
    return out;
  }

  // shapes: [{rings:[{pts,closed}], filled, paper, stroked}] in mm; stroke shapes carry pieces + loops.
  // s: {pattern:'none'|'hatch'|'cross', penW, density, angle, crossDelta, passes, insetW, outline, connect, oneWay, fillAll, maxLink, minPiece}
  // point-in-polygon (even-odd) for one ring
  const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i].y > p.y) !== (r[j].y > p.y) && p.x < r[j].x + (p.y - r[j].y) * (r[i].x - r[j].x) / (r[i].y - r[j].y)) c = !c; return c; };
  // outer rings only (nesting depth 0): "ignore holes"
  const outerOnly = R => R.filter((r, i) => !R.some((q, j) => j !== i && inRing(r[0], q)));
  function build(shapes, s, start = { x: 71, y: 69 }) {
    const o = { spacing: s.density * s.penW, inset: s.insetW * s.penW, minPiece: s.minPiece ?? 0.5,
                maxLink: s.connect ? (s.maxLink ?? 3) : 0, oneWay: s.oneWay };
    const closedRings = sh => sh.rings.filter(r => r.pts.length > 2);
    const fillable = shapes.map(sh => sh.pieces ? !!sh.fillStroke : !sh.paper && !sh.occOnly && (s.fillAll || sh.filled) && closedRings(sh).length > 0);
    const occludes = shapes.map((sh, i) => fillable[i] || !!sh.pieces || ((sh.paper || sh.occOnly) && closedRings(sh).length > 0));
    const regOf = sh => sh.pieces ? { type: "pieces", R: sh.pieces } : { type: "rings", R: (s.ignoreHoles && !sh.paper && !sh.occOnly ? outerOnly : (x => x))(closedRings(sh).map(r => r.pts)) };
    // bed-frame regions for point tests, built once
    const regs = shapes.map((sh, i) => occludes[i] ? (() => { const g = regOf(sh); return new Region(g.type, g.R, 0.5); })() : null);
    const OTHER = ["zigzag", "waves", "concentric", "spiral", "swirl", "hilbert", "stipple"].includes(s.pattern);
    const angles = s.pattern === "hatch" ? [s.angle]
                 : s.pattern === "cross" ? (s.passes >= 3 ? [s.angle, s.angle + s.crossDelta, s.angle + s.crossDelta / 2] : [s.angle, s.angle + s.crossDelta])
                 : [];
    const fills = [];
    shapes.forEach((sh, i) => {
      // a filled thick line uses the Fill pattern, or plain hatching when Fill is set to None
      const ang = sh.pieces && !angles.length && !OTHER ? [s.angle] : angles;
      if (!fillable[i] || (!ang.length && !OTHER)) return;
      const own = regOf(sh), bb = regs[i].bb;
      const occ = [];
      for (let j = i + 1; j < shapes.length; j++) if (occludes[j] && overlap(regs[j].bb, bb)) occ.push(regOf(shapes[j]));
      const n0 = fills.length;
      if (OTHER) for (const p of Patterns.fill(own, occ, s.pattern, { ...o, penW: s.penW, angle: s.angle, maxLink: o.maxLink * o.spacing, opts: s.opts }))
        fills.push({ pts: p, closed: false, kind: "fill" });
      else for (const a of ang) for (const p of hatchRegion(own, occ, a, o)) fills.push({ pts: p, closed: false, kind: "fill" });
      // small shapes always fill: a shape narrower than the spacing gets one centre line
      if (s.smallFill && fills.length === n0 && s.pattern !== "none") for (const p of hatchRegion(own, occ, ang[0] ?? s.angle, { ...o, mid: true })) fills.push({ pts: p, closed: false, kind: "fill" });
    });
    const lines = [];
    shapes.forEach((sh, i) => {
      if (sh.pieces) { for (const l of sh.loops) lines.push({ pts: l.closed ? [...l.pts, l.pts[0]] : l.pts, closed: l.closed, kind: "line", shape: i, paperEdge: !!sh.paper }); return; }
      if (sh.strokeReplaced) return;   // the stroke's true outline (its own shape, right after) replaces this shape's lines
      if (sh.occOnly && !sh.stroked) return;   // a shape of another colour: hides what's under it, draws nothing here
      // ink stroke: always; paper shape: its edge where it lies on ink; ink fill: per Outline / None; no ink at all: nothing
      const drawOutline = sh.stroked || (sh.paper || sh.occOnly ? (s.outline || s.pattern === "none") : fillable[i] && (s.pattern === "none" || s.outline));
      if (!drawOutline) return;
      for (const r of sh.rings) {
        if (r.pts.length < 2) continue;
        const closed = r.closed || ((fillable[i] || sh.paper) && r.pts.length > 2);
        lines.push({ pts: closed ? [...r.pts, r.pts[0]] : r.pts, closed, kind: "line", shape: i, paperEdge: sh.paper && !sh.stroked });
      }
    });
    // keep only the visible parts of outlines: not covered by a later shape; a paper shape's edge only where it lies on ink
    const clipped = [];
    for (const ln of lines) {
      const i = ln.shape;
      let lb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const p of ln.pts) { lb.x0 = Math.min(lb.x0, p.x); lb.x1 = Math.max(lb.x1, p.x); lb.y0 = Math.min(lb.y0, p.y); lb.y1 = Math.max(lb.y1, p.y); }
      const later = [], below = [];
      for (let j = i + 1; j < shapes.length; j++) if (occludes[j] && overlap(regs[j].bb, lb)) later.push(regs[j]);
      if (ln.paperEdge) for (let j = i - 1; j >= 0; j--) if (occludes[j] && overlap(regs[j].bb, lb)) below.push({ reg: regs[j], ink: fillable[j] });
      if (!later.length && !ln.paperEdge) { clipped.push(ln); continue; }
      const visible = (x, y) => {
        if (later.some(r => r.inside(x, y))) return false;
        if (!ln.paperEdge) return true;
        for (const b of below) if (b.reg.inside(x, y)) return b.ink;   // topmost shape underneath decides
        return false;
      };
      let run = [], whole = true;
      const flush = () => { if (run.length > 1) clipped.push({ pts: run, closed: false, kind: "line" }); run = []; };
      const P = ln.pts;
      if (visible(P[0].x, P[0].y)) run.push(P[0]); else whole = false;
      for (let k = 1; k < P.length; k++) {
        const a = P[k - 1], b = P[k], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / 0.1));
        for (let m = 1; m <= n; m++) {
          const q = m === n ? b : { x: a.x + (b.x - a.x) * m / n, y: a.y + (b.y - a.y) * m / n };
          if (visible(q.x, q.y)) run.push(q); else { whole = false; flush(); }
        }
      }
      if (whole) clipped.push(ln);       // nothing hidden: keep the original line (and its closed flag)
      else flush();
    }
    const fillsO = orderStrokes(fills, start);
    const after = fillsO.length ? fillsO[fillsO.length - 1].pts.at(-1) : start;
    return s.outlinesFirst ? [...orderStrokes(clipped, start), ...orderStrokes(fills, clipped.length ? clipped.at(-1).pts.at(-1) : start)]
                           : [...fillsO, ...orderStrokes(clipped, after)];
  }

  function stats(strokes, pen, start = { x: 71, y: 69 }) {
    let draw = 0, travel = 0, pos = start;
    for (const s of strokes) {
      travel += Math.hypot(s.pts[0].x - pos.x, s.pts[0].y - pos.y);
      for (let i = 1; i < s.pts.length; i++) draw += Math.hypot(s.pts[i].x - s.pts[i - 1].x, s.pts[i].y - s.pts[i - 1].y);
      pos = s.pts.at(-1);
    }
    const lifts = strokes.length;
    const t = draw / pen.speed + travel / 100 + lifts * (2 * (pen.zUp - pen.zDraw) / pen.lift + pen.dwell);
    return { draw, travel, lifts, seconds: t };
  }

  // ink coverage on a grid of cell × cell mm: ink area laid down (line length × pen width, taps as dots) / cell area.
  // 1.0 ≈ one solid layer (hatch at density 1.0); crosshatch at 1.0 ≈ 2. Accepts strokes ({pts}) or bare point arrays.
  function coverage(strokes, penW, cell = 3) {
    const grid = new Map(), add = (x, y, a) => { const k = (Math.floor(x / cell) + 32768) * 65536 + Math.floor(y / cell) + 32768; grid.set(k, (grid.get(k) || 0) + a); };
    const step = cell / 2, dot = Math.PI * penW * penW / 4;
    let ink = 0;
    for (const s of strokes) {
      const P = s.pts || s; if (!P.length) continue;
      let L = 0;
      for (let i = 1; i < P.length; i++) {
        const a = P[i - 1], b = P[i], d = Math.hypot(b.x - a.x, b.y - a.y); if (!d) continue;
        const n = Math.max(1, Math.ceil(d / step));
        for (let m = 0; m < n; m++) { const t = (m + 0.5) / n; add(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, d / n * penW); }
        L += d;
      }
      if (L < penW) { add(P[0].x, P[0].y, dot); ink += dot; } else ink += L * penW;
    }
    let max = 0;
    for (const v of grid.values()) max = Math.max(max, v / (cell * cell));
    // cells above a level, as {x, y} of their lower-left corner
    const cellsOver = lim => { const out = []; for (const [k, v] of grid) if (v / (cell * cell) > lim) out.push({ x: (Math.floor(k / 65536) - 32768) * cell, y: (k % 65536 - 32768) * cell, c: v / (cell * cell) }); return out; };
    return { max, ink, cells: grid.size, cell, cellsOver };
  }

  return { build, stats, coverage, hatchRegion, Region, orderStrokes, inRing };
})();
