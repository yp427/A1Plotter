// ---------- SVG import: SVG text -> shapes in user units ----------
// shape = { rings: [[{x,y}...]...], closed: [bool...], filled: bool, stroked: bool }
// Coordinates are SVG user units with all transforms applied (y down). Fitting/flipping happens later.

const SvgImport = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const GEOM = ["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"];

  // --- path data tokenizer/parser -> list of subpaths of segments ---
  function parsePathData(d) {
    const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
    let i = 0, cmd = null;
    const subs = [];
    let cur = null, x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null, prev = "";
    const num = () => parseFloat(tokens[i++]);
    const isCmd = t => /^[A-Za-z]$/.test(t);
    const flag = () => {           // arc flags may be packed like "0 01" or "11"
      let t = tokens[i];
      if (t.length > 1 && (t[0] === "0" || t[0] === "1") && !t.includes(".")) { tokens[i] = t.slice(1); return +t[0]; }
      i++; return +t;
    };
    while (i < tokens.length) {
      if (isCmd(tokens[i])) cmd = tokens[i++];
      else if (cmd === null) break;
      const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
      if (C === "Z") {
        if (cur) { cur.closed = true; x = sx; y = sy; }
        lc = lq = null; prev = "Z";
        if (i < tokens.length && !isCmd(tokens[i])) cmd = rel ? "l" : "L";   // stray numbers: implicit lineto
        continue;
      }
      if (C === "M") {
        let nx = num(), ny = num();
        if (rel) { nx += x; ny += y; }
        x = sx = nx; y = sy = ny;
        cur = { start: { x, y }, segs: [], closed: false };
        subs.push(cur);
        cmd = rel ? "l" : "L"; lc = lq = null; prev = "M";
        continue;
      }
      if (!cur || prev === "Z") {          // drawing after Z without M starts at the subpath start
        cur = { start: { x, y }, segs: [], closed: false }; subs.push(cur);
      }
      if (C === "L") { let nx = num(), ny = num(); if (rel) { nx += x; ny += y; } cur.segs.push({ t: "L", x: nx, y: ny }); x = nx; y = ny; lc = lq = null; }
      else if (C === "H") { let nx = num(); if (rel) nx += x; cur.segs.push({ t: "L", x: nx, y }); x = nx; lc = lq = null; }
      else if (C === "V") { let ny = num(); if (rel) ny += y; cur.segs.push({ t: "L", x, y: ny }); y = ny; lc = lq = null; }
      else if (C === "C" || C === "S") {
        let x1, y1;
        if (C === "C") { x1 = num(); y1 = num(); if (rel) { x1 += x; y1 += y; } }
        else { x1 = lc ? 2 * x - lc.x : x; y1 = lc ? 2 * y - lc.y : y; }
        let x2 = num(), y2 = num(), nx = num(), ny = num();
        if (rel) { x2 += x; y2 += y; nx += x; ny += y; }
        cur.segs.push({ t: "C", x1, y1, x2, y2, x: nx, y: ny });
        lc = { x: x2, y: y2 }; lq = null; x = nx; y = ny;
      } else if (C === "Q" || C === "T") {
        let x1, y1;
        if (C === "Q") { x1 = num(); y1 = num(); if (rel) { x1 += x; y1 += y; } }
        else { x1 = lq ? 2 * x - lq.x : x; y1 = lq ? 2 * y - lq.y : y; }
        let nx = num(), ny = num(); if (rel) { nx += x; ny += y; }
        cur.segs.push({ t: "Q", x1, y1, x: nx, y: ny });
        lq = { x: x1, y: y1 }; lc = null; x = nx; y = ny;
      } else if (C === "A") {
        const rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag();
        let nx = num(), ny = num(); if (rel) { nx += x; ny += y; }
        cur.segs.push({ t: "A", rx, ry, rot, large, sweep, x0: x, y0: y, x: nx, y: ny });
        x = nx; y = ny; lc = lq = null;
      } else { i++; }
      prev = C;
    }
    return subs;
  }

  // --- basic shapes -> path data ---
  const A = (el, n) => parseFloat(el.getAttribute(n)) || 0;
  function shapeToD(el) {
    const tag = el.localName;
    if (tag === "path") return el.getAttribute("d") || "";
    if (tag === "line") return `M${A(el, "x1")} ${A(el, "y1")}L${A(el, "x2")} ${A(el, "y2")}`;
    if (tag === "polyline" || tag === "polygon") {
      const p = (el.getAttribute("points") || "").trim().split(/[\s,]+/).map(parseFloat);
      if (p.length < 4) return "";
      let d = `M${p[0]} ${p[1]}`;
      for (let k = 2; k + 1 < p.length; k += 2) d += `L${p[k]} ${p[k + 1]}`;
      return tag === "polygon" ? d + "Z" : d;
    }
    if (tag === "circle" || tag === "ellipse") {
      const cx = A(el, "cx"), cy = A(el, "cy");
      const rx = tag === "circle" ? A(el, "r") : A(el, "rx"), ry = tag === "circle" ? A(el, "r") : A(el, "ry");
      if (rx <= 0 || ry <= 0) return "";
      return `M${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}Z`;
    }
    if (tag === "rect") {
      const x = A(el, "x"), y = A(el, "y"), w = A(el, "width"), h = A(el, "height");
      if (w <= 0 || h <= 0) return "";
      let rx = el.hasAttribute("rx") ? A(el, "rx") : null, ry = el.hasAttribute("ry") ? A(el, "ry") : null;
      if (rx === null) rx = ry ?? 0; if (ry === null) ry = rx;
      rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
      if (rx <= 0 || ry <= 0) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}` +
             `H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`;
    }
    return "";
  }

  // --- flattening (tolerance in user units of the element, before its matrix) ---
  function flatCubic(out, p0, p1, p2, p3, tol, depth = 0) {
    const d1 = Math.abs((p1.x - p3.x) * (p0.y - p3.y) - (p1.y - p3.y) * (p0.x - p3.x));
    const d2 = Math.abs((p2.x - p3.x) * (p0.y - p3.y) - (p2.y - p3.y) * (p0.x - p3.x));
    const L2 = (p3.x - p0.x) ** 2 + (p3.y - p0.y) ** 2;
    const flat = L2 > 1e-18 ? ((d1 + d2) ** 2 <= tol * tol * L2 * 16)
                            : (Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p0.x, p2.y - p0.y) <= tol);
    if (flat || depth > 18) { out.push({ x: p3.x, y: p3.y }); return; }
    const m = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const a = m(p0, p1), b = m(p1, p2), c = m(p2, p3), ab = m(a, b), bc = m(b, c), mid = m(ab, bc);
    flatCubic(out, p0, a, ab, mid, tol, depth + 1);
    flatCubic(out, mid, bc, c, p3, tol, depth + 1);
  }

  function flatArc(out, s, tol) {
    // SVG arc endpoint -> centre parameterisation (SVG spec F.6.5)
    let { rx, ry } = s; rx = Math.abs(rx); ry = Math.abs(ry);
    const x1 = s.x0, y1 = s.y0, x2 = s.x, y2 = s.y;
    if (rx < 1e-12 || ry < 1e-12 || (x1 === x2 && y1 === y2)) { out.push({ x: x2, y: y2 }); return; }
    const phi = s.rot * Math.PI / 180, cp = Math.cos(phi), sp = Math.sin(phi);
    const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
    const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
    const lam = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    let num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let co = Math.sqrt(Math.max(0, num / den)); if (s.large === s.sweep) co = -co;
    const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
    const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
    const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!s.sweep && dt > 0) dt -= 2 * Math.PI; else if (s.sweep && dt < 0) dt += 2 * Math.PI;
    const r = Math.max(rx, ry);
    const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tol / r)));   // chord error <= tol
    const n = Math.max(2, Math.ceil(Math.abs(dt) / Math.max(step, 1e-3)));
    for (let k = 1; k <= n; k++) {
      const t = t1 + dt * k / n, ex = rx * Math.cos(t), ey = ry * Math.sin(t);
      out.push(k === n ? { x: x2, y: y2 } : { x: cp * ex - sp * ey + cx, y: sp * ex + cp * ey + cy });
    }
  }

  function flattenSub(sub, tol) {
    const pts = [{ ...sub.start }];
    let p = sub.start;
    for (const s of sub.segs) {
      if (s.t === "L") pts.push({ x: s.x, y: s.y });
      else if (s.t === "C") flatCubic(pts, p, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, { x: s.x, y: s.y }, tol);
      else if (s.t === "Q") flatCubic(pts, p, { x: p.x + 2 / 3 * (s.x1 - p.x), y: p.y + 2 / 3 * (s.y1 - p.y) },
                                     { x: s.x + 2 / 3 * (s.x1 - s.x), y: s.y + 2 / 3 * (s.y1 - s.y) }, { x: s.x, y: s.y }, tol);
      else if (s.t === "A") flatArc(pts, s, tol);
      p = { x: s.x, y: s.y };
    }
    // drop consecutive duplicates
    const out = [pts[0]];
    for (const q of pts.slice(1)) { const l = out[out.length - 1]; if (Math.hypot(q.x - l.x, q.y - l.y) > 1e-9) out.push(q); }
    return out;
  }

  function ctrlPoints(sub) {
    const pts = [sub.start];
    for (const s of sub.segs) {
      pts.push({ x: s.x, y: s.y });
      if (s.t === "C") pts.push({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
      if (s.t === "Q") pts.push({ x: s.x1, y: s.y1 });
      if (s.t === "A") { const r = Math.max(Math.abs(s.rx), Math.abs(s.ry)); pts.push({ x: s.x - r, y: s.y - r }, { x: s.x + r, y: s.y + r }, { x: s.x0 - r, y: s.y0 - r }, { x: s.x0 + r, y: s.y0 + r }); }
    }
    return pts;
  }

  // "rgb(r, g, b)" / "rgba(...)" / "none" / url(...) -> lightness on white, or null for no paint
  function paintLum(paint, alpha) {
    if (!paint || paint === "none" || !(alpha > 0)) return null;
    const m = /rgba?\(([^)]+)\)/.exec(paint);
    if (!m) return 0;                                   // gradients/patterns: treat as ink
    const v = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
    const a = (v.length > 3 ? v[3] : 1) * alpha;
    if (!(a > 0)) return null;
    const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const L = 0.2126 * lin(v[0]) + 0.7152 * lin(v[1]) + 0.0722 * lin(v[2]);
    const l = L <= 0.0031308 ? 12.92 * L : 1.055 * L ** (1 / 2.4) - 0.055;      // back to perceived 0..1
    return 1 - a * (1 - l);
  }
  // paint -> "#rrggbb" for grouping by colour (gradients/patterns count as black ink); null for no paint
  function paintHex(paint) {
    if (!paint || paint === "none") return null;
    const m = /rgba?\(([^)]+)\)/.exec(paint);
    if (!m) return "#000000";
    const v = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat);
    return "#" + v.slice(0, 3).map(c => Math.round(Math.max(0, Math.min(255, c))).toString(16).padStart(2, "0")).join("");
  }
  const applyM = (m, p) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });

  // --- main: parse SVG text; returns { shapes, warnings }. tolMm and fitting done via fit() ---
  function load(svgText) {
    const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
    const root = doc.documentElement;
    if (!root || root.localName !== "svg" || doc.querySelector("parsererror")) throw new Error("Not a valid SVG file.");
    // attach off-screen so the browser computes transforms (getCTM) and styles (fill/stroke/display)
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;left:-10000px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
    const svg = document.importNode(root, true);
    host.appendChild(svg); document.body.appendChild(host);
    const warnings = [];
    try {
      const rootInv = svg.getCTM() ? svg.getCTM().inverse() : null;
      const items = [];
      const nText = svg.querySelectorAll("text").length, nImg = svg.querySelectorAll("image").length;
      if (nText) warnings.push(`${nText} text element(s) skipped. Convert text to paths in your editor first.`);
      if (nImg) warnings.push(`${nImg} embedded image(s) skipped.`);
      for (const el of svg.querySelectorAll(GEOM.join(","))) {
        if (el.closest("defs,clipPath,mask,symbol,marker,pattern")) continue;
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        // lightness of the paint as it lands on white paper (0 = black, 1 = white); null = no paint
        let op = 1; for (let a = el; a && a !== svg; a = a.parentElement) op *= parseFloat(getComputedStyle(a).opacity) || 0;
        const fillLum = paintLum(cs.fill, parseFloat(cs.fillOpacity) * op);
        const strokeLum = paintLum(cs.stroke, parseFloat(cs.strokeOpacity) * op);
        const filled = fillLum !== null, stroked = strokeLum !== null;
        const d = shapeToD(el);
        if (!d) continue;
        const subs = parsePathData(d).filter(s => s.segs.length);
        if (!subs.length) continue;
        let m = el.getCTM();
        if (rootInv && m) m = rootInv.multiply(m);
        m = m ? { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f } : { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        const det = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
        const sw = (parseFloat(cs.strokeWidth) || 0) * det;              // stroke width in root user units
        items.push({ subs, m, filled, stroked, fillLum, strokeLum, tag: el.localName, sw,
                     fillHex: filled ? paintHex(cs.fill) : null, strokeHex: stroked ? paintHex(cs.stroke) : null,
                     cap: cs.strokeLinecap || "butt", join: cs.strokeLinejoin || "miter", miter: parseFloat(cs.strokeMiterlimit) || 4 });
      }
      if (!items.length) throw new Error("No drawable shapes found in this SVG.");
      // the SVG's own physical size: mm per user unit (width attribute / viewBox width); px = 1/96 in
      const UNITS = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, "": 25.4 / 96 };
      const toMm = v => { const m = /^\s*([\d.eE+-]+)\s*([a-z]*)\s*$/.exec(v || ""); return m && m[2] in UNITS ? parseFloat(m[1]) * UNITS[m[2]] : null; };
      const vb = (root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(parseFloat);
      const wMm = toMm(root.getAttribute("width"));
      let mmPerUnit = 25.4 / 96;
      if (wMm && vb.length === 4 && vb[2] > 0) mmPerUnit = wMm / vb[2];
      else if (wMm && !(vb.length === 4)) mmPerUnit = wMm / (parseFloat(root.getAttribute("width")) || 1);
      return { items, warnings, mmPerUnit };
    } finally { host.remove(); }
  }

  // --- flatten everything to bed mm: fit inside box (x0,y0,x1,y1 in pen coords, y up), tolMm chord error ---
  // scaleMode: { fit: true } or { scale: mm-per-unit }. Returns shapes in mm, y flipped (SVG top = back of bed).
  function toMm(parsed, place, tolMm = 0.05) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const it of parsed.items) for (const s of it.subs) for (const p of ctrlPoints(s)) {
      const q = applyM(it.m, p);
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    }
    // flatten coarse first to get the true bbox (control points overestimate curves)
    const flat = parsed.items.map(it => {
      const det = Math.sqrt(Math.abs(it.m.a * it.m.d - it.m.b * it.m.c)) || 1;
      const tolU = tolMm / place.estScale(maxX - minX, maxY - minY) / det;
      return { it, rings: it.subs.map(s => ({ pts: flattenSub(s, tolU).map(p => applyM(it.m, p)), closed: s.closed })) };
    });
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const f of flat) for (const r of f.rings) for (const p of r.pts) {
      bx0 = Math.min(bx0, p.x); bx1 = Math.max(bx1, p.x); by0 = Math.min(by0, p.y); by1 = Math.max(by1, p.y);
    }
    const w = bx1 - bx0 || 1e-9, h = by1 - by0 || 1e-9;
    const k = place.scale(w, h);                      // mm per user unit
    const cx = place.cx, cy = place.cy;               // centre in pen coords
    const shapes = flat.map(({ it, rings }) => ({
      filled: it.filled, stroked: it.stroked, fillLum: it.fillLum, strokeLum: it.strokeLum, fillHex: it.fillHex, strokeHex: it.strokeHex, tag: it.tag, sw: it.sw * k, cap: it.cap, join: it.join, miter: it.miter,
      rings: rings.map(r => {
        // a filled shape's subpaths are closed for filling even without Z (SVG fills open subpaths too)
        const pts = r.pts.map(p => ({ x: cx + (p.x - (bx0 + bx1) / 2) * k, y: cy - (p.y - (by0 + by1) / 2) * k }));
        return { pts, closed: r.closed };
      }),
    }));
    return { shapes, sizeMm: { w: w * k, h: h * k }, unitsBox: { w, h } };
  }

  return { load, toMm, parsePathData, flattenSub };
})();
