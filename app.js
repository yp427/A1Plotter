// ---------- A1 Plotter app: items on the bed -> strokes -> preview and export ----------
const $ = id => document.getElementById(id);
const PRESETS = {
  fine:   { name: "Fine: ballpoint, pencil, fineliner (9 mm holder)", penW: 0.30, speed: 15, accel: 1500, dwell: 0.2, lift: 30, tipX: 0, tipY: 0 },
  sharpie13: { name: "Sharpie (13 mm holder)", penW: 1.0, speed: 20, accel: 1500, dwell: 0, lift: 30, tipX: 0, tipY: -3 },
  medium: { name: "Medium: thin Sharpie, thin Crayola (untested)", penW: 0.8, speed: 20, accel: 1500, dwell: 0, lift: 30 },
  broad:  { name: "Broad: Sharpie, Crayola, highlighter (untested)", penW: 2.0, speed: 20, accel: 1500, dwell: 0, lift: 30 },
};
for (const [k, p] of Object.entries(PRESETS)) $("preset").add(new Option(p.name, k));
function applyPreset() { const p = PRESETS[$("preset").value]; for (const k of ["penW", "speed", "accel", "dwell", "lift", "tipX", "tipY"]) if (k in p) $(k).value = p[k]; }
applyPreset();

const Z_DRAW = 2.1, COMPRESS = 1.0;
const num = id => parseFloat($(id).value);
function machine() {
  const bedW = num("bedW"), bedH = num("bedH"), m = num("margin");
  const tip = { x: num("tipX") || 0, y: num("tipY") || 0 }, machOffX = num("offX"), machOffY = num("offY");
  const offX = machOffX - tip.x, offY = machOffY - tip.y;
  const reach = { x0: -offX, y0: -offY, x1: bedW - offX, y1: bedH - offY };
  const area = { x0: Math.max(0, reach.x0) + m, y0: Math.max(0, reach.y0) + m, x1: Math.min(bedW, reach.x1) - m, y1: Math.min(bedH, reach.y1) - m };
  return { bedW, bedH, offX, offY, machOffX, machOffY, tip, reach, area, centre: { x: bedW / 2, y: bedH / 2 } };
}
function pen() {
  const clear = num("clear");
  return { penW: num("penW"), speed: num("speed"), accel: num("accel"), dwell: num("dwell"), lift: num("lift"), zDraw: Z_DRAW, zUp: Z_DRAW + COMPRESS + clear };
}

// ---------- colours ----------
const PALETTE = [["Black", "#1d1d1f"], ["Dark grey", "#55565b"], ["Light grey", "#a7a9ad"], ["Brown", "#7a4b2a"], ["Tan", "#c9a46c"], ["Red", "#d32f2f"], ["Orange", "#f07c1c"], ["Yellow", "#e6c200"],
  ["Light green", "#7cc35a"], ["Dark green", "#1f6b35"], ["Teal", "#13897f"], ["Light blue", "#5aaee6"], ["Dark blue", "#1f3f9c"], ["Purple", "#6c3fa6"], ["Pink", "#ef8fb7"], ["Magenta", "#c2188b"]];
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function colourName(hex) { const c = hexRgb(hex); let bn = "", bd = Infinity; for (const [n, h] of PALETTE) { const d = hexRgb(h).reduce((s, v, i) => s + (v - c[i]) ** 2, 0); if (d < bd) { bd = d; bn = n; } } return bn; }
const itemColour = it => it.colour || it.origColour || "#1d1d1f";

// ---------- items ----------
// item: { id, type:'svg'|'image'|'text'|'gen'|'stl', name, visible, locked, colour, origColour, group, view, set, src, mmPerUnit, _c }
// view: placement in pen coordinates (scale about the item's own centre, then move to cx,cy). set: the item's own settings.
let items = [], sel = new Set(), nextId = 1, nextGroup = 1, drag = null, vp = null;
let result = { strokes: [], parts: [] };
const readEl = e => e.type === "checkbox" ? e.checked : (e.type === "number" || e.type === "range") ? parseFloat(e.value) : e.value;
const writeEl = (e, v) => { if (v === undefined) return; if (e.type === "checkbox") e.checked = !!v; else e.value = v; };
const KEYED = [...document.querySelectorAll("aside [data-k]")];
const FORM_DEF = {};
for (const e of KEYED) FORM_DEF[e.dataset.k] = readEl(e);
Object.assign(FORM_DEF, { lineMode: "centre", imgMode: "trace", m3style: "edges", gType: "spiro", font: "h:futural", txt: "Hello" });
const TYPE_DEF = { svg: { smooth: 0 }, image: { smooth: 40 }, text: { pattern: "hatch" }, gen: {}, stl: {} };
function newItem(type, name, src = {}, extra = {}) {
  const set = JSON.parse(JSON.stringify({ ...FORM_DEF, ...TYPE_DEF[type] }));
  set.gp = {};
  return { id: nextId++, type, name, visible: true, locked: false, colour: null, origColour: "#1d1d1f", group: null,
           view: { sx: 1, sy: 1, cx: 90, cy: 90, rot: 0, mx: 1, my: 1 }, set, src, mmPerUnit: 1, _c: {}, ...extra };
}
const byId = id => items.find(i => i.id === id);
const selItems = () => items.filter(i => sel.has(i.id));
const single = () => sel.size === 1 ? byId([...sel][0]) : null;
const effMode = it => it.type === "image" && it.set.imgMode === "stipple" ? "image:stipple" : it.type === "image" ? "image:trace" : it.type;

