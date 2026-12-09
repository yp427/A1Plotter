// ---------- Pattern generators and 3D line drawings ----------
// Every generator returns polylines in mm centred on 0,0, y up. 3D surfaces and STL models go through Hlr:
// the model's triangles are drawn into a depth buffer, then each line is kept only where it is the nearest thing.
const Hlr = (() => {
  // camera: yaw about the vertical axis, then pitch (tilt toward you), then roll; persp 0 = flat, 100 = strong
  function camera(yaw, pitch, roll, persp) {
    const r = Math.PI / 180, cy = Math.cos(yaw * r), sy = Math.sin(yaw * r), cp = Math.cos(pitch * r), sp = Math.sin(pitch * r), cr = Math.cos(roll * r), sr = Math.sin(roll * r);
    const Dc = persp > 0 ? 1 + 3 * (100 - persp) / 100 + 0.6 : 0;
    return p => {
      let x = p.x * cy - p.y * sy, y = p.x * sy + p.y * cy, z = p.z;          // yaw (z up)
      let y2 = y * cp - z * sp, z2 = y * sp + z * cp;                            // pitch about x: y = depth
      let x3 = x * cr - z2 * sr, z3 = x * sr + z2 * cr;                          // roll about the view axis
      const f = Dc ? Dc / (Dc + y2) : 1;
      return { u: x3 * f, v: z3 * f, d: y2 };
    };
  }
  // tris: Float32Array of projected (u,v,d) triples ×3 per triangle. lines: [[{u,v,d}...]]. Returns visible [[{x,y}]] in model units.
  function render(tris, lines, N = 1100) {
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity, d0 = Infinity, d1 = -Infinity;
    for (let i = 0; i < tris.length; i += 3) { u0 = Math.min(u0, tris[i]); u1 = Math.max(u1, tris[i]); v0 = Math.min(v0, tris[i + 1]); v1 = Math.max(v1, tris[i + 1]); d0 = Math.min(d0, tris[i + 2]); d1 = Math.max(d1, tris[i + 2]); }
    for (const L of lines) for (const p of L) { u0 = Math.min(u0, p.u); u1 = Math.max(u1, p.u); v0 = Math.min(v0, p.v); v1 = Math.max(v1, p.v); }
    if (!(u1 > u0) || !(v1 > v0)) return lines.map(L => L.map(p => ({ x: p.u, y: p.v })));
    const px = Math.max(u1 - u0, v1 - v0) / N, W = Math.ceil((u1 - u0) / px) + 3, H = Math.ceil((v1 - v0) / px) + 3;
    const Z = new Float32Array(W * H).fill(Infinity);
    const X = u => (u - u0) / px + 1, Y = v => (v - v0) / px + 1;
    for (let t = 0; t < tris.length; t += 9) {
      const ax = X(tris[t]), ay = Y(tris[t + 1]), ad = tris[t + 2], bx = X(tris[t + 3]), by = Y(tris[t + 4]), bd = tris[t + 5], cx = X(tris[t + 6]), cy = Y(tris[t + 7]), cd = tris[t + 8];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-12) continue;
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), i1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
      const j0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), j1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i + 0.5, y = j + 0.5;
        let w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area, w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const d = w0 * ad + w1 * bd + w2 * cd, k = j * W + i;
        if (d < Z[k]) Z[k] = d;
      }
    }
    const eps = (d1 - d0) * 0.004 + px * 2.5;
    const vis = (u, v, d) => { const i = Math.floor(X(u)), j = Math.floor(Y(v)); if (i < 0 || j < 0 || i >= W || j >= H) return true; return d <= Z[j * W + i] + eps; };
    const out = [];
    for (const L of lines) {
      let run = [];
      const flush = () => { if (run.length > 1) out.push(run); run = []; };
      for (let k = 0; k < L.length; k++) {
        const a = k ? L[k - 1] : L[0], b = L[k], n = k ? Math.max(1, Math.ceil(Math.hypot(b.u - a.u, b.v - a.v) / (px * 0.8))) : 1;
        for (let m = k ? 1 : 0; m <= n; m++) {
          const t = k ? m / n : 0, u = a.u + (b.u - a.u) * t, v = a.v + (b.v - a.v) * t, d = a.d + (b.d - a.d) * t;
          if (vis(u, v, d)) run.push({ x: u, y: v }); else flush();
        }
      }
      flush();
    }
    return out.map(r => Patterns.simplify(r, px * 0.3));
  }
  return { camera, render };
})();

