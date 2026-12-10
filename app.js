// ---------- A1 Plotter app: items on the bed -> strokes -> preview and export ----------
const $ = id => document.getElementById(id);
// shades: how many values one pen shows by layering passes (Marker: 2, from the Dec 9 sphere test with a Sharpie; others untested guesses)
const PRESETS = {
  fine:   { name: "Fine: ballpoint, pencil, fineliner (9 mm holder)", penW: 0.30, speed: 15, accel: 1500, dwell: 0.2, lift: 30, tipX: 0, tipY: 0, shades: 3 },
  marker: { name: "Marker (13 mm holder)", penW: 1.0, speed: 20, accel: 1500, dwell: 0, lift: 30, tipX: 0, tipY: -3, shades: 2 },
  thickMarker: { name: "Thick marker (21 mm holder, untested)", penW: 2.0, speed: 20, accel: 1500, dwell: 0, lift: 30, tipX: 0, tipY: 0, shades: 2 },
};
// old preset keys from earlier saves
const PRESET_ALIAS = { sharpie13: "marker", medium: "marker", broad: "thickMarker" };
for (const [k, p] of Object.entries(PRESETS)) { $("preset").add(new Option(p.name, k)); $("itemPen").add(new Option(p.name, k)); }
function applyPreset() { const p = PRESETS[$("preset").value]; for (const k of ["penW", "speed", "accel", "dwell", "lift", "tipX", "tipY"]) if (k in p) $(k).value = p[k]; penUI(); }
function penUI() { const p = PRESETS[$("preset").value]; $("penName").textContent = p ? p.name.split(/[:(]/)[0].trim() : "Pen"; const w = parseFloat($("penW").value); $("penWLab").textContent = isFinite(w) ? w.toFixed(2) + " mm" : ""; }
// the main pen opens as the last one used in this browser
const PEN_KEY = "a1plotter-pen";
function savePen() { try { localStorage.setItem(PEN_KEY, $("preset").value); } catch (e) {} }
try { const k = localStorage.getItem(PEN_KEY), k2 = PRESET_ALIAS[k] || k; if (PRESETS[k2]) $("preset").value = k2; } catch (e) {}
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
// an item's pen: the main pen (top bar, editable) or a preset picked for that item
const penKeyOf = it => { const k = it && it.set.pen ? (PRESET_ALIAS[it.set.pen] || it.set.pen) : ""; return PRESETS[k] ? k : ""; };
function penFor(it) {
  const k = penKeyOf(it);
  if (!k) return pen();
  const p = PRESETS[k], clear = num("clear");
  return { penW: p.penW, speed: p.speed, accel: p.accel, dwell: p.dwell, lift: p.lift, zDraw: Z_DRAW, zUp: Z_DRAW + COMPRESS + clear };
}
function tipFor(it) { const k = penKeyOf(it); return k ? { x: PRESETS[k].tipX || 0, y: PRESETS[k].tipY || 0 } : { x: num("tipX") || 0, y: num("tipY") || 0 }; }
function penNameFor(it) { const k = penKeyOf(it) || $("preset").value, p = PRESETS[k]; return p ? p.name.split(/[:]/)[0].trim() : "Pen"; }
const shadeCap = it => { const p = PRESETS[penKeyOf(it) || $("preset").value]; return p && p.shades ? p.shades : 3; };
// plotting area for a pen tip (the machine area moves with the tip offset)
function areaFor(tip) {
  const bedW = num("bedW"), bedH = num("bedH"), m = num("margin"), offX = num("offX") - tip.x, offY = num("offY") - tip.y;
  return { x0: Math.max(0, -offX) + m, y0: Math.max(0, -offY) + m, x1: Math.min(bedW, bedW - offX) - m, y1: Math.min(bedH, bedH - offY) - m };
}

// ---------- colours ----------
const PALETTE = [["Black", "#1d1d1f"], ["Dark grey", "#55565b"], ["Light grey", "#a7a9ad"], ["Brown", "#7a4b2a"], ["Tan", "#c9a46c"], ["Red", "#d32f2f"], ["Orange", "#f07c1c"], ["Yellow", "#e6c200"],
  ["Light green", "#7cc35a"], ["Dark green", "#1f6b35"], ["Teal", "#13897f"], ["Light blue", "#5aaee6"], ["Dark blue", "#1f3f9c"], ["Purple", "#6c3fa6"], ["Pink", "#ef8fb7"], ["Magenta", "#c2188b"]];
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// naming only (not in the pen palette): whites and creams, so a paper colour isn't called "Pink"
const NAME_EXTRA = [["White", "#ffffff"], ["Cream", "#ecdfc4"], ["Dark red", "#8e1414"], ["Light red", "#f46a6a"]];
// nearest name by eye (Lab lightness, chroma, hue; hue counts double), so faded colours keep their hue's name
// (a dull green is "Dark green", not "Dark grey"). A colour with a hue (chroma 8+, not a near-black) never gets a grey's name.
const lchOf = hex => { const l = Colours.lab(...hexRgb(hex)); return [l[0], Math.hypot(l[1], l[2]), Math.atan2(l[2], l[1])]; };
function colourName(hex) {
  const a = lchOf(hex), hued = a[1] >= 8 && !(Math.max(...hexRgb(hex)) <= Colours.NEAR_BLACK && a[1] < Colours.HUELESS);
  let bn = "", bd = Infinity;
  for (const [n, h] of [...PALETTE, ...NAME_EXTRA]) {
    const b = lchOf(h); if (hued && b[1] < 8) continue;
    const dh = 2 * Math.sqrt(a[1] * b[1]) * Math.sin(((a[2] - b[2] + 3 * Math.PI) % (2 * Math.PI) - Math.PI) / 2);
    const d = (a[0] - b[0]) ** 2 + 0.5 * (a[1] - b[1]) ** 2 + 2 * dh * dh;
    if (d < bd) { bd = d; bn = n; }
  }
  return bn;
}
const itemColour = it => it.colour || it.origColour || "#1d1d1f";

// ---------- items ----------
// item: { id, type:'svg'|'image'|'text'|'gen'|'stl', name, visible, locked, colour, origColour, group, view, set, src, mmPerUnit, _c }
// view: placement in pen coordinates (scale about the item's own centre, then move to cx,cy). set: the item's own settings.
let items = [], sel = new Set(), nextId = 1, nextGroup = 1, drag = null, vp = null;
let result = { strokes: [], parts: [] };
const readEl = e => e.type === "checkbox" ? e.checked : (e.type === "number" || e.type === "range") ? parseFloat(e.value) : e.value;
const writeEl = (e, v) => { if (v === undefined) return; if (e.type === "checkbox") e.checked = !!v; else e.value = v; };
const KEYED = [...document.querySelectorAll("aside [data-k], #maskPop [data-k]")];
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
// exactly one whole group selected (2+ members): its id, else null
function selGroup() {
  if (sel.size < 2) return null;
  const L = selItems(), g = L[0].group;
  return g != null && L.every(x => x.group === g) && items.filter(x => x.group === g).length === L.length ? g : null;
}
// items the Source and Lines tabs edit: every selected item (list order); lead = the one whose values the form shows (the top one)
const formItems = () => selItems();
const lead = () => single() || formItems().at(-1) || null;
const multi = () => sel.size > 1;
// does a setting's section fit this item? every [data-for] around the control must name the item's type or mode
const fitsFor = (el, x) => el.dataset.for.split(" ").some(f => f === effMode(x) || f === x.type);
function appliesTo(e, x) {
  for (let el = e.closest("[data-for]"); el && el.closest("aside"); el = el.parentElement && el.parentElement.closest("[data-for]")) if (!fitsFor(el, x)) return false;
  return true;
}
const targetsOf = e => formItems().filter(x => appliesTo(e, x));
// halo settings the Halo tab edits: one item's own, or the halo of exactly the selected set of items (one shape)
const haloDefaults = () => Object.fromEntries(HALO_KEYS().map(k => [k, FORM_DEF[k]]));
const sameIds = (a, b) => a.length === b.length && a.every(id => b.includes(id));
function selHaloSet(create) {
  const ids = [...sel];
  let h = haloSets.find(x => sameIds(x.ids, ids));
  if (!h && create) { h = { ids, s: haloDefaults(), _c: {} }; haloSets.push(h); }
  return h;
}
function haloTargets(create = false) {
  const it = single(); if (it) return [it.set];
  if (sel.size < 2) return [];
  const h = selHaloSet(create); return [h ? h.s : haloDefaults()];
}
const effMode = it => it.type === "image" && it.set.imgMode === "stipple" && !it.src.split ? "image:stipple" : it.type === "image" ? "image:trace" : it.type;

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
    if (it.src.split) {
      // one ink of a colour-split image: trace the pixels this ink owns (upscaled grid), plus the trap
      const O = ownerMap(it), trap = trapPx(it);
      return cached(it, "trace", ["split", O.stamp, trap, s.smooth].join("|"), () => {
        const S = it.src.split, up = S.up, m = inkMask(it, O, trap);
        const loops = Trace.trace(m, S.W, S.H, 0.5, 2, 0.75, s.smooth / 100 * 3 * up);
        it._warn = loops.length ? "" : it.visible ? "Nothing of this ink is bigger than Ignore specks. Lower it." : "";
        const w = +(r.W * r.scaleBack).toFixed(2), h = +(r.H * r.scaleBack).toFixed(2);
        const svg = Trace.toSvg(loops, S.W, S.H, r.scaleBack / up).replace("</svg>", `<path fill="none" stroke="none" d="M0 0H${w}V${h}H0Z"/></svg>`);
        const b = svgBase(svg).base;
        b[b.length - 1] = { ...b[b.length - 1], frameOnly: true };
        return b;
      });
    }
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
  // _draft: quick low-resolution render while orbiting or dragging a camera slider
  if (it.type === "stl") return cached(it, "stl", JSON.stringify([s.m3yaw, s.m3pitch, s.m3persp, s.m3style, s.m3crease, s.m3slices, s.m3axis, s.m3hidden, !!it._draft]), () => {
    const t0 = performance.now();
    const L = Stl.render(it.src.mesh, { yaw: s.m3yaw, pitch: s.m3pitch, roll: 0, persp: s.m3persp, style: s.m3style, crease: s.m3crease, slices: s.m3slices, axis: s.m3axis, hidden: s.m3hidden, draft: !!it._draft });
    if (!it._draft) it._info = `${it.src.mesh.tris.toLocaleString()} triangles · ${L.length} lines · ${Math.round(performance.now() - t0)} ms`;
    // model units: radius 1 -> 50 mm, so 100% is about 100 mm across. Not re-centred: (0,0) stays the model's centre, so orbiting turns it in place
    return L.map(pts => ({ rings: [{ pts: pts.map(p => ({ x: p.x * 50, y: p.y * 50 })), closed: false }], filled: false, stroked: true, fillLum: null, strokeLum: 0, sw: 0 }));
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

// ---------- inks of a colour-split image (Colour Split Plan, decided Dec 9) ----------
// Every pixel belongs to exactly one item. A hidden ink hands its pixels to the nearest ink being plotted (Lab);
// hidden paper (and an ink set to Leave blank) stays paper. Specks under Ignore specks join their neighbour here, once for the whole image, so
// what one ink skips no other ink draws over. Cached on the split's token.
const splitMembers = it => items.filter(x => x.src.splitToken === it.src.splitToken);
const allPaper = it => it.src.inkCols.every(j => it.src.split.colours[j].paper);
// Leave blank: an ink the user turned into paper. Its area stays empty instead of going to the nearest ink.
const isPaperItem = it => !!it.set.blank || allPaper(it);
const inkL = it => { const S = it.src.split; let a = 0, n = 0; for (const j of it.src.inkCols) { const c = S.colours[j]; a += Colours.lab(...hexRgb(c.hex))[0] * c.n; n += c.n; } return n ? a / n : 50; };
let ownStamp = 0;
function ownerMap(it) {
  const S = it.src.split, tok = it.src.splitToken, mem = splitMembers(it);
  const key = mem.map(x => [x.id, x.visible ? 1 : 0, x.set.blank ? 1 : 0, x.src.inkCols.join(".")].join(":")).join("|") + "|" + it.set.speck;
  if (tok._own && tok._own.key === key) return tok._own;
  const labs = S.colours.map(c => Colours.lab(...hexRgb(c.hex))), dl = (a, b) => Math.hypot(labs[a][0] - labs[b][0], labs[a][1] - labs[b][1], labs[a][2] - labs[b][2]);
  const ofCol = new Int16Array(S.colours.length).fill(-1);
  const plotted = mem.filter(x => x.visible);
  mem.forEach((x, i) => { for (const j of x.src.inkCols) {
    if (x.visible) ofCol[j] = i;
    else if (!isPaperItem(x) && plotted.length) {
      let b = -1, bd = Infinity;
      for (const y of plotted) for (const q of y.src.inkCols) { const d = dl(j, q); if (d < bd) { bd = d; b = mem.indexOf(y); } }
      ofCol[j] = b;
    }
  } });
  const N = S.W * S.H, own = new Int16Array(N);
  for (let i = 0; i < N; i++) own[i] = ofCol[S.labels[i]];
  // specks: any patch smaller than Ignore specks joins the owner around it (paper included)
  const minA = Math.max(0, Math.round(it.set.speck * S.up * S.up));
  if (minA > 1) {
    const seen = new Uint8Array(N), stack = [], comp = [], cnt = new Map();
    for (let s0 = 0; s0 < N; s0++) {
      if (seen[s0]) continue;
      const v = own[s0]; comp.length = 0; cnt.clear(); stack.push(s0); seen[s0] = 1;
      while (stack.length) {
        const i = stack.pop(); comp.push(i);
        const x = i % S.W;
        for (const j of [x > 0 ? i - 1 : -1, x < S.W - 1 ? i + 1 : -1, i >= S.W ? i - S.W : -1, i < N - S.W ? i + S.W : -1]) {
          if (j < 0) continue;
          if (own[j] === v) { if (!seen[j]) { seen[j] = 1; stack.push(j); } } else cnt.set(own[j], (cnt.get(own[j]) || 0) + 1);
        }
        if (comp.length >= minA) break;
      }
      if (comp.length >= minA) { // big enough: mark the rest of the patch seen without collecting
        while (stack.length) { const i = stack.pop(), x = i % S.W; for (const j of [x > 0 ? i - 1 : -1, x < S.W - 1 ? i + 1 : -1, i >= S.W ? i - S.W : -1, i < N - S.W ? i + S.W : -1]) if (j >= 0 && own[j] === v && !seen[j]) { seen[j] = 1; stack.push(j); } }
        continue;
      }
      let b = v, bn = -1; for (const [o, n] of cnt) if (n > bn) { bn = n; b = o; }
      for (const i of comp) own[i] = b;
    }
  }
  tok._own = { key, own, ids: mem.map(x => x.id), stamp: ++ownStamp };
  return tok._own;
}
// mm on paper per pixel of the upscaled grid
const mmPerPx = it => it.src.raster.scaleBack / it.src.split.up * Math.sqrt(Math.abs(it.view.sx * it.view.sy));
// trap: a lighter ink reaches under the darker inks next to it by half its pen width, so no paper shows between them
const trapPx = it => Math.max(0, Math.round(penFor(it).penW / 2 / mmPerPx(it)));
function inkMask(it, O, trap) {
  const S = it.src.split, N = S.W * S.H, me = O.ids.indexOf(it.id), m = new Float32Array(N).fill(1);
  for (let i = 0; i < N; i++) if (O.own[i] === me) m[i] = 0;
  if (trap > 0 && it.visible) {
    const mem = O.ids.map(byId), L0 = inkL(it), darker = new Uint8Array(mem.length);
    mem.forEach((x, i) => { darker[i] = x && x.visible && i !== me && !isPaperItem(x) && inkL(x) < L0 ? 1 : 0; });
    const ok = new Uint8Array(N); for (let i = 0; i < N; i++) ok[i] = m[i] ? 1 : 0;
    const d2 = Patterns.edt(ok, S.W, S.H), r2 = trap * trap;
    for (let i = 0; i < N; i++) if (m[i] && O.own[i] >= 0 && darker[O.own[i]] && d2[i] <= r2) m[i] = 0;
  }
  return m;
}
// ---------- shades: extra passes of the same pen over the darker parts of one ink ----------
// Levels: the ink's colours, light to dark, grouped into N levels (closest neighbours first). Darkness D on each
// pixel comes from the image's own lightness, mapped between the level colours, so shades blend: each hatch
// line of pass k stops at its own threshold around k - 0.5, spread by BLEND levels.
const SHADE_ANG = [0, 90, 45], SHADE_BLEND = 0.6, GOLD = 0.6180339887;
function shadeLevels(it) {
  const S = it.src.split, N = Math.max(1, Math.min(+it.set.shades || 1, it.src.inkCols.length));
  let lv = it.src.inkCols.map(j => { const c = S.colours[j]; return { L: Colours.lab(...hexRgb(c.hex))[0], n: c.n }; }).sort((a, b) => b.L - a.L);
  while (lv.length > N) {
    let bi = 0; for (let i = 1; i < lv.length - 1; i++) if (lv[i].L - lv[i + 1].L < lv[bi].L - lv[bi + 1].L) bi = i;
    const a = lv[bi], b = lv[bi + 1], n = a.n + b.n;
    lv.splice(bi, 2, { L: (a.L * a.n + b.L * b.n) / n, n });
  }
  return lv.map(l => l.L);
}
function rasterL(r) {   // L* of the original image, lightly blurred (radius 1 px)
  if (r._L) return r._L;
  const { W, H, rgb } = r, L = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = Colours.lab(rgb[4 * i], rgb[4 * i + 1], rgb[4 * i + 2])[0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { a += L[yy * W + xx]; n++; } }
    out[y * W + x] = a / n;
  }
  return (r._L = out);
}
// bed (pen mm) -> upscaled image pixel, from the item's frame (SVG path M0 0 H w V h H0 Z: corners in that order)
function pxAffine(it) {
  const S = it.src.split, W = S.W, H = S.H;
  const frame = baseOf(it).find(sh => sh.frameOnly), F = placeShapes(it, [frame]).shapes[0].rings[0].pts;
  const p0 = F[0], ex = { x: (F[1].x - p0.x) / W, y: (F[1].y - p0.y) / W }, ey = { x: (F[3].x - p0.x) / H, y: (F[3].y - p0.y) / H };
  const det = ex.x * ey.y - ex.y * ey.x;
  return { F, toPx: (x, y) => { const dx = x - p0.x, dy = y - p0.y; return [(dx * ey.y - dy * ey.x) / det, (ex.x * dy - ex.y * dx) / det]; } };
}
// a lighter ink draws no outline where it lies under a darker ink being plotted (its trap reaches there)
function dropHiddenEdges(it, strokes) {
  const O = ownerMap(it), S = it.src.split, mem = O.ids.map(byId), L0 = inkL(it);
  const darker = mem.map(x => !!(x && x.visible && x !== it && !isPaperItem(x) && inkL(x) < L0));
  if (!darker.some(Boolean)) return strokes;
  const { toPx } = pxAffine(it), R = { bb: { x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 },
    inside: (x, y) => { const [px, py] = toPx(x, y), ix = Math.floor(px), iy = Math.floor(py); if (ix < 0 || iy < 0 || ix >= S.W || iy >= S.H) return false; const o = O.own[iy * S.W + ix]; return o >= 0 && darker[o]; } };
  const lines = strokes.filter(st => st.kind === "line"), rest = strokes.filter(st => st.kind !== "line");
  return [...rest, ...clipRegion(lines, R, false)];
}
function shadeStrokes(it, P) {
  const Lc = shadeLevels(it), N = Lc.length;
  if (N < 2 || !it.visible) return [];
  const S = it.src.split, r = it.src.raster, O = ownerMap(it), me = O.ids.indexOf(it.id), W = S.W, H = S.H, up = S.up;
  const { F, toPx } = pxAffine(it);
  // inside distance (px) for the inset, darkness per pixel
  const ok = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) ok[i] = O.own[i] === me ? 1 : 0;
  const d2 = Patterns.edt(ok, W, H);   // squared distance to the nearest pixel outside the ink
  const insetPx = P.penW * Math.max(0.5, +it.set.insetW || 0.5) / mmPerPx(it), in2 = insetPx * insetPx;
  const Lr = rasterL(r), D = L => { if (L >= Lc[0]) return 0; if (L <= Lc[N - 1]) return N - 1; let i = 0; while (L < Lc[i + 1]) i++; return i + (Lc[i] - L) / (Lc[i] - Lc[i + 1]); };
  const xs = F.slice(0, 4).map(p => p.x), ys = F.slice(0, 4).map(p => p.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const R = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + 1;
  const sp = P.penW * Math.max(0.5, +it.set.density || 1), step = Math.min(0.1, P.penW / 4), minRun = 0.8 * P.penW, out = [];
  for (let k = 1; k < N; k++) {
    const a = (+it.set.angle + SHADE_ANG[k % 3] + (k >= 3 ? 22.5 : 0)) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const count = Math.floor(2 * R / sp) + 1, n0 = -(count - 1) / 2 * sp, steps = Math.ceil(2 * R / step);
    for (let li = 0; li < count; li++) {
      const nv = n0 + li * sp, t = k - 0.5 + (((li * GOLD + k * 0.37) % 1) - 0.5) * SHADE_BLEND, runs = [];
      let cur = null;
      for (let q = 0; q <= steps; q++) {
        const dv = -R + q * step, x = cx + dv * ca - nv * sa, y = cy + dv * sa + nv * ca, [px, py] = toPx(x, y), ix = Math.floor(px), iy = Math.floor(py);
        let on = false;
        if (ix >= 0 && iy >= 0 && ix < W && iy < H) { const i = iy * W + ix; if (ok[i] && d2[i] >= in2) on = D(Lr[Math.min(r.H - 1, Math.floor(iy / up)) * r.W + Math.min(r.W - 1, Math.floor(ix / up))]) > t; }
        if (on) { if (cur) cur[1] = { x, y }; else cur = [{ x, y }, { x, y }]; }
        else if (cur) { runs.push(cur); cur = null; }
      }
      if (cur) runs.push(cur);
      const keep = runs.filter(rn => Math.hypot(rn[1].x - rn[0].x, rn[1].y - rn[0].y) >= minRun);
      if (li % 2) keep.reverse().forEach(rn => rn.reverse());
      for (const rn of keep) out.push({ pts: rn, closed: false, kind: "fill", pass: k + 1 });
    }
  }
  return out;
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
// where the item's own (0,0) lands on the bed; kept fixed while its drawing or rotation changes so it turns in place
function originOf(it) { const v = it.view, b = baseBox(it); return { x: v.cx - (b.x0 + b.x1) / 2 * v.sx, y: v.cy - (b.y0 + b.y1) / 2 * v.sy }; }
function keepOrigin(it, O) { const v = it.view, b = baseBox(it); v.cx = O.x + (b.x0 + b.x1) / 2 * v.sx; v.cy = O.y + (b.y0 + b.y1) / 2 * v.sy; }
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
  const set = Object.fromEntries(Object.entries(it.set).filter(([k]) => !/^(mask|halo)/.test(k)));
  const key = JSON.stringify([set, it.view, P.penW, start, it.src.colourKey || "", it.visible, [...TextEngine.fonts.keys()]]);
  return cached(it, "strokes", key + "|" + idOfBase(it), () => {
    if (effMode(it) === "image:stipple") return stippleStrokes(it, P);
    const pl = placeShapes(it, prepared(it));
    if (it.type === "gen" || it.type === "stl") return Fill.build(pl.shapes, { pattern: "none", penW: P.penW, density: 1, angle: 0, insetW: 0, outline: true, connect: false }, start);
    const st = Fill.build(withLines(it, pl.shapes, P), fillSettings(it, P), start);
    return it.src.split ? dropHiddenEdges(it, st).concat(shadeStrokes(it, P)) : st;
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
// holder: the item (or a group's cache holder) the result is cached on; s: its halo settings
function haloOf(it, strokes, P, s = it.set) {
  let sum = 0, n = 0; for (const st of strokes) for (const p of st.pts) { sum += p.x * 1.618 + p.y; n++; }   // fingerprint of the ink
  const W = Math.max(0.1, s.haloW), key = [W, s.haloShape, s.haloEdge, P.penW, strokes.length, n, sum.toFixed(4)].join("|");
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

// ---------- mask: cut the items below to this item's shape ----------
// region = the item's ink shapes (filled areas, lines at their width or the pen width), rasterised; Solid fills every enclosed hole
// list: the item, or every visible member of a group (one shape for the whole group); s: the mask settings; hold: where the result is cached
function maskOf(list, strokesList, P, s, hold) {
  const key = [...list.map(it => (it._c.strokes && it._c.strokes.key) + "#" + it.id), s.maskSolid, P.penW, s.maskPat, s.maskSp, s.maskAng, s.maskWin, s.maskEdge].join("|");
  return cached(hold, "mask", key, () => {
    const ops = [];   // {fill|stroke|erase, rings, w}
    list.forEach((it, n) => {
      const k = Math.sqrt(Math.abs(it.view.sx * it.view.sy)) || 1, is = it.set, n0 = ops.length;
      const vec = (it.type === "svg" || it.type === "image" || it.type === "text") && effMode(it) !== "image:stipple";
      if (vec) {
        const fillAll = is.fillWhich === "all" && it.type !== "text";
        for (const sh of placeShapes(it, prepared(it)).shapes) {
          if (sh.occOnly) continue;
          const closed = sh.rings.filter(r => r.pts.length > 2 && (r.closed || sh.filled));
          if ((sh.filled || (fillAll && sh.fillLum != null)) && closed.length) ops.push({ op: "fill", rings: closed });
          else if (sh.paper && closed.length && list.length === 1) ops.push({ op: "erase", rings: closed });
          if (sh.stroked) ops.push({ op: "stroke", rings: sh.rings, w: Math.max(P.penW, (sh.sw || 0) * k), cap: sh.cap, join: sh.join });
        }
      }
      if (ops.length === n0 && strokesList[n].length) ops.push({ op: "stroke", rings: strokesList[n].map(st => ({ pts: st.pts, closed: st.closed })), w: P.penW });
    });
    if (!ops.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, pad = P.penW;
    for (const o of ops) { if (o.w) pad = Math.max(pad, o.w); for (const r of o.rings) for (const p of r.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } }
    if (!isFinite(x0)) return null;
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
    const res = Math.max(0.05, Math.sqrt((x1 - x0) * (y1 - y0) / 8e6)), GW = Math.ceil((x1 - x0) / res) + 1, GH = Math.ceil((y1 - y0) / res) + 1;
    const cvs = document.createElement("canvas"); cvs.width = GW; cvs.height = GH;
    const g = cvs.getContext("2d", { willReadFrequently: true });
    g.setTransform(1 / res, 0, 0, -1 / res, -x0 / res, y1 / res);
    const path = rings => { g.beginPath(); for (const r of rings) { if (!r.pts.length) continue; g.moveTo(r.pts[0].x, r.pts[0].y); for (let i = 1; i < r.pts.length; i++) g.lineTo(r.pts[i].x, r.pts[i].y); if (r.closed) g.closePath(); } };
    for (const o of ops) {
      g.globalCompositeOperation = o.op === "erase" ? "destination-out" : "source-over"; g.fillStyle = g.strokeStyle = "#000";
      path(o.rings);
      if (o.op === "stroke") { g.lineWidth = o.w; g.lineCap = o.cap === "butt" ? "butt" : o.cap === "square" ? "square" : "round"; g.lineJoin = o.join === "miter" ? "miter" : o.join === "bevel" ? "bevel" : "round"; g.stroke(); }
      else g.fill("evenodd");
    }
    const a = g.getImageData(0, 0, GW, GH).data, inn = new Uint8Array(GW * GH);
    for (let i = 0; i < inn.length; i++) inn[i] = a[i * 4 + 3] > 127 ? 1 : 0;
    if (s.maskSolid) {      // flood the outside from the border; whatever it can't reach is inside
      const out = new Uint8Array(GW * GH), q = new Int32Array(GW * GH); let h = 0, t = 0;
      const push = i => { if (!inn[i] && !out[i]) { out[i] = 1; q[t++] = i; } };
      for (let x = 0; x < GW; x++) { push(x); push((GH - 1) * GW + x); }
      for (let y = 0; y < GH; y++) { push(y * GW); push(y * GW + GW - 1); }
      while (h < t) { const i = q[h++], x = i % GW; if (x > 0) push(i - 1); if (x < GW - 1) push(i + 1); if (i >= GW) push(i - GW); if (i < (GH - 1) * GW) push(i + GW); }
      for (let i = 0; i < inn.length; i++) inn[i] = out[i] ? 0 : 1;
    }
    // outline of the whole shape (preview only, when the mask isn't drawn)
    const gridOf = a => ({ grid: flipRows(Float32Array.from(a, v => v ? 1 : -1), GW, GH), W: GW, H: GH, x0, y0: y1 - GH * res, res });
    let edge = [];
    try { edge = Patterns.iso(gridOf(inn), 0).map(pts => ({ pts, closed: false })); } catch (e) { edge = []; }
    // mask pattern: the pattern's lines, drawn as strips of the window width, are cut out of the mask (windows onto what's below)
    let winEdge = [];
    if (s.maskPat && s.maskPat !== "none" && edge.length) {
      const sp = Math.max(0.2, +s.maskSp || 2), ww = sp * Math.max(0, Math.min(100, +s.maskWin || 0)) / 100;
      if (ww > 0) {
        const shape = [{ rings: edge.map(e => ({ pts: e.pts, closed: true })), filled: true, stroked: false, fillLum: 0, strokeLum: null, sw: 0 }];
        const pat = Fill.build(shape, { pattern: s.maskPat, penW: sp, density: 1, angle: +s.maskAng || 0, crossDelta: 90, passes: 2, insetW: 0, outline: false, connect: true, oneWay: false, smallFill: false, ignoreHoles: false,
          opts: { zigH: 2, waveH: 1.5, waveL: sp * 4, waveShift: 0, concMode: "rings", spCx: 0, spCy: 0, spDir: "cw", swScale: sp * 8, swSeed: 1, stDens: 1, stDot: "tap", stSeed: 1 } }, { x: x0, y: y0 }).filter(st => st.kind === "fill");
        const c2 = document.createElement("canvas"); c2.width = GW; c2.height = GH;
        const g2 = c2.getContext("2d", { willReadFrequently: true });
        g2.setTransform(1 / res, 0, 0, -1 / res, -x0 / res, y1 / res);
        g2.strokeStyle = "#000"; g2.lineWidth = ww; g2.lineCap = "round"; g2.lineJoin = "round"; g2.beginPath();
        for (const st of pat) { g2.moveTo(st.pts[0].x, st.pts[0].y); if (st.pts.length === 2 && st.pts[0].x === st.pts[1].x && st.pts[0].y === st.pts[1].y) g2.lineTo(st.pts[0].x + 1e-3, st.pts[0].y); else for (let q = 1; q < st.pts.length; q++) g2.lineTo(st.pts[q].x, st.pts[q].y); }
        g2.stroke();
        const b = g2.getImageData(0, 0, GW, GH).data, cut = new Uint8Array(GW * GH);
        for (let i = 0; i < inn.length; i++) if (inn[i] && b[i * 4 + 3] > 127) { cut[i] = 1; inn[i] = 0; }
        if (s.maskEdge) try { winEdge = Patterns.iso(gridOf(cut), 0).map(pts => ({ pts, closed: false, kind: "line" })); } catch (e) { winEdge = []; }
      }
    }
    let n = 0; for (let i = 0; i < inn.length; i++) n += inn[i];
    const inside = (x, y) => { const i = Math.floor((x - x0) / res), j = Math.floor((y1 - y) / res); return i >= 0 && j >= 0 && i < GW && j < GH && inn[j * GW + i] === 1; };
    return { inside, bb: { x0, y0, x1, y1 }, edge, winEdge, area: n * res * res };
  });
}
function flipRows(a, W, H) { const b = new Float32Array(a.length); for (let j = 0; j < H; j++) b.set(a.subarray((H - 1 - j) * W, (H - j) * W), j * W); return b; }
// keep the parts of strokes outside (cover) or inside (window) a region
function clipRegion(strokes, R, keepInside) {
  const out = [], step = 0.08, bb = R.bb;
  for (const st of strokes) {
    let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
    for (const p of st.pts) { sx0 = Math.min(sx0, p.x); sx1 = Math.max(sx1, p.x); sy0 = Math.min(sy0, p.y); sy1 = Math.max(sy1, p.y); }
    if (sx1 < bb.x0 || sx0 > bb.x1 || sy1 < bb.y0 || sy0 > bb.y1) { if (!keepInside) out.push(st); continue; }
    const keep = q => R.inside(q.x, q.y) === keepInside;
    let run = [], whole = true;
    const flush = () => { if (run.length > 1) out.push({ ...st, pts: run, closed: false }); run = []; };
    if (keep(st.pts[0])) run.push(st.pts[0]); else whole = false;
    for (let k = 1; k < st.pts.length; k++) {
      const a = st.pts[k - 1], b = st.pts[k], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
      for (let m = 1; m <= n; m++) { const q = m === n ? b : { x: a.x + (b.x - a.x) * m / n, y: a.y + (b.y - a.y) * m / n };
        if (keep(q)) run.push(q); else { whole = false; flush(); } }
    }
    if (whole) out.push(st); else flush();
  }
  return out;
}

// ---------- compute everything ----------
let pending = null;
function update(sync = true) {
  penUI();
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
    try { st = strokesOf(it, penFor(it), start); it._err = ""; } catch (e) { it._err = e.message; console.error(e); }
    per.push({ it, strokes: st });
  }
  // halos and masks: each one cuts the items below it, working down from the top of the list
  for (const p of per) { p.own = p.strokes; p.cut = []; }
  // cut a lower item and remember what cut it (shown in the Halo tab: "cut by")
  const cutBy = (j, src, fn) => { const a = per[j].strokes, b = fn(a); if (b.length !== a.length || b.some((x, k) => x !== a[k])) if (!per[j].cut.some(c => c.label === src.label)) per[j].cut.push(src); per[j].strokes = b; };
  for (let i = per.length - 1; i >= 0; i--) {
    const it = per[i].it;
    if (it.set.haloOn && per[i].strokes.length) {
      const h = haloOf(it, per[i].strokes, penFor(it));
      if (h) { const src = { label: `${it.name} (halo)`, ids: [it.id] }; for (let j = 0; j < i; j++) cutBy(j, src, a => clipOut(a, h)); per[i].edge = h.edge; }
    }
    it._maskNote = "";
    if (it.set.maskOn && per[i].own.length) {
      let m = null;
      try { m = maskOf([it], [per[i].own], penFor(it), it.set, it); } catch (e) { console.error(e); }
      if (!m) { it._maskNote = "This item has no shape to mask with."; continue; }
      const win = it.set.maskMode === "window";
      { const src = { label: `${it.name} (mask)`, ids: [it.id] }; for (let j = 0; j < i; j++) cutBy(j, src, a => clipRegion(a, m, win)); }
      it._maskNote = i ? `Mask area ${m.area.toFixed(0)} mm². Cuts ${i} item${i > 1 ? "s" : ""} below.` : "Nothing below this item to mask: move it above the items it should cut.";
      if (!it.set.maskDraw) { per[i].strokes = []; per[i].edge = null; per[i].ghost = m.edge; }
      if (m.winEdge.length) per[i].edge = [...(per[i].edge || []), ...m.winEdge];
    }
    // selection halos: the set's items as one shape, applied at its top item; cuts every other item below that, its group's other colours included
    for (const hs of haloSets) {
      if (!hs.s.haloOn || !hs.ids.includes(it.id)) continue;
      const mem = per.filter(p => hs.ids.includes(p.it.id));
      if (mem[mem.length - 1] !== per[i]) continue;
      const all = mem.flatMap(p => p.strokes); if (!all.length) continue;
      let h = null;
      try { h = haloOf(hs, all, penFor(it), hs.s); } catch (e) { console.error(e); }
      if (h) { const src = { label: `${haloSetName(hs)} (shared halo)`, ids: [...hs.ids] }; for (let j = 0; j < i; j++) if (!hs.ids.includes(per[j].it.id)) cutBy(j, src, a => clipOut(a, h)); per[i].edge = [...(per[i].edge || []), ...h.edge]; }
    }
    const g = it.group, gBottom = g != null && per.findIndex(p => p.it.group === g) === i;
    // group mask: the whole group's shape, applied once the loop reaches the group's bottom member
    const gs = g != null ? groupMasks.get(g) : null;
    if (gs && gs.maskOn && gBottom) {
      const mem = per.map((p, k) => ({ p, k })).filter(o => o.p.it.group === g && o.p.own.length);
      let m = null;
      if (!groupMaskHold.has(g)) groupMaskHold.set(g, { _c: {} });
      try { if (mem.length) m = maskOf(mem.map(o => o.p.it), mem.map(o => o.p.own), penFor(mem[0].p.it), gs, groupMaskHold.get(g)); } catch (e) { console.error(e); }
      if (!m) { groupMaskNote.set(g, "This group has no shape to mask with."); continue; }
      { const src = { label: `${groupName(g, mem.map(o => o.p.it))} (group mask)`, ids: items.filter(x => x.group === g).map(x => x.id) }; for (let j = 0; j < i; j++) cutBy(j, src, a => clipRegion(a, m, gs.maskMode === "window")); }
      groupMaskNote.set(g, i ? `Mask area ${m.area.toFixed(0)} mm². Cuts ${i} item${i > 1 ? "s" : ""} below the group.` : "Nothing below this group to mask: move it above the items it should cut.");
      if (!gs.maskDraw) { for (const o of mem) { o.p.strokes = []; o.p.edge = null; } per[i].ghost = m.edge; }
      if (m.winEdge.length) per[i].edge = [...(per[i].edge || []), ...m.winEdge];
    }
  }
  for (const it of items) it._cutBy = [];
  for (const p of per) p.it._cutBy = p.cut;
  result = { parts: per.map(p => ({ it: p.it, strokes: p.edge && p.edge.length ? [...p.strokes, ...p.edge] : p.strokes })) };
  result.ghosts = per.filter(p => p.ghost && p.ghost.length).map(p => ({ it: p.it, edge: p.ghost }));
  result.strokes = result.parts.flatMap(p => p.strokes);
  notesUI();
  simStop(); sim.t = 1; simPrepare(M);
  stats(M); draw(M); simUI();
}
function stats(M) {
  const S0 = result.strokes;
  if (!S0.length) { for (const k of ["sSize", "sDraw", "sLifts", "sTime"]) $(k).textContent = "–"; $("sStatus").textContent = ""; $("sStatus").className = "status"; window.__exportBlocked = true; exportUI(); return; }
  const P = pen(), S = Fill.stats(S0, P, { x: M.centre.x - M.offX, y: M.centre.y - M.offY });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of S0) for (const p of s.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  $("sSize").textContent = `${(x1 - x0).toFixed(1)} × ${(y1 - y0).toFixed(1)} mm`;
  $("sDraw").textContent = S.draw > 1000 ? `${(S.draw / 1000).toFixed(1)} m` : `${S.draw.toFixed(0)} mm`;
  $("sLifts").textContent = S.lifts.toLocaleString();
  const m = Math.round(S.seconds / 60);
  $("sTime").textContent = S.seconds < 90 ? `${Math.round(S.seconds)} s` : m < 120 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  // each item is checked against the area of its own pen (the area moves with the pen's tip offset)
  let out = false;
  for (const part of result.parts) {
    if (!part.strokes.length) continue;
    const a = areaFor(tipFor(part.it));
    for (const st of part.strokes) for (const p of st.pts) if (p.x < a.x0 - 1e-6 || p.y < a.y0 - 1e-6 || p.x > a.x1 + 1e-6 || p.y > a.y1 + 1e-6) { out = true; break; }
    if (out) break;
  }
  const chk = plotChecks(S0, P, S.seconds);
  $("sStatus").textContent = out ? "Outside area" : chk.label || "Ready";
  $("sStatus").dataset.tip = out ? "Part of the drawing is outside the plotting area: export blocked" : chk.tip || "Inside the plotting area";
  $("sStatus").className = "status " + (out ? "bad" : chk.label ? "warn" : "ok");
  window.__exportBlocked = out;
  exportUI();
}

// ---------- practical limits: ink and time ----------
// Coverage 1.0 = one solid layer (hatch at density 1.0); outlines over a fill add ~0.2–0.45 in 3 mm cells.
// Fine pens: crosshatch at 1.0 (reads ~2.4) held up on the Dec 6 fill test, so they warn above 2.6 (3-pass crosshatch reads ~3.4).
// Markers (0.6 mm and wider) bleed and soak sooner: a plain hatch at 1.0 (~1.45) passes, denser or crossed fills warn above 1.6.
// Time warns from 3 h; over 8 h is called out.
const LIMITS = { coverFine: 2.6, coverMarker: 1.6, markerW: 0.6, longH: 3, veryLongH: 8 };
const fmtDur = sec => { const m = Math.round(sec / 60); return m < 120 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
function plotChecks(strokes, P, seconds) {
  // checked per plate (each pen on its own): plates overlap on purpose at the trap between inks.
  // Shade passes (pass 2+) are layering on purpose, capped by the pen's shade count: they don't count as heavy ink.
  const groups = result.parts && result.parts.length ? plateList().map(pl => ({ st: pl.strokes, P: pl.pen })) : [{ st: strokes, P }];
  let hot = [], cov = { max: 0, cell: 3 }, lim = 0;
  for (const g of groups) {
    const l = g.P.penW >= LIMITS.markerW ? LIMITS.coverMarker : LIMITS.coverFine, c = Fill.coverage(g.st.filter(st => !st.pass), g.P.penW, 3);
    if (c.max > l) hot = hot.concat(c.cellsOver(l));
    if (c.max / l > (cov.max / (lim || 1))) { cov = c; lim = l; P = g.P; }
  }
  if (!lim) lim = P.penW >= LIMITS.markerW ? LIMITS.coverMarker : LIMITS.coverFine;
  const long = seconds > LIMITS.longH * 3600, veryLong = seconds > LIMITS.veryLongH * 3600;
  const tips = [];
  if (hot.length) tips.push(`Heavy ink: up to ${cov.max.toFixed(1)} layers in one spot (limit ${lim} for a ${P.penW} mm pen), marked on the preview. It can soak through or tear the paper: lower the fill density or passes, or scale a pattern up.`);
  if (long) tips.push(`${veryLong ? "Very long" : "Long"} plot: about ${fmtDur(seconds)}. Pens dry out and paper shifts on long runs: make it smaller, lighter or split it.`);
  plotChecks.last = { hot, cell: cov.cell, warn: tips.length > 0, text: tips.join(" ") };
  return { label: hot.length && long ? "Heavy ink · long" : hot.length ? "Heavy ink" : veryLong ? "Very long plot" : long ? "Long plot" : "", tip: tips.join(" ") };
}
plotChecks.last = { hot: [], warn: false, text: "" };

// ---------- preview ----------
// theme colours for the canvas, read from the page's CSS variables; the bed's own colours come from the chosen bed
// accent colours of each colour theme, dark and light mode (the bed uses them to suit its own colour)
const ACCENTS = {
  cyan:  { d: ["#4de8ff", "#ffb020"], l: ["#0784a3", "#b45309"] },
  green: { d: ["#7dff9a", "#ff5fd2"], l: ["#2f8a45", "#b0279a"] },
  teal:  { d: ["#5eead4", "#a78bfa"], l: ["#0f8072", "#6d3fd6"] },
};
// bed (paper) colours: overlays on a light bed use the light set, on a dark bed the dark set
const BED_LIGHT = { grid: "rgba(0,0,0,.045)", gridMajor: "rgba(0,0,0,.11)", mark: "#15121f", markA: 0.06, textA: 0.16,
  mode: "l", warn: "#c0263d", unr1: "rgba(192,38,61,.05)", unr2: "rgba(192,38,61,.16)", lift: false };
const BED_DARK = { grid: "rgba(255,255,255,.045)", gridMajor: "rgba(255,255,255,.10)", mark: "#f1eefc", markA: 0.07, textA: 0.16,
  mode: "d", warn: "#ff6b81", unr1: "rgba(255,80,110,.07)", unr2: "rgba(255,80,110,.20)", lift: true, ink: "#f1eefc" };
const BED_COLS = { light: "#ffffff", paper: "#f4efe3", dark: "#0c0b18" };
function curBed() {
  const d = document.documentElement.dataset;
  let col = d.bed === "custom" && /^#[0-9a-f]{6}$/i.test(d.bedcol || "") ? d.bedcol : BED_COLS[d.bed] || BED_COLS.light;
  const [r, g, b] = hexRgb(col), L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return { ...(L > 0.45 ? BED_LIGHT : BED_DARK), bed: col, marks: d.marks !== "off" };
}
const curAccent = () => ACCENTS[document.documentElement.dataset.accent] || ACCENTS.cyan;
let themeCache = null;
function TC() {
  const d = document.documentElement.dataset, th = d.theme || "dark", key = [th, d.bed, d.bedcol, d.accent, d.marks].join("|");
  if (themeCache && themeCache.key === key) return themeCache;
  const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue("--" + n).trim();
  const c = { key, th, dark: th !== "light" };
  for (const n of ["bg", "panel", "panel2", "line", "line2", "text", "mute", "accent", "accent2", "warn", "star", "star2", "glow"]) c[n] = v(n);
  // everything drawn on the bed uses colours that suit the bed, whatever the page theme
  const B = curBed(), A = curAccent()[B.mode];
  Object.assign(c, { bedDef: B, bed: B.bed, grid: B.grid, gridMajor: B.gridMajor, warn: B.warn, unr1: B.unr1, unr2: B.unr2, accent: A[0], accent2: A[1], ink: B.ink });
  const pc = document.createElement("canvas"); pc.width = pc.height = 10;
  const pg = pc.getContext("2d"); pg.fillStyle = c.unr1; pg.fillRect(0, 0, 10, 10);
  pg.strokeStyle = c.unr2; pg.lineWidth = 2; pg.beginPath();
  for (let i = -10; i <= 20; i += 5) { pg.moveTo(i, 10); pg.lineTo(i + 10, 0); }
  pg.stroke(); c.hatchCanvas = pc; c.hatch = null;
  return themeCache = c;
}
// preview colour of an item: real ink colours, except on the dark bed, where near-black shows light and dark colours are lifted
function shownColour(hex) {
  const B = curBed(); if (!B.lift || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const [r, g, b] = hexRgb(hex), L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (L < 0.2) return B.ink;
  if (L < 0.5) { const m = x => Math.round(x + (255 - x) * 0.4); return `rgb(${m(r)},${m(g)},${m(b)})`; }
  return hex;
}
// ---------- bed look: paper colour and our watermarks ----------
let logoImg = null, logoCol = null;
function plateLogo(col) {
  if (logoImg && logoCol === col) return logoImg.complete && logoImg.naturalWidth ? logoImg : null;
  const src = document.querySelector(".logo svg"); if (!src) return null;
  const svg = src.outerHTML.replace("<svg", '<svg width="512" height="512"').replace(/currentColor/g, col).replace(/logoKo/g, "plateKo");
  logoImg = new Image(); logoCol = col; logoImg.onload = () => draw(machine());
  logoImg.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); return null;
}
const isMini = M => M.bedW < 220 && M.bedH < 220;
function drawPlate(g, rect, M, k, C) {
  const B = C.bedDef, [x, y, w, h] = rect(0, 0, M.bedW, M.bedH);
  g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, Math.min(6, 4 * k)) : g.rect(x, y, w, h); g.clip();
  g.fillStyle = B.bed; g.fillRect(x, y, w, h);
  // faint watermarks (display only): logo in the centre, name along the left edge reading up, centred top to bottom
  if (B.marks) {
    const img = plateLogo(B.mark), s = Math.min(w, h) * 0.34;
    if (img) { g.globalAlpha = B.markA; g.drawImage(img, x + w / 2 - s / 2, y + h / 2 - s / 2, s, s); }
    g.globalAlpha = B.textA; g.fillStyle = B.mark; g.font = `${Math.max(8, 5 * k)}px Silkscreen, monospace`;
    g.textBaseline = "top"; g.textAlign = "center";
    g.translate(x + 3 * k, y + h / 2); g.rotate(-Math.PI / 2);
    g.fillText(isMini(M) ? "A1 PLOTTER - MINI" : "A1 PLOTTER", 0, 0);
  }
  g.restore(); g.globalAlpha = 1;
}
const RUL = 22;                       // ruler band, px
let view = { z: 1, px: 0, py: 0 };    // zoom and pan of the bed view
function layout(M, W, H) {
  const top = 64, bottom = 40, left = RUL + 18, right = 18;
  const aw = Math.max(50, W - left - right), ah = Math.max(50, H - top - bottom - RUL);
  const k0 = Math.min(aw / M.bedW, ah / M.bedH), k = k0 * view.z;
  const ox = left + (aw - M.bedW * k) / 2 + view.px, oy = top + RUL + (ah + M.bedH * k) / 2 + view.py;
  return { ox, oy, k, k0 };
}
const STARS = (() => { let s = 7; const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; return Array.from({ length: 110 }, () => ({ x: r(), y: r(), z: r() < 0.25 ? 2.5 : r() < 0.6 ? 2 : 1.5, b: r() < 0.3 })); })();
let sim = { t: 1, playing: false, raf: 0, cum: [], total: 0, cols: [] };
let sliderRaf = 0, sliderLive = false;   // 3D camera slider moving: draw live outlines
// ---------- Original view (view only): each imported item's source as it is: a photo as the photo, an SVG in its own
// fills and strokes. Text, patterns and 3D models have no source file and keep drawing their lines. Masks and halos
// don't apply here. Colour items of one import share one source, so it's drawn once per import.
let origView = false, origHold = false;
const origOn = () => origView || origHold;
const hasSource = it => it.type === "svg" || it.type === "image";
let srcSeq = 0;
const srcId = o => o.__src || (o.__src = ++srcSeq);
function srcKey(it) { return (it.type === "svg" ? "s" + idOfBase(it) : it.src.splitToken ? "t" + srcId(it.src.splitToken) : "i" + it.id) + JSON.stringify(it.view); }
function rasterCanvas(r) {
  if (!r._cv) { const c = document.createElement("canvas"); c.width = r.W; c.height = r.H; c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(r.rgb), r.W, r.H), 0, 0); r._cv = c; }
  return r._cv;
}
function drawSourceImage(g, T, it) {
  const r = it.src.raster, b = baseOf(it), fr = b.find(sh => sh.frameOnly) || (b.length === 1 ? b[0] : null);
  if (!fr) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const rr of fr.rings) for (const p of rr.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  // item units are y-up: the image's top-left corner is (x0, y1)
  const [tl, tr, bl] = placeShapes(it, [{ rings: [{ pts: [{ x: x0, y: y1 }, { x: x1, y: y1 }, { x: x0, y: y0 }], closed: false }] }]).shapes[0].rings[0].pts.map(p => T(p));
  g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  g.transform((tr[0] - tl[0]) / r.W, (tr[1] - tl[1]) / r.W, (bl[0] - tl[0]) / r.H, (bl[1] - tl[1]) / r.H, tl[0], tl[1]);
  g.drawImage(rasterCanvas(r), 0, 0); g.restore();
}
const lumHex = l => { const v = Math.round(Math.max(0, Math.min(1, l == null ? 0 : l)) * 255).toString(16).padStart(2, "0"); return "#" + v + v + v; };
function drawSourceSvg(g, T, it, k) {
  const sh = placeShapes(it, it.src.base).shapes, sc = Math.sqrt(Math.abs(it.view.sx * it.view.sy)) * k;
  g.save();
  for (const s of sh) {
    const rings = s.rings.filter(r => r.pts.length);
    if (!rings.length) continue;
    if (s.filled) {
      g.beginPath();
      for (const r of rings) { g.moveTo(...T(r.pts[0])); for (let i = 1; i < r.pts.length; i++) g.lineTo(...T(r.pts[i])); g.closePath(); }
      g.fillStyle = shownColour(s.fillHex || lumHex(s.fillLum)); g.fill("evenodd");
    }
    if (s.stroked && s.sw > 0) {
      g.beginPath();
      for (const r of rings) { g.moveTo(...T(r.pts[0])); for (let i = 1; i < r.pts.length; i++) g.lineTo(...T(r.pts[i])); if (r.closed) g.closePath(); }
      g.strokeStyle = shownColour(s.strokeHex || lumHex(s.strokeLum)); g.lineWidth = Math.max(0.5, s.sw * sc);
      g.lineCap = s.cap || "butt"; g.lineJoin = s.join || "miter"; g.miterLimit = s.miter || 4; g.stroke();
    }
  }
  g.restore();
}
// live = a drag is under way: selected items without a source are drawn as outlines by the caller
function drawOriginal(g, T, k, lw, live) {
  const done = new Set(), partOf = new Map(result.parts.map(p => [p.it, p]));
  for (const it of items) {
    if (hasSource(it)) {
      const key = srcKey(it);
      if (done.has(key)) continue;
      const mem = items.filter(x => hasSource(x) && srcKey(x) === key);
      if (!mem.some(x => x.visible)) continue;
      done.add(key);
      try { it.type === "svg" ? drawSourceSvg(g, T, it, k) : drawSourceImage(g, T, it); } catch (e) { console.error(e); }
    } else if (!(live && sel.has(it.id))) { const p = partOf.get(it); if (p) drawPart(g, T, p, lw); }
  }
}
function origUI() {
  const on = origOn();
  for (const b of document.querySelectorAll("#viewSeg button")) b.setAttribute("aria-pressed", String((b.dataset.v === "orig") === on));
}
// the simulation draws plot lines: using it switches back to Plot
function toPlot() { origView = origHold = false; origUI(); }
function setOrig(v, hold) {
  if (hold) origHold = v; else origView = v;
  if (origOn() && sim.t < 1) { simStop(); sim.t = 1; simUI(); }
  origUI(); draw(machine());
}
function draw(M) {
  const cv = $("cv"), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const C = TC();
  const { ox, oy, k } = layout(M, W, H);
  const T = p => [ox + p.x * k, oy - p.y * k];
  vp = { ox, oy, k };
  // stars
  for (const st of STARS) { g.fillStyle = st.b ? C.star2 : C.star; g.fillRect(Math.round(st.x * W), Math.round(st.y * H), st.z, st.z); }
  const rect = (x0, y0, x1, y1) => { const [a, b] = T({ x: x0, y: y1 }), [c, d] = T({ x: x1, y: y0 }); return [a, b, c - a, d - b]; };
  drawPlate(g, rect, M, k, C);
  // grid: 10 mm, stronger every 50 mm
  for (const [step, col] of [[10, C.grid], [50, C.gridMajor]]) {
    g.strokeStyle = col; g.lineWidth = 1; g.beginPath();
    for (let x = step; x < M.bedW; x += step) { const [a, b] = T({ x, y: 0 }), [, d] = T({ x, y: M.bedH }); g.moveTo(Math.round(a) + .5, b); g.lineTo(Math.round(a) + .5, d); }
    for (let y = step; y < M.bedH; y += step) { const [a, b] = T({ x: 0, y }), [c] = T({ x: M.bedW, y }); g.moveTo(a, Math.round(b) + .5); g.lineTo(c, Math.round(b) + .5); }
    g.stroke();
  }
  // out of the pen's reach: hatched
  if (!C.hatch) C.hatch = g.createPattern(C.hatchCanvas, "repeat");
  g.fillStyle = C.hatch;
  const r = M.reach, un = [];
  if (r.x1 < M.bedW) un.push(rect(r.x1, 0, M.bedW, M.bedH));
  if (r.y1 < M.bedH) un.push(rect(0, r.y1, Math.min(r.x1, M.bedW), M.bedH));
  if (r.x0 > 0) un.push(rect(0, 0, r.x0, M.bedH));
  if (r.y0 > 0) un.push(rect(0, 0, M.bedW, r.y0));
  for (const u of un) g.fillRect(...u);
  g.strokeStyle = C.gridMajor; g.lineWidth = 1; g.strokeRect(...rect(0, 0, M.bedW, M.bedH));
  const offArea = !!window.__exportBlocked && result.strokes.length > 0;
  g.strokeStyle = offArea ? C.warn : C.accent; g.globalAlpha = 0.75; g.setLineDash([6, 4]); g.strokeRect(...rect(M.area.x0, M.area.y0, M.area.x1, M.area.y1)); g.setLineDash([]); g.globalAlpha = 1;
  const [cx, cy] = T(M.centre); g.strokeStyle = C.accent2; g.globalAlpha = 0.7; g.beginPath(); g.moveTo(cx - 6, cy); g.lineTo(cx + 6, cy); g.moveTo(cx, cy - 6); g.lineTo(cx, cy + 6); g.stroke(); g.globalAlpha = 1;
  g.fillStyle = C.mute; g.globalAlpha = 0.7; g.font = "10px 'JetBrains Mono', monospace"; g.fillText("FRONT OF PRINTER", ox + 6, oy - 6); g.globalAlpha = 1;
  drawRulers(g, M, W, H, ox, oy, k, C);
  $("areaLab").textContent = `PLOTTING AREA ${+(M.area.x1 - M.area.x0).toFixed(1)} × ${+(M.area.y1 - M.area.y0).toFixed(1)} MM`;
  const P = pen(), lw = $("trueW").checked ? Math.max(0.6, P.penW * k) : 1;
  if ((drag && drag.h) || sliderLive) {        // live drag or 3D slider: outlines of the moving items only; everything recomputes on release
    if (origOn()) drawOriginal(g, T, k, lw, true);
    else for (const part of result.parts) if (!sel.has(part.it.id)) drawPart(g, T, part, lw);
    g.lineWidth = 1;
    for (const it of selItems()) { if (origOn() && hasSource(it)) continue; g.strokeStyle = shownColour(itemColour(it)); g.beginPath();
      const sh = placeShapes(it, baseOf(it)).shapes, lim = 20000; let n = 0;
      for (const s of sh) for (const rr of s.rings) { if (n > lim) break; n += rr.pts.length; g.moveTo(...T(rr.pts[0])); for (const p of rr.pts.slice(1)) g.lineTo(...T(p)); if (rr.closed) g.closePath(); }
      g.stroke(); }
    drawBox(g, T); floatUI(null);
    if (drag && drag.h === "rot" && drag.label) {
      const D = drag.label; g.font = "600 12px Nunito, sans-serif"; const w = g.measureText(D.t).width + 14;
      g.fillStyle = C.panel; g.strokeStyle = C.accent; g.lineWidth = 1; g.beginPath(); g.roundRect(D.x + 16, D.y + 14, w, 22, 6); g.fill(); g.stroke();
      g.fillStyle = C.accent; g.fillText(D.t, D.x + 23, D.y + 29);
    }
    return;
  }
  const orig = origOn(), simOn = !orig && sim.t < 1 && result.strokes.length;
  if ($("showTravel").checked && result.strokes.length && !orig) {
    g.strokeStyle = C.warn; g.globalAlpha = 0.55; g.lineWidth = 0.8; g.beginPath();
    let p = { x: M.centre.x - M.offX, y: M.centre.y - M.offY };
    const nT = simOn ? simIndex().i + 1 : result.strokes.length;
    for (const s of result.strokes.slice(0, nT)) { g.moveTo(...T(p)); g.lineTo(...T(s.pts[0])); p = s.pts.at(-1); }
    g.stroke(); g.globalAlpha = 1;
  }
  if (orig) drawOriginal(g, T, k, lw, false);
  else if (!simOn) for (const part of result.parts) drawPart(g, T, part, lw);
  else drawSim(g, T, lw, C);
  if (result.ghosts && result.ghosts.length && !simOn && !orig) {   // masks that aren't drawn: dashed outline, not plotted
    g.save(); g.setLineDash([4, 3]); g.globalAlpha = 0.7;
    for (const gh of result.ghosts) strokePath(g, T, gh.edge, shownColour(itemColour(gh.it)), 1);
    g.restore();
  }
  if (plotChecks.last.hot.length && !simOn && !drag && !orig) {   // heavy-ink areas: light amber tint with a solid outline around each area
    const c = plotChecks.last.cell, H = plotChecks.last.hot, key = (x, y) => Math.round(x / c) + "," + Math.round(y / c), on = new Set(H.map(h => key(h.x, h.y)));
    g.save(); g.fillStyle = C.accent2; g.globalAlpha = 0.22;
    for (const h of H) g.fillRect(...rect(h.x, h.y, h.x + c, h.y + c));
    g.globalAlpha = 0.95; g.strokeStyle = C.accent2; g.lineWidth = 1.5; g.beginPath();
    const seg = (ax, ay, bx, by) => { g.moveTo(...T({ x: ax, y: ay })); g.lineTo(...T({ x: bx, y: by })); };
    for (const h of H) {
      if (!on.has(key(h.x - c, h.y))) seg(h.x, h.y, h.x, h.y + c);
      if (!on.has(key(h.x + c, h.y))) seg(h.x + c, h.y, h.x + c, h.y + c);
      if (!on.has(key(h.x, h.y - c))) seg(h.x, h.y, h.x + c, h.y);
      if (!on.has(key(h.x, h.y + c))) seg(h.x, h.y + c, h.x + c, h.y + c);
    }
    g.stroke(); g.restore();
  }
  if (offArea && !simOn && !orig) {    // the ink that can't be plotted, in the warning colour
    const big = 1e5, [ax, ay, aw, ah] = rect(M.area.x0, M.area.y0, M.area.x1, M.area.y1);
    g.save(); g.beginPath(); g.rect(-big, -big, 2 * big, 2 * big); g.rect(ax, ay, aw, ah); g.clip("evenodd");
    strokePath(g, T, result.strokes, C.warn, Math.max(lw, 1.5)); g.restore();
  }
  if (sel.size && !simOn) drawBox(g, T);
  floatUI(sel.size && !simOn ? T : null);
}
function drawRulers(g, M, W, H, ox, oy, k, C) {
  const bx0 = ox, bx1 = ox + M.bedW * k, by0 = oy - M.bedH * k, by1 = oy;
  const top = Math.min(Math.max(by0 - RUL, 56), H - 40 - RUL), left = Math.min(Math.max(bx0 - RUL, 0), W - RUL);
  const minor = [1, 2, 5, 10, 20].find(s => s * k >= 5) || 50, label = [5, 10, 20, 50, 100].find(s => s * k >= 34) || 200;
  const vx0 = Math.max(bx0, left + RUL), vx1 = Math.min(bx1, W), vy0 = Math.max(by0, top + RUL), vy1 = Math.min(by1, H);
  g.fillStyle = C.panel; g.globalAlpha = 0.92;
  if (vx1 > vx0) g.fillRect(vx0, top, vx1 - vx0, RUL);
  if (vy1 > vy0) g.fillRect(left, vy0, RUL, vy1 - vy0);
  g.globalAlpha = 1;
  g.strokeStyle = C.mute; g.fillStyle = C.mute; g.lineWidth = 1; g.font = "9px 'JetBrains Mono', monospace";
  g.beginPath();
  for (let mm = 0; mm <= M.bedW + 1e-6; mm += minor) {
    const x = Math.round(ox + mm * k) + .5; if (x < vx0 - 1 || x > vx1 + 1) continue;
    const L = mm % label === 0 ? 9 : mm % (minor * 5) === 0 || mm % 10 === 0 ? 6 : 3;
    g.moveTo(x, top + RUL); g.lineTo(x, top + RUL - L);
  }
  for (let mm = 0; mm <= M.bedH + 1e-6; mm += minor) {
    const y = Math.round(oy - mm * k) + .5; if (y < vy0 - 1 || y > vy1 + 1) continue;
    const L = mm % label === 0 ? 9 : mm % (minor * 5) === 0 || mm % 10 === 0 ? 6 : 3;
    g.moveTo(left + RUL, y); g.lineTo(left + RUL - L, y);
  }
  g.globalAlpha = 0.8; g.stroke(); g.globalAlpha = 1;
  for (let mm = 0; mm <= M.bedW + 1e-6; mm += label) { const x = ox + mm * k; if (x < vx0 - 1 || x > vx1 - 8) continue; g.fillText(String(mm), x + 2, top + 9); }
  for (let mm = label; mm <= M.bedH + 1e-6; mm += label) { const y = oy - mm * k; if (y < vy0 + 6 || y > vy1) continue; g.fillText(String(mm), left + 1, y - 2); }
  g.strokeStyle = C.line; g.beginPath(); g.moveTo(vx0, top + RUL + .5); g.lineTo(vx1, top + RUL + .5); g.moveTo(left + RUL + .5, vy0); g.lineTo(left + RUL + .5, vy1); g.stroke();
}
// shade passes (pass 2, 3) show darker on the preview, so layered values are visible before plotting
const darken = (hex, f) => "#" + hexRgb(hex).map(v => Math.round(v * (1 - f)).toString(16).padStart(2, "0")).join("");
function drawPart(g, T, part, lw) {
  const col = shownColour(itemColour(part.it)), by = new Map();
  for (const st of part.strokes) { const k = st.pass || 1; if (!by.has(k)) by.set(k, []); by.get(k).push(st); }
  for (const k of [...by.keys()].sort()) strokePath(g, T, by.get(k), k > 1 ? darken(col.startsWith("#") && col.length === 7 ? col : itemColour(part.it), 0.25 * (k - 1)) : col, lw);
}
function strokePath(g, T, strokes, col, lw) {
  g.strokeStyle = col; g.lineWidth = lw; g.lineJoin = "round"; g.lineCap = "round";
  g.beginPath();
  for (const s of strokes) { g.moveTo(...T(s.pts[0])); if (s.pts.length === 2 && s.pts[0].x === s.pts[1].x && s.pts[0].y === s.pts[1].y) { const [a, b] = T(s.pts[0]); g.lineTo(a + 0.01, b); } else for (let i = 1; i < s.pts.length; i++) g.lineTo(...T(s.pts[i])); }
  g.stroke();
}

// ---------- plot simulation ----------
// a timeline over the strokes in plot order, timed like the stats (draw at pen speed, travel at 100 mm/s, lift + dwell per stroke)
function simPrepare(M) {
  const P = pen(), S = result.strokes, cum = new Float64Array(S.length + 1), lenOf = new Float64Array(S.length);
  let pos = { x: M.centre.x - M.offX, y: M.centre.y - M.offY }, t = 0;
  const per = 2 * (P.zUp - P.zDraw) / P.lift + P.dwell;
  for (let i = 0; i < S.length; i++) {
    const s = S[i]; let L = 0;
    for (let j = 1; j < s.pts.length; j++) L += Math.hypot(s.pts[j].x - s.pts[j - 1].x, s.pts[j].y - s.pts[j - 1].y);
    lenOf[i] = L;
    t += Math.hypot(s.pts[0].x - pos.x, s.pts[0].y - pos.y) / 100 + per + L / P.speed;
    cum[i + 1] = t; pos = s.pts.at(-1);
  }
  const cols = []; for (const part of result.parts) for (let i = 0; i < part.strokes.length; i++) cols.push(part.it);
  Object.assign(sim, { cum, lenOf, total: t, cols, speed: P.speed });
}
function simIndex() {
  const tt = sim.t * sim.total, c = sim.cum; let lo = 0, hi = c.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= tt) lo = m; else hi = m; }
  const i = Math.min(lo, result.strokes.length - 1), drawT = sim.lenOf[i] / sim.speed, into = tt - (c[i + 1] - drawT);
  return { i, f: drawT > 0 ? Math.max(0, Math.min(1, into / drawT)) : (tt >= c[i + 1] ? 1 : 0) };
}
function drawSim(g, T, lw, C) {
  const S = result.strokes, { i, f } = simIndex();
  g.globalAlpha = C.dark ? 0.13 : 0.12;
  for (const part of result.parts) drawPart(g, T, part, lw);
  g.globalAlpha = 1;
  let run = [], runCol = null;
  const flush = () => { if (run.length) strokePath(g, T, run, runCol, lw); run = []; };
  for (let j = 0; j < i; j++) { const col = shownColour(itemColour(sim.cols[j])); if (col !== runCol) { flush(); runCol = col; } run.push(S[j]); }
  flush();
  // the stroke being drawn, up to the pen
  const s = S[i], want = f * sim.lenOf[i], pts = [s.pts[0]]; let acc = 0, tip = s.pts[0];
  for (let j = 1; j < s.pts.length && f > 0; j++) {
    const a = s.pts[j - 1], b = s.pts[j], d = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + d >= want) { const u = d ? (want - acc) / d : 1; tip = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }; pts.push(tip); break; }
    acc += d; pts.push(b); tip = b;
  }
  if (pts.length > 1) strokePath(g, T, [{ pts }], shownColour(itemColour(sim.cols[i])), lw);
  const [x, y] = T(f > 0 ? tip : s.pts[0]);
  g.fillStyle = C.accent; g.shadowColor = C.accent; g.shadowBlur = 12; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); g.shadowBlur = 0;
}
const fmtT = sec => { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60, p = n => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`; };
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7.5-4.5z" fill="currentColor"/></svg>', PAUSE_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor"/></svg>';
function simUI() {
  const has = result.strokes.length > 0;
  $("simPlay").disabled = $("simRange").disabled = !has;
  $("simPlay").innerHTML = sim.playing ? PAUSE_ICON : PLAY_ICON;
  $("simPlay").dataset.tip = sim.playing ? "Pause" : "Play the plot";
  $("simPlay").setAttribute("aria-label", sim.playing ? "Pause" : "Play the plot");
  $("simRange").value = Math.round(sim.t * 1000);
  $("simTime").textContent = has ? `${fmtT(sim.t * sim.total)} / ${fmtT(sim.total)}` : "–";
}
function simStop() { sim.playing = false; cancelAnimationFrame(sim.raf); simUI(); }
function simPlay() {
  if (!result.strokes.length) return;
  if (origOn()) toPlot();
  if (sim.playing) return simStop();
  if (sim.t >= 1) sim.t = 0;
  sim.playing = true;
  const dur = Math.min(40, Math.max(8, sim.total / 120)) * 1000;   // a whole plot plays in 8-40 s
  let last = performance.now();
  const step = now => {
    if (!sim.playing) return;
    sim.t = Math.min(1, sim.t + (now - last) / dur); last = now;
    draw(machine()); simUI();
    if (sim.t >= 1) { sim.playing = false; simUI(); return; }
    sim.raf = requestAnimationFrame(step);
  };
  simUI(); sim.raf = requestAnimationFrame(step);
}
$("simPlay").onclick = simPlay;
for (const b of document.querySelectorAll("#viewSeg button")) b.onclick = () => setOrig(b.dataset.v === "orig", false);
$("simRange").addEventListener("input", () => { if (origOn()) toPlot(); if (sim.playing) { sim.playing = false; cancelAnimationFrame(sim.raf); } sim.t = +$("simRange").value / 1000; simUI(); draw(machine()); });
$("trueW").addEventListener("input", () => draw(machine()));

const HANDLES = { nw: [0, 1], n: [.5, 1], ne: [1, 1], e: [1, .5], se: [1, 0], s: [.5, 0], sw: [0, 0], w: [0, .5] };
function handlePos(B, id) { const [u, v] = HANDLES[id]; return { x: B.x0 + u * B.w, y: B.y0 + v * B.h }; }
function selBox() { const L = selItems(); return L.length ? unionBox(L) : null; }
function drawBox(g, T) {
  const L = selItems(); if (!L.length) return;
  const C = TC();
  const ob = orbitItem();
  if (ob) {
    const R = orbitRing(ob), [x, y] = T(R), r = R.r * vp.k;
    g.save(); g.strokeStyle = C.accent; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.stroke();
    g.globalAlpha = 0.6; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath(); g.ellipse(x, y, r, r * 0.3, 0, 0, 2 * Math.PI); g.stroke(); g.setLineDash([]);
    g.globalAlpha = 0.9; g.fillStyle = C.accent; g.font = "10px 'JetBrains Mono', monospace"; g.textAlign = "center";
    g.fillText("DRAG TO ORBIT · SHIFT SNAPS 15° · ESC TO FINISH", x, y + r + 16); g.restore();
    return;
  }
  g.lineWidth = 1;
  if (L.length > 1) for (const it of L) { const b = itemBox(it), [a, bb] = T({ x: b.x0, y: b.y1 }), [c, d] = T({ x: b.x1, y: b.y0 }); g.strokeStyle = C.accent; g.globalAlpha = 0.4; g.setLineDash([2, 3]); g.strokeRect(a, bb, c - a, d - bb); g.globalAlpha = 1; }
  const B = selBox(), [a, b] = T({ x: B.x0, y: B.y1 }), [c, d] = T({ x: B.x1, y: B.y0 });
  g.strokeStyle = C.accent; g.setLineDash([4, 3]); g.strokeRect(a, b, c - a, d - b); g.setLineDash([]);
  if (L.some(it => it.locked)) return;
  g.fillStyle = C.bed;
  for (const id in HANDLES) { const [x, y] = T(handlePos(B, id)); g.fillRect(x - 5, y - 5, 10, 10); g.strokeRect(x - 5, y - 5, 10, 10); }
}
// floating toolbar above the selection
function floatUI(T) {
  const fb = $("floatBar");
  if (!T || !sel.size) { fb.hidden = true; return; }
  const B = selBox(), [a, b] = T({ x: B.x0, y: B.y1 }), [c, d] = T({ x: B.x1, y: B.y0 });
  const st = $("cv"), W = st.clientWidth, H = st.clientHeight;
  if (c < 0 || a > W || d < 0 || b > H) { fb.hidden = true; return; }
  fb.hidden = false;
  const fw = fb.offsetWidth, fh = fb.offsetHeight;
  let top = b - fh - 12; if (top < 60) top = Math.min(d + 12, H - fh - 46);
  fb.style.left = Math.max(8, Math.min(W - fw - 8, (a + c) / 2 - fw / 2)) + "px";
  fb.style.top = Math.max(60, top) + "px";
  const locked = selItems().some(i => i.locked);
  for (const btn of fb.querySelectorAll("button")) btn.disabled = locked;
}

// ---------- item list ----------
const ICON = { svg: "◇", image: "▦", text: "T", gen: "✺", stl: "⬡" };
const MASK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1.3" fill="none"/><circle cx="8" cy="8" r="3.2" fill="currentColor"/></svg>';
const EYE_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" stroke="currentColor" stroke-width="1.3" fill="none"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
const LOCK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="1.5" stroke="currentColor" stroke-width="1.3" fill="none"/><path d="M5.5 7V5a2.5 2.5 0 015 0" stroke="currentColor" stroke-width="1.3" fill="none"/></svg>';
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
      if (!collapsed.has(it.group)) for (const m of mem) el.appendChild(mkRow({ it: m, child: true }));
    } else el.appendChild(mkRow({ it }));
  }
  $("grpBtn").disabled = sel.size < 2; $("ungrpBtn").disabled = !selItems().some(i => i.group != null);
  $("dupBtn").disabled = $("delBtn").disabled = !sel.size;
  for (const b of document.querySelectorAll("#alignBar button")) b.disabled = !sel.size;
  $("itemCount").textContent = items.length || "";
  $("emptyPane").hidden = items.length > 0;
  $("docName").textContent = items.some(i => i.visible) ? baseName() : "";
}
const groupNames = new Map();
// group-level masks (settings like an item's mask*), their cache holders and notes; collapsed groups in the list
const groupMasks = new Map(), groupMaskHold = new Map(), groupMaskNote = new Map(), collapsed = new Set();
// selection halos: a set of 2+ items joined into one shape with one margin around it ({ ids, s: halo settings, _c: cache })
let haloSets = [];
const HALO_KEYS = () => Object.keys(FORM_DEF).filter(k => k.startsWith("halo"));
// names of a halo set's items ("Red + Dark blue + Text: Hi"); halo sets an item belongs to that are switched on
const haloSetName = h => h.ids.map(id => byId(id)).filter(Boolean).map(x => x.name).join(" + ");
const linkedHalos = it => haloSets.filter(h => h.s.haloOn && h.ids.includes(it.id));
// drop deleted items from halo sets; a set left with one item hands its halo to that item (if it has none of its own)
function pruneHalos() {
  const live = new Set(items.map(i => i.id));
  haloSets = haloSets.filter(h => {
    h.ids = h.ids.filter(id => live.has(id));
    if (h.ids.length >= 2) return true;
    const it = h.ids.length && byId(h.ids[0]);
    if (it && h.s.haloOn && !it.set.haloOn) Object.assign(it.set, h.s);
    return false;
  });
}
const MASK_KEYS = () => Object.keys(FORM_DEF).filter(k => k.startsWith("mask"));
const groupMaskSet = g => { if (!groupMasks.has(g)) groupMasks.set(g, Object.fromEntries(MASK_KEYS().map(k => [k, FORM_DEF[k]]))); return groupMasks.get(g); };
function pruneGroups() { const live = new Set(items.map(i => i.group)); for (const g of [...groupMasks.keys()]) if (!live.has(g)) groupMasks.delete(g); pruneHalos(); }
function groupName(g, mem) { return groupNames.get(g) || `Group (${mem.length})`; }
function mkRow(o) {
  const row = document.createElement("div");
  const it = o.it, isG = o.grp != null;
  row.className = "irow" + (isG ? " grp" : "") + (o.child ? " child" : "") + ((isG ? o.sel : sel.has(it.id)) ? " sel" : "") + ((isG ? !o.visible : !it.visible) ? " hide" : "");
  row.draggable = true;
  if (isG) row.dataset.grp = o.grp; else row.dataset.id = it.id;
  const sw = document.createElement("button"); sw.className = "swb"; sw.title = "Preview colour";
  // mask cue: dashed accent ring; hollow when the mask isn't drawn (a cutter only)
  const ms = isG ? groupMasks.get(o.grp) : it.set, isMask = !!(ms && ms.maskOn);
  if (isG) { if (isMask) { sw.style.visibility = ""; sw.style.cursor = "default"; sw.style.background = ms.maskDraw ? "var(--line2)" : "transparent"; } else sw.style.visibility = "hidden"; }
  else { sw.style.background = isMask && !it.set.maskDraw ? "transparent" : shownColour(itemColour(it)); sw.onclick = e => { e.stopPropagation(); openPicker(it, sw); }; }
  if (isMask) { sw.classList.add("mask"); sw.title = (ms.maskDraw ? "Mask, also drawn" : "Mask only: cuts, not plotted") + (isG ? "" : " · click for preview colour"); }
  const ic = document.createElement("span"); ic.className = "ic" + (isG ? " twisty" : ""); ic.textContent = isG ? (collapsed.has(o.grp) ? "▸" : "▾") : ICON[it.type] || "•";
  if (isG) { ic.title = collapsed.has(o.grp) ? "Expand" : "Collapse"; ic.onclick = e => { e.stopPropagation(); collapsed.has(o.grp) ? collapsed.delete(o.grp) : collapsed.add(o.grp); renderList(); }; }
  if (!isG && effMode(it) === "image:stipple") ic.textContent = "⁘";
  if (!isG && it.set.blank) { sw.style.opacity = "0.35"; sw.title = "Left blank: no ink, paper shows · click for preview colour"; }
  const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = isG ? o.name : it.name + (it.set.blank ? " (blank)" : ""); nm.title = (isG ? o.name : it.name) + " (double-click to rename" + (isG ? "; renames every colour in the group)" : ")");
  const eye = document.createElement("button"); eye.className = "tg" + ((isG ? o.visible : it.visible) ? "" : " off"); eye.innerHTML = EYE_SVG; eye.setAttribute("aria-label", "Show or hide"); eye.title = "Show / hide (hidden items are not plotted)";
  eye.onclick = e => { e.stopPropagation(); const L = isG ? items.filter(x => x.group === o.grp) : [it], v = !L.every(x => x.visible); for (const x of L) { x.visible = v; if (v) x.set.blank = false; } renderList(); update(false); };
  const lk = document.createElement("button"); lk.className = "tg" + ((isG ? o.locked : it.locked) ? "" : " off"); lk.innerHTML = LOCK_SVG; lk.setAttribute("aria-label", "Lock"); lk.title = "Lock (can't be moved or picked on the preview)";
  lk.onclick = e => { e.stopPropagation(); const L = isG ? items.filter(x => x.group === o.grp) : [it], v = !L.every(x => x.locked); for (const x of L) x.locked = v; renderList(); update(false); };
  const mk = document.createElement("button"), mOn = isG ? !!(groupMasks.get(o.grp) || {}).maskOn : it.set.maskOn;
  mk.className = "tg mk" + (mOn ? "" : " off"); mk.innerHTML = MASK_SVG; mk.setAttribute("aria-label", "Mask settings");
  mk.title = (mOn ? "Mask on: cuts the items below" : "Mask") + (isG ? " (whole group as one shape)" : "") + " (click for settings)";
  mk.onclick = e => { e.stopPropagation(); openMaskPop(isG ? { g: o.grp } : { it }); };
  row.append(sw, ic, nm, mk, eye, lk);
  const rowIds = () => isG ? items.filter(x => x.group === o.grp).map(x => x.id) : [it.id];
  row.onclick = e => {
    const ids = rowIds();
    // double click renames (the first click may have rebuilt the list, so the second click lands on a fresh row)
    if (e.detail === 2 && !(e.shiftKey || e.ctrlKey || e.metaKey)) { rename(nm, isG ? o.grp : null, it); return; }
    if (e.shiftKey || e.ctrlKey || e.metaKey) { const allIn = ids.every(id => sel.has(id)); for (const id of ids) allIn ? sel.delete(id) : sel.add(id); }
    else { const same = sel.size === ids.length && ids.every(id => sel.has(id)); if (same) return; sel = new Set(ids); }
    selChanged();
  };
  row.oncontextmenu = e => { e.preventDefault(); const ids = rowIds(); if (!ids.every(id => sel.has(id))) { sel = new Set(ids); selChanged(); } openCtx(e.clientX, e.clientY); };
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
// mask settings popover: selects the item, then opens beside its row's mask button
// target: { it } for one item, { g } for a whole group (its members' shapes as one mask)
let maskTarget = null;
const maskSet = () => !maskTarget ? null : maskTarget.g != null ? groupMaskSet(maskTarget.g) : maskTarget.it.set;
function openMaskPop(target) {
  const same = maskTarget && (target.g != null ? maskTarget.g === target.g : maskTarget.it === target.it);
  if (!$("maskPop").hidden && same) { closeMenus(); return; }
  const ids = target.g != null ? items.filter(x => x.group === target.g).map(x => x.id) : [target.it.id];
  if (!(sel.size === ids.length && ids.every(id => sel.has(id)))) { sel = new Set(ids); selChanged(); }
  maskTarget = target;
  const s = maskSet();
  for (const e of $("maskPop").querySelectorAll("[data-k]")) writeEl(e, s[e.dataset.k]);
  $("maskFor").textContent = target.g != null ? groupName(target.g, ids) + " (whole group)" : target.it.name;
  maskPopUI();
  const b = document.querySelector(target.g != null ? `.irow[data-grp="${target.g}"] .mk` : `.irow[data-id="${target.it.id}"] .mk`);
  closeMenus();
  if (b) openMenu("maskPop", b, "alignRight"); else { $("maskPop").hidden = false; placeAt($("maskPop"), innerWidth - 340, 120); }
}
function maskPopUI() {
  const s = maskSet(); if (!s) return;
  $("maskNote").textContent = !s.maskOn ? "" : maskTarget.g != null ? groupMaskNote.get(maskTarget.g) || "" : maskTarget.it._maskNote || "";
}
function rename(nm, grp, it) {
  if (nm.querySelector("input")) return;
  const mem = grp != null ? items.filter(x => x.group === grp) : [];
  const inp = document.createElement("input"); inp.value = grp != null ? groupName(grp, mem).replace(/ \(\d+ colours\)$/, "") : it.name; nm.textContent = ""; nm.appendChild(inp); inp.focus(); inp.select();
  let fin = false;
  const done = ok => {
    if (fin) return; fin = true;
    const v = inp.value.trim();
    if (ok && v) {
      if (grp != null) {
        // the group and every member: members keep their colour suffix ("Apple – Red", "Apple – Cream (paper)")
        groupNames.set(grp, v);
        for (const m of mem) { const at = m.name.lastIndexOf(" – "); m.name = v + (at >= 0 ? m.name.slice(at) : ""); if (m.src.baseName) m.src = { ...m.src, baseName: v }; }
      } else it.name = v;
      scheduleCommit();
    }
    renderList(); panelUI();
  };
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
  pop.append(orig, grid);
  // colours already in the drawing (other items' preview colours, e.g. an image's own red), so plates can be matched
  const pal = new Set(PALETTE.map(([, h]) => h.toLowerCase())), seen = new Set(), used = [];
  for (const x of items) { if (x === it || !x.visible) continue; const h = itemColour(x).toLowerCase(); if (pal.has(h) || seen.has(h)) continue; seen.add(h); used.push([x.name.split(" – ").pop(), h]); }
  if (used.length) {
    const lab = document.createElement("div"); lab.className = "shadeOf"; lab.textContent = "In this drawing";
    const g2 = document.createElement("div"); g2.className = "grid"; g2.style.marginTop = "6px";
    for (const [n, h] of used.slice(0, 8)) { const b = document.createElement("button"); b.title = n; b.style.background = h; if ((it.colour || "").toLowerCase() === h) b.className = "cur"; b.onclick = () => setColour(it, h); g2.appendChild(b); }
    lab.appendChild(g2); pop.appendChild(lab);
  }
  if (it.src && it.src.split && !isPaperItem(it)) {
    const others = splitMembers(it).filter(x => x !== it && !isPaperItem(x));
    if (others.length) {
      const sec = document.createElement("div"); sec.className = "shadeOf join"; sec.textContent = "Shade of… (same pen, one plate)";
      for (const o of others) { const b = document.createElement("button"); b.innerHTML = `<span style="background:${shownColour(itemColour(o))}"></span>${o.name.split(" – ").pop()}`; b.onclick = () => joinInk(it, o); sec.appendChild(b); }
      pop.appendChild(sec);
    }
  }
  // Leave blank: this ink becomes paper (its area stays empty instead of going to the nearest ink)
  if (it.src && it.src.split && !allPaper(it)) {
    const row = document.createElement("label"); row.className = "blank"; row.title = "No ink for this colour: its area stays bare paper. Hiding it with the eye instead gives its area to the nearest ink.";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!it.set.blank;
    cb.onchange = () => { it.set.blank = cb.checked; it.visible = !cb.checked; const sh = pop.querySelector(".shadeOf.join"); if (sh) sh.hidden = cb.checked; renderList(); sectionUI(); update(false); };
    row.append(cb, " Leave blank"); pop.appendChild(row);
  }
  document.body.appendChild(pop);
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
function selChanged() { if (orbitId != null && !(sel.size === 1 && sel.has(orbitId))) orbitId = null; closePicker(); renderList(); loadForm(); sectionUI(); syncPosFields(); notesUI(); draw(machine()); }
function loadForm() {
  const it = lead();
  if (!it) return;
  // each field shows the top selected item it applies to
  const show = e => targetsOf(e).at(-1) || it;
  for (const e of KEYED) { if (e.dataset.k === "gType" || e.closest("#maskPop")) continue; if (!e.closest("#paneHalo")) writeEl(e, show(e).set[e.dataset.k]); }
  const H = haloTargets(); if (H.length) for (const e of $("haloSec").querySelectorAll("[data-k]")) writeEl(e, H[0][e.dataset.k]);
  mixedUI();
  $("thinNum").value = show($("thin")).set.thin;
  for (const [grp, k] of [["lineMode", "lineMode"], ["imgMode", "imgMode"], ["m3style", "m3style"]]) {
    const v = show($(grp)).set[k];
    for (const b of document.querySelectorAll(`#${grp} button`)) b.setAttribute("aria-pressed", b.dataset.v === v ? "true" : "false");
  }
  const tx = show($("textSec")); if (tx.type === "text") fillFonts(tx.set.font);
  const gn = show($("genSec")); if (gn.type === "gen") { $("gType").value = gn.set.gType; renderGenParams(gn); }
  refreshLabels();
}
// several items: dashed fields = the items differ (the field shows the top item's value; a change sets them all)
const MIXED_TIP = "The selected items differ here. Shown: the top item's value. A change sets all of them.";
function mixedUI() {
  const many = multi();
  const differs = (L, get) => many && L.length > 1 && L.some(x => JSON.stringify(get(x)) !== JSON.stringify(get(L[0])));
  const mark = (lab, m) => { lab.classList.toggle("mixed", m); if (m) { lab.title = MIXED_TIP; lab.dataset.mx = "1"; } else if (lab.dataset.mx) { lab.removeAttribute("title"); delete lab.dataset.mx; } };
  for (const e of document.querySelectorAll("#paneDraw [data-k], #paneLines [data-k]")) { const lab = e.closest("label"); if (lab) mark(lab, differs(targetsOf(e), x => x.set[e.dataset.k])); }
  for (const [id, k] of [["lineMode", "lineMode"], ["imgMode", "imgMode"], ["m3style", "m3style"], ["fillTiles", "pattern"]]) $(id).classList.toggle("mixed", differs(targetsOf($(id)), x => x.set[k]));
}
function refreshLabels() {
  const L = (id, f) => { const e = $(id + "Val"); if (e) e.textContent = f(+$(id).value); };
  L("thr", v => v + "%"); L("smooth", v => v ? v + "%" : "off"); L("speck", v => v + " px"); L("bgTol", v => v + "%");
  const t = +$("thinNum").value || 0; $("thinVal").textContent = t ? "up to " + t + " mm" : "off";
  for (const id of ["hwBase", "hwSpace", "hwRot", "hwSize", "hwWobble"]) L(id, v => v ? v + "%" : "off");
  L("sMix", v => v + "%"); L("sDens", v => v + "%"); L("sJitter", v => v + "%"); L("sContrast", v => v + "%"); L("sGamma", v => v.toFixed(2));
  L("sBlack", v => v + "%"); L("sWhite", v => v + "%"); L("sIgnore", v => v >= 100 ? "off" : v + "%");
  L("m3yaw", v => v + "°"); L("m3pitch", v => v + "°"); L("m3persp", v => v ? v + "%" : "flat");
}
// show the sections that fit the selected item
function sectionUI() { sectionUI0(); panelUI(); }
// Halo tab, one item: shared halos it belongs to, and what cuts its lines
const linkBtn = (label, ids) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.onclick = () => { sel = new Set(ids.filter(id => byId(id))); selChanged(); }; return b; };
function haloLinkUI(one) {
  const box = $("haloLink"), cut = $("haloCut");
  const L = one ? linkedHalos(one) : [];
  box.hidden = !L.length; box.textContent = "";
  if (L.length) {
    box.append("Part of a shared halo with ");
    L.forEach((h, k) => { if (k) box.append("; and with "); box.append(linkBtn(h.ids.filter(id => id !== one.id).map(id => byId(id)).filter(Boolean).map(x => x.name).join(", "), h.ids)); });
    box.append(one.set.haloOn ? ". This item also has its own halo below." : ". Click the names to select them together and change its margin; untick to remove it.");
    // shown: the shared halo (checked, its margin); the fields edit it only when those items are selected together
    if (!one.set.haloOn) { $("haloOn").checked = true; for (const e of $("haloRows").querySelectorAll("[data-k]")) writeEl(e, L[0].s[e.dataset.k]); }
  }
  setDis($("haloRows"), !!L.length && !one.set.haloOn);
  const C = one ? one._cutBy || [] : [];
  cut.hidden = !C.length; cut.textContent = "";
  if (C.length) { cut.append("This item's lines are cut by: "); C.forEach((c, k) => { if (k) cut.append(", "); cut.append(linkBtn(c.label, c.ids)); }); cut.append(". Click one to select it."); }
}
// untick on an item in a shared halo: ask whether to take just this item out, or remove the whole halo
let haloAsk = null;
function askUnlink(it) {
  const L = linkedHalos(it);
  haloAsk = it;
  $("haloDlgMsg").textContent = `"${it.name}" is part of ${L.length > 1 ? "shared halos" : "a shared halo"} with:`;
  const ul = $("haloDlgList"); ul.innerHTML = "";
  for (const h of L) for (const id of h.ids) { const x = byId(id); if (x && x !== it) { const li = document.createElement("li"); li.textContent = x.name; ul.appendChild(li); } }
  const note = document.createElement("p"); note.style.margin = "10px 0 0"; note.style.color = "var(--mute)"; note.style.fontSize = "13px";
  note.textContent = "Just this item: the others keep their halo around themselves. The whole halo: it comes off all of them.";
  ul.after(note); $("haloDlg").addEventListener("close", () => note.remove(), { once: true });
  $("haloDlgOne").textContent = "Just this item"; $("haloDlgAll").textContent = L.length > 1 ? "All those halos" : "The whole halo";
  $("haloDlg").showModal();
}
function unlinkDone(mode) {
  const it = haloAsk; haloAsk = null; $("haloDlg").close();
  if (!it) return;
  if (mode) {
    const L = linkedHalos(it);
    it.set.haloOn = false;
    if (mode === "one") for (const h of L) h.ids = h.ids.filter(id => id !== it.id);
    else haloSets = haloSets.filter(h => !L.includes(h));
    pruneHalos();
  }
  loadForm(); update(false);
}
$("haloDlgOne").onclick = () => unlinkDone("one");
$("haloDlgAll").onclick = () => unlinkDone("all");
$("haloDlgCancel").onclick = () => unlinkDone(null);
$("haloDlg").addEventListener("cancel", e => { e.preventDefault(); unlinkDone(null); });
// several items: controls that hold one item's own content stay off (greyed)
function setDis(el, on) { el.classList.toggle("dis", on); for (const c of el.querySelectorAll("input,select,button,textarea")) c.disabled = on; }
// colour-split images in the selection: one unit per split image (its inks share a token), one per plain image
function splitUnits() {
  const out = [], seen = new Set();
  for (const x of formItems().reverse()) if (x.type === "image") { const k = x.src.splitToken || x; if (!seen.has(k)) { seen.add(k); out.push(x); } }
  return out;
}
function sectionUI0() {
  const one = single(), any = sel.size > 0, L = formItems(), it = lead(), many = multi(), g = selGroup();
  $("posSec").hidden = !any;
  for (const sec of document.querySelectorAll("aside [data-for]")) {
    if (sec.closest("#fillSec") && sec.id !== "fillSec") continue;
    if (sec.closest("#paneHalo")) { sec.hidden = !it; continue; }
    const fits = L.some(x => appliesTo(sec, x));
    if (sec.tagName === "DETAILS") sec.hidden = !it || !fits;
    else sec.hidden = !fits;
  }
  $("selNote").hidden = !many;
  if (many) $("selNote").textContent = g != null
    ? `Whole group selected (${L.length} items): move, resize, rotate, mirror and align them together. Source, Lines and Halo set the whole group.`
    : `${sel.size} items selected: move, resize, rotate, mirror and align them together. Source, Lines and Halo set every selected item a setting fits.`;
  if (!one) $("posSec").querySelectorAll("input,select,button").forEach(e => e.disabled = !any || selItems().some(x => x.locked));
  else { $("posSec").querySelectorAll("input,select,button").forEach(e => e.disabled = one.locked); $("rotDeg").disabled = one.locked; $("unit").disabled = false; }
  if (!it) return;
  $("haloOnTxt").textContent = many ? "Blank a margin around the selection" : "Blank a margin around this item";
  $("haloTip").dataset.help = many
    ? `The ${sel.size} selected items are joined into one shape and the margin goes around it. Lines of every other item below the top selected item are cut away inside it, other colours of the same image included. This halo belongs to exactly this set of items: select the same items again to change it.`
    : "Lines of every item below this one are cut away inside the margin, so text stays readable over a busy picture.";
  haloLinkUI(one);
  const rep = id => targetsOf($(id)).at(-1) || it;
  // fill
  if (!$("fillSec").hidden) {
    const f = rep("fillSec"), s = f.set, pat = s.pattern, linesFilled = targetsOf($("fillSec")).some(x => lineModeOf(x) === "filled");
    document.querySelectorAll("#fillSec .fillOpt").forEach(e => e.style.display = pat !== "none" || (linesFilled && e.classList.contains("lineFillOpt")) ? "" : "none");
    document.querySelectorAll("#fillSec .pat").forEach(e => { if (!e.classList.contains("pat-" + pat)) e.style.display = "none"; });
    document.querySelectorAll("#fillSec .angOpt").forEach(e => e.style.display = ["concentric", "spiral", "swirl", "stipple"].includes(pat) ? "none" : "");
    document.querySelectorAll("#fillSec .dirOpt").forEach(e => e.style.display = ["concentric", "spiral", "swirl", "stipple", "hilbert"].includes(pat) ? "none" : "");
    $("fillWhich").closest("label").style.display = targetsOf($("fillWhich")).length === 0 || pat === "none" ? "none" : "";
    $("spacingTip").textContent = `Line spacing ${(s.density * pen().penW).toFixed(2)} mm. 1.0 = lines touch (solid), 2.0 = one-width gap.`;
    if (targetsOf($("fillSec")).every(x => x.type === "text" && x.set.tstyle !== "filled")) $("fillSec").hidden = true;
  }
  $("thinRow").hidden = !targetsOf($("linesSec")).some(x => x.set.lineMode === "centre");
  const tx = rep("textSec");
  if (tx.type === "text") {
    const h = tx.set.font.startsWith("h:");
    $("tweightRow").style.visibility = h && tx.set.tstyle !== "single" ? "" : "hidden";
    $("fontDel").hidden = h;
  }
  setDis($("txt").closest("label") || $("txt"), many);
  setDis($("genSec"), many);
  const st = rep("stipSec");
  if (effMode(st) === "image:stipple") {
    const s = st.set, ht = s.sMethod === "halftone", mixed = !ht && s.sDots === "mixed";
    $("sDotsRow").style.visibility = ht ? "hidden" : "";
    $("sSizeRow").hidden = ht || mixed; $("sMinMaxRow").hidden = !(ht || mixed); $("sMixRow").hidden = $("sMixTip").hidden = !mixed;
    $("sPenNote").textContent = `Pen: ${pen().penW} mm (smallest dot)`;
  }
  const m3 = rep("stlSec");
  if (m3.type === "stl") { $("m3edgeRow").hidden = m3.set.m3style !== "edges"; $("m3contRow").hidden = m3.set.m3style !== "contours"; }
  const im = rep("imgSec");
  if (im.type === "image") $("bgRows").hidden = !im.set.bgOn;
  $("linesRevertTip").hidden = !targetsOf($("linesSec")).some(x => x.type === "image" && !x.src.split);
  $("maskPatRows").hidden = !it.set.maskPat || it.set.maskPat === "none";
  $("thrRow").hidden = targetsOf($("inkSec")).every(x => x.type === "image" && !!x.src.split);
  if (im.type === "image") {
    const sp = !!im.src.split, U = splitUnits();
    $("splitOn").checked = sp; $("splitRows").hidden = !sp; $("imgPlain").hidden = sp;
    if (sp) { const S = im.src.split; $("splitTol").value = S.tol; tolLabel(S.tol, S.colours.length); $("splitAuto").hidden = S.tol === Colours.TOL_DEFAULT; }
    // tolerance belongs to one image: off when the selection spans several images
    setDis($("splitRows"), U.length > 1);
    $("inkRows").hidden = !sp || isPaperItem(im);
    if (sp && !isPaperItem(im)) inkUI(im);
    setDis($("inkRows"), many);   // shades and Separate belong to one ink
  }
}
// the selected ink: shade count, its colours with Separate buttons
function inkUI(it) {
  const S = it.src.split, n = it.src.inkCols.length, cap = shadeCap(it), sh = Math.min(+it.set.shades || 1, n);
  for (const o of $("shades").options) { o.disabled = +o.value > n; o.hidden = +o.value > Math.max(n, 1); }
  $("shades").value = String(sh);
  $("shadesNote").textContent = n < 2 ? "One colour in this ink: one pass." :
    `${n} colours in this ink. ${penNameFor(it)} shows about ${cap} shade${cap > 1 ? "s" : ""}${sh > cap ? ": the extra pass may not look darker." : "."}`;
  const box = $("inkCols"); box.innerHTML = "";
  const tot = it.src.inkCols.reduce((a, j) => a + S.colours[j].n, 0) || 1;
  for (const j of it.src.inkCols) {
    const c = S.colours[j], row = document.createElement("div"); row.className = "icrow";
    row.innerHTML = `<span class="sw" style="background:${c.hex}"></span><span>${colourName(c.hex)}</span><span class="lv">${Math.round(c.n / tot * 100)}%</span>`;
    if (n > 1) { const b = document.createElement("button"); b.type = "button"; b.textContent = "Separate"; b.title = "Make this colour its own ink: own item and plate"; b.onclick = () => separateColour(it, j); row.appendChild(b); }
    box.appendChild(row);
  }
}
function notesUI() {
  maskPopUI();
  const it = single();
  const w = items.filter(x => x._err).map(x => `⚠ ${x.name}: ${x._err}`);
  if (it && it._warn) w.unshift("⚠ " + it._warn);
  if (it && it.src.warnings) w.push(...it.src.warnings.map(x => "⚠ " + x));
  $("warns").innerHTML = w.join("<br>");
  if (!it) { for (const id of ["lineNote", "thinNote", "sNote", "m3note", "origSize"]) $(id).textContent = ""; return; }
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
    if (e.closest("#maskPop") && maskTarget) {
      const v = readEl(e); if (e.type === "number" && !isFinite(v)) return;
      maskSet()[e.dataset.k] = v;
      if (e.dataset.k === "maskOn" || e.dataset.k === "maskDraw") renderList();
      maskPopUI(); update(false); return;
    }
    const it = single(), L = formItems(); if (!L.length) return;
    let v = readEl(e);
    if (e.type === "number" && !isFinite(v)) return;
    if (!it) {   // several items: halo to each item (a whole group has one); drawing settings to every item the control fits
      const k = e.dataset.k;
      if (e.closest("#paneHalo")) for (const h of haloTargets(true)) h[k] = v;
      else {
        if (e.id === "font" && v === "__add") { $("fontIn").click(); writeEl(e, lead().set.font); return; }
        for (const x of targetsOf(e)) {
          if (x.type === "stl" && k.startsWith("m3")) stlChange(x, () => { x.set[k] = v; }, false); else x.set[k] = v;
          if (k === "speck" && x.src.splitToken) for (const y of splitMembers(x)) y.set.speck = v;
        }
      }
      if (e.id === "thin") $("thinNum").value = v;
      mixedUI(); refreshLabels(); update(true); return;
    }
    if (e.id === "haloOn" && !v && linkedHalos(it).length) { askUnlink(it); return; }
    if (it.type === "stl" && e.dataset.k.startsWith("m3")) {   // 3D settings: model turns in place; quick render while a slider moves
      stlChange(it, () => { it.set[e.dataset.k] = v; }, e.type === "range");
      refreshLabels();
      if (e.type === "range") {   // live: redraw the quick render every frame while the slider moves; the full render runs on release
        sliderLive = true;
        if (!sliderRaf) sliderRaf = requestAnimationFrame(() => { sliderRaf = 0; if (!sliderLive) return; syncPosFields(); draw(machine()); });
        return;
      }
      update(true); return;
    }
    it.set[e.dataset.k] = v;
    // Ignore specks on a colour-split image works on the whole image (one shared cleanup), so every ink gets it
    if (e.dataset.k === "speck" && it.src.splitToken) for (const x of splitMembers(it)) x.set.speck = v;
    if (e.dataset.k === "maskOn") renderList();
    if (e.id === "thin") $("thinNum").value = v;
    if (e.id === "txt") it.name = textName(v), renderListSoon();
    if (e.id === "font" && v === "__add") { $("fontIn").click(); writeEl(e, it.set.font = it._prevFont || "h:futural"); return; }
    if (e.id === "font") it._prevFont = v;
    refreshLabels();
    update(true);
  });
  if (e.type === "range" && e.dataset.k.startsWith("m3")) e.addEventListener("change", () => { sliderLive = false; const it = single(); if (it && it.type === "stl" && it._draft) { stlChange(it, () => {}, false); update(true); } });
}
// change an STL item's view or settings, keeping the model's centre where it is on the bed
function stlChange(it, fn, draft) {
  const O = originOf(it);
  fn(); it._draft = draft;
  keepOrigin(it, O);
}
// 3D model: Reset view (camera) and Revert to defaults (every 3D setting); both also undo resizing, stretching, rotating and mirroring
function stlReset(keys) {
  const L = formItems().filter(x => x.type === "stl"); if (!L.length) return;
  for (const it of L) stlChange(it, () => { for (const k of keys) it.set[k] = FORM_DEF[k]; const v = it.view; v.sx = v.sy = it.mmPerUnit; v.rot = 0; v.mx = v.my = 1; }, false);
  loadForm(); sectionUI(); update(true);
}
$("m3reset").onclick = () => stlReset(["m3yaw", "m3pitch", "m3persp", "m3crease"]);
$("m3revert").onclick = () => stlReset(Object.keys(FORM_DEF).filter(k => k.startsWith("m3")));
for (const b of document.querySelectorAll("#m3views button")) b.onclick = () => {
  const L = formItems().filter(x => x.type === "stl"); if (!L.length) return;
  for (const it of L) stlChange(it, () => { it.set.m3yaw = +b.dataset.yaw; it.set.m3pitch = +b.dataset.pitch; }, false);
  loadForm(); update(true);
};
$("thinNum").addEventListener("change", () => { const L = targetsOf($("thin")); if (!L.length) return; const v = Math.max(0, Math.min(10, +$("thinNum").value || 0)); for (const x of L) x.set.thin = v; mixedUI(); $("thin").value = v; $("thinNum").value = v; refreshLabels(); update(false); });
for (const [grp, k] of [["lineMode", "lineMode"], ["imgMode", "imgMode"], ["m3style", "m3style"]])
  for (const b of document.querySelectorAll(`#${grp} button`)) b.onclick = () => {
    const L = targetsOf(b); if (!L.length) return;
    for (const it of L) { if (it.type === "stl") stlChange(it, () => { it.set[k] = b.dataset.v; }, false); else it.set[k] = b.dataset.v; }
    for (const o of document.querySelectorAll(`#${grp} button`)) o.setAttribute("aria-pressed", o === b ? "true" : "false");
    mixedUI();
    renderList(); update(true);
  };
