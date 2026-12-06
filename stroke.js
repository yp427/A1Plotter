// ---------- Stroke: a line with a width -> its true outline ----------
// A thick line is built from simple pieces (one strip per segment, plus joins and caps).
// The region is the union of the pieces; the outline is the union's boundary, found by
// splitting every piece edge where it crosses others and keeping the parts with nothing outside them.
const Stroke = (() => {
  const area = p => { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[i], r = p[(i + 1) % n]; a += q.x * r.y - r.x * q.y; } return a / 2; };
  const ccw = p => (area(p) < 0 ? p.slice().reverse() : p);
  function circle(c, r, tol) {
    const n = Math.max(8, Math.ceil(Math.PI / Math.acos(Math.max(-1, Math.min(1, 1 - tol / r)))));
    return Array.from({ length: n }, (_, i) => ({ x: c.x + r * Math.cos(2 * Math.PI * i / n), y: c.y + r * Math.sin(2 * Math.PI * i / n) }));
  }

  // pieces for one polyline. pts: [{x,y}], closed: bool, h: half width
  function pieces(pts, closed, h, cap, join, miterLimit, tol) {
    const P = [];
    const n = pts.length;
    if (n < 2) return P;
    const segs = [];
    const m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-9) continue;
      const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, nx = -uy * h, ny = ux * h;
      let a2 = a, b2 = b;
      if (!closed && cap === "square") {
        if (i === 0) a2 = { x: a.x - ux * h, y: a.y - uy * h };
        if (i === m - 1) b2 = { x: b.x + ux * h, y: b.y + uy * h };
      }
      P.push(ccw([{ x: a2.x + nx, y: a2.y + ny }, { x: a2.x - nx, y: a2.y - ny }, { x: b2.x - nx, y: b2.y - ny }, { x: b2.x + nx, y: b2.y + ny }]));
      segs.push({ a, b, ux, uy });
    }
    // joins between consecutive segments
    const J = closed ? segs.length : segs.length - 1;
    for (let i = 0; i < J; i++) {
      const s1 = segs[i], s2 = segs[(i + 1) % segs.length], v = s1.b;
      const cross = s1.ux * s2.uy - s1.uy * s2.ux, dot = s1.ux * s2.ux + s1.uy * s2.uy;
      if (Math.abs(cross) < 1e-9 && dot > 0) continue;                 // straight on
      if (join === "round") { P.push(circle(v, h, tol)); continue; }
      const side = cross > 0 ? -1 : 1;                                 // outer side of the turn
      const o1 = { x: v.x - s1.uy * h * side, y: v.y + s1.ux * h * side };
      const o2 = { x: v.x - s2.uy * h * side, y: v.y + s2.ux * h * side };
      const theta = Math.acos(Math.max(-1, Math.min(1, dot)));         // turn angle
      const miterRatio = 1 / Math.max(1e-9, Math.cos(theta / 2));      // miter length / stroke width
      if ((join === "miter" || join === "miter-clip" || join === "arcs") && miterRatio <= miterLimit) {
        const t = h * Math.tan(theta / 2);
        const tip = { x: o1.x + s1.ux * t, y: o1.y + s1.uy * t };
        P.push(ccw([v, o1, tip, o2]));
      } else {
        P.push(ccw([v, o1, o2]));                                      // bevel
      }
    }
    if (!closed && cap === "round") { P.push(circle(pts[0], h, tol)); P.push(circle(pts[n - 1], h, tol)); }
    return P;
  }

  // ---- union boundary of convex-ish CCW pieces ----
  function insidePiece(p, x, y) {
    let c = false;
    for (let i = 0, n = p.length; i < n; i++) {
      const a = p[i === 0 ? n - 1 : i - 1], b = p[i];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  function bb(p) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of p) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); } return { x0, y0, x1, y1 }; }

  function boundary(P) {
    const boxes = P.map(bb);
    // grid of pieces for fast lookups
    let gx0 = Infinity, gy0 = Infinity, gx1 = -Infinity, gy1 = -Infinity;
    for (const b of boxes) { gx0 = Math.min(gx0, b.x0); gy0 = Math.min(gy0, b.y0); gx1 = Math.max(gx1, b.x1); gy1 = Math.max(gy1, b.y1); }
    const cell = Math.max((gx1 - gx0) / 64, (gy1 - gy0) / 64, 0.5);
    const grid = new Map();
    const cells = b => { const out = []; for (let i = Math.floor((b.x0 - gx0) / cell); i <= Math.floor((b.x1 - gx0) / cell); i++) for (let j = Math.floor((b.y0 - gy0) / cell); j <= Math.floor((b.y1 - gy0) / cell); j++) out.push(i + "," + j); return out; };
    boxes.forEach((b, k) => { for (const c of cells(b)) { if (!grid.has(c)) grid.set(c, []); grid.get(c).push(k); } });
    const near = b => { const s = new Set(); for (const c of cells(b)) for (const k of grid.get(c) || []) s.add(k); return s; };
    const covered = (x, y, self) => {
      const c = `${Math.floor((x - gx0) / cell)},${Math.floor((y - gy0) / cell)}`;
      for (const k of grid.get(c) || []) {
        const b = boxes[k];
        if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
        if (insidePiece(P[k], x, y)) return true;
      }
      return false;
    };
    const kept = [];
    P.forEach((p, k) => {
      for (let i = 0, n = p.length; i < n; i++) {
        const a = p[i], b = p[(i + 1) % n];
        const eb = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
        const ts = [0, 1];
        const dx = b.x - a.x, dy = b.y - a.y;
        for (const j of near(eb)) {
          if (j === k) continue;
          const q = P[j], B = boxes[j];
          if (B.x1 < eb.x0 || B.x0 > eb.x1 || B.y1 < eb.y0 || B.y0 > eb.y1) continue;
          for (let m = 0, nq = q.length; m < nq; m++) {
            const c = q[m], d = q[(m + 1) % nq], ex = d.x - c.x, ey = d.y - c.y;
            const den = dx * ey - dy * ex;
            if (Math.abs(den) < 1e-12) continue;
            const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / den, u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / den;
            if (t > 1e-9 && t < 1 - 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
          }
        }
        ts.sort((p1, p2) => p1 - p2);
        const L = Math.hypot(dx, dy); if (L < 1e-12) continue;
        const ox = dy / L * 1e-4, oy = -dx / L * 1e-4;                // outward normal for a CCW piece
        for (let s = 0; s + 1 < ts.length; s++) {
          if (ts[s + 1] - ts[s] < 1e-9) continue;
          const tm = (ts[s] + ts[s + 1]) / 2, mx = a.x + dx * tm, my = a.y + dy * tm;
          if (!covered(mx + ox, my + oy)) kept.push([{ x: a.x + dx * ts[s], y: a.y + dy * ts[s] }, { x: a.x + dx * ts[s + 1], y: a.y + dy * ts[s + 1] }]);
        }
      }
    });
    return chain(kept);
  }

  // join directed segments end-to-start into loops (tolerant snapping)
  function chain(segs) {
    const Q = 1e-3, key = p => `${Math.round(p.x / Q)},${Math.round(p.y / Q)}`;
    const starts = new Map();
    segs.forEach((s, i) => { const k = key(s[0]); if (!starts.has(k)) starts.set(k, []); starts.get(k).push(i); });
    const used = new Uint8Array(segs.length), loops = [];
    const findNext = p => {
      const kx = Math.round(p.x / Q), ky = Math.round(p.y / Q);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const i of starts.get(`${kx + dx},${ky + dy}`) || []) if (!used[i]) return i;
      }
      return -1;
    };
    for (let i0 = 0; i0 < segs.length; i0++) {
      if (used[i0]) continue;
      used[i0] = 1;
      const pts = [segs[i0][0], segs[i0][1]];
      let closed = false;
      for (;;) {
        const end = pts[pts.length - 1];
        if (pts.length > 2 && Math.hypot(end.x - pts[0].x, end.y - pts[0].y) < 2 * Q) { pts.pop(); closed = true; break; }
        const i = findNext(end);
        if (i < 0) break;
        used[i] = 1; pts.push(segs[i][1]);
      }
      loops.push({ pts: simplify(pts, closed), closed });
    }
    return loops.filter(l => l.pts.length > 1);
  }
  function simplify(pts, closed) {          // drop points that sit on a straight run
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = out.length ? out[out.length - 1] : (closed ? pts[pts.length - 1] : null), b = pts[i], c = pts[i + 1] ?? (closed ? pts[0] : null);
      if (a && c) {
        const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if (Math.abs(cr) < 1e-7 && (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) > 0) continue;
      }
      out.push(b);
    }
    return out;
  }

  // rings: [{pts, closed}] in mm; width in mm. Returns { pieces, loops }.
  function outline(rings, width, cap = "butt", join = "miter", miterLimit = 4, tol = 0.05) {
    const h = width / 2, P = [];
    for (const r of rings) P.push(...pieces(r.pts, r.closed, h, cap, join, miterLimit, tol));
    return { pieces: P, loops: P.length ? boundary(P) : [] };
  }
  return { outline };
})();