// ---------- geometry per item: base shapes (centred on 0,0, y up, item units) ----------
function cached(it, name, key, fn) { const c = it._c[name]; if (c && c.key === key) return c.val; const val = fn(); it._c[name] = { key, val }; return val; }
const RECT = (w, h) => [{ rings: [{ pts: [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }], closed: true }], filled: false, stroked: false, fillLum: null, strokeLum: null, sw: 0, frameOnly: true }];
function imageLum(it) {
  const r = it.src.raster, s = it.set;
  return cached(it, "lum", [s.bgOn, s.bgTol, s.bgLargest].join("|"), () => {
    if (!s.bgOn) return r.lum;
    const m = Stipple.subjectMask(r.rgb, r.W, r.H, s.bgTol, s.bgLargest), out = new Float32Array(r.lum.length);
    for (let i = 0; i < out.length; i++) out[i] = m[i] ? r.lum[i] : 1;
    return out;
  });
}
function svgBase(text) {
  const parsed = SvgImport.load(text);
  const probe = SvgImport.toMm(parsed, { estScale: () => 1, scale: () => 1, cx: 0, cy: 0 }, 1);
  const fitK = fitScale(probe.sizeMm.w, probe.sizeMm.h, machine());
  const base = SvgImport.toMm(parsed, { estScale: () => 1, scale: () => 1, cx: 0, cy: 0 }, 0.05 / fitK).shapes;
  return { parsed, base, mmPerUnit: parsed.mmPerUnit, warnings: parsed.warnings };
}
function baseOf(it) {
  const s = it.set;
  if (it.type === "svg") return it.src.base;
  if (it.type === "image") {
    const r = it.src.raster;
    if (s.imgMode === "stipple") return cached(it, "frame", "f", () => RECT(r.W * r.scaleBack, r.H * r.scaleBack));
    return cached(it, "trace", [s.thr, s.speck, s.smooth, s.bgOn, s.bgTol, s.bgLargest].join("|"), () => {
      const loops = Trace.trace(imageLum(it), r.W, r.H, s.thr / 100, s.speck, 0.75, s.smooth / 100 * 3);
      if (!loops.length) { it._warn = "Nothing darker than the ink threshold. Raise it."; return RECT(r.W * r.scaleBack, r.H * r.scaleBack); }
      it._warn = "";
      // an unpainted frame the size of the image keeps the traced drawing in the same place as the stipple frame
      const w = +(r.W * r.scaleBack).toFixed(2), h = +(r.H * r.scaleBack).toFixed(2);
      const svg = Trace.toSvg(loops, r.W, r.H, r.scaleBack).replace("</svg>", `<path fill="none" stroke="none" d="M0 0H${w}V${h}H0Z"/></svg>`);
      const b = svgBase(svg).base;
      b[b.length - 1] = { ...b[b.length - 1], frameOnly: true };
      return b;
    });
  }
  if (it.type === "text") {
    const k = JSON.stringify([s.txt, s.font, s.tsize, s.tline, s.tletter, s.talign, s.hwBase, s.hwSpace, s.hwRot, s.hwSize, s.hwWobble, s.hwSeed, [...TextEngine.fonts.keys()]]);
    return cached(it, "text", k, () => {
      const L = TextEngine.layout({ text: s.txt, font: s.font, size: s.tsize, line: s.tline, letter: s.tletter, align: s.talign,
        hw: { base: s.hwBase, space: s.hwSpace, rot: s.hwRot, size: s.hwSize, wobble: s.hwWobble, seed: s.hwSeed } });
      it._warn = L.missing ? `Font "${L.missing}" isn't in this browser. Add it again or pick another font.` : "";
      const shapes = L.glyphs.map(g => ({ rings: g.rings, hershey: g.hershey, filled: false, stroked: true, fillLum: null, strokeLum: 0, sw: 0 }));
      return centreShapes(shapes.length ? shapes : RECT(s.tsize, s.tsize));
    });
  }
  if (it.type === "gen") return cached(it, "gen", JSON.stringify([s.gType, s.gp]), () => centreShapes(Gen.make(s.gType, s.gp).map(pts => ({ rings: [{ pts, closed: false }], filled: false, stroked: true, fillLum: null, strokeLum: 0, sw: 0 }))));
  if (it.type === "stl") return cached(it, "stl", JSON.stringify([s.m3yaw, s.m3pitch, s.m3roll, s.m3persp, s.m3style, s.m3crease, s.m3slices, s.m3axis, s.m3hidden]), () => {
    const t0 = performance.now();
    const L = Stl.render(it.src.mesh, { yaw: s.m3yaw, pitch: s.m3pitch, roll: s.m3roll, persp: s.m3persp, style: s.m3style, crease: s.m3crease, slices: s.m3slices, axis: s.m3axis, hidden: s.m3hidden });
    it._info = `${it.src.mesh.tris.toLocaleString()} triangles · ${L.length} lines · ${Math.round(performance.now() - t0)} ms`;
    // model units: radius 1 -> 50 mm, so 100% is about 100 mm across
    return centreShapes(L.map(pts => ({ rings: [{ pts: pts.map(p => ({ x: p.x * 50, y: p.y * 50 })), closed: false }], filled: false, stroked: true, fillLum: null, strokeLum: 0, sw: 0 })));
  });
  return [];
}
function centreShapes(shapes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sh of shapes) for (const r of sh.rings) for (const p of r.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  if (!isFinite(x0)) return shapes;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return shapes.map(sh => ({ ...sh, rings: sh.rings.map(r => ({ closed: r.closed, pts: r.pts.map(p => ({ x: p.x - cx, y: p.y - cy })) })) }));
}
// rotated/mirrored bounding box of the base, in item units (before scaling)
function baseBox(it) {
  const base = baseOf(it), v = it.view;
  return cached(it, "box", [v.rot, v.mx, v.my, base.length, it._c.trace && it._c.trace.key, it._c.text && it._c.text.key, it._c.gen && it._c.gen.key, it._c.stl && it._c.stl.key, it.set.imgMode].join("|") + (base === it._c.boxBase ? "" : Math.random()), () => {
    it._c.boxBase = base;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const c = Math.cos(v.rot * Math.PI / 180), s = Math.sin(v.rot * Math.PI / 180);
    for (const sh of base) for (const r of sh.rings) for (const p of r.pts) {
      const x = p.x * v.mx, y = p.y * v.my, X = x * c - y * s, Y = x * s + y * c;
      x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
    }
    if (!isFinite(x0)) { x0 = y0 = -1; x1 = y1 = 1; }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  });
}
// item's box on the bed
function itemBox(it) { const b = baseBox(it), w = b.w * Math.abs(it.view.sx), h = b.h * Math.abs(it.view.sy); return { x0: it.view.cx - w / 2, x1: it.view.cx + w / 2, y0: it.view.cy - h / 2, y1: it.view.cy + h / 2, w, h }; }
function unionBox(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of list) { const b = itemBox(it); x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
function fitScale(w, h, M) {
  const c = M.centre, a = M.area;
  const maxW = 2 * Math.min(c.x - a.x0, a.x1 - c.x), maxH = 2 * Math.min(c.y - a.y0, a.y1 - c.y);
  return Math.min(maxW / w, maxH / h);
}

// ---------- shapes -> ink / paper, single lines, closed gaps ----------
const lineModeOf = it => it.type === "text" ? ({ single: "centre", outline: "outline", filled: "filled" })[it.set.tstyle] : (it.type === "svg" || it.type === "image") ? it.set.lineMode : "centre";
function prepared(it) {
  const s = it.set, sb0 = smoothed(it).filter(sh => !sh.frameOnly), thr = s.thr / 100;
  let cls;
  if (it.type === "text") {
    const ttf = !s.font.startsWith("h:");
    cls = sb0.map(sh => ttf ? { ...sh, rings: sh.rings.map(r => ({ ...r, closed: true })), filled: s.tstyle !== "outline", stroked: s.tstyle === "outline", strokeLum: s.tstyle === "outline" ? 0 : null, fillLum: s.tstyle !== "outline" ? 0 : null, sw: 0 }
                                : { ...sh, filled: false, stroked: true, sw: s.tstyle === "single" ? 0 : Math.max(0.01, s.tweight), cap: "round", join: "round" });
  } else if (it.type === "gen" || it.type === "stl") cls = sb0;
  else {
    const key = it.src.colourKey;
    cls = sb0.map(sh => {
      if (!key) return { ...sh, filled: sh.fillLum != null && sh.fillLum < thr, paper: sh.fillLum != null && sh.fillLum >= thr, stroked: sh.strokeLum != null && sh.strokeLum < thr };
      // one colour of a split SVG: the other colours' ink hides what's under it but draws nothing here
      const fillMine = sh.fillHex === key, strokeMine = sh.strokeHex === key, fillInk = sh.fillLum != null && sh.fillLum < thr;
      return { ...sh, filled: fillMine && fillInk, paper: sh.fillLum != null && !fillInk, occOnly: fillInk && !fillMine,
               stroked: strokeMine && sh.strokeLum != null && sh.strokeLum < thr, strokeLum: strokeMine ? sh.strokeLum : null };
    });
  }
  if (s.closeGap > 0 && (it.type === "svg" || it.type === "image")) cls = closeGaps(cls, s.closeGap / Math.sqrt(Math.abs(it.view.sx * it.view.sy) || 1));
  // single lines: thin filled shapes -> centre lines (Centre mode), and Single-line text with an added font
  const ttfSingle = it.type === "text" && !s.font.startsWith("h:") && s.tstyle === "single";
  const limitMm = ttfSingle ? s.tsize * 0.22 : (lineModeOf(it) === "centre" && (it.type === "svg" || it.type === "image")) ? Math.max(0, Math.min(10, s.thin || 0)) : 0;
  if (!(limitMm > 0)) { it._thinNote = ""; return cls; }
  const k = Math.sqrt(Math.abs(it.view.sx * it.view.sy)) || 1;
  return cached(it, "thin", [limitMm, k.toFixed(4), it._c.smooth && it._c.smooth.key, it._c.trace && it._c.trace.key, it._c.text && it._c.text.key, s.thr, s.closeGap, s.tstyle, it.src.colourKey || ""].join("|"), () => {
    const resMm = Math.min(0.15, Math.max(0.02, limitMm / 8));
    const out = []; let nLines = 0;
    for (const sh of cls) {
      if (!sh.filled) { out.push(sh); continue; }
      const r = Thin.toLines(sh.rings.filter(r => r.pts.length > 2).map(r => r.pts), limitMm / k, resMm / k);
      if (r.keep.length) out.push({ ...sh, rings: r.keep.map(pts => ({ pts, closed: true })) });
      if (r.lines.length) { nLines += r.lines.length; out.push({ rings: r.lines, filled: false, paper: false, stroked: true, fillLum: null, strokeLum: 0, sw: 0, tag: "thin" }); }
    }
    it._thinNote = ttfSingle ? "" : nLines ? `${nLines} shape${nLines > 1 ? "s" : ""} drawn as single lines.` : "No filled shapes are that thin.";
    return out;
  });
}
// smoothing (SVG: 0..100% = 0..1 mm on paper at the size when set; traced images smooth while tracing)
function smoothed(it) {
  const base = baseOf(it), v = it.set.smooth;
  if (it.type !== "svg" || !v) return base;
  const k = Math.sqrt(Math.abs(it.view.sx * it.view.sy)) || 1;
  return cached(it, "smooth", v + "|" + (it._c.smoothK ??= k).toFixed(6), () => {
    const sigmaMm = v / 100, stepMm = Math.max(0.05, sigmaMm / 4), kk = it._c.smoothK;
    return base.map(sh => ({ ...sh, rings: sh.rings.map(r => ({ closed: r.closed, pts: Smooth.poly(r.pts, r.closed || (sh.fillLum != null && r.pts.length > 2), sigmaMm / kk, stepMm / kk) })) }));
  });
}
// join open lines of a shape whose ends are within `gap` (item units); closed when the chain meets itself
function closeGaps(shapes, gap) {
  return shapes.map(sh => {
    const open = sh.rings.filter(r => !r.closed && r.pts.length > 1), closed = sh.rings.filter(r => r.closed || r.pts.length < 2);
    if (!open.length) return sh;
    const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), used = new Uint8Array(open.length), out = [];
    for (let i = 0; i < open.length; i++) {
      if (used[i]) continue; used[i] = 1; let path = open[i].pts.slice();
      for (let go = true; go; ) {
        go = false; let best = -1, bd = gap, rev = false;
        for (let j = 0; j < open.length; j++) { if (used[j]) continue; const L = open[j].pts;
          const a = d(path.at(-1), L[0]), b = d(path.at(-1), L.at(-1)); if (a <= bd) { bd = a; best = j; rev = false; } if (b <= bd) { bd = b; best = j; rev = true; } }
        if (best >= 0) { used[best] = 1; const L = open[best].pts; path = path.concat(rev ? L.slice().reverse() : L); go = true; }
      }
      out.push({ pts: path, closed: d(path[0], path.at(-1)) <= gap && path.length > 2 });
    }
    return { ...sh, rings: [...closed, ...out] };
  });
}
function placeShapes(it, shapes) {
  const v = it.view, b = baseBox(it), c = Math.cos(v.rot * Math.PI / 180), s = Math.sin(v.rot * Math.PI / 180);
  const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
  const T = p => { const x = p.x * v.mx, y = p.y * v.my, X = x * c - y * s - mx, Y = x * s + y * c - my; return { x: v.cx + X * v.sx, y: v.cy + Y * v.sy }; };
  return { T, shapes: shapes.map(sh => ({ ...sh, rings: sh.rings.map(r => ({ closed: r.closed, pts: r.pts.map(T) })) })) };
}
// thick lines: replace with their true outline (Outline / Filled); thin ones stay centre lines
function withLines(it, shapes, P) {
  const mode = lineModeOf(it), k = Math.sqrt(Math.abs(it.view.sx * it.view.sy));
  let thick = 0, thin = 0;
  const out = [];
  for (const sh of shapes) {
    const w = (sh.sw || 0) * k;
    if (!sh.stroked && sh.strokeLum != null && w >= 2 * P.penW && !sh.occOnly) {
      const o = Stroke.outline(sh.rings, w, sh.cap, sh.join, sh.miter, 0.05);
      out.push(sh, { rings: [], pieces: o.pieces, loops: o.loops, paper: true, stroked: false, filled: false });
      continue;
    }
    if (!sh.stroked || mode === "centre") { out.push(sh); if (sh.stroked) (w >= 2 * P.penW ? thick++ : thin++); continue; }
    if (w < 2 * P.penW) { out.push(sh); thin++; continue; }
    thick++;
    const o = Stroke.outline(sh.rings, w, sh.cap, sh.join, sh.miter, 0.05);
    out.push({ ...sh, strokeReplaced: true });
    out.push({ rings: [], pieces: o.pieces, loops: o.loops, fillStroke: mode === "filled", stroked: false, filled: false });
  }
  const tot = thick + thin;
  it._lineNote = !tot ? "No lines in this drawing." : mode === "centre" ? `${tot} line${tot > 1 ? "s" : ""}.` :
    thin ? `${thin} of ${tot} lines are thinner than 2 pen widths and stay as centre lines.` : "";
  return out;
}
function fillSettings(it, P) {
  const s = it.set;
  return { pattern: s.pattern, penW: P.penW, density: s.density, angle: s.angle, crossDelta: s.crossDelta, passes: +s.passes, insetW: s.insetW,
           outline: s.outline, connect: s.connect, oneWay: s.dir === "one", fillAll: s.fillWhich === "all" && it.type !== "text",
           smallFill: s.smallFill, ignoreHoles: s.ignoreHoles,
           opts: { zigH: s.zigH, waveH: s.waveH, waveL: s.waveL, waveShift: s.waveShift, concMode: s.concMode, spCx: s.spCx, spCy: s.spCy, spDir: s.spDir, swScale: s.swScale, swSeed: s.swSeed, stDens: s.stDens, stDot: s.stDot, stSeed: s.stSeed } };
}
// strokes of one item (pen coordinates), cached on everything that shapes them
function strokesOf(it, P, start) {
  const key = JSON.stringify([it.set, it.view, P.penW, start, it.src.colourKey || "", [...TextEngine.fonts.keys()]]);
  return cached(it, "strokes", key + "|" + idOfBase(it), () => {
    if (effMode(it) === "image:stipple") return stippleStrokes(it, P);
    const pl = placeShapes(it, prepared(it));
    if (it.type === "gen" || it.type === "stl") return Fill.build(pl.shapes, { pattern: "none", penW: P.penW, density: 1, angle: 0, insetW: 0, outline: true, connect: false }, start);
    return Fill.build(withLines(it, pl.shapes, P), fillSettings(it, P), start);
  });
}
let baseIds = new WeakMap(), baseSeq = 1;
function idOfBase(it) { const b = baseOf(it); if (!baseIds.has(b)) baseIds.set(b, baseSeq++); return baseIds.get(b); }
function stippleStrokes(it, P) {
  const r = it.src.raster, s = it.set, v = it.view;
  const wMm = r.W * r.scaleBack * Math.abs(v.sx), hMm = r.H * r.scaleBack * Math.abs(v.sy);
  // dots are placed at the drawing's real size, then turned/mirrored with it
  const res = Stipple.make({ lum: imageLum(it), W: r.W, H: r.H }, { wMm, hMm, penW: P.penW, method: s.sMethod, dots: s.sDots, size: s.sSize, min: s.sMin, max: s.sMax, mix: s.sMix,
    spacing: s.sSpacing, density: s.sDens, target: s.sTarget, jitter: s.sJitter, seed: s.sSeed, contrast: s.sContrast, gamma: s.sGamma, black: s.sBlack, white: s.sWhite, invert: s.sInvert, ignore: s.sIgnore });
  const c = Math.cos(v.rot * Math.PI / 180), sn = Math.sin(v.rot * Math.PI / 180), sgx = Math.sign(v.sx) * v.mx, sgy = Math.sign(v.sy) * v.my;
  const T = p => { const x = p.x * sgx, y = p.y * sgy; return { x: v.cx + x * c - y * sn, y: v.cy + x * sn + y * c }; };
  const out = res.dots.map(d => ({ pts: Stipple.dotPath(T(d), d.d, P.penW), closed: false, kind: "fill" }));
  const lim = 0.3, big = res.dots.filter(d => d.d > P.penW * 1.05).length;
  it._info = `${res.dots.length.toLocaleString()} dots (${big ? big.toLocaleString() + " filled, " : ""}${(res.dots.length - big).toLocaleString()} taps) · grid ${res.cell.toFixed(2)} mm · about ${res.cols} dots across`;
  void lim;
  return out;
}