let listT = null; function renderListSoon() { clearTimeout(listT); listT = setTimeout(renderList, 250); }
const textName = t => "Text: " + (String(t).split("\n")[0].trim().slice(0, 24) || "(empty)");
// section resets: put the listed settings back to the item type's defaults
const elOfKey = k => KEYED.find(e => e.dataset.k === k && !e.closest("#maskPop"));
function resetKeys(keys) {
  const L = formItems(); if (!L.length) return;
  for (const it of L) {
    const d = { ...FORM_DEF, ...TYPE_DEF[it.type] };
    for (const k of keys) { const e = elOfKey(k) || (k === "lineMode" ? $("lineMode") : null); if (!e || appliesTo(e, it)) it.set[k] = JSON.parse(JSON.stringify(d[k])); }
    if (keys.includes("speck") && it.src.splitToken) for (const x of splitMembers(it)) x.set.speck = it.set.speck;   // shared cleanup on split images
  }
  loadForm(); update(true);
}
const secKeys = (sec, skip = []) => [...$(sec).querySelectorAll("[data-k]")].map(e => e.dataset.k).filter(k => !skip.includes(k));
const HW_KEYS = ["hwBase", "hwSpace", "hwRot", "hwSize", "hwWobble"], TONE_KEYS = ["sContrast", "sGamma", "sBlack", "sWhite", "sIgnore", "sInvert"];
$("textRevert").onclick = () => resetKeys(secKeys("textSec", ["txt"]));
$("hwReset").onclick = () => resetKeys(HW_KEYS);
$("stipRevert").onclick = () => resetKeys(secKeys("stipSec"));
$("toneReset").onclick = () => resetKeys(TONE_KEYS);
$("linesRevert").onclick = () => { const it = lead(); if (!it) return;
  resetKeys([...secKeys("inkSec"), ...secKeys("linesSec"), "lineMode", ...(formItems().some(x => x.type === "image" && !x.src.split) ? ["bgOn", "bgTol", "bgLargest"] : [])]); };
