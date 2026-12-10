// ---------- Colours: shared colour merging (SVG + image) and image colour detection ----------
// Merge rules shared with the SVG import:
//  - near-blacks (no RGB channel above NEAR_BLACK) are one black: no pen tells them apart
//    (images: only when the colour has lost its hue too, so a dark red shadow stays red)
//  - colours within MERGE (RGB distance) of a bigger colour join it (biggest first)
//  - a colour with under `minor` of the ink folds into the nearest bigger colour (SVG 8%, images 2%:
//    for images blend removal already cleans the edge tints that rule was made for)
const Colours = (() => {
  const MERGE = 80, NEAR_BLACK = 100, MINOR_SVG = 0.08, MINOR_IMAGE = 0.02;
  const HUELESS = 25;                        // Lab chroma under this: no hue a pen could show (images)
  const dark = v => Math.max(v[0], v[1], v[2]) <= NEAR_BLACK;
  const dist = (a, c) => dark(a) && dark(c) ? 0 : Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
  const chromaV = v => { const l = lab(...v.map(Math.round)); return Math.hypot(l[1], l[2]); };
  const darkImg = v => dark(v) && chromaV(v) < HUELESS;
  const distImg = (a, c) => darkImg(a) && darkImg(c) ? 0 : Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
  const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const rgbHex = v => "#" + v.map(x => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");

  // entries: [{ key, v:[r,g,b], n }]. Returns centres [{ key, v, n, members:[key] }], biggest first.
  function cluster(entries, merge = MERGE, D = dist) {
    const centres = [];
    for (const e of [...entries].sort((a, c) => c.n - a.n)) {
      const hit = centres.find(c => D(e.v, c.v) <= merge);
      if (hit) { hit.n += e.n; hit.members.push(e.key); } else centres.push({ key: e.key, v: e.v, n: e.n, members: [e.key] });
    }
    return centres;
  }
  // fold centres under `minor` of the total into the nearest bigger one (in place on the list returned)
  function foldMinor(centres, minor, D = dist) {
    const total = centres.reduce((s, c) => s + c.n, 0), major = centres.filter(c => c.n >= minor * total);
    if (!major.length && centres.length) major.push(centres[0]);
    for (const c of centres) if (!major.includes(c)) {
      const to = major.reduce((b, m) => D(c.v, m.v) < D(c.v, b.v) ? m : b, major[0]);
      to.members.push(...c.members);
    }
    return major;
  }
  // SVG import: Map hex -> ink weight. Returns Map hex -> merged hex.
  function mergeSvg(cols) {
    const major = foldMinor(cluster([...cols].map(([hex, n]) => ({ key: hex, v: hexRgb(hex), n }))), MINOR_SVG);
    const to = new Map();
    for (const c of major) for (const m of c.members) to.set(m, c.key);
    return to;
  }

  // ---------- image detection ----------
  const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  function lab(r, g, b) {
    const R = LIN[r], G = LIN[g], B = LIN[b];
    const f = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // Stage A (once per image): k-means in Lab (over-segments on purpose), then drop blend clusters.
  // rgba: W*H*4 (already flattened on white, already upscaled by `up`).
  function analyse(rgba, W, H, up, K = 12) {
    const N = W * H, L = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { const c = lab(rgba[4 * i], rgba[4 * i + 1], rgba[4 * i + 2]); L[3 * i] = c[0]; L[3 * i + 1] = c[1]; L[3 * i + 2] = c[2]; }
    // sample, k-means++ seeding, Lloyd iterations
    const rand = rng(1), step = Math.max(1, Math.floor(N / 40000)), S = [];
    for (let i = 0; i < N; i += step) S.push(i);
    const d2 = (i, c) => { const a = L[3 * i] - c[0], b = L[3 * i + 1] - c[1], e = L[3 * i + 2] - c[2]; return a * a + b * b + e * e; };
    const C = [[...L.slice(3 * S[0], 3 * S[0] + 3)]], md = new Float64Array(S.length).fill(Infinity);
    while (C.length < K) {
      let sum = 0;
      for (let j = 0; j < S.length; j++) { md[j] = Math.min(md[j], d2(S[j], C[C.length - 1])); sum += md[j]; }
      if (!(sum > 0)) break;
      let r = rand() * sum, j = 0;
      while (j < S.length - 1 && (r -= md[j]) > 0) j++;
      C.push([L[3 * S[j]], L[3 * S[j] + 1], L[3 * S[j] + 2]]);
    }
    const k = C.length, nearest = i => { let b = 0, bd = Infinity; for (let c = 0; c < k; c++) { const d = d2(i, C[c]); if (d < bd) { bd = d; b = c; } } return b; };
    for (let it = 0; it < 30; it++) {
      const acc = Array.from({ length: k }, () => [0, 0, 0, 0]);
      for (const i of S) { const c = nearest(i), a = acc[c]; a[0] += L[3 * i]; a[1] += L[3 * i + 1]; a[2] += L[3 * i + 2]; a[3]++; }
      let moved = 0;
      for (let c = 0; c < k; c++) if (acc[c][3]) { const nc = [acc[c][0] / acc[c][3], acc[c][1] / acc[c][3], acc[c][2] / acc[c][3]]; moved = Math.max(moved, Math.hypot(nc[0] - C[c][0], nc[1] - C[c][1], nc[2] - C[c][2])); C[c] = nc; }
      if (moved < 0.2) break;
    }
    const lab0 = new Uint8Array(N);
    for (let i = 0; i < N; i++) lab0[i] = nearest(i);
    // per cluster: count, mean RGB, share of pixels near a boundary (blends live in thin bands along edges)
    const cl = Array.from({ length: k }, (_, c) => ({ c, n: 0, rgb: [0, 0, 0], lab: C[c], edge: 0, blend: null }));
    for (let i = 0; i < N; i++) { const q = cl[lab0[i]]; q.n++; q.rgb[0] += rgba[4 * i]; q.rgb[1] += rgba[4 * i + 1]; q.rgb[2] += rgba[4 * i + 2]; }
    for (const q of cl) if (q.n) q.rgb = q.rgb.map(v => v / q.n);
    const r = Math.max(1, Math.round(0.7 * up)), D = boundaryDist(lab0, W, H);
    for (let i = 0; i < N; i++) if (D[i] <= r) cl[lab0[i]].edge++;
    for (const q of cl) q.edge = q.n ? q.edge / q.n : 0;
    // blend = mostly edge pixels, colour lying between two bigger real colours
    const order = cl.filter(q => q.n).sort((a, b) => b.n - a.n);
    for (const q of order) {
      if (q.edge < 0.75) continue;
      let best = null;
      for (const a of order) for (const b of order) {
        if (a === q || b === q || a.c >= b.c || a.n < q.n || b.n < q.n || a.blend || b.blend) continue;
        const d = [0, 1, 2].map(j => b.lab[j] - a.lab[j]), dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
        if (!dd) continue;
        const t = ((q.lab[0] - a.lab[0]) * d[0] + (q.lab[1] - a.lab[1]) * d[1] + (q.lab[2] - a.lab[2]) * d[2]) / dd;
        if (t < 0.1 || t > 0.9) continue;
        const e = Math.hypot(a.lab[0] + t * d[0] - q.lab[0], a.lab[1] + t * d[1] - q.lab[1], a.lab[2] + t * d[2] - q.lab[2]);
        if (e < 12 && (!best || e < best.e)) best = { e, a, b, d, dd };
      }
      if (best) q.blend = best;
    }
    // blend pixels go to whichever end colour they're nearer
    for (let i = 0; i < N; i++) {
      const q = cl[lab0[i]]; if (!q.blend) continue;
      const { a, b, d, dd } = q.blend, t = ((L[3 * i] - a.lab[0]) * d[0] + (L[3 * i + 1] - a.lab[1]) * d[1] + (L[3 * i + 2] - a.lab[2]) * d[2]) / dd;
      lab0[i] = t < 0.5 ? a.c : b.c;
    }
    const real = order.filter(q => !q.blend);
    for (const q of real) q.n = 0;
    for (let i = 0; i < N; i++) cl[lab0[i]].n++;
    return { W, H, up, labels: lab0, real: real.filter(q => q.n).map(q => ({ c: q.c, n: q.n, v: q.rgb, lab: q.lab })), blends: order.length - real.length };
  }
  // city-block distance to the nearest pixel whose label differs from a 4-neighbour's
  function boundaryDist(lb, W, H) {
    const D = new Uint16Array(W * H), BIG = 65000;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, v = lb[i];
      D[i] = (x > 0 && lb[i - 1] !== v) || (x < W - 1 && lb[i + 1] !== v) || (y > 0 && lb[i - W] !== v) || (y < H - 1 && lb[i + W] !== v) ? 0 : BIG;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x > 0) D[i] = Math.min(D[i], D[i - 1] + 1); if (y > 0) D[i] = Math.min(D[i], D[i - W] + 1); }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) D[i] = Math.min(D[i], D[i + 1] + 1); if (y < H - 1) D[i] = Math.min(D[i], D[i + W] + 1); }
    return D;
  }

  const labDist = (a, c) => { if (darkImg(a) && darkImg(c)) return 0; const p = lab(...a.map(Math.round)), q = lab(...c.map(Math.round)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  // Image tolerance (Lab ΔE, by eye): two colours merge when closer than `tol`. Colours with a hue (chroma >= 8)
  // only merge when their hues are within TOL_HUE degrees, and a colour with a hue joins a grey/black only within
  // half the tolerance, so a green never folds into black or a yellow into grey. Hueless near-blacks are always one.
  const TOL_DEFAULT = 25, TOL_MIN = 5, TOL_MAX = 60, TOL_HUE = 30, HUE_C = 8;   // chroma from which a colour has a hue
  function tolMerge(tol) {
    return (a, c) => {
      if (darkImg(a) && darkImg(c)) return true;
      const p = lab(...a.map(Math.round)), q = lab(...c.map(Math.round)), e = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (e > tol) return false;
      // a hueless near-black counts as grey here: its faint tint (olive, brown) isn't a hue a pen shows
      const ca = darkImg(a) ? 0 : Math.hypot(p[1], p[2]), cc = darkImg(c) ? 0 : Math.hypot(q[1], q[2]);
      if (ca >= HUE_C && cc >= HUE_C) { const dh = Math.abs(((Math.atan2(p[2], p[1]) - Math.atan2(q[2], q[1])) * 180 / Math.PI % 360 + 540) % 360 - 180); return dh <= TOL_HUE; }
      if (ca >= HUE_C || cc >= HUE_C) return e <= tol / 2;
      return true;
    };
  }
  // colours at a tolerance, before cleanup (cheap: for the slider readout and for split)
  function centresAt(A, tol) {
    const ok = tolMerge(tol), centres = [];
    for (const e of [...A.real].sort((a, c) => c.n - a.n)) {
      const hit = centres.find(c => ok(e.v, c.v));
      if (hit) { hit.n += e.n; hit.members.push(e.c); } else centres.push({ key: e.c, v: e.v, n: e.n, members: [e.c] });
    }
    const paper = paperFlags(A, centres), ink = centres.filter((_, i) => !paper[i]), keep = centres.filter((_, i) => paper[i]);
    return [...keep, ...(ink.length ? foldMinor(ink, MINOR_IMAGE, labDist) : [])];
  }
  const countAt = (A, tol) => centresAt(A, tol || TOL_DEFAULT).length;
  // Stage B: merge real colours at tolerance `tol` (0 = default), mark paper, clean up.
  // Returns { colours:[{hex, n, paper, bg}], labels (index into colours), tol }.
  function split(A, tol) {
    tol = Math.max(TOL_MIN, Math.min(TOL_MAX, tol || TOL_DEFAULT));
    const centres = centresAt(A, tol);
    const map = new Uint8Array(256);
    centres.forEach((c, j) => { for (const m of c.members) map[m] = j; });
    const N = A.W * A.H, lb = new Uint8Array(N);
    for (let i = 0; i < N; i++) lb[i] = map[A.labels[i]];
    cleanup(lb, A.W, A.H, centres.length, A.up, centres.map(c => lab(...c.v.map(Math.round))));
    const n = new Array(centres.length).fill(0);
    for (let i = 0; i < N; i++) n[lb[i]]++;
    const paper = paperFlags(A, centres, lb, map);
    const colours = centres.map((c, j) => ({ hex: rgbHex(c.v), n: n[j], paper: paper[j], bg: j === paper.bg }));
    return { colours, labels: lb, tol, W: A.W, H: A.H, up: A.up };
  }
  // paper: the colour around the image's border, and light neutral colours (whites, creams, light greys).
  // Pale tints (chroma 8 and up, e.g. a pale blue) are ink.
  const PAPER_CHROMA = 8;
  function paperFlags(A, centres, lb, map) {
    if (!lb) { map = new Uint8Array(256); centres.forEach((c, j) => { for (const m of c.members) map[m] = j; }); }
    const { W, H } = A, at = i => lb ? lb[i] : map[A.labels[i]], cnt = new Array(centres.length).fill(0);
    let tot = 0;
    for (let x = 0; x < W; x++) { cnt[at(x)]++; cnt[at((H - 1) * W + x)]++; tot += 2; }
    for (let y = 1; y < H - 1; y++) { cnt[at(y * W)]++; cnt[at(y * W + W - 1)]++; tot += 2; }
    const top = cnt.indexOf(Math.max(...cnt)), bg = cnt[top] >= 0.4 * tot ? top : -1;
    const flags = centres.map((c, j) => {
      const l = lab(...c.v.map(Math.round));
      return j === bg || (l[0] > 55 && Math.hypot(l[1], l[2]) < PAPER_CHROMA);
    });
    flags.bg = bg;      // the background: the colour around the image's border (-1 if no colour holds 40% of it)
    return flags;
  }
  // majority filter, then specks and slivers (smaller than ~1.5 original px across) join their neighbour
  function cleanup(lb, W, H, k, up, labs) {
    const r = Math.max(1, Math.round(up / 2)), src = lb.slice(), cnt = new Uint16Array(k);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      cnt.fill(0);
      for (let dy = -r; dy <= r; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -r; dx <= r; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) cnt[src[yy * W + xx]]++; } }
      let b = src[y * W + x]; for (let j = 0; j < k; j++) if (cnt[j] > cnt[b]) b = j;
      lb[y * W + x] = b;
    }
    // thin bands of a colour that lies between its two neighbours (grey along a black/cream edge) are edge blends:
    // pixels in bands thinner than ~2 original px go to the neighbour colour around them
    const between = (j, a, b) => {
      const A = labs[a], B = labs[b], Q = labs[j], d = [0, 1, 2].map(i => B[i] - A[i]), dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      if (!dd) return false;
      const t = ((Q[0] - A[0]) * d[0] + (Q[1] - A[1]) * d[1] + (Q[2] - A[2]) * d[2]) / dd;
      return t > 0.1 && t < 0.9 && Math.hypot(A[0] + t * d[0] - Q[0], A[1] + t * d[1] - Q[1], A[2] + t * d[2] - Q[2]) < 15;
    };
    const rb = Math.max(1, Math.round(up)), D = boundaryDist(lb, W, H), BIG = 65000, R = new Uint16Array(W * H);
    for (let i = 0; i < W * H; i++) R[i] = D[i] > rb ? 0 : BIG;           // distance (inside the same colour) to a pixel deeper than rb
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x > 0 && lb[i - 1] === lb[i]) R[i] = Math.min(R[i], R[i - 1] + 1); if (y > 0 && lb[i - W] === lb[i]) R[i] = Math.min(R[i], R[i - W] + 1); }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1 && lb[i + 1] === lb[i]) R[i] = Math.min(R[i], R[i + 1] + 1); if (y < H - 1 && lb[i + W] === lb[i]) R[i] = Math.min(R[i], R[i + W] + 1); }
    const src2 = lb.slice(), w = rb + 1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, j = src2[i];
      if (R[i] <= rb) continue;                                              // part of a band at least 2*rb+1 wide
      cnt.fill(0);
      for (let dy = -w; dy <= w; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -w; dx <= w; dx++) { const xx = x + dx; if (xx >= 0 && xx < W) cnt[src2[yy * W + xx]]++; } }
      cnt[j] = 0;
      let a = -1, b = -1;
      for (let q = 0; q < k; q++) if (cnt[q]) { if (a < 0 || cnt[q] > cnt[a]) { b = a; a = q; } else if (b < 0 || cnt[q] > cnt[b]) b = q; }
      if (a >= 0 && b >= 0 && between(j, a, b)) lb[i] = a;
    }
    const minA = Math.max(4, Math.round((1.5 * up) ** 2)), seen = new Uint8Array(W * H), stack = [], nb = new Uint32Array(k);
    for (let s = 0; s < W * H; s++) {
      if (seen[s]) continue;
      const v = lb[s], comp = []; stack.push(s); seen[s] = 1; nb.fill(0);
      const visit = j => { if (lb[j] === v) { if (!seen[j]) { seen[j] = 1; stack.push(j); } } else nb[lb[j]]++; };
      while (stack.length) {
        const i = stack.pop(); comp.push(i);
        const x = i % W, y = (i - x) / W;
        if (x > 0) visit(i - 1); if (x < W - 1) visit(i + 1); if (y > 0) visit(i - W); if (y < H - 1) visit(i + W);
      }
      if (comp.length >= minA) continue;
      let b = -1; for (let j = 0; j < k; j++) if (nb[j] && (b < 0 || nb[j] > nb[b])) b = j;
      if (b >= 0) for (const i of comp) lb[i] = b;
    }
  }
  // Inks: ink colours of one hue that differ mainly in lightness are shades of one pen (one item, one plate,
  // more passes for the darker shades). Two colours share an ink when both have a hue (chroma >= INK_CHROMA, not a near-black)
  // within INK_HUE degrees, or when both have none (black and greys). Paper colours stay on their own.
  // Returns [{ cols:[colour index, light to dark], paper }], lightest ink first.
  const INK_HUE = 15, INK_CHROMA = 8;   // red vs orange is ~25 degrees apart: two pens
  function inks(S) {
    const info = S.colours.map((c, j) => { const v = hexRgb(c.hex), l = lab(...v), C = Math.hypot(l[1], l[2]); return { j, L: l[0], C, grey: C < INK_CHROMA || darkImg(v), h: Math.atan2(l[2], l[1]) * 180 / Math.PI, n: c.n, paper: c.paper }; });
    const par = info.map((_, j) => j), find = j => par[j] === j ? j : (par[j] = find(par[j]));
    const ink = info.filter(q => !q.paper);
    for (const a of ink) for (const b of ink) {
      if (a.j >= b.j) continue;
      const dh = Math.abs(((a.h - b.h) % 360 + 540) % 360 - 180);
      if ((!a.grey && !b.grey && dh <= INK_HUE) || (a.grey && b.grey)) par[find(a.j)] = find(b.j);
    }
    const groups = new Map();
    for (const q of info) { const r = q.paper ? "p" + q.j : find(q.j); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(q); }
    const out = [...groups.values()].map(g => ({ cols: g.sort((a, b) => b.L - a.L).map(q => q.j), paper: g[0].paper,
      L: g.reduce((s, q) => s + q.L * q.n, 0) / Math.max(1, g.reduce((s, q) => s + q.n, 0)) }));
    return out.sort((a, b) => b.L - a.L);
  }
  // luminance-style mask for Trace: 0 where the pixel is colour j, 1 elsewhere
  function mask(S, j) { const m = new Float32Array(S.W * S.H); for (let i = 0; i < m.length; i++) m[i] = S.labels[i] === j ? 0 : 1; return m; }
  const chroma = hex => { const l = lab(...hexRgb(hex)); return Math.hypot(l[1], l[2]); };
  return { MERGE, NEAR_BLACK, HUELESS, TOL_DEFAULT, TOL_MIN, TOL_MAX, countAt, MINOR_SVG, MINOR_IMAGE, dist, distImg, inks, cluster, foldMinor, mergeSvg, analyse, split, mask, lab, chroma, rgbHex };
})();
if (typeof module !== "undefined") module.exports = Colours;