// ---------- halo: blank the lines of items below inside a margin around this item ----------
function haloOf(it, strokes, P) {
  const s = it.set, W = Math.max(0.1, s.haloW), key = [W, s.haloShape, s.haloEdge, P.penW, strokes.length, strokes[0] && strokes[0].pts[0].x, strokes.at(-1) && strokes.at(-1).pts.at(-1).y].join("|");
  return cached(it, "halo", key, () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const st of strokes) for (const p of st.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    if (!isFinite(x0)) return null;
    const R = W + P.penW / 2;
    if (s.haloShape === "box") {
      const bx0 = x0 - W, by0 = y0 - W, bx1 = x1 + W, by1 = y1 + W, rr = W;
      const inside = (x, y) => { if (x < bx0 || x > bx1 || y < by0 || y > by1) return false; const cx = Math.min(Math.max(x, bx0 + rr), bx1 - rr), cy = Math.min(Math.max(y, by0 + rr), by1 - rr); return Math.hypot(x - cx, y - cy) <= rr + 1e-9; };
      let edge = [];
      if (s.haloEdge) { const pts = []; const corner = (cx, cy, a0) => { for (let i = 0; i <= 8; i++) { const a = a0 + Math.PI / 2 * i / 8; pts.push({ x: cx + rr * Math.cos(a), y: cy + rr * Math.sin(a) }); } };
        corner(bx1 - rr, by0 + rr, -Math.PI / 2); corner(bx1 - rr, by1 - rr, 0); corner(bx0 + rr, by1 - rr, Math.PI / 2); corner(bx0 + rr, by0 + rr, Math.PI); pts.push({ ...pts[0] }); edge = [{ pts, closed: true, kind: "line" }]; }
      return { inside, bb: { x0: bx0, y0: by0, x1: bx1, y1: by1 }, edge };
    }
    // follow the item: distance from its ink
    const res = Math.max(0.05, Math.min(0.2, R / 6)), pad = R + 2 * res;
    const gx0 = x0 - pad, gy0 = y0 - pad, GW = Math.ceil((x1 - x0 + 2 * pad) / res), GH = Math.ceil((y1 - y0 + 2 * pad) / res);
    if (GW * GH > 6e6) return null;
    const ok = new Uint8Array(GW * GH).fill(1);
    for (const st of strokes) for (let k = 0; k < st.pts.length; k++) {
      const a = k ? st.pts[k - 1] : st.pts[0], b = st.pts[k], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (res * 0.7)));
      for (let m = 0; m <= n; m++) { const x = a.x + (b.x - a.x) * m / n, y = a.y + (b.y - a.y) * m / n, i = Math.floor((x - gx0) / res), j = Math.floor((y - gy0) / res); if (i >= 0 && j >= 0 && i < GW && j < GH) ok[j * GW + i] = 0; }
    }
    const d2 = Patterns.edt(ok, GW, GH), grid = new Float32Array(GW * GH);
    for (let k = 0; k < GW * GH; k++) grid[k] = R - Math.sqrt(d2[k]) * res;
    const F = { grid, W: GW, H: GH, x0: gx0, y0: gy0, res };
    const inside = (x, y) => { const i = Math.floor((x - gx0) / res), j = Math.floor((y - gy0) / res); return i >= 0 && j >= 0 && i < GW && j < GH && grid[j * GW + i] >= 0; };
    const edge = s.haloEdge ? Patterns.iso(F, 0).map(pts => ({ pts, closed: false, kind: "line" })) : [];
    return { inside, bb: { x0: x0 - R, y0: y0 - R, x1: x1 + R, y1: y1 + R }, edge };
  });
}
function clipOut(strokes, halo) {
  const out = [], step = 0.08, bb = halo.bb;
  for (const st of strokes) {
    let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
    for (const p of st.pts) { sx0 = Math.min(sx0, p.x); sx1 = Math.max(sx1, p.x); sy0 = Math.min(sy0, p.y); sy1 = Math.max(sy1, p.y); }
    if (sx1 < bb.x0 || sx0 > bb.x1 || sy1 < bb.y0 || sy0 > bb.y1) { out.push(st); continue; }
    let run = [], whole = true;
    const flush = () => { if (run.length > 1) out.push({ ...st, pts: run, closed: false }); run = []; };
    if (!halo.inside(st.pts[0].x, st.pts[0].y)) run.push(st.pts[0]); else whole = false;
    for (let k = 1; k < st.pts.length; k++) {
      const a = st.pts[k - 1], b = st.pts[k], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let m = 1; m <= n; m++) { const q = m === n ? b : { x: a.x + (b.x - a.x) * m / n, y: a.y + (b.y - a.y) * m / n };
        if (!halo.inside(q.x, q.y)) run.push(q); else { whole = false; flush(); } }
    }
    if (whole) out.push(st); else flush();
  }
  return out;
}

// ---------- compute everything ----------
let pending = null;
function update(sync = true) {
  if (sync) syncPosFields();
  sectionUI();
  $("expNote").textContent = "";
  clearTimeout(pending);
  pending = setTimeout(compute, 60);
  scheduleCommit();
}
function compute() {
  const M = machine(), P = pen(), start = { x: M.centre.x - M.offX, y: M.centre.y - M.offY };
  const vis = items.filter(it => it.visible);
  const per = [];
  for (const it of vis) {
    let st = [];
    try { st = strokesOf(it, P, start); it._err = ""; } catch (e) { it._err = e.message; console.error(e); }
    per.push({ it, strokes: st });
  }
  // halos: each item with a halo cuts the items below it
  for (let i = per.length - 1; i >= 0; i--) {
    const it = per[i].it; if (!it.set.haloOn || !per[i].strokes.length) continue;
    const h = haloOf(it, per[i].strokes, P); if (!h) continue;
    for (let j = 0; j < i; j++) per[j].strokes = clipOut(per[j].strokes, h);
    per[i].edge = h.edge;
  }
  result = { parts: per.map(p => ({ it: p.it, strokes: p.edge && p.edge.length ? [...p.strokes, ...p.edge] : p.strokes })) };
  result.strokes = result.parts.flatMap(p => p.strokes);
  notesUI();
  stats(M); draw(M);
}
function stats(M) {
  const S0 = result.strokes;
  if (!S0.length) { for (const k of ["sSize", "sDraw", "sLifts", "sTime"]) $(k).textContent = "–"; $("sStatus").textContent = items.length ? "" : "No drawing loaded"; $("sStatus").className = "status"; window.__exportBlocked = true; exportUI(); return; }
  const P = pen(), S = Fill.stats(S0, P, { x: M.centre.x - M.offX, y: M.centre.y - M.offY });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of S0) for (const p of s.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  $("sSize").textContent = `${(x1 - x0).toFixed(1)} × ${(y1 - y0).toFixed(1)} mm`;
  $("sDraw").textContent = S.draw > 1000 ? `${(S.draw / 1000).toFixed(1)} m` : `${S.draw.toFixed(0)} mm`;
  $("sLifts").textContent = S.lifts.toLocaleString();
  const m = Math.round(S.seconds / 60);
  $("sTime").textContent = S.seconds < 90 ? `${Math.round(S.seconds)} s` : m < 120 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  const a = M.area, out = x0 < a.x0 - 1e-6 || y0 < a.y0 - 1e-6 || x1 > a.x1 + 1e-6 || y1 > a.y1 + 1e-6;
  $("sStatus").textContent = out ? "Outside the plotting area: export blocked" : "Inside the plotting area";
  $("sStatus").className = "status " + (out ? "bad" : "ok");
  window.__exportBlocked = out;
  exportUI();
}

