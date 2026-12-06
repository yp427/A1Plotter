// ---------- Smooth: take the jaggies out of a polyline, keep its corners ----------
// Resample evenly, mark corners (sharp turns that are a local peak), average each point with its
// neighbours along the line (Gaussian) without reaching past a corner, then drop redundant points.
const Smooth = (() => {
  // keep every original vertex and add points between them so no gap exceeds `step`
  function resample(pts, closed, step) {
    const P = closed ? [...pts, pts[0]] : pts, out = [P[0]];
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(L / step);
      for (let k = 1; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
      if (!(closed && i === P.length - 1)) out.push(b);
    }
    return out;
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
  // pts: [{x,y}], sigma and step in the same units as pts
  function poly(pts, closed, sigma, step) {
    if (sigma <= 0 || pts.length < 3) return pts;
    const m = resample(pts, closed, step), n = m.length;
    if (n < 5) return pts;
    const s = sigma / step, k = Math.max(2, Math.round(2 * s));
    const at = i => closed ? m[((i % n) + n) % n] : m[Math.max(0, Math.min(n - 1, i))];
    const turn = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = at(i - k), b = m[i], c = at(i + k);
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const L = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      turn[i] = L > 0 ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / L))) : 0;
    }
    const corner = new Uint8Array(n);
    if (!closed) corner[0] = corner[n - 1] = 1;               // open lines keep their ends
    for (let i = 0; i < n; i++) {
      if (turn[i] < 1.0) continue;                           // ~57°
      let peak = true;
      for (let j = 1; j <= k && peak; j++) {
        const a = closed ? (i + j) % n : i + j, b = closed ? (i - j + n) % n : i - j;
        if ((a < n && turn[a] > turn[i]) || (b >= 0 && turn[b] > turn[i])) peak = false;
      }
      if (peak) corner[i] = 1;
    }
    const R = Math.ceil(3 * s), w = Array.from({ length: R + 1 }, (_, j) => Math.exp(-j * j / (2 * s * s)));
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      if (corner[i]) { out[i] = m[i]; continue; }
      let sx = m[i].x * w[0], sy = m[i].y * w[0], sw = w[0];
      for (const dir of [1, -1]) for (let j = 1; j <= R; j++) {
        let idx = i + dir * j;
        if (closed) idx = ((idx % n) + n) % n; else if (idx < 0 || idx >= n) break;
        const q = m[idx];
        sx += q.x * w[j]; sy += q.y * w[j]; sw += w[j];
        if (corner[idx]) break;
      }
      out[i] = { x: sx / sw, y: sy / sw };
    }
    if (closed) {                                            // DP on a loop: split at the point farthest from the first
      let far = 0, fd = -1;
      for (let i = 1; i < n; i++) { const d = (out[i].x - out[0].x) ** 2 + (out[i].y - out[0].y) ** 2; if (d > fd) { fd = d; far = i; } }
      const A = dp(out.slice(0, far + 1), step * 0.3), B = dp([...out.slice(far), out[0]], step * 0.3);
      return [...A.slice(0, -1), ...B.slice(0, -1)];
    }
    return dp(out, step * 0.3);
  }
  return { poly };
})();