const Gen = (() => {
  const P = (k, label, min, max, step, def, extra = {}) => ({ k, label, min, max, step, def, ...extra });
  const SEL = (k, label, opts, def) => ({ k, label, opts, def });
  // generator types: name + parameters (all in item.set.gp)
  const TYPES = {
    spiro: { name: "Spirograph / guilloché", params: [P("size", "Size (mm)", 5, 160, 1, 80), P("R", "Ring teeth", 10, 200, 1, 96), P("r", "Wheel teeth", 3, 150, 1, 52),
      P("d", "Pen hole (%)", 0, 150, 1, 80), P("copies", "Copies (guilloché)", 1, 60, 1, 1), P("twist", "Turn per copy (°)", 0, 60, 0.5, 6), P("scaleStep", "Shrink per copy (%)", 0, 20, 0.5, 0)] },
    lissa: { name: "Lissajous", params: [P("w", "Width (mm)", 5, 160, 1, 80), P("h", "Height (mm)", 5, 160, 1, 80), P("a", "X frequency", 1, 20, 1, 3), P("b", "Y frequency", 1, 20, 1, 4),
      P("phase", "Phase (°)", 0, 360, 1, 90), P("loops", "Loops", 1, 60, 1, 1), P("damp", "Damping (%)", 0, 100, 1, 0), P("drift", "Phase drift per loop (°)", 0, 45, 0.5, 0)] },
    spiral: { name: "Spirals", params: [SEL("kind", "Kind", [["arch", "Even (Archimedean)"], ["log", "Growing (logarithmic)"], ["fermat", "Fermat"]], "arch"),
      P("size", "Diameter (mm)", 5, 160, 1, 80), P("turns", "Turns", 1, 200, 1, 20), P("arms", "Arms", 1, 12, 1, 1),
      P("wob", "Wobble (mm)", 0, 10, 0.1, 0), P("wobN", "Wobbles per turn", 0, 60, 1, 8), SEL("dir", "Direction", [["cw", "Clockwise"], ["ccw", "Counterclockwise"]], "cw")] },
    flow: { name: "Flow field", params: [P("w", "Width (mm)", 5, 160, 1, 100), P("h", "Height (mm)", 5, 160, 1, 70), P("gap", "Line spacing (mm)", 0.3, 10, 0.1, 2),
      P("scale", "Swirl size (mm)", 2, 200, 1, 30), P("maxLen", "Max line length (mm)", 2, 500, 1, 80), P("seed", "Seed", 1, 9999, 1, 1)] },
    truchet: { name: "Truchet tiles", params: [P("cols", "Columns", 1, 80, 1, 12), P("rows", "Rows", 1, 80, 1, 8), P("cell", "Tile size (mm)", 1, 40, 0.5, 8),
      SEL("style", "Tiles", [["arcs", "Arcs"], ["diag", "Diagonals"], ["both", "Arcs and diagonals"]], "arcs"), P("seed", "Seed", 1, 9999, 1, 1)] },
    surf: { name: "3D surface", params: [SEL("fn", "Surface", [["ripple", "Ripple"], ["peaks", "Mountain peaks"], ["saddle", "Saddle"], ["terrain", "Noise terrain"], ["waves", "Waves"], ["dome", "Dome"]], "ripple"),
      P("size", "Size (mm)", 10, 160, 1, 100), P("lines", "Grid lines", 4, 200, 1, 50), SEL("dirs", "Lines", [["x", "One way"], ["y", "Other way"], ["xy", "Grid"]], "x"),
      P("amp", "Height (%)", 0, 100, 1, 30), P("freq", "Frequency", 0.2, 10, 0.1, 2), P("yaw", "Orbit (°)", -180, 180, 1, 30), P("pitch", "Tilt (°)", 0, 90, 1, 55),
      P("persp", "Perspective (%)", 0, 100, 1, 20), P("seed", "Seed", 1, 9999, 1, 1)] },
  };
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const fitTo = (lines, w, h) => {      // scale to fit w × h, centred
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const L of lines) for (const p of L) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const k = Math.min(w / Math.max(1e-9, x1 - x0), h / Math.max(1e-9, y1 - y0)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    return lines.map(L => L.map(p => ({ x: (p.x - cx) * k, y: (p.y - cy) * k })));
  };
  // join polylines whose ends meet
  function chain(lines, tol = 1e-6) {
    const key = p => `${Math.round(p.x / tol)},${Math.round(p.y / tol)}`, ends = new Map(), used = new Uint8Array(lines.length), out = [];
    lines.forEach((L, i) => { for (const e of [0, 1]) { const k = key(e ? L.at(-1) : L[0]); (ends.get(k) || ends.set(k, []).get(k)).push([i, e]); } });
    const take = (p, self) => { const L = ends.get(key(p)) || []; for (const [i, e] of L) if (!used[i] && i !== self) return [i, e]; return null; };
    for (let i = 0; i < lines.length; i++) {
      if (used[i]) continue;
      used[i] = 1; let path = lines[i].slice();
      for (let n; (n = take(path.at(-1), -1)); ) { used[n[0]] = 1; const L = lines[n[0]]; path = path.concat((n[1] ? L.slice().reverse() : L).slice(1)); }
      for (let n; (n = take(path[0], -1)); ) { used[n[0]] = 1; const L = lines[n[0]]; path = (n[1] ? L : L.slice().reverse()).slice(0, -1).concat(path); }
      out.push(path);
    }
    return out;
  }
  function make(type, g) {
    const T = TYPES[type]; if (!T) return [];
    const v = k => g[k] ?? T.params.find(p => p.k === k).def;
    if (type === "spiro") {
      const R = Math.round(v("R")), r = Math.round(v("r")), d = v("d") / 100 * r, n = r / gcd(R, r), steps = Math.min(40000, Math.max(400, Math.round(n * 360)));
      const base = [];
      for (let i = 0; i <= steps; i++) { const t = 2 * Math.PI * n * i / steps; base.push({ x: (R - r) * Math.cos(t) + d * Math.cos((R - r) / r * t), y: (R - r) * Math.sin(t) - d * Math.sin((R - r) / r * t) }); }
      const lines = [];
      for (let c = 0; c < v("copies"); c++) { const a = c * v("twist") * Math.PI / 180, f = Math.pow(1 - v("scaleStep") / 100, c), ca = Math.cos(a), sa = Math.sin(a);
        lines.push(base.map(p => ({ x: (p.x * ca - p.y * sa) * f, y: (p.x * sa + p.y * ca) * f }))); }
      return fitTo(lines, v("size"), v("size"));
    }
    if (type === "lissa") {
      const a = v("a"), b = v("b"), ph = v("phase") * Math.PI / 180, loops = Math.round(v("loops")), damp = v("damp") / 100, dr = v("drift") * Math.PI / 180;
      const steps = Math.min(60000, 600 * loops * Math.max(a, b)), pts = [];
      for (let i = 0; i <= steps; i++) { const t = 2 * Math.PI * loops * i / steps, e = Math.exp(-damp * 3 * i / steps), lp = t / (2 * Math.PI);
        pts.push({ x: e * Math.sin(a * t + ph + dr * lp), y: e * Math.sin(b * t) }); }
      return fitTo([pts], v("w"), v("h"));
    }
    if (type === "spiral") {
      const turns = v("turns"), arms = Math.round(v("arms")), kind = v("kind"), R = v("size") / 2, dir = v("dir") === "ccw" ? 1 : -1, wob = v("wob"), wn = v("wobN");
      const lines = [];
      for (let a = 0; a < arms; a++) {
        const pts = [], N = Math.ceil(turns * 180);
        for (let i = 0; i <= N; i++) {
          const f = i / N, th = 2 * Math.PI * turns * f;
          let r = kind === "log" ? R * Math.exp(4 * (f - 1)) * (1 - Math.exp(-4 * f)) / (1 - Math.exp(-4)) : kind === "fermat" ? R * Math.sqrt(f) : R * f;
          r += wob * Math.sin(th * wn);
          const ang = dir * th + a * 2 * Math.PI / arms;
          pts.push({ x: r * Math.cos(ang), y: r * Math.sin(ang) });
        }
        lines.push(pts);
      }
      return lines;
    }
    if (type === "flow") {
      const w = v("w"), h = v("h"), rect = [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
      const lines = Patterns.fill({ type: "rings", R: [rect] }, [], "swirl", { spacing: v("gap"), inset: 0, penW: 0.3, angle: 0, maxLink: 0, opts: { swScale: v("scale"), swSeed: v("seed") } });
      // cap line length
      const out = [], maxL = v("maxLen");
      for (const L of lines) { let run = [L[0]], len = 0; for (let i = 1; i < L.length; i++) { len += Math.hypot(L[i].x - L[i - 1].x, L[i].y - L[i - 1].y); run.push(L[i]); if (len >= maxL) { out.push(run); run = [L[i]]; len = 0; } } if (run.length > 1) out.push(run); }
      return out;
    }
    if (type === "truchet") {
      const cols = Math.round(v("cols")), rows = Math.round(v("rows")), c = v("cell"), R = Patterns.rng(v("seed")), style = v("style"), segs = [];
      const arc = (cx, cy, a0) => { const pts = []; for (let i = 0; i <= 12; i++) { const a = a0 + Math.PI / 2 * i / 12; pts.push({ x: cx + c / 2 * Math.cos(a), y: cy + c / 2 * Math.sin(a) }); } return pts; };
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const x0 = (i - cols / 2) * c, y0 = (j - rows / 2) * c, flip = R() < 0.5, useDiag = style === "diag" || (style === "both" && R() < 0.5);
        if (useDiag) segs.push(flip ? [{ x: x0, y: y0 }, { x: x0 + c, y: y0 + c }] : [{ x: x0 + c, y: y0 }, { x: x0, y: y0 + c }]);
        else if (flip) segs.push(arc(x0, y0, 0), arc(x0 + c, y0 + c, Math.PI));
        else segs.push(arc(x0 + c, y0, Math.PI / 2), arc(x0, y0 + c, -Math.PI / 2));
      }
      return chain(segs, c * 1e-4);
    }
    if (type === "surf") {
      const n = Math.round(v("lines")), amp = v("amp") / 100, fq = v("freq"), fn = v("fn"), nz = Patterns.noise2(v("seed"));
      const f = (x, y) => {
        const r = Math.hypot(x, y);
        switch (fn) {
          case "ripple": return Math.cos(r * fq * Math.PI * 2) * Math.exp(-r * 1.2);
          case "peaks": { const X = x * 3, Y = y * 3; return (3 * (1 - X) ** 2 * Math.exp(-X * X - (Y + 1) ** 2) - 10 * (X / 5 - X ** 3 - Y ** 5) * Math.exp(-X * X - Y * Y) - Math.exp(-((X + 1) ** 2) - Y * Y) / 3) / 8; }
          case "saddle": return x * x - y * y;
          case "terrain": { let s = 0, a = 1, k = fq; for (let o = 0; o < 5; o++) { s += a * (nz(x * k + 5, y * k + 9) - 0.5); a *= 0.5; k *= 2; } return s * 2; }
          case "waves": return Math.sin(x * fq * Math.PI) * Math.cos(y * fq * Math.PI);
          default: return Math.sqrt(Math.max(0, 1 - Math.min(1, r * r)));
        }
      };
      const cam = Hlr.camera(v("yaw"), v("pitch"), 0, v("persp"));
      const G = [];
      for (let j = 0; j <= n; j++) { const row = []; for (let i = 0; i <= n; i++) { const x = -1 + 2 * i / n, y = -1 + 2 * j / n; row.push(cam({ x, y, z: f(x, y) * amp })); } G.push(row); }
      const tris = new Float32Array(n * n * 18); let t = 0;
      const put = q => { tris[t++] = q.u; tris[t++] = q.v; tris[t++] = q.d; };
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { put(G[j][i]); put(G[j][i + 1]); put(G[j + 1][i + 1]); put(G[j][i]); put(G[j + 1][i + 1]); put(G[j + 1][i]); }
      // lines run finer than the grid so curves stay smooth
      const fine = 6, lines = [], dirs = v("dirs");
      const line = (fx) => { const L = []; for (let k = 0; k <= n * fine; k++) L.push(fx(-1 + 2 * k / (n * fine))); return L; };
      for (let j = 0; j <= n; j++) {
        const c = -1 + 2 * j / n;
        if (dirs !== "y") lines.push(line(s => cam({ x: s, y: c, z: f(s, c) * amp })));
        if (dirs !== "x") lines.push(line(s => cam({ x: c, y: s, z: f(c, s) * amp })));
      }
      return fitTo(Hlr.render(tris, lines), v("size"), v("size"));
    }
    return [];
  }
  // ---- randomizers: curated ranges that give plottable, good-looking starting points.
  // Size keys (size, w, h) stay as the user set them; everything else is rolled.
  const KEEP = ["size", "w", "h"];
  const RAND = {
    spiro: (U, I, pick) => {
      const copies = U() < 0.5 ? 1 : I(4, 14), nMax = copies > 1 ? 9 : 18;
      let R = 96, r = 52;
      for (let t = 0; t < 200; t++) { R = I(60, 150); r = I(8, R - 5); const n = r / gcd(R, r); if (n >= 3 && n <= nMax) break; }
      return { R, r, d: I(35, 130), copies, twist: copies > 1 ? 3 + (Math.min(25, 360 / copies) - 3) * U() : 6, scaleStep: copies > 1 && U() < 0.45 ? 1 + U() * 4 : 0 };
    },
    lissa: (U, I, pick) => {
      let a = 3, b = 4;
      const harmo = U() < 0.45;
      for (let t = 0; t < 100; t++) { a = I(1, 7); b = I(1, 7); if (a !== b && gcd(a, b) === 1 && (harmo || Math.max(a, b) >= 3)) break; }
      // a single loop at phase 0 or 180 folds back on itself into an open curve
      return { a, b, phase: harmo ? (U() < 0.6 ? pick([0, 30, 45, 60, 90, 120]) : I(0, 359)) : pick([30, 45, 60, 90, 120]) + (U() < 0.4 ? I(-10, 10) : 0), loops: harmo ? I(8, 30) : 1, damp: harmo ? I(35, 85) : 0, drift: harmo ? 0.5 + U() * 5.5 : 0 };
    },
    spiral: (U, I, pick, g) => {
      const R = (g.size ?? 80) / 2, arms = pick([1, 1, 1, 2, 3, 4, 6]), kind = pick(["arch", "arch", "log", "fermat"]);
      const turns = I(3, Math.max(3, Math.floor(R / (arms * 1.3)))), gap = R / (turns * arms);
      const wobble = U() < 0.5;
      return { kind, arms, turns, wob: wobble ? Math.min(10, gap * (0.2 + U() * 1.3)) : 0, wobN: I(3, 24), dir: pick(["cw", "ccw"]) };
    },
    flow: (U, I) => ({ gap: 1 + U() * 2.5, scale: I(8, 80), maxLen: I(15, 250), seed: I(1, 9999) }),
    truchet: (U, I, pick, g) => {
      const W = (g.cols ?? 12) * (g.cell ?? 8), H = (g.rows ?? 8) * (g.cell ?? 8), cell = 4 + U() * 10;
      return { cell, cols: Math.min(80, Math.max(1, Math.round(W / cell))), rows: Math.min(80, Math.max(1, Math.round(H / cell))), style: pick(["arcs", "arcs", "diag", "both"]), seed: I(1, 9999) };
    },
    surf: (U, I, pick) => {
      const fn = pick(["ripple", "peaks", "saddle", "terrain", "waves", "dome"]), dirs = pick(["x", "x", "x", "y", "xy", "xy"]);
      const amp = { ripple: [15, 45], peaks: [20, 50], saddle: [15, 40], terrain: [30, 60], waves: [12, 30], dome: [20, 60] }[fn];
      const fq = { ripple: [1.5, 4.5], waves: [0.6, 2.5], terrain: [0.6, 2.2] }[fn] || [2, 2];
      return { fn, dirs, lines: dirs === "xy" ? I(18, 45) : I(25, 70), amp: I(amp[0], amp[1]), freq: fq[0] + U() * (fq[1] - fq[0]), yaw: I(-75, 75), pitch: I(35, 70), persp: I(0, 40), seed: I(1, 9999) };
    },
  };
  // Practical limits for a roll, judged with the current pen at the item's current size:
  // plot time, and ink. Coverage 1.0 = one solid layer of ink (hatch at density 1.0).
  const LIMITS = { minutes: 30, maxCover: 1.2, meanCover: 0.45 };
  function judge(type, gp, ctx) {
    const k = ctx.scale || 1, L = make(type, gp).map(l => l.map(p => ({ x: p.x * k, y: p.y * k })));
    if (!L.length) return { ok: false, score: Infinity };
    let len = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const l of L) for (let i = 0; i < l.length; i++) { const p = l[i]; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); if (i) len += Math.hypot(p.x - l[i - 1].x, p.y - l[i - 1].y); }
    const minutes = (len / ctx.speed + L.length * ctx.perLift) / 60;
    const cov = Fill.coverage(L, ctx.penW, 3), mean = len * ctx.penW / Math.max(25, (x1 - x0) * (y1 - y0));
    const score = Math.max(minutes / LIMITS.minutes, cov.max / LIMITS.maxCover, mean / LIMITS.meanCover);
    return { ok: score <= 1, score, minutes, max: cov.max, mean };
  }
  // one step lighter for a roll that is over a limit: fewer lines, wider spacing, fewer loops
  const THIN = {
    spiro: g => { if (g.copies > 1) return { ...g, copies: g.copies - (g.copies > 6 ? 2 : 1) };
      const n0 = g.r / gcd(g.R, g.r); for (let r = 3; r < g.R; r++) { const n = r / gcd(g.R, r); if (n >= 2 && n <= n0 * 0.75 && Math.abs(r - g.r) < g.R / 2) return { ...g, r }; } return { ...g, d: Math.max(20, g.d * 0.8) }; },
    lissa: g => g.loops > 1 ? { ...g, loops: Math.max(1, Math.round(g.loops * 0.75)) } : { ...g, a: Math.max(1, g.a - 1) },
    spiral: g => ({ ...g, turns: Math.max(1, Math.round(g.turns * 0.8)) }),
    flow: g => ({ ...g, gap: g.gap * 1.25 }),
    truchet: g => { const c = g.cell * 1.2, W = g.cols * g.cell, H = g.rows * g.cell; return { ...g, cell: c, cols: Math.max(1, Math.round(W / c)), rows: Math.max(1, Math.round(H / c)) }; },
    surf: g => ({ ...g, lines: Math.max(4, Math.round(g.lines * 0.8)) }),
  };
  function snap(type, gp) {
    const out = { ...gp };
    for (const p of TYPES[type].params) if (!p.opts && out[p.k] !== undefined) out[p.k] = +Math.min(p.max, Math.max(p.min, Math.round(out[p.k] / p.step) * p.step)).toFixed(4);
    return out;
  }
  // ctx: { penW, speed (mm/s), perLift (s per pen lift), scale (item scale) }. Up to 12 rolls; if none fits,
  // the lightest one is thinned step by step until it does (up to 10 steps).
  function randomize(type, g = {}, rnd = Math.random, ctx = { penW: 0.3, speed: 15, perLift: 0.6, scale: 1 }) {
    let best = null, bs = Infinity;
    for (let t = 0; t < 12; t++) { const gp = roll(type, g, rnd), j = judge(type, gp, ctx); if (j.ok) return gp; if (j.score < bs) { bs = j.score; best = gp; } }
    if (!best) return { ...g };
    for (let t = 0; t < 10 && THIN[type]; t++) {
      const gp = snap(type, THIN[type](best)), j = judge(type, gp, ctx);
      best = gp; if (j.ok) break;
    }
    return best;
  }
  function roll(type, g, rnd) {
    const T = TYPES[type], f = RAND[type]; if (!T || !f) return { ...g };
    const U = rnd, I = (a, b) => a + Math.floor(U() * (b - a + 1)), pick = A => A[Math.floor(U() * A.length)];
    const raw = f(U, I, pick, g), out = {};
    for (const k of KEEP) if (g[k] !== undefined) out[k] = g[k];
    for (const p of T.params) {
      if (!(p.k in raw)) continue;
      let v = raw[p.k];
      if (!p.opts) { v = Math.round(v / p.step) * p.step; v = +Math.min(p.max, Math.max(p.min, v)).toFixed(4); }
      out[p.k] = v;
    }
    return out;
  }
  return { TYPES, make, chain, fitTo, randomize, judge, LIMITS };
})();

