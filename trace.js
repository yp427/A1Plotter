// ---------- Trace: bitmap -> SVG of filled shapes ----------
// Pixels darker than the threshold are ink. The tracer walks the borders between ink and paper
// pixels into closed loops, drops specks, straightens pixel staircases, and writes one even-odd path.
const Trace = (() => {
  // lum: Float32Array W*H, 0 = black .. 1 = white. thr: ink if lum < thr. minArea: px². tol: px.
  // smooth: 0 = raw pixel outline straightened; >0 = Gaussian smoothing (sigma in px) that stops at corners
  function trace(lum, W, H, thr, minArea = 6, tol = 0.75, smooth = 0) {
    const ink = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) ink[i] = lum[i] < thr ? 1 : 0;
    const B = (x, y) => x >= 0 && y >= 0 && x < W && y < H && ink[y * W + x] === 1;
    const VW = W + 1, NV = VW * (H + 1);
    // outgoing border edges per vertex, as a 4-bit mask of directions 0 right, 1 down, 2 left, 3 up
    const out = new Uint8Array(NV);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!ink[y * W + x]) continue;
      if (!B(x, y - 1)) out[y * VW + x] |= 1;                 // top: (x,y) -> (x+1,y)
      if (!B(x + 1, y)) out[y * VW + x + 1] |= 2;             // right: (x+1,y) -> (x+1,y+1)
      if (!B(x, y + 1)) out[(y + 1) * VW + x + 1] |= 4;       // bottom: (x+1,y+1) -> (x,y+1)
      if (!B(x - 1, y)) out[(y + 1) * VW + x] |= 8;           // left: (x,y+1) -> (x,y)
    }
    const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
    const loops = [];
    for (let v0 = 0; v0 < NV; v0++) {
      while (out[v0]) {
        let v = v0, dir = [0, 1, 2, 3].find(d => out[v0] & (1 << d));
        const pts = [];
        for (;;) {
          out[v] &= ~(1 << dir);
          pts.push(v);
          v += DX[dir] + DY[dir] * VW;
          if (v === v0) break;                                   // loop closed
          const m = out[v];
          if (!m) break;
          // at a saddle prefer turning right, which keeps diagonal ink pixels apart
          const pref = [(dir + 1) & 3, dir, (dir + 3) & 3, (dir + 2) & 3];
          dir = pref.find(d => m & (1 << d));
        }
        if (pts.length < 4) continue;
        const poly = pts.map(p => ({ x: p % VW, y: Math.floor(p / VW) }));
        if (Math.abs(area(poly)) < minArea) continue;
        loops.push(smooth > 0 ? closedDP(smoothLoop(poly, smooth), 0.3) : simplify(poly, tol));
      }
    }
    return loops.filter(l => l.length > 2);
  }
  // Smooth a dense pixel-corner loop. Work on edge midpoints (already halves the staircase), find corners
  // (sharp turns that are a local peak), then average each point with its neighbours along the loop,
  // never reaching past a corner, so corners stay sharp and curves go smooth.
  function smoothLoop(p, sigma) {
    const n = p.length;
    const m = p.map((q, i) => { const r = p[(i + 1) % n]; return { x: (q.x + r.x) / 2, y: (q.y + r.y) / 2 }; });
    const k = Math.max(2, Math.round(2 * sigma)), at = i => m[((i % n) + n) % n];
    const turn = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = at(i - k), b = m[i], c = at(i + k);
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const L = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
      turn[i] = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / L)));
    }
    const corner = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (turn[i] < 1.0) continue;                         // ~57°: gentler turns are curve, not corner
      let peak = true;
      for (let j = 1; j <= k && peak; j++) if (turn[(i + j) % n] > turn[i] || turn[(i - j + n) % n] > turn[i]) peak = false;
      if (peak) corner[i] = 1;
    }
    const R = Math.ceil(3 * sigma), w = Array.from({ length: R + 1 }, (_, j) => Math.exp(-j * j / (2 * sigma * sigma)));
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      if (corner[i]) { out[i] = m[i]; continue; }
      let sx = m[i].x * w[0], sy = m[i].y * w[0], sw = w[0];
      for (const dir of [1, -1]) for (let j = 1; j <= R; j++) {
        const idx = ((i + dir * j) % n + n) % n, q = m[idx];
        sx += q.x * w[j]; sy += q.y * w[j]; sw += w[j];
        if (corner[idx]) break;                            // stop at a corner
      }
      out[i] = { x: sx / sw, y: sy / sw };
    }
    return out;
  }
  function closedDP(q, tol) {
    if (q.length < 4) return q;
    let far = 0, fd = -1;
    for (let i = 1; i < q.length; i++) { const d = (q[i].x - q[0].x) ** 2 + (q[i].y - q[0].y) ** 2; if (d > fd) { fd = d; far = i; } }
    const A = dp(q.slice(0, far + 1), tol), Bp = dp([...q.slice(far), q[0]], tol);
    return [...A.slice(0, -1), ...Bp.slice(0, -1)];
  }
  function area(p) { let a = 0; for (let i = 0, n = p.length; i < n; i++) { const q = p[i], r = p[(i + 1) % n]; a += q.x * r.y - r.x * q.y; } return a / 2; }

  // closed-polygon Douglas-Peucker, after dropping straight-run points
  function simplify(p, tol) {
    const q = [];
    for (let i = 0, n = p.length; i < n; i++) {
      const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
      if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) !== 0) q.push(b);
    }
    if (q.length < 4) return q;
    // split at the point farthest from q[0]
    let far = 0, fd = -1;
    for (let i = 1; i < q.length; i++) { const d = (q[i].x - q[0].x) ** 2 + (q[i].y - q[0].y) ** 2; if (d > fd) { fd = d; far = i; } }
    const A = dp(q.slice(0, far + 1), tol), Bp = dp([...q.slice(far), q[0]], tol);
    return [...A.slice(0, -1), ...Bp.slice(0, -1)];
  }
  function dp(pts, tol) {
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      const a = pts[i], b = pts[j], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1e-12;
      let md = -1, mk = -1;
      for (let k = i + 1; k < j; k++) { const d = Math.abs((pts[k].x - a.x) * dy - (pts[k].y - a.y) * dx) / L; if (d > md) { md = d; mk = k; } }
      if (md > tol) { keep[mk] = 1; stack.push([i, mk], [mk, j]); }
    }
    return pts.filter((_, k) => keep[k]);
  }

  // loops in traced-pixel units -> SVG text sized in original pixels (96 dpi)
  function toSvg(loops, W, H, scaleBack) {
    const f = v => +(v * scaleBack).toFixed(2);
    const d = loops.map(l => "M" + l.map(p => `${f(p.x)} ${f(p.y)}`).join("L") + "Z").join("");
    const w = f(W), h = f(H);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}px" height="${h}px" viewBox="0 0 ${w} ${h}"><path fill="#000" fill-rule="evenodd" d="${d}"/></svg>`;
  }
  return { trace, toSvg };
})();