$("hwRoll").onclick = () => { const L = targetsOf($("hwRoll")); if (!L.length) return; for (const x of L) x.set.hwSeed = 1 + Math.floor(Math.random() * 9999); $("hwSeed").value = L.at(-1).set.hwSeed; mixedUI(); update(false); };
$("fillRevert").onclick = () => { const L = targetsOf($("fillSec")); if (!L.length) return;
  for (const it of L) { for (const e of $("fillSec").querySelectorAll("[data-k]")) it.set[e.dataset.k] = FORM_DEF[e.dataset.k]; if (it.type === "text") it.set.pattern = "hatch"; }
  loadForm(); update(false); };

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
    const L = formItems().filter(x => x.type === "text"); if (L.length) { for (const x of L) x.set.font = "u:" + name; fillFonts("u:" + name); mixedUI(); update(false); }
  } catch (err) { $("warns").textContent = "Couldn't read that font: " + err.message; }
};
$("fontDel").onclick = async () => { const it = single(); if (!it || it.set.font.startsWith("h:")) return; const n = it.set.font.slice(2); await TextEngine.removeFont(n);
  for (const x of items) if (x.type === "text" && x.set.font === "u:" + n) x.set.font = "h:futural"; fillFonts(it.set.font); update(false); };

// ---------- pattern generators ----------
for (const [k, T] of Object.entries(Gen.TYPES)) {
  $("gType").add(new Option(T.name, k));
  const b = document.createElement("button"); b.textContent = T.name; b.dataset.gen = k;
  b.onclick = () => { closeMenus(); const it = newItem("gen", T.name); it.set.gType = k; addItem(it); };
  $("genMenu").appendChild(b);
}
function renderGenParams(it) {
  const T = Gen.TYPES[it.set.gType], box = $("genParams"); box.innerHTML = "";
  const rb = document.createElement("button"); rb.type = "button"; rb.className = "randBtn";
  rb.innerHTML = '<svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2.5" y="2.5" width="13" height="13" rx="3"/><g fill="currentColor" stroke="none"><circle cx="6" cy="6" r="1.2"/><circle cx="12" cy="6" r="1.2"/><circle cx="9" cy="9" r="1.2"/><circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/></g></svg>Randomize';
  rb.dataset.tip = "Roll new settings (size stays). Rolls stay under 30 min and one layer of ink with the current pen.";
  rb.onclick = () => { const P = pen(); it.set.gp = Gen.randomize(it.set.gType, it.set.gp, Math.random, { penW: P.penW, speed: P.speed, perLift: 2 * (P.zUp - P.zDraw) / P.lift + P.dwell + 0.3, scale: Math.sqrt(Math.abs(it.view.sx * it.view.sy)) || 1 }); renderGenParams(it); update(true); };
  box.appendChild(rb);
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
  const rv = document.createElement("button"); rv.type = "button"; rv.className = "revert"; rv.textContent = "Revert to defaults";
  rv.onclick = () => { const keep = {}; for (const k of ["size", "w", "h"]) if (it.set.gp[k] !== undefined) keep[k] = it.set.gp[k]; it.set.gp = keep; renderGenParams(it); update(true); };
  box.appendChild(rv);
}
$("gType").onchange = () => { const it = single(); if (!it || it.type !== "gen") return; it.set.gType = $("gType").value; it.set.gp = {}; it.name = Gen.TYPES[it.set.gType].name; renderGenParams(it); renderList(); update(true); centreNew(it); };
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
// colour images (2+ ink colours, at least one of them a real colour, not a grey) split into one item per colour on import
function importSplit(raster) {
  let S = null;
  try { S = Colours.split(splitAnalysis(raster), 0); } catch (e) { console.error(e); }
  const ink = S ? S.colours.filter(c => !c.paper) : [];
  return ink.length >= 2 && ink.some(c => Colours.chroma(c.hex) > 20) ? S : null;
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
  const raster = { lum, rgb, W, H, scaleBack: 1 / k };
  // colour images (2+ ink colours, at least one of them a real colour, not a grey) split into one item per colour
  const S = importSplit(raster);
  if (S) {
    const list = splitItems(raster, f.name, 0, [], S), g = nextGroup++;
    groupNames.set(g, `${stripExt(f.name)} (${list.length} inks)`);
    const M = machine(), b0 = baseBox(list[0]), kk = Math.floor(fitScale(b0.w, b0.h, M) * 1000) / 1000;
    for (const it of list) { it.group = g; it.view.sx = it.view.sy = kk; it.view.cx = M.centre.x; it.view.cy = M.centre.y; items.push(it); }
    sel = new Set(list.map(i => i.id)); selChanged(); update(true);
    return;
  }
  const it = newItem("image", f.name, { raster, baseName: f.name });
  it.mmPerUnit = 25.4 / 96;
  addItem(it, { fit: true });
}

