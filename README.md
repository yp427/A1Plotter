# A1 Plotter

Web app that turns an SVG or image into a pen-plotter `.gcode.3mf` for a Bambu A1 mini with a pen mount.
Open the file in Bambu Studio and Send.

Live: https://yp427.github.io/A1Plotter/

## Files
- `app.src.html` + `svgimport.js`, `fill.js`, `stroke.js`, `trace.js`, `smooth.js`, `thin.js`, `export.js`: source
- `Plotter template.gcode.3mf`: Studio export the app builds every file from
- `build.py`: inlines the scripts and embeds the template into `index.html`
- `index.html`: the built app, served by GitHub Pages. Don't edit it by hand.

## Update
1. Edit the source files.
2. `python3 build.py "Plotter template.gcode.3mf"`
3. Commit and push to `main`. Pages updates in a minute or two.
