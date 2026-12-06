// ---------- Thin: thin filled shapes -> centre lines ----------
// Many line drawings draw each line as a thin filled shape (often tapered). For each separate piece of a
// filled shape: rasterise it, measure its thickness (distance transform), and if it is no thicker than the
// limit, thin it to a one-pixel skeleton and trace that into polylines down the middle.
const Thin = (() => {
  function ringBox(r) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } return { x0, y0, x1, y1 }; }
  function inside(r, x, y) { let c = false; for (let j = 0, n = r.length; j < n; j++) { const a = r[j === 0 ? n - 1 : j - 1], b = r[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; }

  // split even-odd rings into pieces: each outer ring with the holes directly inside it
  function components(rings) {
    const R = rings.filter(r => r.length > 2).map(r => ({ r, bb: ringBox(r), depth: 0, parent: -1 }));
    R.sort((a, b) => (b.bb.x1 - b.bb.x0) * (b.bb.y1 - b.bb.y0) - (a.bb.x1 - a.bb.x0) * (a.bb.y1 - a.bb.y0));   // big first
    for (let i = 0; i < R.length; i++) {
      const p = R[i].r[0];
      for (let j = i - 1; j >= 0; j--) {                      // smallest container = nearest larger ring containing it
        const b = R[j].bb;
        if (p.x < b.x0 || p.x > b.x1 || p.y < b.y0 || p.y > b.y1) continue;
        if (inside(R[j].r, p.x, p.y)) { if (R[i].parent < 0 || (R[R[i].parent].bb.x1 - R[R[i].parent].bb.x0) > (b.x1 - b.x0)) { R[i].parent = j; } }
      }
    }
    // depth from parent chain (parents come earlier: bigger)
    for (let i = 0; i < R.length; i++) R[i].depth = R[i].parent < 0 ? 0 : R[R[i].parent].depth + 1;
    const comps = [];
    const idx = new Map();
    R.forEach((e, i) => { if (e.depth % 2 === 0) { idx.set(i, comps.length); comps.push([e.r]); } });
    R.forEach(e => { if (e.depth % 2 === 1 && idx.has(e.parent)) comps[idx.get(e.parent)].push(e.r); });
    return comps;
  }

  // rasterise one component at `res` units per pixel (y up in, y down in raster)
  function raster(comp, res) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of comp) { const b = ringBox(r); x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1); }
    const W = Math.ceil((x1 - x0) / res) + 4, H = Math.ceil((y1 - y0) / res) + 4;
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.beginPath();
    for (const r of comp) { r.forEach((p, i) => { const X = (p.x - x0) / res + 2, Y = (y1 - p.y) / res + 2; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); }
    g.fillStyle = "#000"; g.fill("evenodd");
    const d = g.getImageData(0, 0, W, H).data, B = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) B[i] = d[4 * i + 3] > 127 ? 1 : 0;
    return { B, W, H, toUnits: (x, y) => ({ x: x0 + (x + 0.5 - 2) * res, y: y1 - (y + 0.5 - 2) * res }) };
  }

  // largest inscribed distance (pixels), chamfer 3-4
  function maxDist(B, W, H) {
    const D = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) D[i] = B[i] ? 1e9 : 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!B[i]) continue;
      D[i] = Math.min(D[i], D[i - 1] + 3, D[i - W] + 3, D[i - W - 1] + 4, D[i - W + 1] + 4); }
    let m = 0;
    for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; if (!B[i]) continue;
      D[i] = Math.min(D[i], D[i + 1] + 3, D[i + W] + 3, D[i + W + 1] + 4, D[i + W - 1] + 4); if (D[i] > m) m = D[i]; }
    return m / 3;
  }

  // fill enclosed paper areas smaller than maxArea px
  function fillPinholes(B, W, H, maxArea) {
    const seen = new Uint8Array(W * H), stack = [];
    for (let s = 0; s < W * H; s++) {
      if (B[s] || seen[s]) continue;
      const comp = []; let border = false;
      stack.push(s); seen[s] = 1;
      while (stack.length) {
        const i = stack.pop(); comp.push(i);
        const x = i % W, y = (i / W) | 0;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
        for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < W * H && !B[j] && !seen[j] && Math.abs((j % W) - x) <= 1) { seen[j] = 1; stack.push(j); }
      }
      if (!border && comp.length <= maxArea) for (const i of comp) B[i] = 1;
    }
  }
  // Zhang-Suen thinning, in place
  function thin(B, W, H) {
    const del = [];
    for (let changed = true, pass = 0; changed && pass < 500; pass++) {
      changed = false;
      for (const step of [0, 1]) {
        del.length = 0;
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
          const i = y * W + x; if (!B[i]) continue;
          const p2 = B[i - W], p3 = B[i - W + 1], p4 = B[i + 1], p5 = B[i + W + 1], p6 = B[i + W], p7 = B[i + W - 1], p8 = B[i - 1], p9 = B[i - W - 1];
          const n = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (n < 2 || n > 6) continue;
          const s = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let a = 0; for (let k = 0; k < 8; k++) if (!s[k] && s[k + 1]) a++;
          if (a !== 1) continue;
          if (step === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
          del.push(i);
        }
        if (del.length) { changed = true; for (const i of del) B[i] = 0; }
      }
    }
  }

  // skeleton pixels -> polylines (pixel coords)
  function tracePaths(B, W, H) {
    // m-adjacency: straight neighbours always; a corner neighbour only if neither straight pixel between them is set
    const nb = i => {
      const out = [];
      for (const o of [-W, 1, W, -1]) if (B[i + o]) out.push(i + o);
      for (const [o, a, c] of [[-W - 1, -W, -1], [-W + 1, -W, 1], [W + 1, W, 1], [W - 1, W, -1]])
        if (B[i + o] && !B[i + a] && !B[i + c]) out.push(i + o);
      return out;
    };
    const deg = i => nb(i).length;
    const visitedEdge = new Set(), key = (a, b) => a < b ? a + "," + b : b + "," + a;
    const paths = [];
    const nodes = [];
    for (let i = 0; i < W * H; i++) if (B[i] && deg(i) !== 2) nodes.push(i);
    const walk = (start, next) => {
      const path = [start]; let prev = start, cur = next;
      visitedEdge.add(key(start, next));
      for (;;) {
        path.push(cur);
        if (deg(cur) !== 2) break;
        const nx = nb(cur).find(j => j !== prev && !visitedEdge.has(key(cur, j)));
        if (nx === undefined) break;
        visitedEdge.add(key(cur, nx)); prev = cur; cur = nx;
        if (cur === start) { path.push(cur); break; }
      }
      return path;
    };
    for (const s of nodes) for (const j of nb(s)) if (!visitedEdge.has(key(s, j))) paths.push(walk(s, j));
    for (let i = 0; i < W * H; i++) if (B[i] && deg(i) === 2) {          // pure loops (no nodes)
      const j = nb(i).find(j => !visitedEdge.has(key(i, j)));
      if (j !== undefined) paths.push(walk(i, j));
    }
    return { paths, deg };
  }

  // rings: list of point arrays (one filled shape, even-odd). limit, res: units.
  // returns { lines: [{pts, closed}], keep: [ring...] }  (keep = pieces thicker than the limit)
  function toLines(rings, limit, res) {
    const lines = [], keep = [];
    for (const comp of components(rings)) {
      let { B, W, H, toUnits } = raster(comp, res);
      if (W * H > 6e6) { keep.push(...comp); continue; }                  // too big to rasterise: leave as a shape
      const width = 2 * maxDist(B, W, H) * res;
      if (width > limit) { keep.push(...comp); continue; }
      fillPinholes(B, W, H, (width / res) ** 2 * 1.5);   // holes smaller than the line itself are artifacts
      thin(B, W, H);
      const { paths, deg } = tracePaths(B, W, H);
      // prune short spurs: a branch from a free end to a junction shorter than the shape's width
      const spur = Math.max(2, (width / res) * 1.2);
      const kept = paths.filter(p => !(p.length < spur && (deg(p[0]) === 1) !== (deg(p[p.length - 1]) === 1) && Math.max(deg(p[0]), deg(p[p.length - 1])) >= 3));
      for (const p of kept) {
        if (p.length < 2) continue;
        const closed = p.length > 3 && p[0] === p[p.length - 1];
        const pts = (closed ? p.slice(0, -1) : p).map(i => toUnits(i % W, Math.floor(i / W)));
        lines.push({ pts: Smooth.poly(pts, closed, res * 1.5, res / 2), closed });
      }
    }
    return { lines, keep };
  }
  return { toLines };
})();