// ---------- colour split for images (Colour Split Plan step 3) ----------
// Stage A (k-means, blend removal) runs once per image on a copy upscaled to ~1600 px (smoother edges); stage B
// (merge to a count, paper, cleanup) runs on each count change. Items of one split share src.splitToken.
function splitAnalysis(r) {
  if (r._A) return r._A;
  const up = Math.max(1, Math.min(4, Math.floor(1600 / Math.max(r.W, r.H))));
  let data = r.rgb, W = r.W, H = r.H;
  if (up > 1) {
    const c0 = document.createElement("canvas"); c0.width = W; c0.height = H;
    c0.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(r.rgb), W, H), 0, 0);
    const c = document.createElement("canvas"); c.width = W * up; c.height = H * up;
    const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(c0, 0, 0, c.width, c.height);
    data = g.getImageData(0, 0, c.width, c.height).data; W = c.width; H = c.height;
  }
  return (r._A = Colours.analyse(data, W, H, up));
}
const stripExt = n => n.replace(/\.(png|jpe?g|webp|gif|bmp)$/i, "");
const labD = (a, b) => { const p = Colours.lab(...hexRgb(a)), q = Colours.lab(...hexRgb(b)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
// tol 0 = default tolerance. old = the items being replaced: each new ink keeps the settings of the nearest old one.
// One item per ink (Colours.inks): colours of one hue are shades of one pen. List order = plot order: lightest first.
function splitItems(r, name, tol, old = [], S = null) {
  S = S || Colours.split(splitAnalysis(r), tol);
  const token = {};
  return Colours.inks(S).map(ink => makeInkItem(r, name, S, token, ink.cols, old));
}
function inkName(name, S, cols) {
  const main = cols.reduce((b, j) => S.colours[j].n > S.colours[b].n ? j : b, cols[0]);
  // the colour around the image's border is the background (paper, hidden by default)
  if (cols.every(j => S.colours[j].paper) && cols.some(j => S.colours[j].bg)) return `${stripExt(name)} – Background`;
  return `${stripExt(name)} – ${colourName(S.colours[main].hex)}${cols.every(j => S.colours[j].paper) ? " (paper)" : ""}`;
}
// a name the user typed (not the automatic one) is kept through rebuilds, Separate and Shade of
const customName = it => it.src.split && it.src.inkCols ? it.name !== inkName(it.src.baseName || it.name, it.src.split, it.src.inkCols) : false;
function makeInkItem(r, name, S, token, cols, old = []) {
  const main = cols.reduce((b, j) => S.colours[j].n > S.colours[b].n ? j : b, cols[0]), c = S.colours[main];
  const it = newItem("image", inkName(name, S, cols), { raster: r, split: S, inkCols: cols, splitToken: token, baseName: name });
  it.mmPerUnit = 25.4 / 96; it.origColour = c.hex; it.visible = !cols.every(j => S.colours[j].paper);
  const m = old.length ? old.reduce((b, o) => labD(o.origColour, c.hex) < labD(b.origColour, c.hex) ? o : b) : null;
  if (m) { it.set = JSON.parse(JSON.stringify(m.set)); if (m.src.split && labD(m.origColour, c.hex) < 20) { it.visible = m.visible; it.colour = m.colour; it.locked = m.locked; if (customName(m)) it.name = m.name; } }
  it.set.imgMode = "trace";
  const cap = Math.min(cols.length, 3);
  it.set.shades = String(m && m.src.split ? Math.min(cap, Math.max(1, +m.set.shades || 1)) : Math.min(cap, shadeCap(it)));
  return it;
}
function inkGroupName(it) {
  const g = it.group; if (g == null) return;
  const n = items.filter(x => x.group === g).length, cur = groupNames.get(g);
  if (!cur || /\(\d+ (colours|inks)\)$/.test(cur)) groupNames.set(g, `${stripExt(it.src.baseName || it.name)} (${n} inks)`);
}
// Separate: one colour of an ink becomes its own ink (own item, own plate)
function separateColour(it, j) {
  const S = it.src.split, rest = it.src.inkCols.filter(q => q !== j);
  if (!rest.length) return;
  const name = it.src.baseName || it.name, own = customName(it);
  const lone = makeInkItem(it.src.raster, name, S, it.src.splitToken, [j], [it]);
  lone.name = inkName(name, S, [j]);
  lone.visible = true; lone.colour = null; lone.group = it.group; lone.view = { ...it.view };
  lone.set.shades = "1";
  it.src = { ...it.src, inkCols: rest }; it._c = {};
  const main = rest.reduce((b, q) => S.colours[q].n > S.colours[b].n ? q : b, rest[0]);
  it.origColour = S.colours[main].hex; if (!own) it.name = inkName(name, S, rest);
  it.set.shades = String(Math.max(1, Math.min(+it.set.shades || 1, rest.length)));
  // darker colour goes above in the list (plots later)
  const at = items.indexOf(it);
  items.splice(Colours.lab(...hexRgb(S.colours[j].hex))[0] < inkL(it) ? at + 1 : at, 0, lone);
  inkGroupName(it); sel = new Set([lone.id]); selChanged(); update(true);
}
// Shade of: an ink joins another ink as shades of the same pen
function joinInk(it, target) {
  const S = target.src.split, cols = [...target.src.inkCols, ...it.src.inkCols].sort((a, b) => Colours.lab(...hexRgb(S.colours[b].hex))[0] - Colours.lab(...hexRgb(S.colours[a].hex))[0]);
  const own = customName(target);
  target.src = { ...target.src, inkCols: cols }; target._c = {};
  if (!own) target.name = inkName(target.src.baseName || target.name, S, cols); target.visible = true;
  target.set.shades = String(Math.min(cols.length, 3, Math.max(+target.set.shades || 1, shadeCap(target))));
  items = items.filter(x => x !== it);
  inkGroupName(target); sel = new Set([target.id]); closePicker(); selChanged(); update(true);
}
// tol: null = split off (one item traced on brightness), 0 = default tolerance, n = that tolerance (Lab ΔE)
// selectAll: keep every new item selected (the tolerance was changed from a group or multi-selection)
function resplit(it, tol, selectAll = false, fresh = false) {
  const tok = it.src.splitToken, old = tok ? items.filter(x => x.src.splitToken === tok) : [it];
  const at = Math.min(...old.map(x => items.indexOf(x))), view = { ...it.view }, name = it.src.baseName || it.name;
  const g0 = old.every(x => x.group != null && x.group === old[0].group) ? old[0].group : null;
  let list;
  if (tol === null) {
    const one = newItem("image", name, { raster: it.src.raster, baseName: name });
    one.mmPerUnit = 25.4 / 96; one.set = JSON.parse(JSON.stringify(it.set)); one.set.imgMode = "trace";
    list = [one];
  } else list = splitItems(it.src.raster, name, tol, fresh ? [] : old);
  items = items.filter(x => !old.includes(x));
  // halo sets that held any of the old inks now hold all the new ones
  const oldIds = old.map(x => x.id);
  for (const h of haloSets) if (h.ids.some(id => oldIds.includes(id))) h.ids = [...h.ids.filter(id => !oldIds.includes(id)), ...list.map(x => x.id)];
  pruneHalos();
  const g = list.length > 1 ? (g0 ?? nextGroup++) : null;
  if (g != null && (!groupNames.has(g) || /\(\d+ (colours|inks)\)$/.test(groupNames.get(g)))) groupNames.set(g, `${stripExt(name)} (${list.length} inks)`);
  for (const x of list) { x.view = { ...view }; x.group = g; }
  items.splice(at, 0, ...list);
  // keep one item selected (the same colour, or the nearest) so the Image settings stay in view
  const keep = list.length > 1 && it.src.split ? list.reduce((b, x) => labD(x.origColour, it.origColour) < labD(b.origColour, it.origColour) ? x : b) : list[list.length - 1];
  sel = new Set(selectAll ? [...[...sel].filter(id => byId(id)), ...list.map(x => x.id)] : [keep.id]); selChanged(); update(true);
  return list;
}
// split on/off works on every image in the selection; tolerance only when the selection is one image
$("splitOn").onchange = () => {
  const U = splitUnits(), on = $("splitOn").checked; if (!U.length) return;
  if (!multi()) { resplit(U[0], on ? 0 : null); return; }
  const keep = selItems().filter(x => x.type !== "image").map(x => x.id), made = [];
  for (const it of U) if (on !== !!it.src.split) made.push(...resplit(it, on ? 0 : null, true)); else made.push(...items.filter(x => x === it || (it.src.splitToken && x.src.splitToken === it.src.splitToken)));
  sel = new Set([...keep, ...made.map(x => x.id)]); selChanged(); update(true);
};
// Tolerance: how far apart (by eye, Lab ΔE) two colours must be to stay separate. Lower = more colours.
// While dragging, the colour count comes from the cheap merge step (no cleanup or tracing).
function tolLabel(t, n) { $("splitTolVal").textContent = `${t} → ${n} colour${n === 1 ? "" : "s"}`; }
$("splitTol").oninput = () => { const U = splitUnits(), it = U[0]; if (U.length !== 1 || !it.src.split) return; const t = +$("splitTol").value; tolLabel(t, Colours.countAt(splitAnalysis(it.src.raster), t)); };
$("splitTol").onchange = () => { const U = splitUnits(), it = U[0]; if (U.length !== 1 || !it.src.split) return; const t = +$("splitTol").value; resplit(it, t === Colours.TOL_DEFAULT ? 0 : t, multi()); };
$("splitAuto").onclick = () => { const U = splitUnits(), it = U[0]; if (U.length === 1 && it.src.split) resplit(it, 0, multi()); };
function loadSvgText(text, name) {
  let b;
  try { b = svgBase(text); } catch (e) { $("warns").textContent = e.message; return; }
  // one item per ink colour, as a group (paper colours stay as paper in every colour)
  // weight = how much ink a colour puts down (outline length of its shapes), so a few tinted specks don't count as a colour
  const thr = FORM_DEF.thr / 100, cols = new Map();
  const inkLen = sh => { let L = 0; for (const r of sh.rings) for (let i = 1; i < r.pts.length; i++) L += Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].y - r.pts[i - 1].y); return L || 1e-6; };
  for (const sh of b.base) {
    const L = inkLen(sh);
    if (sh.fillLum != null && sh.fillLum < thr && sh.fillHex) cols.set(sh.fillHex, (cols.get(sh.fillHex) || 0) + L);
    if (sh.strokeLum != null && sh.strokeLum < thr && sh.strokeHex) cols.set(sh.strokeHex, (cols.get(sh.strokeHex) || 0) + L);
  }
  // shared merge rules (colours.js): near-blacks are one black, close colours join the bigger one, colours under 8% of the ink fold in
  const toCentre = Colours.mergeSvg(cols);
  if (new Set(toCentre.values()).size < cols.size) {
    b.base = b.base.map(sh => ({ ...sh, fillHex: toCentre.get(sh.fillHex) || sh.fillHex, strokeHex: toCentre.get(sh.strokeHex) || sh.strokeHex }));
    const merged = new Map();
    for (const [hex, n] of cols) merged.set(toCentre.get(hex), (merged.get(toCentre.get(hex)) || 0) + n);
    cols.clear(); for (const [h, n] of merged) cols.set(h, n);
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
// Reset: the selected items back to how they were imported (whole image for a colour-split ink): drawing settings,
// colour split, preview colours, hidden paper colours, halos (own and shared) and masks. Size and position stay.
function resetImported() {
  const L = selItems(); if (!L.length) return;
  const units = [], seen = new Set();
  for (const it of L) { const k = it.src.splitToken || it; if (!seen.has(k)) { seen.add(k); units.push(it); } }
  const done = [];
  for (const it of units) {
    const mem = it.src.splitToken ? items.filter(x => x.src.splitToken === it.src.splitToken) : [it], ids = mem.map(x => x.id);
    for (const h of haloSets) h.ids = h.ids.filter(id => !ids.includes(id));
    haloSets = haloSets.filter(h => h.ids.length >= 2);
    const g = mem[0].group; if (g != null && mem.every(x => x.group === g)) groupMasks.delete(g);
    for (const x of mem) {
      const keep = { txt: x.set.txt, gType: x.set.gType };
      x.set = JSON.parse(JSON.stringify({ ...FORM_DEF, ...TYPE_DEF[x.type] })); x.set.gp = {};
      if (x.type === "text") x.set.txt = keep.txt;
      if (x.type === "gen") x.set.gType = keep.gType;
      x.colour = null; x.visible = true;
    }
    if (it.type === "image") {
      const S = importSplit(it.src.raster);
      if (S) { done.push(...resplit(it, 0, true, true)); continue; }
      if (it.src.split) { done.push(...resplit(it, null, true)); continue; }
    }
    done.push(...mem);
  }
  pruneHalos();
  sel = new Set(done.filter(x => items.includes(x)).map(x => x.id)); selChanged(); update(true);
  flashNote("Back to how it was imported (size and position kept). Ctrl+Z undoes it.");
}
$("resetAll").onclick = resetImported;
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
  const gmap = new Map(), tmap = new Map(), copies = [];
  for (const it of L) { const c = cloneItem(it); c.view.cx += 5; c.view.cy -= 5;
    if (it.src.splitToken) { if (!tmap.has(it.src.splitToken)) tmap.set(it.src.splitToken, {}); c.src = { ...it.src, splitToken: tmap.get(it.src.splitToken) }; }
    if (it.group != null) { if (!gmap.has(it.group)) { const g = nextGroup++; gmap.set(it.group, g); groupNames.set(g, (groupNames.get(it.group) || "Group") + " copy"); if (groupMasks.has(it.group)) groupMasks.set(g, { ...groupMasks.get(it.group) }); } c.group = gmap.get(it.group); }
    copies.push(c); }
  // halo sets made only of copied items come along
  const idm = new Map(L.map((it, k) => [it.id, copies[k].id]));
  for (const h of [...haloSets]) if (h.ids.every(id => idm.has(id))) haloSets.push({ ids: h.ids.map(id => idm.get(id)), s: { ...h.s }, _c: {} });
  items.push(...copies); sel = new Set(copies.map(c => c.id)); selChanged(); update(true);
}
function deleteSel() { if (!sel.size) return; items = items.filter(i => !sel.has(i.id)); pruneGroups(); sel.clear(); selChanged(); update(false); commitNow(); }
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
function ungroup() { for (const it of selItems()) it.group = null; pruneGroups(); selChanged(); update(false); }
$("grpBtn").onclick = group; $("ungrpBtn").onclick = ungroup; $("dupBtn").onclick = duplicate; $("delBtn").onclick = deleteSel;

// ---------- export ----------
function exportUI() {
  const M = machine();
  $("expWarn").textContent = M.bedW !== 180 || M.bedH !== 180 ? "The built-in template is A1 mini start and end code (180 × 180 bed). Another printer needs its own template: check the file before sending." : "";
  const blocked = !!window.__exportBlocked && result.strokes.length > 0;
  $("exportBtn").disabled = !result.strokes.length;
  $("exportBtn").classList.toggle("blocked", blocked);
  const nPl = result.strokes.length ? plateList().length : 0;
  planUI();
  $("exportBtn").dataset.tip = !items.length ? "Load a drawing to export" : window.__exportBlocked ? "Part of the drawing is outside the plotting area" : nPl > 1 ? `Build the file for Bambu Studio: ${nPl} plates, one per pen and colour` : "Build the file for Bambu Studio";
  $("exportBtn").dataset.tipPos = "below";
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
// plates: one per pen and colour, in list order (lightest first for colour splits). Same pen and same colour share a plate.
function plateList() {
  const plates = [], byKey = new Map();
  for (const part of result.parts) {
    if (!part.strokes.length) continue;
    const it = part.it, col = itemColour(it).toLowerCase(), key = penKeyOf(it) + "|" + col;
    let pl = byKey.get(key);
    if (!pl) { const tip = tipFor(it); pl = { key, items: [], strokes: [], pen: penFor(it), tip, area: areaFor(tip), colour: col, penName: penNameFor(it) }; byKey.set(key, pl); plates.push(pl); }
    pl.items.push(it); pl.strokes.push(...part.strokes);
  }
  plates.forEach((pl, i) => { pl.name = plates.length > 1 ? `${i + 1} ${colourName(pl.colour)} - ${pl.penName}` : baseName(); });
  return plates;
}
function exportOptions() {
  const M = machine();
  // a tap dot is a 2-point stroke on one spot
  return { title: "A1 Plotter export", machine: { centre: M.centre, offX: M.machOffX, offY: M.machOffY, area: M.area },
    print: { placement: $("placement").checked }, plates: plateList() };
}
// ---------- plot plan: what the export will do, as a live chip and a dialog before export ----------
// Shown when there's something to explain: 2+ plates, shade passes or a mask. Tips the user turned off are kept in
// localStorage; Display options → Show all tips again brings them all back.
const TIPS_KEY = "a1plotter-tips-off";
const tipsOff = () => { try { return new Set(JSON.parse(localStorage.getItem(TIPS_KEY) || "[]")); } catch (e) { return new Set(); } };
const tipOff = k => tipsOff().has(k);
function setTipOff(k, off) { const t = tipsOff(); off ? t.add(k) : t.delete(k); try { localStorage.setItem(TIPS_KEY, JSON.stringify([...t])); } catch (e) {} tipsUI(); }
function tipsUI() { const n = tipsOff().size; $("tipsReset").disabled = !n; $("tipsNote").textContent = n ? `${n} tip${n > 1 ? "s" : ""} turned off. This brings them back.` : "No tips turned off."; }
$("tipsReset").onclick = () => { try { localStorage.removeItem(TIPS_KEY); } catch (e) {} tipsUI(); };
function plotPlan() {
  if (!result.strokes.length) return null;
  const M = machine(), start = { x: M.centre.x - M.offX, y: M.centre.y - M.offY };
  const plates = plateList().map(pl => {
    const passes = pl.strokes.reduce((m, st) => Math.max(m, st.pass || 1), 1);
    const sec = Fill.stats(pl.strokes, pl.pen, start).seconds + 90;
    return { ...pl, passes, sec };
  });
  const masks = items.filter(it => it.visible && it.set.maskOn);
  const maxPasses = Math.max(...plates.map(p => p.passes));
  return { plates, masks, maxPasses, needed: plates.length > 1 || maxPasses > 1 || masks.length > 0 };
}
const passWords = n => n === 1 ? "1 pass" : n === 2 ? "2 passes: the darker part gets a second pass, crossing the first" : `${n} passes: darker parts get more passes, each crossing the last`;
function planUI() {
  const P = plotPlan(), chip = $("planChip");
  if (!P || !P.needed) { chip.hidden = true; return; }
  chip.hidden = false;
  $("planLab").textContent = `${P.plates.length} plate${P.plates.length > 1 ? "s" : ""}` + (P.maxPasses > 1 ? ` · ${P.maxPasses} passes` : "") + (P.masks.length ? " · mask" : "");
  chip.dataset.tip = P.plates.map((p, i) => `${i + 1}. ${colourName(p.colour)}, ${p.penName}: ${p.passes} pass${p.passes > 1 ? "es" : ""}`).join("  ·  ") + "  (click for the full plan)";
}
let planResolve = null;
function openPlan(forExport) {
  const P = plotPlan(); if (!P) return Promise.resolve(true);
  const ol = $("planList"); ol.innerHTML = "";
  for (const p of P.plates) {
    const li = document.createElement("li"), mins = Math.max(1, Math.round(p.sec / 60));
    li.innerHTML = `<span class="sw" style="background:${p.colour}"></span><b>${colourName(p.colour)}</b> with ${p.penName}<span class="sub">${passWords(p.passes)} · about ${mins} min</span>`;
    ol.appendChild(li);
  }
  const how = [];
  if (P.plates.length > 1) how.push("In Bambu Studio, use Print plate on each plate in this order. Swap the pen between plates and keep the paper where it is.");
  else how.push("One plate: open the file in Bambu Studio and Send.");
  if (P.maxPasses > 1) how.push("Extra passes use the same pen, one after another on the same plate: no pen swap.");
  if (P.masks.length) how.push(`${P.masks.length > 1 ? P.masks.length + " masks trim" : "A mask trims"} the drawing below ${P.masks.length > 1 ? "them" : "it"}${P.masks.some(m => !m.set.maskDraw) ? "; a mask that isn't drawn plots nothing itself" : ""}.`);
  $("planHow").textContent = how.join(" ");
  $("planTitle").textContent = `Your plot: ${P.plates.length} plate${P.plates.length > 1 ? "s" : ""}`;
  $("planSkipRow").hidden = !forExport; $("planSkip").checked = false;
  $("planBack").textContent = forExport ? "Go back" : "Close"; $("planGo").hidden = !forExport;
  $("planDlg").showModal();
  return new Promise(res => { planResolve = res; });
}
function closePlan(ok) { if ($("planSkip").checked && ok) setTipOff("exportPlan", true); $("planDlg").close(); const r = planResolve; planResolve = null; if (r) r(ok); }
$("planGo").onclick = () => closePlan(true);
$("planBack").onclick = $("planClose").onclick = () => closePlan(false);
$("planDlg").addEventListener("cancel", () => { const r = planResolve; planResolve = null; if (r) r(false); });
$("planChip").onclick = () => { closeMenus(); openPlan(false); };

// short-lived note under the top bar; editing clears it too
let noteT = null;
function flashNote(msg, ms = 5000) { $("expNote").textContent = msg; clearTimeout(noteT); noteT = setTimeout(() => { $("expNote").textContent = ""; }, ms); }
let exportAck = 0;
$("exportBtn").onclick = async () => {
  clearTimeout(pending); compute();
  if (!result.strokes.length) return;
  if (window.__exportBlocked) { flashNote("Part of the drawing is outside the plotting area (shown in red). Move or shrink it to export."); return; }
  // over a practical limit: the first click explains, a second click within 20 s exports anyway
  if (plotChecks.last.warn && !(exportAck && Date.now() - exportAck < 20000)) { exportAck = Date.now(); flashNote(plotChecks.last.text + " Press Export again to export anyway.", 20000); return; }
  exportAck = 0;
  const plan = plotPlan();
  if (plan && plan.needed && !tipOff("exportPlan") && !(await openPlan(true))) return;
  const btn = $("exportBtn"); btn.disabled = true; $("exportLab").textContent = "Building…";
  $("expWarn").textContent = "";
  try {
    const opts = exportOptions(), fname = baseName() + ".gcode.3mf";
    const { blob, plates } = await Export.build(opts, thumbPng);
    download(blob, fname);
    $("exportLab").textContent = "Export .gcode.3mf"; exportUI();
    if (plates.length === 1) { const s = plates[0].stats; flashNote(`Saved ${fname} (${(blob.size / 1024).toFixed(0)} KB): ${s.lifts.toLocaleString()} pen lifts, about ${Math.max(1, Math.round(s.tTotal / 60))} min including homing.`, 8000); }
    else flashNote(`Saved ${fname}: ${plates.length} plates. ${opts.plates.map((p, i) => `${p.name} (~${Math.max(1, Math.round(plates[i].stats.tTotal / 60))} min)`).join(", ")}. In Studio: Print plate on each one in order, swap pens between, keep the paper in place.`, 15000);
  } catch (e) {
    $("exportLab").textContent = "Export .gcode.3mf"; exportUI();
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
// orbit mode (double-click a 3D model): a drag on it orbits instead of moving it; Esc or a click off it ends the mode
let orbitId = null;
const orbitItem = () => { const it = single(); return it && it.id === orbitId && it.type === "stl" && !it.locked ? it : null; };
function orbitRing(it) { const b = itemBox(it); return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, r: Math.max(Math.hypot(b.w, b.h) / 2, 14 / vp.k) }; }
const inRing = (it, p) => { const R = orbitRing(it); return Math.hypot(p.x - R.x, p.y - R.y) <= R.r; };
function hitHandle(e) {
  if (!sel.size || !vp || selItems().some(i => i.locked) || orbitItem()) return null;
  const B = selBox(), p = toBed(e), tol = 8 / vp.k, R = 26 / vp.k;
  for (const id in HANDLES) { const h = handlePos(B, id); if (Math.abs(p.x - h.x) <= tol && Math.abs(p.y - h.y) <= tol) return id; }
  // just outside a corner: rotate
  for (const id of ["nw", "ne", "se", "sw"]) {
    const h = handlePos(B, id), [u, v] = HANDLES[id], dx = (p.x - h.x) * (u ? 1 : -1), dy = (p.y - h.y) * (v ? 1 : -1);
    if ((dx > 0 || dy > 0) && dx > -tol && dy > -tol && Math.hypot(Math.max(0, dx), Math.max(0, dy)) <= R) { rotCorner = id; return "rot"; }
  }
  return null;
}
const svgCursor = (d, fb) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke-linecap='round' stroke-linejoin='round'><g stroke='#000' stroke-width='4'>${d}</g><g stroke='#fff' stroke-width='1.8'>${d}</g></svg>`)}") 12 12, ${fb}`;
const ROT_PATH = "M8 7.5L8 4.5L2 10L8 15.5L8 12.5A11.5 11.5 0 0 1 19.5 24L16.5 24L22 30L27.5 24L24.5 24A16.5 16.5 0 0 0 8 7.5Z";
const rotCursor = deg => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 32 32'><g transform='rotate(${deg} 16 16)'><path d='${ROT_PATH}' fill='#fff' stroke='#fff' stroke-width='3' stroke-linejoin='round'/><path d='${ROT_PATH}' fill='#000'/></g></svg>`)}") 10 10, alias`;
const ROT_CURSOR = { ne: rotCursor(0), se: rotCursor(90), sw: rotCursor(180), nw: rotCursor(270) };
let rotCorner = "ne";
const CURSOR = { move: "move", nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
  orbit: svgCursor("<circle cx='12' cy='12' r='8'/><ellipse cx='12' cy='12' rx='8' ry='3'/>", "move") };
// turn items by a degrees about P; each item's own origin goes round P, so a single item turns about its centre
function rotateBy(L, a, P, O0) {
  const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180);
  for (const it of L) {
    const O = O0.get(it.id), dx = O.x - P.x, dy = O.y - P.y;
    it.view.rot = ((it.view.rot + a) % 360 + 360) % 360;
    keepOrigin(it, { x: P.x + dx * c - dy * s, y: P.y + dx * s + dy * c });
  }
}
cv.addEventListener("pointerdown", e => {
  const a = document.activeElement; if (a && a !== document.body) a.blur();
  closePicker(); closeMenus();
  if (e.button === 2) return;   // right button: the context menu handles selection, no drag
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touches.size === 2) { startPinch(); return; }
  if (touches.size > 2) return;
  if (tool === "pan" || spaceDown || e.button === 1) { cv.setPointerCapture(e.pointerId); panDrag = { x: e.clientX, y: e.clientY, px: view.px, py: view.py }; cv.style.cursor = "grabbing"; return; }
  const p = toBed(e);
  if (orbitItem() && !inRing(orbitItem(), p)) { orbitId = null; draw(machine()); }   // a click off the model ends orbit mode, then acts as usual
  const hit = itemAt(p), ob = orbitItem() || (e.altKey && hit && hit.type === "stl" ? hit : null);
  if (ob) {
    if (!(sel.size === 1 && sel.has(ob.id))) { sel = new Set([ob.id]); selChanged(); }
    cv.setPointerCapture(e.pointerId);
    drag = { h: "orbit", it: ob, x0: e.clientX, y0: e.clientY, yaw0: ob.set.m3yaw, pitch0: ob.set.m3pitch, O: originOf(ob), v0: new Map([[ob.id, { ...ob.view }]]), moved: false, raf: 0 };
    return;
  }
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
  if (h === "rot") { const B = drag.B0, one = single(); drag.pivot = one && one.type === "stl" ? originOf(one) : { x: (B.x0 + B.x1) / 2, y: (B.y0 + B.y1) / 2 }; drag.O0 = new Map(selItems().map(it => [it.id, originOf(it)])); drag.a0 = Math.atan2(p.y - drag.pivot.y, p.x - drag.pivot.x); }
});
cv.addEventListener("pointermove", e => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  cursorUI(e);
  if (pinch) { movePinch(); return; }
  if (panDrag) { view.px = panDrag.px + e.clientX - panDrag.x; view.py = panDrag.py + e.clientY - panDrag.y; draw(machine()); return; }
  if (tool === "pan" || spaceDown) { cv.style.cursor = "grab"; if (!drag) return; }
  if (!drag) {
    const pb = toBed(e), ob = orbitItem(); let h = null;
    if (ob) h = inRing(ob, pb) ? "orbit" : null;
    else { h = hitHandle(e); if (!h) { const it = itemAt(pb); h = it ? (e.altKey && it.type === "stl" ? "orbit" : "move") : null; } }
    cv.style.cursor = h === "rot" ? ROT_CURSOR[rotCorner] : h ? CURSOR[h] : "default"; return;
  }
  if (drag.h === "orbit") {     // left-right orbits, up-down tilts; Shift snaps to 15°; quick render while moving
    const it = drag.it, dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    drag.moved = true;
    let yaw = drag.yaw0 + dx * 0.5, pitch = drag.pitch0 + dy * 0.5;
    if (e.shiftKey) { yaw = Math.round(yaw / 15) * 15; pitch = Math.round(pitch / 15) * 15; }
    yaw = Math.round(((yaw + 180) % 360 + 360) % 360 - 180); pitch = Math.round(Math.max(-90, Math.min(90, pitch)));
    if (it._draft && yaw === it.set.m3yaw && pitch === it.set.m3pitch) return;
    it.set.m3yaw = yaw; it.set.m3pitch = pitch; $("m3yaw").value = yaw; $("m3pitch").value = pitch; refreshLabels();
    if (!drag.raf) drag.raf = requestAnimationFrame(() => { if (!drag || drag.h !== "orbit") return; drag.raf = 0; it._draft = true; keepOrigin(it, drag.O); syncPosFields(); draw(machine()); });
    return;
  }
  const p = toBed(e), { h, p0, v0, B0 } = drag;
  if (Math.hypot(p.x - p0.x, p.y - p0.y) > 0.01) drag.moved = true;
  const L = selItems();
  for (const it of L) Object.assign(it.view, v0.get(it.id));
  if (h === "move") moveBy(L, p.x - p0.x, p.y - p0.y);
  else if (h === "rot") {
    let a = (Math.atan2(p.y - drag.pivot.y, p.x - drag.pivot.x) - drag.a0) * 180 / Math.PI;
    const r0 = v0.get(L[0].id).rot;
    if (e.shiftKey) a = Math.round((r0 + a) / 15) * 15 - r0;
    rotateBy(L, a, drag.pivot, drag.O0);
    const r = cv.getBoundingClientRect(), d = ((Math.round(a) + 540) % 360) - 180;
    drag.label = { x: e.clientX - r.left, y: e.clientY - r.top, t: L.length === 1 ? Math.round(L[0].view.rot) % 360 + "°" : (d > 0 ? "+" : "") + d + "°" };
  }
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
const endDrag = e => {
  if (e && e.pointerId != null) touches.delete(e.pointerId);
  if (pinch) { if (touches.size < 2) pinch = null; return; }
  if (panDrag) { panDrag = null; cv.style.cursor = tool === "pan" || spaceDown ? "grab" : "default"; return; }
  if (!drag) return;
  if (drag.h === "orbit") { const it = drag.it, O = drag.O; cancelAnimationFrame(drag.raf); const moved = drag.moved; drag = null; if (moved) { it._draft = false; keepOrigin(it, O); update(true); } else draw(machine()); return; }
  const moved = drag.moved; drag = null; if (moved) update(true); else draw(machine()); };
cv.addEventListener("dblclick", e => {
  if (tool === "pan" || spaceDown || !vp) return;
  const it = itemAt(toBed(e)); if (!it || it.type !== "stl") return;
  sel = new Set([it.id]); orbitId = it.id; selChanged(); cv.style.cursor = CURSOR.orbit;
});
cv.addEventListener("pointerup", endDrag);
cv.addEventListener("pointercancel", endDrag);
cv.addEventListener("pointerleave", () => { $("cursorXY").textContent = ""; clearTimeout(reachT); reachT = null; $("reachTip").hidden = true; });

// ---------- global settings ----------
$("preset").onchange = () => { applyPreset(); savePen(); update(false); };
// Pen: Revert to preset puts back the selected pen's own values (keeps the pen)
$("penRevert").onclick = () => { applyPreset(); update(false); };
$("penW").addEventListener("input", penUI);
for (const id of ["penW", "speed", "accel", "dwell", "lift", "tipX", "tipY", "bedW", "bedH", "offX", "offY", "margin", "clear", "showTravel"]) $(id).addEventListener("input", () => update(false));
for (const id of ["placement"]) $(id).addEventListener("input", () => { $("expNote").textContent = ""; exportUI(); });
const GLOBAL_IDS = [...document.querySelectorAll("#penSec input, #penSec select, #machSec input, #machSec select, #expSec input, #expSec select")];
const DEFAULTS = {};
for (const sec of ["machSec", "expSec"]) DEFAULTS[sec] = [...document.querySelectorAll(`#${sec} input, #${sec} select`)].map(e => [e, readEl(e)]);
for (const b of document.querySelectorAll("[data-revert]")) b.onclick = () => { for (const [e, v] of DEFAULTS[b.dataset.revert]) writeEl(e, v); update(false); };

// ---------- undo / redo ----------
// A snapshot holds every item (settings and placement copied, source data shared), the selection and the global settings.
const HIST_MAX = 100;
let undoStack = [], redoStack = [], curSnap = null, commitT = null, restoring = false;
function snap() {
  return { items: items.map(it => ({ ...it, view: { ...it.view }, set: JSON.parse(JSON.stringify(it.set)) })), sel: [...sel], groupNames: new Map(groupNames), groupMasks: new Map([...groupMasks].map(([k, v]) => [k, { ...v }])), haloSets: haloSets.map(h => ({ ids: [...h.ids], s: { ...h.s } })),
           globals: GLOBAL_IDS.map(e => readEl(e)) };
}
const snapKey = s => JSON.stringify([s.items.map(it => [it.id, it.type, it.name, it.visible, it.locked, it.colour, it.group, it.view, it.set]), s.globals, [...s.groupNames], [...s.groupMasks], (s.haloSets || []).map(h => [h.ids, h.s])]);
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
  groupMasks.clear(); for (const [k, v] of s.groupMasks || []) groupMasks.set(k, { ...v });
  haloSets = (s.haloSets || []).map(h => ({ ids: [...h.ids], s: { ...h.s }, _c: {} }));
  GLOBAL_IDS.forEach((e, i) => writeEl(e, s.globals[i]));
  savePen();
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
  if (e.key === "Escape" && anyMenuOpen()) { closeMenus(); return; }
  if (isField(e.target)) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === " " && !spaceDown) { e.preventDefault(); spaceDown = true; cv.style.cursor = "grab"; return; }
  if (mod && k === "o") { e.preventDefault(); $("fileIn").click(); return; }
  if (!mod && !e.altKey) {
    if (k === "v") return setTool("sel");
    if (k === "h") return setTool("pan");
    if (k === "t") { e.preventDefault(); return $("addText").click(); }
    if (k === "+" || k === "=") return zoomBy(1.25);
    if (k === "-" || k === "_") return zoomBy(0.8);
    if (k === "0") return zoomFit();
    if (k === "o") { e.preventDefault(); if (!e.repeat && !origHold) setOrig(true, true); return; }
  }
  if ((e.key === "Delete" || e.key === "Backspace") && sel.size && !mod) { e.preventDefault(); deleteSel(); }
  else if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && ((k === "z" && e.shiftKey) || k === "y")) { e.preventDefault(); redo(); }
  else if (mod && k === "d") { e.preventDefault(); duplicate(); }
  else if (mod && k === "g") { e.preventDefault(); e.shiftKey ? ungroup() : group(); }
  else if (mod && k === "a") { e.preventDefault(); sel = new Set(items.filter(i => i.visible && !i.locked).map(i => i.id)); selChanged(); }
  else if (e.key === "Escape" && orbitItem()) { orbitId = null; draw(machine()); }
  else if (e.key === "Escape" && sel.size) { sel.clear(); selChanged(); }
  else if (e.key.startsWith("Arrow") && sel.size && !selItems().some(i => i.locked)) {
    e.preventDefault(); const d = e.shiftKey ? 5 : 0.5;
    moveBy(selItems(), e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowDown" ? -d : e.key === "ArrowUp" ? d : 0);
    update(true);
  }
});