// ---------- preview ----------
function draw(M) {
  const cv = $("cv"), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const pad = 24, k = Math.min((W - 2 * pad) / M.bedW, (H - 2 * pad) / M.bedH);
  const ox = (W - M.bedW * k) / 2, oy = (H + M.bedH * k) / 2;
  const T = p => [ox + p.x * k, oy - p.y * k];
  vp = { ox, oy, k };
  const rect = (x0, y0, x1, y1) => { const [a, b] = T({ x: x0, y: y1 }), [c, d] = T({ x: x1, y: y0 }); return [a, b, c - a, d - b]; };
  g.fillStyle = "#fff"; g.fillRect(...rect(0, 0, M.bedW, M.bedH));
  g.fillStyle = "rgba(0,0,0,.07)";
  const r = M.reach;
  if (r.x1 < M.bedW) g.fillRect(...rect(r.x1, 0, M.bedW, M.bedH));
  if (r.y1 < M.bedH) g.fillRect(...rect(0, r.y1, Math.min(r.x1, M.bedW), M.bedH));
  if (r.x0 > 0) g.fillRect(...rect(0, 0, r.x0, M.bedH));
  if (r.y0 > 0) g.fillRect(...rect(0, 0, M.bedW, r.y0));
  g.strokeStyle = "#c9c6bf"; g.lineWidth = 1; g.strokeRect(...rect(0, 0, M.bedW, M.bedH));
  g.strokeStyle = "rgba(0,0,0,.05)"; g.beginPath();
  for (let x = 10; x < M.bedW; x += 10) { const [a, b] = T({ x, y: 0 }), [, d] = T({ x, y: M.bedH }); g.moveTo(a, b); g.lineTo(a, d); }
  for (let y = 10; y < M.bedH; y += 10) { const [a, b] = T({ x: 0, y }), [c] = T({ x: M.bedW, y }); g.moveTo(a, b); g.lineTo(c, b); }
  g.stroke();
  g.strokeStyle = "#15803d"; g.setLineDash([5, 4]); g.strokeRect(...rect(M.area.x0, M.area.y0, M.area.x1, M.area.y1)); g.setLineDash([]);
  const [cx, cy] = T(M.centre); g.strokeStyle = "#9a978f"; g.beginPath(); g.moveTo(cx - 6, cy); g.lineTo(cx + 6, cy); g.moveTo(cx, cy - 6); g.lineTo(cx, cy + 6); g.stroke();
  g.fillStyle = "#9a978f"; g.font = "11px sans-serif"; g.fillText("front of printer", ox + 4, oy + 14); g.fillText("back", ox + 4, oy - M.bedH * k - 6);
  const P = pen();
  if (drag && drag.h) {        // live drag: outlines of the moving items only; everything recomputes on release
    for (const part of result.parts) if (!sel.has(part.it.id)) strokePath(g, T, part.strokes, itemColour(part.it), Math.max(0.6, P.penW * k));
    g.lineWidth = 1;
    for (const it of selItems()) { g.strokeStyle = itemColour(it); g.beginPath();
      const sh = placeShapes(it, baseOf(it)).shapes, lim = 20000; let n = 0;
      for (const s of sh) for (const rr of s.rings) { if (n > lim) break; n += rr.pts.length; g.moveTo(...T(rr.pts[0])); for (const p of rr.pts.slice(1)) g.lineTo(...T(p)); if (rr.closed) g.closePath(); }
      g.stroke(); }
    drawBox(g, T); return;
  }
  if ($("showTravel").checked && result.strokes.length) {
    g.strokeStyle = "rgba(240,120,120,.6)"; g.lineWidth = 0.8; g.beginPath();
    let p = { x: M.centre.x - M.offX, y: M.centre.y - M.offY };
    for (const s of result.strokes) { g.moveTo(...T(p)); g.lineTo(...T(s.pts[0])); p = s.pts.at(-1); }
    g.stroke();
  }
  for (const part of result.parts) strokePath(g, T, part.strokes, itemColour(part.it), Math.max(0.6, P.penW * k));
  if (sel.size) drawBox(g, T);
}
function strokePath(g, T, strokes, col, lw) {
  g.strokeStyle = col; g.lineWidth = lw; g.lineJoin = "round"; g.lineCap = "round";
  g.beginPath();
  for (const s of strokes) { g.moveTo(...T(s.pts[0])); if (s.pts.length === 2 && s.pts[0].x === s.pts[1].x && s.pts[0].y === s.pts[1].y) { const [a, b] = T(s.pts[0]); g.lineTo(a + 0.01, b); } else for (let i = 1; i < s.pts.length; i++) g.lineTo(...T(s.pts[i])); }
  g.stroke();
}
const HANDLES = { nw: [0, 1], n: [.5, 1], ne: [1, 1], e: [1, .5], se: [1, 0], s: [.5, 0], sw: [0, 0], w: [0, .5] };
function handlePos(B, id) { const [u, v] = HANDLES[id]; return { x: B.x0 + u * B.w, y: B.y0 + v * B.h }; }
function selBox() { const L = selItems(); return L.length ? unionBox(L) : null; }
function drawBox(g, T) {
  const L = selItems(); if (!L.length) return;
  g.lineWidth = 1;
  if (L.length > 1) for (const it of L) { const b = itemBox(it), [a, bb] = T({ x: b.x0, y: b.y1 }), [c, d] = T({ x: b.x1, y: b.y0 }); g.strokeStyle = "rgba(44,75,214,.35)"; g.setLineDash([2, 3]); g.strokeRect(a, bb, c - a, d - bb); }
  const B = selBox(), [a, b] = T({ x: B.x0, y: B.y1 }), [c, d] = T({ x: B.x1, y: B.y0 });
  g.strokeStyle = "#2c4bd6"; g.setLineDash([4, 3]); g.strokeRect(a, b, c - a, d - b); g.setLineDash([]);
  if (L.some(it => it.locked)) return;
  g.fillStyle = "#fff";
  for (const id in HANDLES) { const [x, y] = T(handlePos(B, id)); g.fillRect(x - 5, y - 5, 10, 10); g.strokeRect(x - 5, y - 5, 10, 10); }
}

// ---------- item list ----------
const ICON = { svg: "◇", image: "▦", text: "T", gen: "✺", stl: "⬡" };
let dragRow = null;
function renderList() {
  const el = $("itemList"); el.innerHTML = "";
  const done = new Set();
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.group != null) {
      if (done.has(it.group)) continue;
      done.add(it.group);
      const mem = items.filter(x => x.group === it.group).reverse();
      const allSel = mem.every(m => sel.has(m.id));
      const row = mkRow({ grp: it.group, name: groupName(it.group, mem), sel: allSel, visible: mem.some(m => m.visible), locked: mem.every(m => m.locked) });
      el.appendChild(row);
      for (const m of mem) el.appendChild(mkRow({ it: m, child: true }));
    } else el.appendChild(mkRow({ it }));
  }
  $("grpBtn").disabled = sel.size < 2; $("ungrpBtn").disabled = !selItems().some(i => i.group != null);
  $("dupBtn").disabled = $("delBtn").disabled = !sel.size;
  for (const b of document.querySelectorAll("#alignBar button")) b.disabled = !sel.size;
}
const groupNames = new Map();
function groupName(g, mem) { return groupNames.get(g) || `Group (${mem.length})`; }
function mkRow(o) {
  const row = document.createElement("div");
  const it = o.it, isG = o.grp != null;
  row.className = "irow" + (isG ? " grp" : "") + (o.child ? " child" : "") + ((isG ? o.sel : sel.has(it.id)) ? " sel" : "") + ((isG ? !o.visible : !it.visible) ? " hide" : "");
  row.draggable = true;
  if (isG) row.dataset.grp = o.grp; else row.dataset.id = it.id;
  const sw = document.createElement("button"); sw.className = "swb"; sw.title = "Preview colour";
  if (isG) { sw.style.visibility = "hidden"; } else { sw.style.background = itemColour(it); sw.onclick = e => { e.stopPropagation(); openPicker(it, sw); }; }
  const ic = document.createElement("span"); ic.className = "ic"; ic.textContent = isG ? "▾" : ICON[it.type] || "•";
  if (!isG && effMode(it) === "image:stipple") ic.textContent = "⁘";
  const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = isG ? o.name : it.name; nm.title = (isG ? o.name : it.name) + " (double-click to rename)";
  nm.ondblclick = e => { e.stopPropagation(); rename(nm, isG ? o.grp : null, it); };
  const eye = document.createElement("button"); eye.className = "tg" + ((isG ? o.visible : it.visible) ? "" : " off"); eye.textContent = "👁"; eye.title = "Show / hide (hidden items are not plotted)";
  eye.onclick = e => { e.stopPropagation(); const L = isG ? items.filter(x => x.group === o.grp) : [it], v = !L.every(x => x.visible); for (const x of L) x.visible = v; renderList(); update(false); };
  const lk = document.createElement("button"); lk.className = "tg" + ((isG ? o.locked : it.locked) ? "" : " off"); lk.textContent = "🔒"; lk.title = "Lock (can't be moved or picked on the preview)";
  lk.onclick = e => { e.stopPropagation(); const L = isG ? items.filter(x => x.group === o.grp) : [it], v = !L.every(x => x.locked); for (const x of L) x.locked = v; renderList(); update(false); };
  row.append(sw, ic, nm, eye, lk);
  row.onclick = e => {
    const ids = isG ? items.filter(x => x.group === o.grp).map(x => x.id) : [it.id];
    if (e.shiftKey || e.ctrlKey || e.metaKey) { const allIn = ids.every(id => sel.has(id)); for (const id of ids) allIn ? sel.delete(id) : sel.add(id); }
    else { sel = new Set(ids); }
    selChanged();
  };
  row.ondragstart = e => { dragRow = isG ? { grp: o.grp } : { id: it.id }; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "row"); };
  row.ondragover = e => { if (!dragRow) return; e.preventDefault(); const r = row.getBoundingClientRect(), top = e.clientY < r.top + r.height / 2; row.classList.toggle("over-top", top); row.classList.toggle("over-bot", !top); };
  row.ondragleave = () => row.classList.remove("over-top", "over-bot");
  row.ondrop = e => {
    e.preventDefault(); e.stopPropagation(); row.classList.remove("over-top", "over-bot");
    if (!dragRow) return;
    const r = row.getBoundingClientRect(), above = e.clientY < r.top + r.height / 2;
    moveRows(dragRow, isG ? { grp: o.grp } : { id: it.id }, above); dragRow = null;
  };
  row.ondragend = () => { dragRow = null; };
  return row;
}
function rename(nm, grp, it) {
  const inp = document.createElement("input"); inp.value = grp != null ? (groupNames.get(grp) || "") : it.name; nm.textContent = ""; nm.appendChild(inp); inp.focus(); inp.select();
  const done = ok => { if (ok && inp.value.trim()) { if (grp != null) groupNames.set(grp, inp.value.trim()); else it.name = inp.value.trim(); scheduleCommit(); } renderList(); };
  inp.onkeydown = e => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); e.stopPropagation(); };
  inp.onblur = () => done(true);
  inp.onclick = e => e.stopPropagation();
}
// move a row (item or whole group) above/below another row; groups stay together
function moveRows(src, dst, above) {
  const block = src.grp != null ? items.filter(x => x.group === src.grp) : [byId(src.id)];
  if (dst.id != null && block.some(b => b.id === dst.id)) return;
  if (dst.grp != null && src.grp === dst.grp) return;
  let target = dst.grp != null ? items.filter(x => x.group === dst.grp) : [byId(dst.id)];
  // dropping an ungrouped item onto a group member: it goes next to the member inside the stack, but stays out of the group
  if (dst.id != null && byId(dst.id).group != null && src.grp == null && byId(src.id).group !== byId(dst.id).group) target = items.filter(x => x.group === byId(dst.id).group);
  if (src.grp != null && dst.id != null && byId(dst.id).group != null && byId(dst.id).group !== src.grp) target = items.filter(x => x.group === byId(dst.id).group);
  const rest = items.filter(x => !block.includes(x));
  // list shows top first: "above" in the list = later in the stack
  const idx = above ? rest.indexOf(target.at(-1)) + 1 : rest.indexOf(target[0]);
  rest.splice(idx, 0, ...block);
  items = rest;
  renderList(); update(false);
}

