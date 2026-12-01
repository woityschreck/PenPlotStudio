# PenPlot Studio – Status

Local browser app: image → pen plotter drawing (in the style of DrawingBotV3, built independently).
Start: `start.bat` (serve.py, no-cache server on http://127.0.0.1:5180).

## Status 2026-12-01 – v2
- **70 styles**, searchable:
  - Sketch: Lines, Squares, Quad/Cubic Béziers, Catmull-Rom, Sweeping Curves, Waves, Sobel Edges, Flow Field, Superformula, Shapes, Scribble
  - Lines: Cross Hatching, Hatch Sawtooth, Hatch Circular Scribbles, Waves, Engraving, Ridgelines, Spiral (+ Sawtooth/Circular Scribbles), Hilbert Curve, String Art
  - Streamlines: Edge Field, Flow Field, Superformula, Brush Strokes, Contours, Edges (Canny)
  - Points: {Adaptive, LBG, Voronoi} × {Shapes, Triangulation, Tree, Stippling, Dashes, Letters, Diagram, TSP, Circular Scribbles} + Grid × {Shapes, Stippling, Dashes, Letters, Circular}
  - Grids & mosaics: Halftone, Dither, Circle Packing, Quadtree, Mosaic Rectangles/Voronoi/Segments/Custom Tiles
  - Special: SVG Converter, Pen Calibration, Area Calibration
- **Layers** (layer = style + parameters + seed + mask + pen selection), combined per pen; results cached per layer
- **Masks**: paint by hand (brush/erase/fill/clear), tone range, rectangle, ellipse; invert; optionally cut paths at the edge; overlay display
- Export: SVG (layers, optionally one file per pen), **PDF** (vector, one PDF layer per pen), G-code, HPGL, PNG, **WebM animation**, project file (incl. masks/SVG)
- Paper colour, "Trace frame" for GRBL, single-stroke font (letters/labels)
- Tested: all 70 styles run without errors (single values up to ~2 s), layers + painted mask + SVG layer combined, PDF rendered in Chrome, WebM 764×1080 recorded

## Test 2026-12-01
- Self-test: `tests/selftest.html` (via the server; `?quick` skips extreme values, `?only=unit|image|export|styles`)
  - 426 style runs (every style: default/min/max/white/black/reproducibility) + 45 tests for basics, geometry, masks, image, export (SVG/G-code/HPGL/PDF), SVG import, GRBL simulation
  - Result: all passed; 4 warnings = runtime > 20 s only at extreme maximum values (stippling/circular scribbles with 60,000 points)
- UI tests (`tests/uihelpers.js`): layers, style search, presets, seed, auto mode, pen sets, colour modes, per-layer pens, all mask types, paper, image position, adjustments, optimisation, view, all exports, project roundtrip, drag & drop, paste, shortcuts, cancel, plotter panel, animation – all OK
- Bugs found and fixed: sliders inactive after the first generation (params object was replaced), hatch sawtooth/circular drew sines, Delaunay missing edge triangles, stack overflow when clipping very many paths, SVG import let `onload` handlers through, project reload not identical (JPEG), pen set kept CMYK mode for RGB pens, "Gold on black" did not set dark paper, no hint for an empty drawing

## Addition 2026-12-01
- Per-layer "Tone source": colour separation (global colour mode) or image brightness (B/W). Use case: B/W layer (black only, brightness, inverted mask) + colour layer (colour pens, colour separation, mask on balloons etc.) – tested.

- "Auto" off now applies everywhere (also when loading images/SVG/projects); the image shows faintly as a preview, the Generate button glows and the status line says "outdated". Generate reuses unchanged layers (cache). Tested.

- **Layer overlap** per layer (Mask section): Draw over / Cut out below (earlier layers leave the region free, paths are cut) / Share tone (both at half density). Shown in the layer list.
- **Layer presets** (Layers section): built-in + your own (saves layers, pens, colour mode, masks). 6 built-in eye presets (`js/layerPresets.js`, tuned for a landscape eye close-up; can optionally set paper orientation and image adjustments).
- Image preview with Auto off: shows the adjusted photo at full strength (brightness/contrast etc. visible), also while an outdated drawing exists.

- **Machine profiles** (Export → G-code, `js/machines.js`): default "CR-10S Penplotter (Marlin, Z pen)" taken from the `Penplotter` project (banner.py): pen Z1.7/Z5 F600, draw F2400, travel F6000, Z homing next to the paper at X10 Y150, end bed to the front + M84, paper centred on the 300×300 bed. Plus GRBL servo / GRBL Z. Your own profiles can be saved.
- G-code: travel moves always carry F (Marlin would otherwise crawl at F600) (USB control was removed later).

- **Default profile is now "CR-10S (Marlin, Z set by hand)"** (like to_gcode.py, at the user's request after the Z adjustment): before starting, set Z by hand to paper height → `G92 Z0` → 10 mm up (no marks while homing) → `G28 X Y` → travel height Z3, pen Z0/Z3 F600. The spring-holder profile remains as "Z homing". **One program per pen** (each with homing) is the recommended way for pens of different length; single file optional with pen change via `@pause` (OctoPrint) + set Z by hand + `G92 Z0`. Plotter panel: Z up/down (0.05–5 mm), "Z = paper" (G92 Z0).
- **Paper position:** paper lies landscape on the bed, front-left corner at **X10 Y10** (default; Export → G-code "Paper corner X/Y on machine"). The offset is always set by the user – machine profiles contain no offset and never change it; no automatic centring. Range check on export/plot: warns if the pen would have to leave the bed (the paper may overhang).
- **05 cat drawn freely** (`make_cat_drawing.py`, original illustration in engraving style, 10×15): fur as streamlines along a constructed fur direction (from the nose bridge outward, around the eyes, to the tip inside the ears, neck ruff downward), shading via line spacing; eyes (lid, iris ring + rays, slit pupil, highlight), hatched nose, mouth, whisker dots, whiskers, ear hair as single lines → SVG layer. ~8 min plot time. (Other artists' templates are not copied, only the style.)
- **06 cat in moonlight** (in `make_designs.py`, woodcut style after the whale template, 10×15, navy): sky horizontal lines, moon as rings, cat seen from behind as contour lines of a distance-transform relief (even line spacing), bushy curled tail, rooftop ridge as wave lines; tone masks + "Cut out below". ~13 min.
- **Send to OctoPrint** (Plotter section): address (default http://octopi.local, set your own once – it is kept in the browser), API key (stays in the browser, never written into project files), "Test connection", "Upload G-code" (one file per pen or a single file), optional "start plotting" with a confirmation. serve.py relays /octoprint/version and /octoprint/upload (CORS). Tested against a fake OctoPrint (wrong key, upload, start flag) – not yet against the real Pi.
- **Text / Dedication** style (lines with "|", size, position, alignment, rotation, spacing, stroke weight; font with Ä Ö Ü ß , ' & ( ) ♥) and **Frame** style (single/double/rounded, corner ornaments hearts/dots/brackets).
- **Generative styles** (`js/generative.js`, group "Generative", no photo needed): Harmonograph, Spirograph/Guilloche (laps until closed shown/capped at 40), Phyllotaxis (optionally dot size from the image), Truchet Tiles (optionally orientation from the image).
- 2026-12-01: 9 more generative styles: Rose Curves, Moiré Circles, Noise Flow, Noise Ridges (pulsar/mountains, hidden lines), Maze (+ solution), Subdivision (hatched tiles, optionally from the image), L-System Fractals (Koch, dragon, Sierpinski, Gosper, plant), Polygon Tunnel, Bubbles. **Built-in style presets** (`js/stylePresets.js`, 41 presets for all 13 generative styles) appear in the Style section's preset list under "Built-in" (own presets under "My presets"). Self-test group `?only=presets` checks every preset; visual check page `tests/presetgallery.html` (`?style=<id>&scale=0.4`).
- 2026-12-02: **Release v1.0.0** published on GitHub (tag on 1e8a2c8) with `PenPlotStudio-Designs.zip` (sunflower, bubbles, spirograph, noise flow + previews; built in `../PenPlotStudio_release/`, no cat designs).
- 2026-12-02: **Real plot test passed** (user, on the CR-10S via the app). Git history cleaned: plotter head CAD files and old README images removed from all commits (they stay local, in .gitignore / no longer used).
- 2026-12-02: **Windows start:** README quick start written for Windows users (install Python, Download ZIP, double-click start.bat, troubleshooting table). `start.bat` finds `python` or the `py` launcher, explains how to install Python if neither exists, and opens the browser only after the server is up (`serve.py --open`). `serve.py` no longer reuses a busy port (Windows let a second copy start silently); a second start.bat just opens the running app.
- 2026-12-01: **README** with 4 images in `docs/images/` (sunflower, bubbles, spirograph, noise flow – four equal 2:3 cards in one row), rendered with headless Edge. New URL parameters: `?project=<path>` opens a project from the server, `?sample` the sample image, `?tab=image|draw|output`. Tab summaries shortened so they fit.
- 2026-12-01: **On GitHub (public):** https://github.com/woityschreck/PenPlotStudio, branch `main`. Not uploaded on purpose: `designs/04_kater_aus_foto.ppsproj` (contains the cat photo, in .gitignore); default OctoPrint address is `http://octopi.local` (the real one stays in the browser settings). Do not commit home-network addresses, keys or photos.
- 2026-12-01: **Session survives F5** (`js/session.js`): the original image file and the full settings (incl. masks/SVG) are autosaved in the browser's IndexedDB store `penplot` (built into the browser, nothing to install; also holds the default folders). On reload the image comes back and the drawing is regenerated; if localStorage was too small for the settings, the newer copy from IndexedDB wins. Settings are also saved when the page is closed/reloaded right after a change. "New" clears the stored image. Tested: reload, full localStorage, New.
- 2026-12-01: **Default folders** (Output → Save & export, `js/folders.js`, File System Access API, Chrome/Edge): export folder = all exports (G-code, SVG, PDF, PNG, HPGL, video, project) are written there directly instead of Downloads; same name → `-2`, `-3` unless "Overwrite" is ticked; no permission → falls back to Downloads with a message. Import folder = the open dialogs for image/project/SVG start there (without one: the folder used last time). Folder handles stored in IndexedDB, survive reloads. Tested with a browser-internal stand-in folder (the real Windows folder dialog can't be clicked by the test).
- 2026-12-01: **Sliders:** double-click a slider (or its name) resets it to its default; a ↺ next to the value appears when it differs from the default (defaults from the style, the app defaults, or a fresh layer – placement and mask included). Mouse wheel over the number field: ±1 step, Shift + wheel ±10 steps, clamped to the slider range.
- 2026-12-01: **UI redesign** (backup of the previous state: `../PenPlotStudio_backup_2026-12-01_vor-UI`). Sidebar = 3 workflow tabs (1 Image: paper/image/adjust · 2 Drawing: layers/mask/pens/style · 3 Output: save & export, OctoPrint, optimise, machine & G-code), each tab shows a short summary (paper, layers/pens, plot time). Top bar grouped: project (New, Open image, Open/Save project) · undo/redo · Generate/Auto · export. Rare options folded (layer presets, SVG/PNG/video options, G-code commands). Layer rows show pen colour dots, tools only on the active row. Status line = separate figures (plot time first). Work surface = green cutting mat with a 1 cm / 5 cm grid. Font Bahnschrift for headings/numbers. View refits after a paper change.
- 2026-12-01: **Direct USB control (Web Serial) removed** at the user's request – plotting only via G-code export / OctoPrint upload. `js/serial.js` and its self-tests deleted.
- **Placement per layer** (Style → "Placement of this layer"): move/scale/rotate, applied when the drawing is assembled (no recalculation).
- Paper: width/height always show the real size of the chosen format; typing a size switches to "Custom" and sets the orientation.
- **Undo/Redo** (↶ ↷ in the top bar, Ctrl+Z / Ctrl+Y), 80 steps.
- Without an image the app draws on a blank sheet (calibration, SVG, noise mesh work right away, also after a reload). Smoothing/resampling now keep real corners (> 35°) sharp (squares/hatching were becoming round). Area Calibration: rulers + origin marker at the front-left corner (machine origin), numbers every 50 mm.
- **"New" button** (top bar): resets image, layers, pens, masks, paper and adjustments to the defaults; keeps the machine setup (paper corner, profile, speeds, firmware) and all saved presets.
- **Plotter-friendly paths** (Optimise): smooth (Chaikin, default 2 passes) → resample at even steps ("Merge moves shorter than", default 0.4 mm) → simplify 0.03 mm; small shapes (< 8 × step) are not thinned. Sunflower: 69,061 moves (96 % < 0.3 mm) → ~12,900 (≈0 % < 0.3 mm). The Contours style now joins marching-squares pieces into lines and smooths them (they were jagged before). The design projects carry these values.
- Preview/test server from Claude now on port **5190** (launch.json), so it does not collide with the user's start.bat (5180).
- Mesh Surface: after the projection the cloth is measured and stretched to the drawing area (previously the side view left an empty strip on the right/top).
- New style **Mesh Surface (3D grid)**: grid in both directions as a height surface (noise terrain / image darkness / mixed), tilt, side view, roughness, hidden lines. Self-test 407/407 OK (quick mode).

- **Decoration designs** (`designs/`, generate with `python make_designs.py`, open via "Load project"), all in **photo format 10×15 cm portrait**: 01 heart in the cloth (Mesh Surface, red), 02 half sunflower (horizontal background lines + petal contour lines with "Cut out below" + stippled centre, tone masks), 03 cat & moon (op-art: horizontal lines, inside the cat silhouette/moon at a different angle via tone masks + "Cut out below"; the face version looked too childish). For a realistic cat, a photo is needed. **04 cat from a photo** (`make_cat_photo.py <foto>`, 15×10 landscape): the user's cat cut out (polygon tuned to this photo, background white), fur contrast spread, fur as streamlines along the body shape (rust) + smoothed contours and a face layer (dark brown); the photo itself is not stored in the project folder, only the cropped cat inside the project file. Edges style: pixel chains are now smoothed with Chaikin (no staircases). Fixed: tone masks with a range up to 1.0 (or from 0) only counted pure black/white as 50 % (soft edge at the boundary). Line-art style after the user's examples (engraving/line art). Source images are synthetic (no photos).
- Streamlines Superformula: new "Rotation" control. Loading a project keeps the current machine/G-code settings when the project contains none.

## Open / ideas
- "ECS Drawing" not built (algorithm unclear)
- Image processing runs on the main thread (short freeze at > 2 MP)
- Possible: undo, batch processing, custom letter sets/fonts

## Next step
Test with real photos and the user's own plotter; tune default parameters to taste.