// ---------- view: tools, zoom, pan, pinch, cursor readout ----------
let tool = "sel", spaceDown = false, panDrag = null, pinch = null;
const touches = new Map();
function setTool(t) { tool = t; $("toolSel").classList.toggle("on", t === "sel"); $("toolPan").classList.toggle("on", t === "pan"); cv.style.cursor = t === "pan" ? "grab" : "default"; }
$("toolSel").onclick = () => setTool("sel");
$("toolPan").onclick = () => setTool("pan");
document.addEventListener("keyup", e => { if (e.key.toLowerCase() === "o" && origHold) setOrig(false, true); });
window.addEventListener("blur", () => { if (origHold) setOrig(false, true); });
document.addEventListener("keyup", e => { if (e.key === " ") { spaceDown = false; if (!panDrag) cv.style.cursor = tool === "pan" ? "grab" : "default"; } });
function zoomUI() { $("zoomLab").textContent = Math.round(view.z * 100) + "%"; }
function zoomAt(sx, sy, f) {
  const M = machine(), W = cv.clientWidth, H = cv.clientHeight, L0 = layout(M, W, H);
  const p = { x: (sx - L0.ox) / L0.k, y: (L0.oy - sy) / L0.k };
  view.z = Math.max(0.5, Math.min(25, view.z * f));
  const L1 = layout(M, W, H);
  view.px += sx - (L1.ox + p.x * L1.k); view.py += sy - (L1.oy - p.y * L1.k);
  zoomUI(); draw(M);
}
function zoomBy(f) { zoomAt(cv.clientWidth / 2, cv.clientHeight / 2, f); }
function zoomFit() { view = { z: 1, px: 0, py: 0 }; zoomUI(); draw(machine()); }
$("zIn").onclick = () => zoomBy(1.25);
$("zOut").onclick = () => zoomBy(0.8);
$("zFit").onclick = zoomFit;
$("zoomLab").onclick = zoomFit; $("zoomLab").style.cursor = "pointer"; $("zoomLab").title = "Show the whole bed";
cv.addEventListener("wheel", e => {
  e.preventDefault();
  const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
  const mouseWheel = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
  if (e.ctrlKey || mouseWheel) zoomAt(sx, sy, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
  else { view.px -= e.deltaX; view.py -= e.deltaY; draw(machine()); }
}, { passive: false });
function pinchState() { const [a, b] = [...touches.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
function startPinch() {
  if (drag && drag.h === "orbit") { cancelAnimationFrame(drag.raf); const it = drag.it; it.set.m3yaw = drag.yaw0; it.set.m3pitch = drag.pitch0; it._draft = false; loadForm(); }
  if (drag) { for (const it of selItems()) { const v = drag.v0.get(it.id); if (v) Object.assign(it.view, v); } drag = null; }
  panDrag = null; pinch = { ...pinchState(), z: view.z };
}
function movePinch() {
  const s = pinchState(), r = cv.getBoundingClientRect();
  if (pinch.d > 0) zoomAt(s.x - r.left, s.y - r.top, (pinch.z * s.d / pinch.d) / view.z);
  view.px += s.x - pinch.x; view.py += s.y - pinch.y; pinch.x = s.x; pinch.y = s.y;
  draw(machine());
}
// "can't reach" note, shown after the pointer rests 1 s over the hatched area
let reachT = null, reachAt = null;
function reachTip(e, p, M) {
  const t = $("reachTip"), r = M.reach, onBed = p.x >= 0 && p.y >= 0 && p.x <= M.bedW && p.y <= M.bedH;
  const inside = onBed && !drag && !panDrag && (p.y > r.y1 || p.y < r.y0 || p.x > r.x1 || p.x < r.x0);
  if (!inside) { clearTimeout(reachT); reachT = null; t.hidden = true; return; }
  const rc = cv.getBoundingClientRect();
  reachAt = { x: e.clientX - rc.left + 14, y: e.clientY - rc.top + 16, w: rc.width, h: rc.height };
  const place = () => { t.style.left = Math.min(reachAt.x, reachAt.w - t.offsetWidth - 8) + "px"; t.style.top = Math.min(reachAt.y, reachAt.h - t.offsetHeight - 8) + "px"; };
  if (!t.hidden) { place(); return; }
  clearTimeout(reachT);
  reachT = setTimeout(() => { reachT = null; t.textContent = "The pen can't reach here."; t.hidden = false; place(); }, 1000);
}
function cursorUI(e) {
  if (!vp) return;
  const p = toBed(e), M = machine();
  reachTip(e, p, M);
  $("cursorXY").textContent = p.x >= 0 && p.y >= 0 && p.x <= M.bedW && p.y <= M.bedH ? `X ${p.x.toFixed(1).padStart(5, " ")}  Y ${p.y.toFixed(1).padStart(5, " ")}` : "";
}

// ---------- side panel: tabs, fill tiles ----------
let activeTab = "posSec";
const typeLabel = it => it.type === "svg" ? "SVG" : it.type === "image" ? (it.src.split ? "Image · colour" : it.set.imgMode === "stipple" ? "Image · stipple" : "Image · traced") : it.type === "text" ? "Text" :
  it.type === "gen" ? "Pattern · " + (Gen.TYPES[it.set.gType] || { name: "" }).name : it.type === "stl" ? "3D model" : "";
function panelUI() {
  const any = sel.size > 0, one = single(), it = lead();
  $("selPanel").hidden = !any;
  if (!any) return;
  const L = selItems(), groups = new Set(L.map(x => x.group));
  $("selName").textContent = one ? one.name : groups.size === 1 && L[0].group != null ? groupName(L[0].group, L) : `${L.length} items`;
  $("selType").textContent = one ? typeLabel(one) : groups.size === 1 && L[0].group != null ? `group of ${L.length}` : "selection";
  // a tab with no section for this item is greyed; if it was open, the next one that fits shows (the choice is kept for later items)
  const PANE = { posSec: "posPane", paneDraw: "paneDraw", paneLines: "paneLines", paneHalo: "paneHalo" };
  const has = p => p === "posSec" || (!!it && [...$(PANE[p]).querySelectorAll(":scope > details")].some(d => !d.hidden));
  const show = has(activeTab) ? activeTab : has("paneDraw") ? "paneDraw" : "posSec";
  for (const b of document.querySelectorAll(".tabs button")) { b.disabled = !has(b.dataset.pane); b.setAttribute("aria-selected", String(b.dataset.pane === show)); }
  for (const p in PANE) $(PANE[p]).hidden = show !== p;
  $("grpNote").hidden = !multi() || (show !== "paneDraw" && show !== "paneLines");
  if (it) { const f = targetsOf($("fillSec")).at(-1) || it; for (const b of document.querySelectorAll("#fillTiles button")) b.setAttribute("aria-pressed", String(b.dataset.v === f.set.pattern)); }
}
for (const b of document.querySelectorAll(".tabs button")) b.onclick = () => { activeTab = b.dataset.pane; panelUI(); };

// ---------- help: hover (or tap) a circled ? for the details ----------
const helpPop = document.createElement("div"); helpPop.className = "helppop"; helpPop.hidden = true; helpPop.setAttribute("role", "tooltip"); document.body.appendChild(helpPop);
let helpPin = null;
const helpOf = t => t && t.closest ? t.closest(".help") : null;
function helpShow(b) {
  helpPop.textContent = b.dataset.help || ""; helpPop.hidden = false;
  const r = b.getBoundingClientRect(), w = helpPop.offsetWidth, h = helpPop.offsetHeight;
  const x = Math.max(8, Math.min(r.right + 6, innerWidth - 8) - w);
  let y = r.bottom + 6; if (y + h > innerHeight - 8) y = Math.max(8, r.top - 6 - h);
  helpPop.style.left = x + "px"; helpPop.style.top = y + "px";
}
function helpHide() { helpPop.hidden = true; helpPin = null; }
document.addEventListener("pointerover", e => { const b = helpOf(e.target); if (b && !helpPin) helpShow(b); });
document.addEventListener("pointerout", e => { const b = helpOf(e.target); if (b && !helpPin && !b.contains(e.relatedTarget)) helpPop.hidden = true; });
document.addEventListener("focusin", e => { const b = helpOf(e.target); if (b && !helpPin) helpShow(b); });
document.addEventListener("focusout", e => { if (helpOf(e.target) && !helpPin) helpPop.hidden = true; });
// a click pins it open (touch screens); it never toggles the checkbox or section it sits in
document.addEventListener("click", e => {
  const b = helpOf(e.target);
  if (b) { e.preventDefault(); e.stopPropagation(); if (helpPin === b) helpHide(); else { helpPin = b; helpShow(b); } return; }
  if (helpPin) helpHide();
}, true);
document.addEventListener("keydown", e => { if (e.key === "Escape" && !helpPop.hidden) helpHide(); });
document.querySelector("aside").addEventListener("scroll", helpHide, { passive: true });

// ---------- side panel: drag its edge to resize, tab to hide ----------
const SIDE_KEY = "a1plotter-side", SIDE_DEF = 360, SIDE_MIN = 280;
let side = (() => { try { return Object.assign({ w: SIDE_DEF, hidden: false }, JSON.parse(localStorage.getItem(SIDE_KEY) || "{}")); } catch (e) { return { w: SIDE_DEF, hidden: false }; } })();
const sideMax = () => Math.max(SIDE_MIN, Math.min(720, innerWidth - 56 - Math.max(260, innerWidth * 0.4)));   // the bed keeps at least 40% of the window
function sideApply() {
  const w = Math.round(Math.max(SIDE_MIN, Math.min(sideMax(), +side.w || SIDE_DEF)));
  document.querySelector(".app").style.setProperty("--sideW", side.hidden ? "0px" : w + "px");
  document.body.classList.toggle("sideHidden", !!side.hidden);
  const t = $("sideTab"), lab = side.hidden ? "Show the side panel" : "Hide the side panel";
  t.setAttribute("aria-label", lab); t.dataset.tip = lab; t.dataset.tipPos = "left";
}
const sideSave = () => { try { localStorage.setItem(SIDE_KEY, JSON.stringify(side)); } catch (e) {} };
function sideSet(hidden) { side.hidden = hidden; helpHide(); sideApply(); sideSave(); }
$("sideTab").onclick = () => sideSet(!side.hidden);
{
  const g = $("sideGrip");
  g.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    e.preventDefault(); g.setPointerCapture(e.pointerId); g.classList.add("drag"); document.body.classList.add("sideDrag");
    const move = ev => { side.w = Math.max(SIDE_MIN, Math.min(sideMax(), innerWidth - ev.clientX)); sideApply(); };
    const up = () => { g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up);
      g.classList.remove("drag"); document.body.classList.remove("sideDrag"); side.w = Math.round(side.w); sideSave(); };
    g.addEventListener("pointermove", move); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
  });
  g.addEventListener("dblclick", () => { side.w = SIDE_DEF; sideApply(); sideSave(); });
}
addEventListener("resize", sideApply);
sideApply();
for (const b of document.querySelectorAll("#fillTiles button")) b.onclick = () => {
  if (!lead()) return;
  $("pattern").value = b.dataset.v; $("pattern").dispatchEvent(new Event("input"));
};

