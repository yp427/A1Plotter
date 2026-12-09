// ---------- Export: strokes -> .gcode.3mf, built in the browser on the proven v5 route ----------
// The template (PLOTTER_TEMPLATE, embedded by build.py) holds every zip entry of "Plotter template.gcode.3mf"
// as its raw compressed bytes. Unchanged entries are copied into the output as they are; only the G-code,
// its MD5, slice_info, model_settings, plate json and thumbnails are rewritten.
// plate_1.gcode keeps the template's head (header, CONFIG block, start code, preamble) and tail (end code)
// byte-for-byte; one drawing layer goes between them. Plate-aware: one plate per pen.
const Export = (() => {
  // ---- small helpers ----
  const b64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const enc = new TextEncoder(), dec = new TextDecoder();
  const t3 = v => String(+(+v).toFixed(3));           // trimmed number: 5.1, 10, 71.5
  const f3 = v => (+v).toFixed(3);                     // coordinates, like the Python scripts

  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u) { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function md5(bytes) {
    const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    const K = new Uint32Array(64); for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    const n = bytes.length, L = ((n + 8) >>> 6 << 6) + 64, buf = new Uint8Array(L);
    buf.set(bytes); buf[n] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(L - 8, (n * 8) >>> 0, true); dv.setUint32(L - 4, Math.floor(n / 536870912), true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const M = new Uint32Array(16);
    for (let off = 0; off < L; off += 64) {
      for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + 4 * j, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + K[i] + M[g]) >>> 0;
        A = D; D = C; C = B;
        const s = S[(i >> 4) * 4 + (i & 3)];
        B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    let hex = "";
    for (const w of [a0, b0, c0, d0]) for (let k = 0; k < 4; k++) hex += ((w >>> (8 * k)) & 0xFF).toString(16).padStart(2, "0");
    return hex;
  }

  async function pipe(u8, stream) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); }
  const inflate = u8 => pipe(u8, new DecompressionStream("deflate-raw"));
  const canDeflate = typeof CompressionStream !== "undefined";
  const deflate = u8 => pipe(u8, new CompressionStream("deflate-raw"));

  // ---- template ----
  let TPL = null;
  async function template() {
    if (TPL) return TPL;
    const entries = PLOTTER_TEMPLATE.entries.map(e => ({ ...e, data: b64(e.b64) }));
    const text = async name => { const e = entries.find(x => x.n === name); return dec.decode(e.m === 8 ? await inflate(e.data) : e.data); };
    const g = (await text("Metadata/plate_1.gcode")).split("\n");
    const find = (pat, from = 0) => { for (let i = from; i < g.length; i++) if (g[i].startsWith(pat)) return i; throw new Error("Template G-code has no " + pat); };
    const es = find("; EXECUTABLE_BLOCK_START"), fl = find("; CHANGE_LAYER", es);
    const ce = find("; close powerlost recovery", fl), ee = find("; EXECUTABLE_BLOCK_END", ce);
    TPL = { entries, head: g.slice(0, fl), tail: g.slice(ce, ee + 1), after: g.slice(ee + 1),
            sliceInfo: await text("Metadata/slice_info.config"), modelSettings: await text("Metadata/model_settings.config"),
            plateJson: JSON.parse(await text("Metadata/plate_1.json")),
            rels: await text("Metadata/_rels/model_settings.config.rels"), fseq: JSON.parse(await text("Metadata/filament_sequence.json")) };
    return TPL;
  }

  // ---- G-code for one plate ----
  // plate: { name, strokes:[{pts:[{x,y}]}], pen:{speed, accel, dwell, lift, zUp, zDraw, penW}, tip:{x,y} }
  // m: { centre:{x,y}, offX, offY, area:{x0,y0,x1,y1} }   (offX/offY: machine pen offset, without the tip)
  // pr: { placement:bool }
  // MARK_E: files with 2+ plates put a tiny E on the pen-up placement trace (0.0001 mm per side, cold nozzle, well
  // under one extruder step) so Studio sees each plate's drawing area on its own plate; without it plates 2+ turn
  // red and Print plate greys out (found Dec 6, confirmed with 2- and 4-plate test files).
  const Z_FIRST = 10, Z_SAFE = 15, TRAVEL = 100, PLACE_F = 1800, MARK_E = 0.0001;
  function bboxOf(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) for (const p of s.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    return [x0, y0, x1, y1];
  }
  function gcodeFor(T, plate, m, pr, title, multi = false) {
    const P = plate.pen, tip = plate.tip || { x: 0, y: 0 }, strokes = plate.strokes.filter(s => s.pts.length > 1);
    if (!strokes.length) throw new Error(`Plate "${plate.name}" has nothing to draw.`);
    const bbox = bboxOf(strokes), a = plate.area || m.area;
    if (bbox[0] < a.x0 - 1e-6 || bbox[1] < a.y0 - 1e-6 || bbox[2] > a.x1 + 1e-6 || bbox[3] > a.y1 + 1e-6)
      throw new Error(`Plate "${plate.name}" is outside the plotting area.`);
    const gx = m.centre.x - m.offX + tip.x, gy = m.centre.y - m.offY + tip.y;      // pen coords at the bed centre
    const ZF = Math.round(P.lift * 60);
    const d = ["; CHANGE_LAYER", "; Z_HEIGHT: 2.1", "; LAYER_HEIGHT: 2.1", "; layer num/total_layer_count: 1/1",
      "; update layer progress", "M73 L1", "M991 S0 P0 ;notify layer change", "",
      `; ===== ${title} =====`, "G90", `G1 Z${Z_SAFE} F600`, `G1 X${t3(m.centre.x)} Y${t3(m.centre.y)} F6000`,
      `G92 X${t3(gx)} Y${t3(gy)} ; pen offset incl. this pen's tip offset`, "M104 S0", "M400"];
    // no pen-insert wait: the pen stays in its sliding holder the whole time (Dec 9)
    d.push(`M204 S${Math.round(P.accel)}`, `G1 Z${Z_FIRST} F${ZF}`, "", "; FEATURE: Outer wall", `; LINE_WIDTH: ${t3(P.penW)}`);
    if (multi) {
      // multi-plate file: the pen-up trace always runs and carries the tiny E (Print plate on plates 2+)
      d.push("; placement check: pen-up trace of the drawing's bounding box", `G1 X${f3(bbox[0])} Y${f3(bbox[1])} F${TRAVEL * 60}`,
        "; tiny E on the pen-up trace so Studio sees this plate's drawing area (Print plate on plate 2+)");
      for (const [x, y] of [[bbox[2], bbox[1]], [bbox[2], bbox[3]], [bbox[0], bbox[3]], [bbox[0], bbox[1]]]) d.push(`G1 X${f3(x)} Y${f3(y)} E${MARK_E} F${PLACE_F}`);
      d.push(pr.placement ? "G4 S2" : "", "");
    } else if (pr.placement) {
      d.push("; placement check: pen-up trace of the drawing's bounding box");
      for (const [x, y] of [[bbox[0], bbox[1]], [bbox[2], bbox[1]], [bbox[2], bbox[3]], [bbox[0], bbox[3]], [bbox[0], bbox[1]]]) d.push(`G1 X${f3(x)} Y${f3(y)} F${PLACE_F}`);
      d.push("G4 S2", "");
    }
    let draw = 0, trav = 0, pos = { x: gx, y: gy };
    const dwellMs = Math.round(P.dwell * 1000);
    strokes.forEach((s, k) => {
      const p0 = s.pts[0];
      if (k) d.push(`G1 Z${t3(P.zUp)} F${ZF}`);
      d.push(`G1 X${f3(p0.x)} Y${f3(p0.y)} F${TRAVEL * 60}`, `G1 Z${t3(P.zDraw)} F${ZF}`);
      if (dwellMs > 0) d.push(`M400 P${dwellMs}`);
      d.push(`G1 F${Math.round(P.speed * 60)}`);
      trav += Math.hypot(p0.x - pos.x, p0.y - pos.y);
      for (let i = 1; i < s.pts.length; i++) {
        const q = s.pts[i], r = s.pts[i - 1];
        draw += Math.hypot(q.x - r.x, q.y - r.y);
        d.push(`G1 X${f3(q.x)} Y${f3(q.y)} E0`);
      }
      pos = s.pts[s.pts.length - 1];
    });
    d.push(`G1 Z${t3(P.zUp)} F${ZF}`, "M204 S6000", "");
    const lifts = strokes.length;
    const tDraw = draw / P.speed + trav / TRAVEL + lifts * (2 * (P.zUp - P.zDraw) / P.lift + P.dwell);
    const tTotal = tDraw + 90;
    // end code: undo exactly this G92, then relabel the bed centre
    let n1 = 0, n2 = 0;
    const tail = T.tail.map(l => {
      if (!n1 && l.startsWith("G1 X71 Y69")) { n1++; return `G1 X${t3(gx)} Y${t3(gy)} F6000`; }
      if (n1 && !n2 && l.startsWith("G92 X90 Y90")) { n2++; return `G92 X${t3(m.centre.x)} Y${t3(m.centre.y)}`; }
      return l;
    });
    if (!n1 || !n2) throw new Error("Template end code has no offset lines to rewrite.");
    const mmss = t => `${Math.floor(t / 60)}m ${Math.floor(t % 60)}s`;
    const head = T.head.map(l => l.startsWith("; total layer number:") ? "; total layer number: 1"
      : l.startsWith("; model printing time:") ? `; model printing time: ${mmss(tDraw)}; total estimated time: ${mmss(tTotal)}` : l);
    const text = [...head, ...d, ...tail, ...T.after].join("\n");
    return { text, bbox, stats: { draw, travel: trav, lifts, tDraw, tTotal } };
  }

  // ---- zip ----
  function dosTime(dt = new Date()) {
    return { time: (dt.getHours() << 11) | (dt.getMinutes() << 5) | (dt.getSeconds() >> 1),
             date: ((dt.getFullYear() - 1980) << 9) | ((dt.getMonth() + 1) << 5) | dt.getDate() };
  }
  async function entry(name, u8, when) {
    const crc = crc32(u8);
    if (canDeflate) { const c = await deflate(u8); return { n: name, m: 8, crc, us: u8.length, data: c, ...when }; }
    return { n: name, m: 0, crc, us: u8.length, data: u8, ...when };
  }
  function zip(entries) {
    const parts = [], central = [];
    let off = 0;
    for (const e of entries) {
      const name = enc.encode(e.n), h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0, true); h.setUint16(8, e.m, true);
      h.setUint16(10, e.time, true); h.setUint16(12, e.date, true); h.setUint32(14, e.crc, true);
      h.setUint32(18, e.data.length, true); h.setUint32(22, e.us, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, e.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0, true); c.setUint16(10, e.m, true);
      c.setUint16(12, e.time, true); c.setUint16(14, e.date, true); c.setUint32(16, e.crc, true);
      c.setUint32(20, e.data.length, true); c.setUint32(24, e.us, true); c.setUint16(28, name.length, true);
      c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + e.data.length;
    }
    const cdSize = central.reduce((s, u) => s + u.length, 0), z = new DataView(new ArrayBuffer(22));
    z.setUint32(0, 0x06054b50, true); z.setUint16(8, entries.length, true); z.setUint16(10, entries.length, true);
    z.setUint32(12, cdSize, true); z.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(z.buffer)], { type: "application/octet-stream" });
  }

  // ---- whole file ----
  // opts: { plates:[...], machine, print, title }. thumb(strokes, px) -> Promise<Uint8Array> (PNG); omit for no thumbnails.
  async function build(opts, thumb) {
    const T = await template(), when = dosTime();
    const plateSi = /  <plate>[\s\S]*?<\/plate>\n/.exec(T.sliceInfo)[0], plateMs = /  <plate>[\s\S]*?<\/plate>\n/.exec(T.modelSettings)[0];
    const files = new Map(), siPlates = [], msPlates = [], results = [], multi = opts.plates.length > 1;
    for (let k = 0; k < opts.plates.length; k++) {
      const n = k + 1, pl = opts.plates[k];
      const g = gcodeFor(T, pl, opts.machine, opts.print, `${opts.title}, plate ${n}: ${pl.name}`, multi);
      results.push(g);
      const gb = enc.encode(g.text);
      files.set(`Metadata/plate_${n}.gcode`, gb);
      files.set(`Metadata/plate_${n}.gcode.md5`, enc.encode(md5(gb).toUpperCase()));
      if (thumb) {
        const big = await thumb(pl.strokes, 512), small = await thumb(pl.strokes, 128);
        files.set(`Metadata/plate_${n}.png`, big); files.set(`Metadata/plate_${n}_small.png`, small);
        for (const f of [`plate_no_light_${n}`, `top_${n}`, `pick_${n}`]) files.set(`Metadata/${f}.png`, big);
      }
      const pj = JSON.parse(JSON.stringify(T.plateJson)), bb = g.bbox;
      pj.bbox_all = bb;
      for (const o of pj.bbox_objects || []) { o.bbox = bb; o.area = (bb[2] - bb[0]) * (bb[3] - bb[1]); o.layer_height = 2.1; }
      files.set(`Metadata/plate_${n}.json`, enc.encode(JSON.stringify(pj)));
      let p = plateSi.replace('key="index" value="1"', `key="index" value="${n}"`)
        .replace(/key="prediction" value="\d+"/, `key="prediction" value="${Math.floor(g.stats.tTotal)}"`)
        .replace(/key="weight" value="[\d.]+"/, 'key="weight" value="0.00"')
        .replace(/key="pause_count" value="\d+"/, 'key="pause_count" value="0"')
        .replace(/layer_ranges="[^"]*"/, 'layer_ranges="0 0"')
        .replace(/\s*<pause_list>[\s\S]*?<\/pause_list>/, "");
      siPlates.push(p);
      const safe = String(pl.name).replace(/[<>&"]/g, "");
      let q = plateMs.replace('key="plater_id" value="1"', `key="plater_id" value="${n}"`)
        .replace('key="plater_name" value=""', `key="plater_name" value="${safe}"`)
        .replace(/plate(_no_light)?_1/g, s => s.slice(0, -1) + n).replace("top_1.png", `top_${n}.png`).replace("pick_1.png", `pick_${n}.png`);
      msPlates.push(q);
    }
    if (multi) {   // mirror Studio's own multi-plate export: one gcode relationship and one filament sequence per plate
      const rel = / <Relationship [^>]*plate_1\.gcode[^>]*\/>\n?/.exec(T.rels)[0], fseq = {};
      const rels = opts.plates.map((_, k) => rel.replace("plate_1.gcode", `plate_${k + 1}.gcode`).replace('Id="rel-1"', `Id="rel-${k + 1}"`));
      opts.plates.forEach((_, k) => { fseq[`plate_${k + 1}`] = T.fseq.plate_1; });
      files.set("Metadata/_rels/model_settings.config.rels", enc.encode(T.rels.replace(rel, rels.join(""))));
      files.set("Metadata/filament_sequence.json", enc.encode(JSON.stringify(fseq)));
    }
    files.set("Metadata/slice_info.config", enc.encode(T.sliceInfo.replace(plateSi, siPlates.join(""))));
    files.set("Metadata/model_settings.config", enc.encode(T.modelSettings.replace(plateMs, msPlates.join(""))));
    const out = [], seen = new Set();
    for (const e of T.entries) {
      seen.add(e.n);
      if (files.has(e.n)) out.push(await entry(e.n, files.get(e.n), { time: e.time, date: e.date }));
      else out.push({ n: e.n, m: e.m, crc: e.crc, us: e.us, data: e.data, time: e.time, date: e.date });
    }
    for (const [name, u8] of files) if (!seen.has(name)) out.push(await entry(name, u8, when));
    return { blob: zip(out), plates: results };
  }

  return { build, gcodeFor, template, md5, crc32 };
})();