// ---------- STL -> line drawing (Edges: outline + sharp creases; Contours: slices) ----------
const Stl = (() => {
  function parse(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    const head = new TextDecoder().decode(u8.slice(0, 80));
    const n = u8.length >= 84 ? dv.getUint32(80, true) : 0;
    let tri;
    if (u8.length >= 84 && 84 + n * 50 === u8.length) {
      tri = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) tri[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
    } else if (/^\s*solid/.test(head)) {
      const t = new TextDecoder().decode(u8), v = [];
      for (const m of t.matchAll(/vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g)) v.push(+m[1], +m[2], +m[3]);
      tri = Float32Array.from(v);
    } else throw new Error("Not an STL file.");
    if (!tri.length) throw new Error("The STL has no triangles.");
    // merge shared corners so neighbouring faces can be found
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < tri.length; i += 3) { x0 = Math.min(x0, tri[i]); x1 = Math.max(x1, tri[i]); y0 = Math.min(y0, tri[i + 1]); y1 = Math.max(y1, tri[i + 1]); z0 = Math.min(z0, tri[i + 2]); z1 = Math.max(z1, tri[i + 2]); }
    const span = Math.max(x1 - x0, y1 - y0, z1 - z0) || 1, q = span * 1e-6, map = new Map(), V = [], F = new Uint32Array(tri.length / 3);
    for (let i = 0; i < tri.length; i += 3) {
      const k = `${Math.round(tri[i] / q)},${Math.round(tri[i + 1] / q)},${Math.round(tri[i + 2] / q)}`;
      let id = map.get(k); if (id === undefined) { id = V.length / 3; map.set(k, id); V.push(tri[i], tri[i + 1], tri[i + 2]); }
      F[i / 3] = id;
    }
    // centre and scale to radius 1
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    let R = 0; for (let i = 0; i < V.length; i += 3) R = Math.max(R, Math.hypot(V[i] - cx, V[i + 1] - cy, V[i + 2] - cz));
    const Vn = new Float32Array(V.length);
    for (let i = 0; i < V.length; i += 3) { Vn[i] = (V[i] - cx) / R; Vn[i + 1] = (V[i + 1] - cy) / R; Vn[i + 2] = (V[i + 2] - cz) / R; }
    // faces, normals, edges
    const nf = F.length / 3, N = new Float32Array(nf * 3), E = new Map();
    for (let f = 0; f < nf; f++) {
      const a = F[3 * f], b = F[3 * f + 1], c = F[3 * f + 2];
      const ux = Vn[3 * b] - Vn[3 * a], uy = Vn[3 * b + 1] - Vn[3 * a + 1], uz = Vn[3 * b + 2] - Vn[3 * a + 2];
      const vx = Vn[3 * c] - Vn[3 * a], vy = Vn[3 * c + 1] - Vn[3 * a + 1], vz = Vn[3 * c + 2] - Vn[3 * a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz);
      if (!(L > 1e-12)) continue;                         // zero-area face: no edges
      N[3 * f] = nx / L; N[3 * f + 1] = ny / L; N[3 * f + 2] = nz / L;
      for (const [p, q2] of [[a, b], [b, c], [c, a]]) { if (p === q2) continue; const k = p < q2 ? p * 4294967296 + q2 : q2 * 4294967296 + p; const e = E.get(k); if (e) e.push(f); else E.set(k, [f]); }
    }
    return { V: Vn, F, N, E, nf, dims: [x1 - x0, y1 - y0, z1 - z0], tris: nf };
  }
  // s: { yaw, pitch, roll, persp, style:'edges'|'contours', crease (°), slices, axis:'x'|'y'|'z', hidden (bool) }
  function render(m, s) {
    const cam = Hlr.camera(s.yaw, s.pitch, s.roll, s.persp);
    const P = new Array(m.V.length / 3);
    for (let i = 0; i < P.length; i++) P[i] = cam({ x: m.V[3 * i], y: m.V[3 * i + 1], z: m.V[3 * i + 2] });
    const tris = new Float32Array(m.nf * 9);
    for (let f = 0, t = 0; f < m.nf; f++) for (let k = 0; k < 3; k++) { const p = P[m.F[3 * f + k]]; tris[t++] = p.u; tris[t++] = p.v; tris[t++] = p.d; }
    const lines = [];
    if (s.style === "contours") {
      const ax = { x: 0, y: 1, z: 2 }[s.axis] ?? 2, n = Math.max(1, Math.round(s.slices));
      let lo = Infinity, hi = -Infinity; for (let i = ax; i < m.V.length; i += 3) { lo = Math.min(lo, m.V[i]); hi = Math.max(hi, m.V[i]); }
      const segs = [];
      for (let k = 1; k <= n; k++) {
        const h = lo + (hi - lo) * k / (n + 1), lvl = [];
        for (let f = 0; f < m.nf; f++) {
          const ids = [m.F[3 * f], m.F[3 * f + 1], m.F[3 * f + 2]], vals = ids.map(i => m.V[3 * i + ax] - h), pts = [];
          for (let e = 0; e < 3; e++) { const a = e, b = (e + 1) % 3; if ((vals[a] > 0) !== (vals[b] > 0)) { const t = vals[a] / (vals[a] - vals[b]), A = ids[a], B = ids[b];
            pts.push({ x: m.V[3 * A] + (m.V[3 * B] - m.V[3 * A]) * t, y: m.V[3 * A + 1] + (m.V[3 * B + 1] - m.V[3 * A + 1]) * t, z: m.V[3 * A + 2] + (m.V[3 * B + 2] - m.V[3 * A + 2]) * t }); } }
          if (pts.length === 2) lvl.push(pts);
        }
        segs.push(...Gen.chain(lvl.map(L => L.map(p => ({ x: p.x, y: p.y, z: p.z }))), 1e-6).map(L => L));
      }
      for (const L of segs) lines.push(L.map(p => cam(p)));
    } else {
      // crease edges, boundary edges, and the silhouette (one face toward you, one away)
      const cr = Math.cos((s.crease ?? 30) * Math.PI / 180);
      const facing = f => { const p = P[m.F[3 * f]], q = P[m.F[3 * f + 1]], r = P[m.F[3 * f + 2]]; return (q.u - p.u) * (r.v - p.v) - (q.v - p.v) * (r.u - p.u) > 0; };
      const segs = [];
      for (const [k, fs] of m.E) {
        let keep = fs.length !== 2;
        if (!keep) { const [f, g] = fs; const dot = m.N[3 * f] * m.N[3 * g] + m.N[3 * f + 1] * m.N[3 * g + 1] + m.N[3 * f + 2] * m.N[3 * g + 2]; keep = dot < cr || facing(f) !== facing(g); }
        if (!keep) continue;
        const a = Math.floor(k / 4294967296), b = k % 4294967296;
        segs.push([{ x: a, y: 0 }, { x: b, y: 0 }]);
      }
      // chain by vertex id, then project
      for (const L of Gen.chain(segs, 0.5)) lines.push(L.map(p => P[Math.round(p.x)]));
    }
    const vis = s.hidden === false ? lines.map(L => L.map(p => ({ x: p.u, y: p.v }))) : Hlr.render(tris, lines, s.draft ? 360 : 1400);
    return joinNear(vis.filter(L => L.length > 1), 0.004);
  }
  // join visible pieces whose ends nearly touch (silhouettes come out of the depth test in short runs)
  function joinNear(lines, tol) {
    const out = [], used = new Uint8Array(lines.length);
    const cell = new Map(), key = (x, y) => `${Math.floor(x / tol)},${Math.floor(y / tol)}`;
    lines.forEach((L, i) => { for (const e of [0, 1]) { const p = e ? L.at(-1) : L[0], k = key(p.x, p.y); (cell.get(k) || cell.set(k, []).get(k)).push([i, e]); } });
    const find = (p, self) => {
      const ci = Math.floor(p.x / tol), cj = Math.floor(p.y / tol);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) for (const [i, e] of cell.get(`${ci + di},${cj + dj}`) || []) {
        if (used[i] || i === self) continue; const q = e ? lines[i].at(-1) : lines[i][0];
        if (Math.hypot(q.x - p.x, q.y - p.y) <= tol) return [i, e];
      }
      return null;
    };
    for (let i = 0; i < lines.length; i++) {
      if (used[i]) continue; used[i] = 1; let path = lines[i].slice();
      for (let n; (n = find(path.at(-1), i)); ) { used[n[0]] = 1; const L = lines[n[0]]; path = path.concat(n[1] ? L.slice().reverse() : L); }
      for (let n; (n = find(path[0], i)); ) { used[n[0]] = 1; const L = lines[n[0]]; path = (n[1] ? L : L.slice().reverse()).concat(path); }
      out.push(path);
    }
    return out;
  }
  return { parse, render };
})();