// ---------- menus, pen popover, machine dialog, theme, side drawer ----------
const MENUS = ["addMenu", "genMenu", "alignPop", "penPop", "maskPop", "ctxMenu"];
function placeAt(m, x, y) { m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, x)) + "px"; m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, y)) + "px"; }
// selection as one unit: a single item, or exactly one whole group
function selUnit() {
  const L = selItems(); if (!L.length) return null;
  if (L.length === 1) return { it: L[0] };
  const g = L[0].group;
  if (g != null && L.every(x => x.group === g) && items.filter(x => x.group === g).length === L.length) return { g };
  return null;
}
function stackMove(top) {
  const L = items.filter(x => sel.has(x.id)), rest = items.filter(x => !sel.has(x.id));
  items = top ? [...rest, ...L] : [...L, ...rest]; renderList(); update(false);
}
function renameUnit(u) {
  if (u.it && u.it.group != null && collapsed.has(u.it.group)) { collapsed.delete(u.it.group); renderList(); }
  const nm = document.querySelector(u.g != null ? `.irow[data-grp="${u.g}"] .nm` : `.irow[data-id="${u.it.id}"] .nm`);
  if (nm) rename(nm, u.g ?? null, u.it);
}
function openCtx(x, y) {
  const m = $("ctxMenu"), L = selItems(), u = selUnit(); if (!L.length) return;
  closeMenus(); closePicker(); m.innerHTML = "";
  const add = (label, fn, key) => { const b = document.createElement("button"); b.innerHTML = label + (key ? `<kbd>${key}</kbd>` : ""); b.onclick = () => { closeMenus(); fn(); }; m.appendChild(b); };
  const sep = () => { const d = document.createElement("div"); d.className = "msep"; m.appendChild(d); };
  if (u) { add("Rename…", () => renameUnit(u)); add(u.g != null ? "Mask (whole group)…" : "Mask…", () => openMaskPop(u)); sep(); }
  const vis = L.every(x => x.visible), lck = L.every(x => x.locked);
  add(vis ? "Hide" : "Show", () => { for (const x of L) { x.visible = !vis; if (!vis) x.set.blank = false; } renderList(); update(false); });
  add(lck ? "Unlock" : "Lock", () => { for (const x of L) x.locked = !lck; renderList(); update(false); });
  add("Duplicate", duplicate, "Ctrl+D");
  add("Reset to as imported", resetImported);
  if (L.length > 1 && !(u && u.g != null)) add("Group", group, "Ctrl+G");
  if (L.some(x => x.group != null)) add("Ungroup", ungroup, "Ctrl+Shift+G");
  sep();
  add("Bring to top", () => stackMove(true)); add("Send to bottom", () => stackMove(false));
  sep();
  add("Delete", deleteSel, "Del");
  m.hidden = false; placeAt(m, x, y);
}
cv.addEventListener("contextmenu", e => {
  if (!vp) return;
  const it = itemAt(toBed(e)); if (!it) return;
  e.preventDefault();
  const ids = it.group != null ? items.filter(x => x.group === it.group).map(x => x.id) : [it.id];
  if (!ids.some(id => sel.has(id))) { sel = new Set(ids); selChanged(); }
  openCtx(e.clientX, e.clientY);
});
const anyMenuOpen = () => MENUS.some(id => !$(id).hidden) || !!$("pop");
function closeMenus(keep = []) { for (const id of MENUS) if (!keep.includes(id)) $(id).hidden = true; for (const b of ["addBtn", "mGen", "penBtn", "alignToggle"]) $(b).classList.remove("open"); }
function openMenu(id, anchor, where, keep = []) {
  const m = $(id);
  if (!m.hidden) { closeMenus(keep); return; }
  closeMenus(keep); closePicker();
  m.hidden = false; anchor.classList.add("open");
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  let x = r.left, y = r.bottom + 6;
  if (where === "right") { x = r.right + 8; y = r.top - 6; }
  if (where === "alignRight") { x = r.right - mw; }
  if (where === "above") { x = r.left + r.width / 2 - mw / 2; y = r.top - mh - 8; if (y < 60) y = r.bottom + 8; }
  m.style.left = Math.max(8, Math.min(innerWidth - mw - 8, x)) + "px";
  m.style.top = Math.max(8, Math.min(innerHeight - mh - 8, y)) + "px";
}
document.addEventListener("pointerdown", e => {
  if (!MENUS.some(id => !$(id).hidden)) return;
  if (MENUS.some(id => $(id).contains(e.target)) || ["addBtn", "railGen", "penBtn", "alignToggle", "mGen"].some(id => $(id).contains(e.target)) || (e.target.closest && e.target.closest(".irow .mk"))) return;
  closeMenus();
}, true);
$("addBtn").onclick = () => openMenu("addMenu", $("addBtn"), "alignRight");
$("railGen").onclick = () => openMenu("genMenu", $("railGen"), "right");
$("mGen").onclick = () => openMenu("genMenu", $("mGen"), "right", ["addMenu"]);
$("penBtn").onclick = () => openMenu("penPop", $("penBtn"), "below");
$("alignToggle").onclick = () => { $("alignHint").textContent = units().length > 1 ? "Align the selected items to each other" : "Align to the plotting area"; openMenu("alignPop", $("alignToggle"), "above"); };
for (const id of ["railOpen", "importBtn", "railStl"]) $(id).onclick = () => $("fileIn").click();
$("mOpen").onclick = $("mStl").onclick = () => { closeMenus(); $("fileIn").click(); };
$("mPaste").onclick = () => { closeMenus(); $("pasteBtn").click(); };
$("mText").onclick = () => { closeMenus(); $("addText").click(); };
const dlg = $("machDlg");
$("machBtn").onclick = () => { closeMenus(); dlg.showModal(); };
$("machClose").onclick = $("machDone").onclick = () => dlg.close();
dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
const SUN = '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="3.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.7 3.7l1.4 1.4M12.9 12.9l1.4 1.4M3.7 14.3l1.4-1.4M12.9 5.1l1.4-1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
const MOON = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M14.5 11.2A6.5 6.5 0 016.8 3.5a6.5 6.5 0 107.7 7.7z" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/></svg>';
function themeUI() {
  const d = document.documentElement.dataset, dark = d.theme !== "light";
  $("themeBtn").innerHTML = dark ? SUN : MOON;
  $("themeBtn").dataset.tip = dark ? "Light theme" : "Dark theme";
  $("themeBtn").setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
  for (const [grp, val] of [["dispTheme", d.theme || "dark"], ["dispAccent", d.accent || "cyan"], ["dispBed", d.bed || "light"]])
    for (const b of $(grp).querySelectorAll("button")) b.setAttribute("aria-pressed", b.dataset.v === val ? "true" : "false");
  $("bedCol").value = /^#[0-9a-f]{6}$/i.test(d.bedcol || "") ? d.bedcol : "#e8f0ff";
  $("bedColSw").style.background = $("bedCol").value;
  $("dispMarks").checked = d.marks !== "off";
}
// display settings live on <html data-…> and in localStorage
function setDisplay(key, val) {
  document.documentElement.dataset[key] = val;
  try { localStorage.setItem("a1plotter-" + key, val); } catch (e) {}
  themeCache = null; themeUI(); renderList(); draw(machine());
}
$("themeBtn").onclick = () => setDisplay("theme", document.documentElement.dataset.theme === "light" ? "dark" : "light");
for (const [grp, key] of [["dispTheme", "theme"], ["dispAccent", "accent"], ["dispBed", "bed"]])
  for (const b of $(grp).querySelectorAll("button")) b.onclick = () => setDisplay(key, b.dataset.v);
