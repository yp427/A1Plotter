# A1 Plotter

Web app that turns SVGs, images, text, pattern generators and STL models into a pen-plotter `.gcode.3mf` for a Bambu A1 mini with a pen mount.
Open the file in Bambu Studio and Send.

Live: https://yp427.github.io/A1Plotter/

## Files
- `app.src.html` (page, styles, dark/light theme) + `app.js` (items, selection, undo, halo, preview with rulers, zoom and plot simulation, export UI), `svgimport.js`, `fill.js`, `patterns.js` (fill patterns), `stroke.js`, `trace.js`, `colours.js` (colour merging for SVGs, colour detection and split for images), `smooth.js`, `thin.js`, `text.js`, `stipple.js`, `gen.js` (generators, 3D hidden lines, STL), `export.js`: source
- `hershey.js`: Hershey single-stroke fonts (public domain), inlined by the build
- `opentype.min.js`: opentype.js (MIT), loaded on demand when a TTF/OTF font is added; served next to `index.html`
- `Plotter template.gcode.3mf`: Studio export the app builds every file from
- `build.py`: inlines the scripts and embeds the template into `index.html`
- `index.html`: the built app, served by GitHub Pages. Don't edit it by hand.

## Update
1. Edit the source files.
2. `python3 build.py "Plotter template.gcode.3mf"`
3. Commit and push to `main`. Pages updates in a minute or two.
