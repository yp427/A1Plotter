// ---------- Stipple: image tone -> pen dots ----------
// Methods: error diffusion (same-size dots: value by density; mixed sizes: value by size and density) and halftone
// (one dot per cell, size follows darkness). The pen decides the smallest dot (a tap); bigger dots are filled spirals.
// Grid spacing comes from the dot size, so a thick pen gets fewer, bigger dots and the tone is mapped to what it can reach.
const Stipple = (() => {
  const rng = seed => { let a = (seed >>> 0) || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

  // tone controls: lum 0..1 (1 = white) -> darkness 0..1
  function toneMap(o) {
    const bp = (o.black ?? 0) / 100, wp = (o.white ?? 100) / 100, con = (o.contrast ?? 100) / 100, gam = o.gamma ?? 1, ign = (o.ignore ?? 100) / 100;
    return v => {
      v = (v - bp) / Math.max(1e-3, wp - bp); v = Math.min(1, Math.max(0, v));
      v = 0.5 + (v - 0.5) * con; v = Math.min(1, Math.max(0, v));
      v = Math.pow(v, gam);
      if (o.invert) v = 1 - v;
      if (v >= ign) return 0;
      return 1 - v;
    };
  }
  // box-averaged darkness for a grid of cells over the image
  function cells(lum, W, H, nx, ny, tone) {
    const I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += tone(lum[y * W + x]); I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
    const out = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      // cell j counts from the top of the image
      const xa = Math.floor(i * W / nx), xb = Math.max(xa + 1, Math.floor((i + 1) * W / nx)), ya = Math.floor(j * H / ny), yb = Math.max(ya + 1, Math.floor((j + 1) * H / ny));
      const s = I[yb * (W + 1) + xb] - I[ya * (W + 1) + xb] - I[yb * (W + 1) + xa] + I[ya * (W + 1) + xa];
      out[j * nx + i] = s / ((xb - xa) * (yb - ya));
    }
    return out;
  }

  // o: { wMm, hMm, penW, method:'ed'|'halftone', dots:'same'|'mixed', size, min, max, mix (0..100), spacing (0 = auto),
  //      density (10..100: how dark the darkest tone gets), target (0 = off), jitter (0..100), seed, tone... }
  // Returns { dots:[{x,y,d}] (mm, centred on 0,0, y up), cell, cols, rows }
  function make(img, o) {
    const pw = Math.max(0.05, o.penW);
    const tone = toneMap(o);
    const sizes = [];
    let cell;
    const mn = Math.max(pw, o.min || pw), mx = Math.max(mn, o.max || mn * 3);
    if (o.method === "halftone") cell = o.spacing > 0 ? o.spacing : mx * 0.92;
    else if (o.dots === "mixed") {
      cell = o.spacing > 0 ? o.spacing : mn * 1.2 + (mx * 0.92 - mn * 1.2) * (o.mix ?? 50) / 100;
      for (let k = 0; k < 4; k++) sizes.push(mn + (mx - mn) * k / 3);
    } else {
      const d = Math.max(pw, o.size || pw);
      cell = o.spacing > 0 ? o.spacing : d * 1.15; sizes.push(d);
    }
    const run = cellMm => {
      const nx = Math.max(1, Math.round(o.wMm / cellMm)), ny = Math.max(1, Math.round(o.hMm / cellMm));
      const cx = o.wMm / nx, cy = o.hMm / ny, ca = cx * cy;
      const D = cells(img.lum, img.W, img.H, nx, ny, tone), dens = (o.density ?? 100) / 100, R = rng(o.seed || 1), jit = (o.jitter || 0) / 100;
      const dots = [];
      const put = (i, j, d) => {
        const jx = jit ? (R() - 0.5) * jit * cx : 0, jy = jit ? (R() - 0.5) * jit * cy : 0;
        dots.push({ x: -o.wMm / 2 + (i + 0.5) * cx + jx, y: o.hMm / 2 - (j + 0.5) * cy + jy, d });
      };
      if (o.method === "halftone") {
        for (let j = 0; j < ny; j++) for (let ii = 0; ii < nx; ii++) {
          const i = j % 2 ? nx - 1 - ii : ii, v = D[j * nx + i] * dens;
          let d = Math.sqrt(v * 4 * ca / Math.PI);
          if (d < mn * 0.7) continue;
          put(i, j, Math.min(mx, Math.max(mn, d)));
        }
      } else {
        const cov = [0, ...sizes.map(d => Math.min(1, Math.PI * d * d / 4 / ca))];
        const top = Math.min(1, cov[cov.length - 1]);
        const E = Float32Array.from(D, v => v * dens * top);
        for (let j = 0; j < ny; j++) {
          const rev = j % 2 === 1;
          for (let ii = 0; ii < nx; ii++) {
            const i = rev ? nx - 1 - ii : ii, v = E[j * nx + i];
            let k = 0, bd = Infinity; for (let q = 0; q < cov.length; q++) { const dd = Math.abs(cov[q] - v); if (dd < bd) { bd = dd; k = q; } }
            const e = v - cov[k];
            if (k > 0) put(i, j, sizes[k - 1]);
            const s = rev ? -1 : 1;
            if (i + s >= 0 && i + s < nx) E[j * nx + i + s] += e * 7 / 16;
            if (j + 1 < ny) {
              if (i - s >= 0 && i - s < nx) E[(j + 1) * nx + i - s] += e * 3 / 16;
              E[(j + 1) * nx + i] += e * 5 / 16;
              if (i + s >= 0 && i + s < nx) E[(j + 1) * nx + i + s] += e / 16;
            }
          }
        }
      }
      return { dots, cell: (cx + cy) / 2, cols: nx, rows: ny };
    };
    if (o.target > 0) {
      // target dot count: search the cell size (more cells -> more dots)
      let lo = cell * 0.25, hi = cell * 6, best = null;
      for (let it = 0; it < 18; it++) {
        const m = Math.sqrt(lo * hi), r = run(m);
        if (!best || Math.abs(r.dots.length - o.target) < Math.abs(best.dots.length - o.target)) best = r;
        if (r.dots.length > o.target) lo = m; else hi = m;
        if (Math.abs(r.dots.length - o.target) < o.target * 0.01) break;
      }
      return best;
    }
    return run(cell);
  }
  // a dot -> pen path: a tap for pen-sized dots, a filled spiral for bigger ones
  function dotPath(q, d, pw) {
    if (d <= pw * 1.05) return [q, { x: q.x, y: q.y }];
    const R = (d - pw) / 2, pts = [{ x: q.x, y: q.y }];
    for (let th = 0.3; ; ) {
      const r = pw * th / (2 * Math.PI);
      if (r >= R) break;
      pts.push({ x: q.x + r * Math.cos(th), y: q.y + r * Math.sin(th) });
      th += Math.min(0.6, 0.15 / Math.max(r, 0.05));
    }
    const n = Math.max(12, Math.ceil(2 * Math.PI * R / 0.12)), a0 = Math.atan2(pts.at(-1).y - q.y, pts.at(-1).x - q.x);
    for (let i = 0; i <= n; i++) pts.push({ x: q.x + R * Math.cos(a0 + 2 * Math.PI * i / n), y: q.y + R * Math.sin(a0 + 2 * Math.PI * i / n) });
    return pts;
  }

  // ---- background removal: plain backgrounds; the colour around the border is the background ----
  // rgb: Uint8ClampedArray RGBA, W, H. tol 0..100. Returns Uint8Array mask (1 = subject).
  function subjectMask(rgb, W, H, tol, largest) {
    const border = [];
    for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) border.push(y * W, y * W + W - 1);
    const med = c => { const v = border.map(i => rgb[4 * i + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const br = med(0), bg = med(1), bb = med(2), lim = (tol / 100) * 255 * 1.2;
    const m = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) { const dr = rgb[4 * i] - br, dg = rgb[4 * i + 1] - bg, db = rgb[4 * i + 2] - bb; m[i] = Math.sqrt(dr * dr + dg * dg + db * db) > lim ? 1 : 0; }
    // background = pixels like the border colour that connect to the border (inner areas of that colour stay)
    const bgm = new Uint8Array(W * H), st = [];
    for (const i of border) if (!m[i] && !bgm[i]) { bgm[i] = 1; st.push(i); }
    while (st.length) { const i = st.pop(), x = i % W, y = (i - x) / W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && !m[j] && !bgm[j]) { bgm[j] = 1; st.push(j); } }
    const sub = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) sub[i] = bgm[i] ? 0 : 1;
    if (!largest) return sub;
    // keep the biggest connected subject area
    const lab = new Int32Array(W * H); let best = 0, bestN = 0, id = 0;
    for (let s = 0; s < W * H; s++) {
      if (!sub[s] || lab[s]) continue;
      id++; let n = 0; lab[s] = id; st.push(s);
      while (st.length) { const i = st.pop(), x = i % W, y = (i - x) / W; n++;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && sub[j] && !lab[j]) { lab[j] = id; st.push(j); } }
      if (n > bestN) { bestN = n; best = id; }
    }
    for (let i = 0; i < W * H; i++) sub[i] = lab[i] === best ? 1 : 0;
    return sub;
  }

  return { make, dotPath, subjectMask, toneMap };
})();