// ---------- colour picker ----------
let popItem = null;
function openPicker(it, anchor) {
  closePicker();
  const pop = document.createElement("div"); pop.className = "pop"; pop.id = "pop";
  const orig = document.createElement("button"); orig.className = "orig" + (it.colour ? "" : " cur");
  orig.innerHTML = `<span style="background:${it.origColour}"></span>Original`;
  orig.onclick = () => { setColour(it, null); };
  const grid = document.createElement("div"); grid.className = "grid";
  for (const [n, h] of PALETTE) { const b = document.createElement("button"); b.title = n; b.style.background = h; if (it.colour === h) b.className = "cur"; b.onclick = () => setColour(it, h); grid.appendChild(b); }
  pop.append(orig, grid); document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect(); pop.style.left = Math.min(r.left, innerWidth - 190) + "px"; pop.style.top = Math.min(r.bottom + 4, innerHeight - 200) + "px";
  popItem = it;
  setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
}
function outside(e) { const p = $("pop"); if (p && !p.contains(e.target)) closePicker(); }
function closePicker() { const p = $("pop"); if (p) p.remove(); document.removeEventListener("pointerdown", outside, true); popItem = null; }
function setColour(it, h) {
  const L = sel.has(it.id) ? selItems() : [it];
  for (const x of L) x.colour = h;
  closePicker(); renderList(); draw(machine()); scheduleCommit();
}

// ---------- selection and settings panels ----------
function selChanged() { closePicker(); renderList(); loadForm(); sectionUI(); syncPosFields(); notesUI(); draw(machine()); }
function loadForm() {
  const it = single();
  if (!it) return;
  for (const e of KEYED) { if (e.dataset.k === "gType") continue; writeEl(e, it.set[e.dataset.k]); }
  $("thinNum").value = it.set.thin;
  for (const [grp, k] of [["lineMode", "lineMode"], ["imgMode", "imgMode"], ["m3style", "m3style"]])
    for (const b of document.querySelectorAll(`#${grp} button`)) b.setAttribute("aria-pressed", b.dataset.v === it.set[k] ? "true" : "false");
  if (it.type === "text") fillFonts(it.set.font);
  if (it.type === "gen") { $("gType").value = it.set.gType; renderGenParams(it); }
  refreshLabels();
}
function refreshLabels() {
  const L = (id, f) => { const e = $(id + "Val"); if (e) e.textContent = f(+$(id).value); };
  L("thr", v => v + "%"); L("smooth", v => v ? v + "%" : "off"); L("speck", v => v + " px"); L("bgTol", v => v + "%");
  const t = +$("thinNum").value || 0; $("thinVal").textContent = t ? "up to " + t + " mm" : "off";
  for (const id of ["hwBase", "hwSpace", "hwRot", "hwSize", "hwWobble"]) L(id, v => v ? v + "%" : "off");
  L("sMix", v => v + "%"); L("sDens", v => v + "%"); L("sJitter", v => v + "%"); L("sContrast", v => v + "%"); L("sGamma", v => v.toFixed(2));
  L("sBlack", v => v + "%"); L("sWhite", v => v + "%"); L("sIgnore", v => v >= 100 ? "off" : v + "%");
  L("m3yaw", v => v + "°"); L("m3pitch", v => v + "°"); L("m3roll", v => v + "°"); L("m3persp", v => v ? v + "%" : "flat");
}
// show the sections that fit the selected item
function sectionUI() {
  const it = single(), one = !!it, any = sel.size > 0;
  const mode = it ? effMode(it) : "";
  $("posSec").hidden = !any;
  for (const sec of document.querySelectorAll("aside [data-for]")) {
    if (sec.closest("#fillSec") && sec.id !== "fillSec") continue;
    const fits = sec.dataset.for.split(" ").some(f => f === mode || f === (it && it.type));
    if (sec.tagName === "DETAILS") sec.hidden = !one || !fits;
    else sec.hidden = !fits;
  }
  $("selNote").hidden = !(sel.size > 1);
  if (sel.size > 1) $("selNote").textContent = `${sel.size} items selected: move, resize, rotate, mirror and align them together. Pick one item in the list to change its own settings.`;
  if (!it) { $("posSec").querySelectorAll("input,select,button").forEach(e => e.disabled = !any || selItems().some(x => x.locked)); return; }
  $("posSec").querySelectorAll("input,select,button").forEach(e => e.disabled = it.locked);
  $("rotDeg").disabled = it.locked; $("unit").disabled = false;
  const s = it.set;
  // fill
  if (!$("fillSec").hidden) {
    const pat = s.pattern, linesFilled = lineModeOf(it) === "filled";
    document.querySelectorAll("#fillSec .fillOpt").forEach(e => e.style.display = pat !== "none" || (linesFilled && e.classList.contains("lineFillOpt")) ? "" : "none");
    document.querySelectorAll("#fillSec .pat").forEach(e => { if (!e.classList.contains("pat-" + pat)) e.style.display = "none"; });
    document.querySelectorAll("#fillSec .angOpt").forEach(e => e.style.display = ["concentric", "spiral", "swirl", "stipple"].includes(pat) ? "none" : "");
    document.querySelectorAll("#fillSec .dirOpt").forEach(e => e.style.display = ["concentric", "spiral", "swirl", "stipple", "hilbert"].includes(pat) ? "none" : "");
    $("fillWhich").closest("label").style.display = it.type === "text" || pat === "none" ? "none" : "";
    $("spacingTip").textContent = `Line spacing ${(s.density * pen().penW).toFixed(2)} mm. 1.0 = lines touch (solid), 2.0 = one-width gap.`;
    if (it.type === "text" && s.tstyle !== "filled") $("fillSec").hidden = true;
  }
  $("thinRow").hidden = s.lineMode !== "centre";
  if (it.type === "text") {
    const h = s.font.startsWith("h:");
    $("tweightRow").style.visibility = h && s.tstyle !== "single" ? "" : "hidden";
    $("fontDel").hidden = h;
  }
  if (effMode(it) === "image:stipple") {
    const ht = s.sMethod === "halftone", mixed = !ht && s.sDots === "mixed";
    $("sDotsRow").style.visibility = ht ? "hidden" : "";
    $("sSizeRow").hidden = ht || mixed; $("sMinMaxRow").hidden = !(ht || mixed); $("sMixRow").hidden = $("sMixTip").hidden = !mixed;
    $("sPenNote").textContent = `Pen: ${pen().penW} mm (smallest dot)`;
  }
  if (it.type === "stl") { $("m3edgeRow").hidden = s.m3style !== "edges"; $("m3contRow").hidden = s.m3style !== "contours"; }
  if (it.type === "image") $("bgRows").hidden = !s.bgOn;
}
function notesUI() {
  const it = single();
  const w = items.filter(x => x._err).map(x => `⚠ ${x.name}: ${x._err}`);
  if (it && it._warn) w.unshift("⚠ " + it._warn);
  if (it && it.src.warnings) w.push(...it.src.warnings.map(x => "⚠ " + x));
  $("warns").innerHTML = w.join("<br>");
  if (!it) return;
  $("lineNote").textContent = it._lineNote || ""; $("thinNote").textContent = it._thinNote || "";
  $("sNote").textContent = effMode(it) === "image:stipple" ? it._info || "" : "";
  $("m3note").textContent = it.type === "stl" ? it._info || "" : "";
  if (it.type === "image" || it.type === "svg") { const b = baseBox(it); $("origSize").textContent = `Original ${(b.w * it.mmPerUnit).toFixed(1)} × ${(b.h * it.mmPerUnit).toFixed(1)} mm`; }
  else $("origSize").textContent = "";
}
function syncPosFields() {
  const L = selItems(); if (!L.length) return;
  const it = single(), pct = !!it && $("unit").value === "pct";
  $("unit").disabled = !it;
  if (!it && $("unit").value === "pct") $("unit").value = "mm";
  $("wLab").textContent = pct ? "Width (%)" : "Width (mm)"; $("hLab").textContent = pct ? "Height (%)" : "Height (mm)";
  const B = unionBox(L);
  $("w").value = pct ? +(Math.abs(it.view.sx) / it.mmPerUnit * 100).toFixed(1) : +B.w.toFixed(1);
  $("h").value = pct ? +(Math.abs(it.view.sy) / it.mmPerUnit * 100).toFixed(1) : +B.h.toFixed(1);
  $("cx").value = +((B.x0 + B.x1) / 2).toFixed(1); $("cy").value = +((B.y0 + B.y1) / 2).toFixed(1);
  $("rotDeg").value = it ? +it.view.rot.toFixed(1) : ""; $("rotDeg").disabled = !it;
}

