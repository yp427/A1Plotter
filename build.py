"""Build index.html: inline the app's scripts and embed the plotter template.

Usage: python3 build.py "Plotter template.gcode.3mf"
The template's zip entries are embedded as their raw compressed bytes (base64), so the page copies
unchanged entries straight into each export and only inflates the few it rewrites.
"""
import base64, json, struct, sys, zipfile

TPL = sys.argv[1] if len(sys.argv) > 1 else "Plotter template.gcode.3mf"
raw = open(TPL, "rb").read()
entries = []
with zipfile.ZipFile(TPL) as z:
    for i in z.infolist():
        o = i.header_offset
        n, e = struct.unpack("<HH", raw[o + 26:o + 30])
        data = raw[o + 30 + n + e:o + 30 + n + e + i.compress_size]
        y, mo, d, h, mi, s = i.date_time
        entries.append({"n": i.filename, "m": i.compress_type, "crc": i.CRC, "us": i.file_size,
                        "time": (h << 11) | (mi << 5) | (s // 2), "date": ((y - 1980) << 9) | (mo << 5) | d,
                        "b64": base64.b64encode(data).decode()})
template_js = "const PLOTTER_TEMPLATE = " + json.dumps({"entries": entries}, separators=(",", ":")) + ";"

s = open("app.src.html").read()
for tag, f in [("SVGIMPORT", "svgimport.js"), ("FILL", "fill.js"), ("STROKE", "stroke.js"), ("TRACE", "trace.js"), ("COLOURS", "colours.js"),
               ("SMOOTH", "smooth.js"), ("THIN", "thin.js"), ("EXPORT", "export.js"), ("PATTERNS", "patterns.js"),
               ("HERSHEY", "hershey.js"), ("TEXT", "text.js"), ("STIPPLE", "stipple.js"), ("GEN", "gen.js"), ("APP", "app.js")]:
    s = s.replace(f"/*{tag}*/", open(f).read())
s = s.replace("/*TEMPLATE*/", template_js)
open("index.html", "w").write(s)
open("template.js", "w").write(template_js)     # for tests outside the page
print("index.html", len(s), "template entries", len(entries))