$("bedCol").addEventListener("input", () => { document.documentElement.dataset.bedcol = $("bedCol").value; try { localStorage.setItem("a1plotter-bedcol", $("bedCol").value); } catch (e) {} setDisplay("bed", "custom"); });
$("dispBed").querySelector('[data-v=custom]').onclick = () => { setDisplay("bed", "custom"); $("bedCol").click(); };
$("dispMarks").onchange = () => setDisplay("marks", $("dispMarks").checked ? "on" : "off");
const dispDlg = $("dispDlg");
$("dispBtn").onclick = () => { closeMenus(); tipsUI(); dispDlg.showModal(); };
$("dispClose").onclick = $("dispDone").onclick = () => dispDlg.close();
dispDlg.addEventListener("click", e => { if (e.target === dispDlg) dispDlg.close(); });
$("sideBtn").onclick = () => sideSet(!document.body.classList.contains("sideHidden"));
themeUI(); zoomUI(); simUI(); penUI();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => draw(machine()));

// ---------- the bar above the bed: drag by its grip anywhere over the bed area; dropped near the top centre it docks ----------
// docked = a full-width strip along the top of the bed area, under the header
const BAR_KEY = "a1plotter-simbar", SNAP = 30, DOCK_H = 45;
let barPos = null;      // null = docked; {x, y} = top-left in px inside the stage
const nearDock = p => p.y <= SNAP;
function barClamp(p) {
  const st = $("simBar").parentElement, b = $("simBar");
  return { x: Math.max(4, Math.min(st.clientWidth - b.offsetWidth - 4, p.x)), y: Math.max(4, Math.min(st.clientHeight - b.offsetHeight - 4, p.y)) };
}
function barApply() {
  const b = $("simBar");
  if (!barPos) { b.classList.remove("floating"); b.style.left = b.style.top = ""; return; }
  barPos = barClamp(barPos);
  b.classList.add("floating"); b.style.left = barPos.x + "px"; b.style.top = barPos.y + "px";
}
function barSave() { try { barPos ? localStorage.setItem(BAR_KEY, JSON.stringify(barPos)) : localStorage.removeItem(BAR_KEY); } catch (e) {} }
try { const v = JSON.parse(localStorage.getItem(BAR_KEY) || "null"); if (v && isFinite(v.x) && isFinite(v.y)) barPos = v; } catch (e) {}
{
  const grip = $("simGrip"), bar = $("simBar"), dock = $("simDock");
  let bd = null;
  grip.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const st = bar.parentElement.getBoundingClientRect(), r = bar.getBoundingClientRect();
    bd = { dx: e.clientX - r.left, dy: e.clientY - r.top, st };
    dock.style.height = DOCK_H + "px";
    dock.hidden = false; bar.classList.add("dragging");
    barPos = { x: r.left - st.left, y: r.top - st.top }; barApply();
    if (bd.dx > bar.offsetWidth - 8) bd.dx = 12;     // leaving the full-width dock: the bar shrinks, keep the grip under the pointer
  });
  grip.addEventListener("pointermove", e => {
    if (!bd) return;
    barPos = barClamp({ x: e.clientX - bd.st.left - bd.dx, y: e.clientY - bd.st.top - bd.dy }); barApply();
    dock.classList.toggle("near", nearDock(barPos));
  });
  const end = () => {
    if (!bd) return; bd = null;
    if (barPos && nearDock(barPos)) barPos = null;
    dock.hidden = true; dock.classList.remove("near"); bar.classList.remove("dragging"); barApply(); barSave();
  };
  grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
  grip.addEventListener("dblclick", () => { barPos = null; barApply(); barSave(); });
}
barApply();

// ---------- start ----------
const stageRO = new ResizeObserver(() => { barApply(); draw(machine()); });
stageRO.observe(document.querySelector(".stage"));
TextEngine.loadSaved().then(n => { if (n.length) { for (const it of items) if (it.type === "text") it._c.text = null; const s1 = single(); if (s1 && s1.type === "text") fillFonts(s1.set.font); update(false); } });
selChanged();
update(false);
clearTimeout(commitT); commitT = null; curSnap = snap(); histUI();