// ---------- per-item inputs ----------
for (const e of KEYED) {
  if (e.dataset.k === "gType") continue;
  e.addEventListener(e.type === "number" || e.tagName === "TEXTAREA" ? "input" : "input", () => {
    const it = single(); if (!it) return;
    let v = readEl(e);
    if (e.type === "number" && !isFinite(v)) return;
    it.set[e.dataset.k] = v;
    if (e.id === "thin") $("thinNum").value = v;
    if (e.id === "txt") it.name = textName(v), renderListSoon();
    if (e.id === "font" && v === "__add") { $("fontIn").click(); writeEl(e, it.set.font = it._prevFont || "h:futural"); return; }
    if (e.id === "font") it._prevFont = v;
    refreshLabels();
    update(true);
  });
}
$("thinNum").addEventListener("change", () => { const it = single(); if (!it) return; const v = Math.max(0, Math.min(10, +$("thinNum").value || 0)); it.set.thin = v; $("thin").value = v; $("thinNum").value = v; refreshLabels(); update(false); });
for (const [grp, k] of [["lineMode", "lineMode"], ["imgMode", "imgMode"], ["m3style", "m3style"]])
  for (const b of document.querySelectorAll(`#${grp} button`)) b.onclick = () => {
    const it = single(); if (!it) return;
    it.set[k] = b.dataset.v;
    for (const o of document.querySelectorAll(`#${grp} button`)) o.setAttribute("aria-pressed", o === b ? "true" : "false");
    renderList(); update(true);
  };
let listT = null; function renderListSoon() { clearTimeout(listT); listT = setTimeout(renderList, 250); }
const textName = t => "Text: " + (String(t).split("\n")[0].trim().slice(0, 24) || "(empty)");
$("hwRoll").onclick = () => { const it = single(); if (!it) return; it.set.hwSeed = 1 + Math.floor(Math.random() * 9999); $("hwSeed").value = it.set.hwSeed; update(false); };
$("fillRevert").onclick = () => { const it = single(); if (!it) return; for (const e of $("fillSec").querySelectorAll("[data-k]")) it.set[e.dataset.k] = FORM_DEF[e.dataset.k]; if (it.type === "text") it.set.pattern = "hatch"; loadForm(); update(false); };

// ---------- fonts ----------
function fillFonts(cur) {
  const f = $("font"); f.innerHTML = "";
  const g1 = document.createElement("optgroup"); g1.label = "Single-stroke (built in)";
  for (const [k, n] of TextEngine.HERSHEY_NAMES()) g1.appendChild(new Option(n, "h:" + k));
  f.appendChild(g1);
  if (TextEngine.fonts.size) { const g2 = document.createElement("optgroup"); g2.label = "Added fonts"; for (const n of TextEngine.fonts.keys()) g2.appendChild(new Option(n, "u:" + n)); f.appendChild(g2); }
  f.appendChild(new Option("Add a font…", "__add"));
  if (cur && cur.startsWith("u:") && !TextEngine.fonts.has(cur.slice(2))) f.appendChild(new Option(cur.slice(2) + " (missing)", cur));
  f.value = cur;
}
$("fontAdd").onclick = () => $("fontIn").click();
$("fontIn").onchange = async e => {
  const file = e.target.files[0]; e.target.value = ""; if (!file) return;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer()), name = file.name.replace(/\.(ttf|otf)$/i, "");
    await TextEngine.addFont(name, bytes); TextEngine.saveFont(name, bytes);
    const it = single(); if (it && it.type === "text") { it.set.font = "u:" + name; fillFonts(it.set.font); update(false); }
  } catch (err) { $("warns").textContent = "Couldn't read that font: " + err.message; }
};
$("fontDel").onclick = async () => { const it = single(); if (!it || it.set.font.startsWith("h:")) return; const n = it.set.font.slice(2); await TextEngine.removeFont(n);
  for (const x of items) if (x.type === "text" && x.set.font === "u:" + n) x.set.font = "h:futural"; fillFonts(it.set.font); update(false); };

// ---------- pattern generators ----------
for (const [k, T] of Object.entries(Gen.TYPES)) { $("addGen").add(new Option(T.name, k)); $("gType").add(new Option(T.name, k)); }
function renderGenParams(it) {
  const T = Gen.TYPES[it.set.gType], box = $("genParams"); box.innerHTML = "";
  let row = null;
  T.params.forEach((p, i) => {
    if (i % 2 === 0) { row = document.createElement("div"); row.className = "row"; box.appendChild(row); }
    const lab = document.createElement("label"); lab.textContent = p.label;
    let inp;
    if (p.opts) { inp = document.createElement("select"); for (const [v, n] of p.opts) inp.add(new Option(n, v)); }
    else { inp = document.createElement("input"); inp.type = "number"; inp.min = p.min; inp.max = p.max; inp.step = p.step; }
    inp.value = it.set.gp[p.k] ?? p.def;
    inp.oninput = () => { const v = p.opts ? inp.value : parseFloat(inp.value); if (!p.opts && !isFinite(v)) return; it.set.gp[p.k] = v; update(true); };
    lab.appendChild(inp); row.appendChild(lab);
  });
  if (T.params.some(p => p.k === "seed")) { const b = document.createElement("button"); b.textContent = "↻ New seed"; b.type = "button"; b.style.marginTop = "8px";
    b.onclick = () => { it.set.gp.seed = 1 + Math.floor(Math.random() * 9999); renderGenParams(it); update(true); }; box.appendChild(b); }
}
$("gType").onchange = () => { const it = single(); if (!it || it.type !== "gen") return; it.set.gType = $("gType").value; it.set.gp = {}; it.name = Gen.TYPES[it.set.gType].name; renderGenParams(it); renderList(); update(true); centreNew(it); };
$("addGen").onchange = () => { const t = $("addGen").value; $("addGen").value = ""; if (!t) return; const it = newItem("gen", Gen.TYPES[t].name); it.set.gType = t; addItem(it); };
$("addText").onclick = () => { const it = newItem("text", textName("Hello")); it.set.tsize = 10; addItem(it); setTimeout(() => { $("txt").focus(); $("txt").select(); }, 50); };

// ---------- adding items ----------
function centreNew(it, fit) {
  const M = machine(); it.view.cx = M.centre.x; it.view.cy = M.centre.y;
  if (fit) { const b = baseBox(it); const k = Math.floor(fitScale(b.w, b.h, M) * 1000) / 1000; it.view.sx = it.view.sy = k; }
}
function addItem(it, opts = {}) {
  if (opts.fit !== false) centreNew(it, opts.fit);
  items.push(it); sel = new Set([it.id]);
  selChanged(); update(true);
}
function loadFile(f) {
  if (!f) return;
  if (/\.stl$/i.test(f.name)) return f.arrayBuffer().then(buf => {
    try { const mesh = Stl.parse(buf); const it = newItem("stl", f.name.replace(/\.stl$/i, ""), { mesh }); addItem(it, { fit: true }); }
    catch (e) { $("warns").textContent = e.message; }
  });
  if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) return loadImage(f);
  f.text().then(t => loadSvgText(t, f.name));
}
async function loadImage(f) {
  $("warns").textContent = "";
  let bmp;
  try { bmp = await createImageBitmap(f); } catch (e) { $("warns").textContent = "Couldn't read that image."; return; }
  const MAX = 2000, k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const W = Math.max(1, Math.round(bmp.width * k)), H = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.drawImage(bmp, 0, 0, W, H);
  const rgb = g.getImageData(0, 0, W, H).data, lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = (0.299 * rgb[4 * i] + 0.587 * rgb[4 * i + 1] + 0.114 * rgb[4 * i + 2]) / 255;
  const it = newItem("image", f.name, { raster: { lum, rgb, W, H, scaleBack: 1 / k } });
  it.mmPerUnit = 25.4 / 96;
  addItem(it, { fit: true });
}
function loadSvgText(text, name) {
  let b;
  try { b = svgBase(text); } catch (e) { $("warns").textContent = e.message; return; }
  // one item per ink colour, as a group (paper colours stay as paper in every colour)
  const thr = FORM_DEF.thr / 100, cols = new Map();
  for (const sh of b.base) {
    if (sh.fillLum != null && sh.fillLum < thr && sh.fillHex) cols.set(sh.fillHex, (cols.get(sh.fillHex) || 0) + 1);
    if (sh.strokeLum != null && sh.strokeLum < thr && sh.strokeHex) cols.set(sh.strokeHex, (cols.get(sh.strokeHex) || 0) + 1);
  }
  const mk = key => { const it = newItem("svg", key ? `${name.replace(/\.svg$/i, "")} – ${colourName(key)}` : name, { base: b.base, parsed: b.parsed, warnings: b.warnings, colourKey: key || null });
    it.mmPerUnit = b.mmPerUnit; it.origColour = key || "#1d1d1f"; return it; };
  if (cols.size <= 1) { const it = mk(null); if (cols.size === 1) it.origColour = [...cols.keys()][0]; return addItem(it, { fit: true }); }
  const g = nextGroup++, list = [...cols.keys()].sort((a, c) => hexRgb(c).reduce((s, v) => s + v, 0) - hexRgb(a).reduce((s, v) => s + v, 0)).map(mk);
  groupNames.set(g, name.replace(/\.svg$/i, "") + ` (${list.length} colours)`);
  const M = machine(), b0 = baseBox(list[0]), k = Math.floor(fitScale(b0.w, b0.h, M) * 1000) / 1000;
  for (const it of list) { it.group = g; it.view.sx = it.view.sy = k; it.view.cx = M.centre.x; it.view.cy = M.centre.y; items.push(it); }
  sel = new Set(list.map(i => i.id)); selChanged(); update(true);
}

