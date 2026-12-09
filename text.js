// ---------- Text: Hershey single-stroke fonts and uploaded TTF/OTF fonts -> shapes in mm ----------
// Output follows the SVG importer's shape format, centred on 0,0 with y up:
//   Hershey: open strokes (pen follows them once); weight > 0 gives them a width for Outline / Filled via the Lines code.
//   Uploaded fonts: closed glyph outlines (filled for Filled and Single line, edges only for Outline).
// Handwriting variation moves, turns and scales each letter a little and can wobble its strokes. Seeded.
const TextEngine = (() => {
  const fonts = new Map();          // uploaded: name -> opentype Font
  let otLoading = null;
  function loadOpentype() {
    if (window.opentype) return Promise.resolve();
    if (!otLoading) otLoading = new Promise((res, rej) => {
      const s = document.createElement("script"); s.src = "opentype.min.js"; s.onload = res;
      s.onerror = () => { otLoading = null; rej(new Error("Couldn't load the font reader (opentype.min.js).")); };
      document.head.appendChild(s);
    });
    return otLoading;
  }
  async function addFont(name, bytes) {
    await loadOpentype();
    const f = opentype.parse(bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes);
    fonts.set(name, f);
    return f;
  }
  // ---- browser storage for uploaded fonts (IndexedDB) ----
  const DB = "a1plotter-fonts";
  function db() { return new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("fonts"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async function saveFont(name, bytes) { try { const d = await db(); await new Promise((res, rej) => { const t = d.transaction("fonts", "readwrite"); t.objectStore("fonts").put(bytes, name); t.oncomplete = res; t.onerror = () => rej(t.error); }); } catch (e) { /* storage unavailable: font works for this session only */ } }
  async function removeFont(name) { fonts.delete(name); try { const d = await db(); await new Promise(res => { const t = d.transaction("fonts", "readwrite"); t.objectStore("fonts").delete(name); t.oncomplete = res; t.onerror = res; }); } catch (e) {} }
  async function loadSaved() {
    const out = [];
    try {
      const d = await db();
      const all = await new Promise((res, rej) => { const t = d.transaction("fonts"), st = t.objectStore("fonts"), keys = st.getAllKeys(), vals = st.getAll();
        t.oncomplete = () => res(keys.result.map((k, i) => [k, vals.result[i]])); t.onerror = () => rej(t.error); });
      for (const [k, v] of all) { try { await addFont(k, new Uint8Array(v)); out.push(k); } catch (e) {} }
    } catch (e) {}
    return out;
  }

  // ---- Hershey glyphs: "M x,y L x,y x,y ..." in units, cap height 21 (y 1 = top, 22 = baseline) ----
  const hCache = new Map();
  function hGlyph(font, ch) {
    const key = font + ch;
    if (hCache.has(key)) return hCache.get(key);
    const F = HERSHEY[font], code = ch.charCodeAt(0);
    let g = null;
    if (ch === " ") g = { strokes: [], adv: 16 };
    else if (code >= 33 && code - 33 < F.chars.length) {
      const [d, o] = F.chars[code - 33], strokes = [];
      for (const part of d.split("M").slice(1)) {
        const nums = part.replace("L", " ").trim().split(/[\s,]+/).map(Number), pts = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: 22 - nums[i + 1] });     // baseline at 0, y up
        if (pts.length > 1) strokes.push(pts);
      }
      g = { strokes, adv: 2 * o };
    }
    hCache.set(key, g);
    return g;
  }

  // seeded random
  const rng = seed => { let a = (seed >>> 0) || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

  // resample a polyline every `step` mm (for wobble)
  function resample(pts, step) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / step));
      for (let k = 1; k <= n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n });
    }
    return out;
  }

  // s: { text, font ("h:futural" | "u:<name>"), size (cap height mm), line (line spacing ×), letter (mm), align,
  //      hw: { base, space, rot, size, wobble, seed } (0..100) }
  // Returns { glyphs: [{ rings:[{pts,closed}], hershey }], missing } in mm, baseline of line 1 at y 0, y up.
  function layout(s) {
    const isH = s.font.startsWith("h:"), name = s.font.slice(2);
    const font = isH ? (HERSHEY[name] ? name : "futural") : fonts.get(name);
    if (!isH && !font) return { glyphs: [], missing: name };
    const size = Math.max(0.5, s.size), hw = s.hw || {}, R = rng(hw.seed || 1);
    const k = 0.01, base = (hw.base || 0) * k, spc = (hw.space || 0) * k, rot = (hw.rot || 0) * k, sz = (hw.size || 0) * k, wob = (hw.wobble || 0) * k;
    let otScale = 1, otSize = 1;
    if (!isH) {
      const cap = (font.tables.os2 && font.tables.os2.sCapHeight) || font.unitsPerEm * 0.7;
      otSize = size * font.unitsPerEm / cap; otScale = otSize / font.unitsPerEm;
    }
    const sc = size / 21, lineH = size * (s.line || 1.6), lines = String(s.text || "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    lines.forEach((line, li) => {
      const y0 = -li * lineH, row = [];
      let x = 0, prevG = null;
      for (const ch of line) {
        let rings = [], adv = 0;
        if (isH) {
          const g = hGlyph(font, ch);
          if (!g) { x += 16 * sc + (s.letter || 0); continue; }
          rings = g.strokes.map(st => ({ pts: st.map(p => ({ x: x + p.x * sc, y: y0 + p.y * sc })), closed: false }));
          adv = g.adv * sc;
        } else {
          const g = font.charToGlyph(ch);
          if (prevG && font.getKerningValue) x += font.getKerningValue(prevG, g) * otScale;
          const path = g.getPath(x, -y0, otSize);
          const subs = SvgImport.parsePathData(path.toPathData(4)).filter(q => q.segs.length);
          rings = subs.map(q => ({ pts: SvgImport.flattenSub(q, 0.02).map(p => ({ x: p.x, y: -p.y })), closed: true })).filter(r => r.pts.length > 2);
          adv = (g.advanceWidth || 0) * otScale; prevG = g;
        }
        if (rings.length && (base || spc || rot || sz)) {
          // handwriting: per-letter shift, spacing, turn and size, about the letter's own centre
          let gx0 = Infinity, gx1 = -Infinity, gy0 = Infinity, gy1 = -Infinity;
          for (const r of rings) for (const p of r.pts) { gx0 = Math.min(gx0, p.x); gx1 = Math.max(gx1, p.x); gy0 = Math.min(gy0, p.y); gy1 = Math.max(gy1, p.y); }
          const cx = (gx0 + gx1) / 2, cy = (gy0 + gy1) / 2;
          const dy = (R() - 0.5) * 2 * base * 0.12 * size, dx = (R() - 0.5) * 2 * spc * 0.1 * size;
          const a = (R() - 0.5) * 2 * rot * 10 * Math.PI / 180, f = 1 + (R() - 0.5) * 2 * sz * 0.15;
          const c = Math.cos(a), sn = Math.sin(a);
          rings = rings.map(r => ({ closed: r.closed, pts: r.pts.map(p => { const X = (p.x - cx) * f, Y = (p.y - cy) * f; return { x: cx + X * c - Y * sn + dx, y: cy + X * sn + Y * c + dy }; }) }));
        }
        if (rings.length && wob) {
          // wobble: smooth random drift along each stroke
          const amp = wob * 0.03 * size, wl = 0.35 * size;
          rings = rings.map(r => {
            const P = resample(r.closed ? [...r.pts, r.pts[0]] : r.pts, Math.max(0.05, size / 60));
            const ph1 = R() * 6.283, ph2 = R() * 6.283, f1 = 0.7 + R() * 0.6, f2 = 0.7 + R() * 0.6;
            let L = 0;
            const q = P.map((p, i) => { if (i) L += Math.hypot(p.x - P[i - 1].x, p.y - P[i - 1].y); return { x: p.x + amp * Math.sin(L / wl * f1 * 6.283 + ph1), y: p.y + amp * Math.sin(L / wl * f2 * 6.283 + ph2) }; });
            if (r.closed) q.pop();
            return { pts: q, closed: r.closed };
          });
        }
        if (rings.length) row.push(rings);
        x += adv + (s.letter || 0);
      }
      const w = x - (s.letter || 0);
      const shift = s.align === "centre" ? -w / 2 : s.align === "right" ? -w : 0;
      for (const rings of row) out.push({ rings: rings.map(r => ({ closed: r.closed, pts: r.pts.map(p => ({ x: p.x + shift, y: p.y })) })), hershey: isH });
    });
    return { glyphs: out };
  }

  return { layout, addFont, saveFont, removeFont, loadSaved, fonts, loadOpentype, HERSHEY_NAMES: () => Object.entries(HERSHEY).map(([k, v]) => [k, v.name]) };
})();