// ---------- transforms on the selection ----------
function units() {   // selection split into movable units: a whole group or a single item
  const L = selItems(), out = [], seen = new Set();
  for (const it of L) {
    if (it.group != null && L.filter(x => x.group === it.group).length > 1) { if (seen.has(it.group)) continue; seen.add(it.group); out.push(L.filter(x => x.group === it.group)); }
    else out.push([it]);
  }
  return out;
}
function moveBy(L, dx, dy) { for (const it of L) { it.view.cx += dx; it.view.cy += dy; } }
function scaleAbout(L, fx, fy, ax, ay) { for (const it of L) { it.view.sx *= fx; it.view.sy *= fy; it.view.cx = ax + (it.view.cx - ax) * fx; it.view.cy = ay + (it.view.cy - ay) * fy; } }
function setSize(axis, val) {
  const L = selItems(); if (!L.length || !(val > 0)) return syncPosFields();
  const it = single(), pct = !!it && $("unit").value === "pct", B = unionBox(L);
  let f;
  if (pct) f = (val / 100 * it.mmPerUnit) / Math.abs(axis === "x" ? it.view.sx : it.view.sy);
  else f = val / (axis === "x" ? B.w : B.h);
  const uni = $("uniform").checked || L.length > 1;
  scaleAbout(L, uni || axis === "x" ? f : 1, uni || axis === "y" ? f : 1, (B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2);
  update(true);
}
$("w").onchange = () => setSize("x", num("w"));
$("h").onchange = () => setSize("y", num("h"));
$("unit").onchange = () => syncPosFields();
$("cx").onchange = () => { const B = selBox(); if (B) { moveBy(selItems(), num("cx") - (B.x0 + B.x1) / 2, 0); update(true); } };
$("cy").onchange = () => { const B = selBox(); if (B) { moveBy(selItems(), 0, num("cy") - (B.y0 + B.y1) / 2); update(true); } };
$("rotDeg").onchange = () => { const it = single(); if (!it) return; it.view.rot = num("rotDeg") || 0; update(true); };
function rotate90(dir) {
  const L = selItems(), B = unionBox(L), ax = (B.x0 + B.x1) / 2, ay = (B.y0 + B.y1) / 2;
  for (const it of L) {
    it.view.rot = ((it.view.rot + 90 * dir) % 360 + 360) % 360;
    [it.view.sx, it.view.sy] = [it.view.sy, it.view.sx];
    const dx = it.view.cx - ax, dy = it.view.cy - ay;
    it.view.cx = ax - dir * dy; it.view.cy = ay + dir * dx;
  }
  update(true);
}
$("rotL").onclick = () => rotate90(1);
$("rotR").onclick = () => rotate90(-1);
function mirror(axis) {
  const L = selItems(), B = unionBox(L), ax = (B.x0 + B.x1) / 2, ay = (B.y0 + B.y1) / 2;
  for (const it of L) {
    if (axis === "x") { it.view.mx *= -1; it.view.cx = 2 * ax - it.view.cx; } else { it.view.my *= -1; it.view.cy = 2 * ay - it.view.cy; }
    it.view.rot = ((360 - it.view.rot) % 360);
  }
  update(true);
}
$("mirX").onclick = () => mirror("x");
$("mirY").onclick = () => mirror("y");
$("fit").onclick = () => {
  const L = selItems(); if (!L.length) return;
  const M = machine(), B = unionBox(L), k = Math.floor(fitScale(B.w, B.h, M) * 1000) / 1000;
  scaleAbout(L, k, k, (B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2);
  const B2 = unionBox(L); moveBy(L, M.centre.x - (B2.x0 + B2.x1) / 2, M.centre.y - (B2.y0 + B2.y1) / 2);
  update(true);
};
$("centre").onclick = () => { const L = selItems(); if (!L.length) return; const M = machine(), B = unionBox(L); moveBy(L, M.centre.x - (B.x0 + B.x1) / 2, M.centre.y - (B.y0 + B.y1) / 2); update(true); };
$("revert").onclick = () => {
  const M = machine();
  for (const it of selItems()) { it.view.rot = 0; it.view.mx = 1; it.view.my = 1; it.view.sx = it.view.sy = it.mmPerUnit; it.view.cx = M.centre.x; it.view.cy = M.centre.y; }
  update(true);
};
for (const b of document.querySelectorAll("#alignBar button")) b.onclick = () => {
  const U = units(); if (!U.length) return;
  const M = machine(), ref = U.length > 1 ? unionBox(selItems()) : { x0: M.area.x0, x1: M.area.x1, y0: M.area.y0, y1: M.area.y1 }, a = b.dataset.al;
  for (const L of U) {
    const B = unionBox(L);
    const dx = a === "l" ? ref.x0 - B.x0 : a === "r" ? ref.x1 - B.x1 : a === "hc" ? (ref.x0 + ref.x1 - B.x0 - B.x1) / 2 : 0;
    const dy = a === "b" ? ref.y0 - B.y0 : a === "t" ? ref.y1 - B.y1 : a === "vc" ? (ref.y0 + ref.y1 - B.y0 - B.y1) / 2 : 0;
    moveBy(L, dx, dy);
  }
  update(true);
};
function cloneItem(it, idMap) {
  const c = { ...it, id: nextId++, view: { ...it.view }, set: JSON.parse(JSON.stringify(it.set)), _c: {}, name: it.name };
  if (idMap) idMap.set(it.id, c.id);
  return c;
}
function duplicate() {
  const L = selItems(); if (!L.length) return;
  const gmap = new Map(), copies = [];
  for (const it of L) { const c = cloneItem(it); c.view.cx += 5; c.view.cy -= 5;
    if (it.group != null) { if (!gmap.has(it.group)) { const g = nextGroup++; gmap.set(it.group, g); groupNames.set(g, (groupNames.get(it.group) || "Group") + " copy"); } c.group = gmap.get(it.group); }
    copies.push(c); }
  items.push(...copies); sel = new Set(copies.map(c => c.id)); selChanged(); update(true);
}
function deleteSel() { if (!sel.size) return; items = items.filter(i => !sel.has(i.id)); sel.clear(); selChanged(); update(false); commitNow(); }
function group() {
  const L = selItems(); if (L.length < 2) return;
  const g = nextGroup++;
  // members move together in the stack, to where the topmost one was
  const top = Math.max(...L.map(it => items.indexOf(it)));
  const rest = items.filter(x => !sel.has(x.id)), at = rest.indexOf(items.slice(top + 1).find(x => !sel.has(x.id)));
  for (const it of L) it.group = g;
  rest.splice(at < 0 ? rest.length : at, 0, ...L);
  items = rest; selChanged(); update(false);
}
function ungroup() { for (const it of selItems()) it.group = null; selChanged(); update(false); }
$("grpBtn").onclick = group; $("ungrpBtn").onclick = ungroup; $("dupBtn").onclick = duplicate; $("delBtn").onclick = deleteSel;

// ---------- export ----------
function exportUI() {
  const M = machine();
  $("expWarn").textContent = M.bedW !== 180 || M.bedH !== 180 ? "The built-in template is A1 mini start and end code (180 × 180 bed). Another printer needs its own template: check the file before sending." : "";
  $("exportBtn").disabled = !result.strokes.length || !!window.__exportBlocked;
  if (!items.length) $("expNote").textContent = "Load a drawing to export.";
  else if (window.__exportBlocked && result.strokes.length) $("expNote").textContent = "Move or shrink the drawing into the plotting area to export.";
}
function baseName() {
  const vis = items.filter(i => i.visible);
  const clean = n => (n || "drawing").replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N} ._-]/gu, "").replace(/\s+/g, " ").trim() || "drawing";
  if (vis.length === 1) return clean(vis[0].name);
  const groups = new Set(vis.map(i => i.group)); if (groups.size === 1 && vis[0].group != null) return clean(groupNames.get(vis[0].group) || vis[0].name);
  return `${clean(vis[0].name)} and ${vis.length - 1} more`;
}
function thumbPng(list, px) {
  const M = machine(), c = document.createElement("canvas"); c.width = c.height = px;
  const g = c.getContext("2d"), sc = px / Math.max(M.bedW, M.bedH);
  g.fillStyle = "rgb(40,40,40)"; g.fillRect(0, 0, px, px);
  g.strokeStyle = "#fff"; g.lineWidth = px >= 256 ? 1.5 : 1; g.lineJoin = g.lineCap = "round"; g.beginPath();
  for (const s of list) { g.moveTo(s.pts[0].x * sc, px - s.pts[0].y * sc); for (const p of s.pts.slice(1)) g.lineTo(p.x * sc, px - p.y * sc); if (s.pts.length === 2 && s.pts[0].x === s.pts[1].x && s.pts[0].y === s.pts[1].y) g.lineTo(s.pts[0].x * sc + 0.5, px - s.pts[0].y * sc); }
  g.stroke();
  return new Promise(res => c.toBlob(b => b.arrayBuffer().then(a => res(new Uint8Array(a))), "image/png"));
}
function download(blob, fname) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = fname;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
}
function exportOptions() {
  const M = machine(), name = baseName();
  // single plate for now: a tap dot is a 2-point stroke on one spot
  return { title: "A1 Plotter export", machine: { centre: M.centre, offX: M.machOffX, offY: M.machOffY, area: M.area },
    print: { placement: $("placement").checked }, plates: [{ name, strokes: result.strokes, pen: pen(), tip: M.tip }] };
}
$("exportBtn").onclick = async () => {
  clearTimeout(pending); compute();
  if (!result.strokes.length || window.__exportBlocked) return;
  const btn = $("exportBtn"); btn.disabled = true; btn.textContent = "Building…";
  $("expWarn").textContent = "";
  try {
    const opts = exportOptions(), fname = opts.plates[0].name + ".gcode.3mf";
    const { blob, plates } = await Export.build(opts, thumbPng);
    download(blob, fname);
    const s = plates[0].stats;
    btn.textContent = "Export .gcode.3mf"; exportUI();
    $("expNote").textContent = `Saved ${fname} (${(blob.size / 1024).toFixed(0)} KB): ${s.lifts.toLocaleString()} pen lifts, about ${Math.max(1, Math.round(s.tTotal / 60))} min including homing.`;
  } catch (e) {
    btn.textContent = "Export .gcode.3mf"; exportUI();
    $("expWarn").textContent = "Export failed: " + e.message;
  }
};

// ---------- files, drop, paste ----------
const drop = $("drop");
drop.onclick = () => $("fileIn").click();
$("fileIn").onchange = e => { for (const f of e.target.files) loadFile(f); e.target.value = ""; };
drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("over"); for (const f of e.dataTransfer.files) loadFile(f); };
document.body.ondragover = e => e.preventDefault();
document.body.ondrop = e => { e.preventDefault(); if (dragRow) return; for (const f of e.dataTransfer.files) loadFile(f); };
function pastedName() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `Pasted ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`;
}
const isSvgCode = t => /<svg[\s>]/i.test(t || "");
function pasteImage(blob) {
  const type = /^image\/(png|jpeg|webp|gif|bmp)$/.test(blob.type) ? blob.type : "image/png";
  loadFile(new File([blob], pastedName() + "." + type.split("/")[1], { type }));
}
function pasteSvg(text) { loadSvgText(text, pastedName() + ".svg"); }
const NO_CLIP = "Nothing to paste: copy an image or SVG code first.";
const isField = t => t && (t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable ||
  (t.tagName === "INPUT" && !["checkbox", "range", "button", "file"].includes(t.type)));
document.addEventListener("paste", e => {
  if (isField(e.target)) return;
  const cd = e.clipboardData; if (!cd) return;
  const img = [...cd.items].find(i => i.kind === "file" && i.type.startsWith("image/") && i.type !== "image/svg+xml");
  const svgFile = [...cd.items].find(i => i.kind === "file" && i.type === "image/svg+xml");
  const text = cd.getData("text/plain");
  if (svgFile) { e.preventDefault(); svgFile.getAsFile().text().then(pasteSvg); }
  else if (isSvgCode(text)) { e.preventDefault(); pasteSvg(text); }
  else if (img) { e.preventDefault(); pasteImage(img.getAsFile()); }
  else { e.preventDefault(); $("warns").textContent = NO_CLIP; }
});
$("pasteBtn").onclick = async () => {
  $("warns").textContent = "";
  try {
    if (navigator.clipboard && navigator.clipboard.read) {
      for (const item of await navigator.clipboard.read()) {
        if (item.types.includes("image/svg+xml")) return pasteSvg(await (await item.getType("image/svg+xml")).text());
        if (item.types.includes("text/plain")) { const t = await (await item.getType("text/plain")).text(); if (isSvgCode(t)) return pasteSvg(t); }
        const it = item.types.find(x => x.startsWith("image/"));
        if (it) return pasteImage(await item.getType(it));
      }
    } else if (navigator.clipboard && navigator.clipboard.readText) {
      const t = await navigator.clipboard.readText(); if (isSvgCode(t)) return pasteSvg(t);
    }
    $("warns").textContent = NO_CLIP;
  } catch (err) {
    $("warns").textContent = "The browser didn't allow reading the clipboard. Press Ctrl+V / ⌘V instead, or allow clipboard access for this site.";
  }
};

// ---------- preview: pick, move, resize ----------
const cv = $("cv");
cv.style.touchAction = "none";
const toBed = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - vp.ox) / vp.k, y: (vp.oy - (e.clientY - r.top)) / vp.k }; };
function itemAt(p) {
  for (let i = items.length - 1; i >= 0; i--) { const it = items[i]; if (!it.visible || it.locked) continue; const b = itemBox(it); if (p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1) return it; }
  return null;
}
function hitHandle(e) {
  if (!sel.size || !vp || selItems().some(i => i.locked)) return null;
  const B = selBox(), p = toBed(e), tol = 8 / vp.k;
  for (const id in HANDLES) { const h = handlePos(B, id); if (Math.abs(p.x - h.x) <= tol && Math.abs(p.y - h.y) <= tol) return id; }
  return null;
}
const CURSOR = { move: "move", nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };
cv.addEventListener("pointerdown", e => {
  const a = document.activeElement; if (a && a !== document.body) a.blur();
  closePicker();
  const p = toBed(e);
  let h = hitHandle(e);
  if (!h) {
    const it = itemAt(p);
    if (!it) { if (!(e.shiftKey || e.ctrlKey || e.metaKey) && sel.size) { sel.clear(); selChanged(); } return; }
    const ids = it.group != null ? items.filter(x => x.group === it.group).map(x => x.id) : [it.id];
    if (e.shiftKey || e.ctrlKey || e.metaKey) { const allIn = ids.every(id => sel.has(id)); for (const id of ids) allIn ? sel.delete(id) : sel.add(id); selChanged(); return; }
    if (!ids.some(id => sel.has(id))) { sel = new Set(ids); selChanged(); }
    h = "move";
  }
  cv.setPointerCapture(e.pointerId);
  drag = { h, p0: p, v0: new Map(selItems().map(it => [it.id, { ...it.view }])), B0: selBox(), moved: false };
});
cv.addEventListener("pointermove", e => {
  if (!drag) { const h = hitHandle(e) || (itemAt(toBed(e)) ? "move" : null); cv.style.cursor = h ? CURSOR[h] : "default"; return; }
  const p = toBed(e), { h, p0, v0, B0 } = drag;
  if (Math.hypot(p.x - p0.x, p.y - p0.y) > 0.01) drag.moved = true;
  const L = selItems();
  for (const it of L) Object.assign(it.view, v0.get(it.id));
  if (h === "move") moveBy(L, p.x - p0.x, p.y - p0.y);
  else {
    const [u, v] = HANDLES[h];
    const fx = u === 0 ? B0.x1 : B0.x0, fy = v === 0 ? B0.y1 : B0.y0;
    let fw = u === .5 ? null : Math.max(0.5, Math.abs(p.x - fx)) / B0.w;
    let fh = v === .5 ? null : Math.max(0.5, Math.abs(p.y - fy)) / B0.h;
    const uni = (L.length > 1 || $("uniform").checked) !== e.shiftKey;
    if (uni) {
      let f;
      if (fw === null) f = fh; else if (fh === null) f = fw;
      else { const dx = (u === 0 ? -1 : 1) * B0.w, dy = (v === 0 ? -1 : 1) * B0.h; f = Math.max(0.5 / Math.max(B0.w, B0.h), ((p.x - fx) * dx + (p.y - fy) * dy) / (dx * dx + dy * dy)); }
      fw = fh = f;
    }
    fw = fw ?? 1; fh = fh ?? 1;
    scaleAbout(L, fw, fh, u === .5 ? (B0.x0 + B0.x1) / 2 : fx, v === .5 ? (B0.y0 + B0.y1) / 2 : fy);
  }
  syncPosFields(); draw(machine());
});
const endDrag = () => { if (!drag) return; const moved = drag.moved; drag = null; if (moved) update(true); else draw(machine()); };
cv.addEventListener("pointerup", endDrag);
cv.addEventListener("pointercancel", endDrag);

// ---------- global settings ----------
$("preset").onchange = () => { applyPreset(); update(false); };
for (const id of ["penW", "speed", "accel", "dwell", "lift", "tipX", "tipY", "bedW", "bedH", "offX", "offY", "margin", "clear", "showTravel"]) $(id).addEventListener("input", () => update(false));
for (const id of ["placement"]) $(id).addEventListener("input", () => { $("expNote").textContent = ""; exportUI(); });
const GLOBAL_IDS = [...document.querySelectorAll("#penSec input, #penSec select, #machSec input, #machSec select, #expSec input, #expSec select")];
const DEFAULTS = {};
for (const sec of ["penSec", "machSec", "expSec"]) DEFAULTS[sec] = [...document.querySelectorAll(`#${sec} input, #${sec} select`)].map(e => [e, readEl(e)]);
for (const b of document.querySelectorAll("[data-revert]")) b.onclick = () => { for (const [e, v] of DEFAULTS[b.dataset.revert]) writeEl(e, v); update(false); };

// ---------- undo / redo ----------
// A snapshot holds every item (settings and placement copied, source data shared), the selection and the global settings.
const HIST_MAX = 100;
let undoStack = [], redoStack = [], curSnap = null, commitT = null, restoring = false;
function snap() {
  return { items: items.map(it => ({ ...it, view: { ...it.view }, set: JSON.parse(JSON.stringify(it.set)) })), sel: [...sel], groupNames: new Map(groupNames),
           globals: GLOBAL_IDS.map(e => readEl(e)) };
}
const snapKey = s => JSON.stringify([s.items.map(it => [it.id, it.type, it.name, it.visible, it.locked, it.colour, it.group, it.view, it.set]), s.globals, [...s.groupNames]]);
function commitNow() {
  clearTimeout(commitT); commitT = null;
  if (restoring) return;
  const s = snap();
  if (curSnap && snapKey(curSnap) === snapKey(s)) { curSnap = s; histUI(); return; }
  if (curSnap) { undoStack.push(curSnap); if (undoStack.length > HIST_MAX) undoStack.shift(); }
  curSnap = s; redoStack = [];
  histUI();
}
function scheduleCommit() { if (restoring) return; clearTimeout(commitT); commitT = setTimeout(commitNow, 400); histUI(); }
function restore(s) {
  restoring = true;
  clearTimeout(commitT); commitT = null;
  const keep = new Map(items.map(it => [it.id, it._c]));
  items = s.items.map(it => ({ ...it, view: { ...it.view }, set: JSON.parse(JSON.stringify(it.set)), _c: keep.get(it.id) || it._c || {} }));
  sel = new Set(s.sel.filter(id => items.some(i => i.id === id)));
  groupNames.clear(); for (const [k, v] of s.groupNames) groupNames.set(k, v);
  GLOBAL_IDS.forEach((e, i) => writeEl(e, s.globals[i]));
  drag = null;
  selChanged(); update(true);
  restoring = false;
  curSnap = s;
  histUI();
}
function undo() { if (commitT) commitNow(); if (!undoStack.length) return; redoStack.push(curSnap); restore(undoStack.pop()); }
function redo() { if (commitT) commitNow(); if (!redoStack.length) return; undoStack.push(curSnap); restore(redoStack.pop()); }
function histUI() { $("undoBtn").disabled = !undoStack.length && !commitT; $("redoBtn").disabled = !redoStack.length; }
$("undoBtn").onclick = undo;
$("redoBtn").onclick = redo;

// ---------- keyboard ----------
document.addEventListener("keydown", e => {
  if (isField(e.target)) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if ((e.key === "Delete" || e.key === "Backspace") && sel.size && !mod) { e.preventDefault(); deleteSel(); }
  else if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && ((k === "z" && e.shiftKey) || k === "y")) { e.preventDefault(); redo(); }
  else if (mod && k === "d") { e.preventDefault(); duplicate(); }
  else if (mod && k === "g") { e.preventDefault(); e.shiftKey ? ungroup() : group(); }
  else if (mod && k === "a") { e.preventDefault(); sel = new Set(items.filter(i => i.visible && !i.locked).map(i => i.id)); selChanged(); }
  else if (e.key === "Escape" && sel.size) { sel.clear(); selChanged(); }
  else if (e.key.startsWith("Arrow") && sel.size && !selItems().some(i => i.locked)) {
    e.preventDefault(); const d = e.shiftKey ? 5 : 0.5;
    moveBy(selItems(), e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowDown" ? -d : e.key === "ArrowUp" ? d : 0);
    update(true);
  }
});

// ---------- start ----------
const stageRO = new ResizeObserver(() => draw(machine()));
stageRO.observe(document.querySelector(".stage"));
TextEngine.loadSaved().then(n => { if (n.length) { for (const it of items) if (it.type === "text") it._c.text = null; const s1 = single(); if (s1 && s1.type === "text") fillFonts(s1.set.font); update(false); } });
selChanged();
update(false);
clearTimeout(commitT); commitT = null; curSnap = snap(); histUI();
