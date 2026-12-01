# PenPlot Studio

Turn photos, SVGs and generative patterns into drawings for a pen plotter – in the browser, on your own computer.

<table>
  <tr>
    <td width="25%"><img src="docs/images/sunflower.png" alt="Half a sunflower: petals as contour lines, a stippled centre, horizontal lines behind"></td>
    <td width="25%"><img src="docs/images/bubbles.png" alt="Packed circles of many sizes, the larger ones with inner rings"></td>
    <td width="25%"><img src="docs/images/spirograph.png" alt="A spirograph rosette of overlapping loops"></td>
    <td width="25%"><img src="docs/images/noise-flow.png" alt="Long flowing lines that follow a smooth noise field, like hair"></td>
  </tr>
  <tr>
    <td>Sunflower: three layers (waves, contours, stippling) with masks</td>
    <td>Bubbles, preset “Big bubbles”</td>
    <td>Spirograph, preset “Guilloche rosette”</td>
    <td>Noise Flow, preset “Hair”</td>
  </tr>
</table>

PenPlot Studio converts an image into plotter paths (lines, hatching, stippling, contours …), lets you stack several
styles as layers with masks and different pens, and writes G-code, SVG, PDF or HPGL. Everything runs locally: no
account, no upload, no build step. Bubbles, spirograph and noise flow are generative styles – they need no image.

## Features

- **88 drawing styles** in 10 groups: sketch lines, hatching and engraving, spirals, Hilbert curve, string art,
  streamlines and contours, stippling / TSP / triangulation / Voronoi with four point samplers, halftone, dither,
  mosaics, a 3D mesh surface, text and frames – plus **13 generative styles** that need no photo (harmonograph,
  spirograph, phyllotaxis, Truchet tiles, rose curves, moiré, noise flow, noise ridges, maze, subdivision,
  L-system fractals, polygon tunnel, bubbles) with 41 built-in presets.
- **Layers**: each layer has its own style, seed, pens and mask (painted, tone range, rectangle, ellipse). Layers can
  draw over each other, cut out the area below, or share the tone. Built-in and own layer presets.
- **Pens and colour**: pen sets (black, CMYK, RGB, sepia …), colour separation or brightness per layer, ink blending
  in the preview.
- **Plotter-friendly paths**: smoothing, even resampling (no micro-moves), simplification, joining and travel
  sorting; estimated plot time.
- **Export**: G-code (one program per pen, or one file with pen-change pauses), SVG (layers or one file per pen),
  PDF, PNG, HPGL, WebM video of the plot, and project files (`.ppsproj`, include the original image).
- **Send to OctoPrint**: upload G-code directly, optionally start the print.
- **Comfort**: undo/redo, a slider resets with a double-click, the mouse wheel steps the number fields, default
  import/export folders (Chrome/Edge), and the session survives a page reload.

## Quick start

Requirements: Python 3 and Chrome or Edge (Firefox works too, without default folders).

```bash
python serve.py 5180
```

Then open <http://127.0.0.1:5180>. On Windows, double-click `start.bat` instead.

The sidebar follows the work order:

1. **Image** – paper size, the image and its adjustments (brightness, contrast, gamma, blur …).
2. **Drawing** – layers, masks, pens and the style of the selected layer.
3. **Output** – save and export, OctoPrint, path optimisation, machine and G-code settings.

No image at hand? Pick a generative style, or open one of the projects in [`designs/`](designs/). A project can also
be opened by link: `http://127.0.0.1:5180/?project=designs/02_sonnenblume.ppsproj` (or `?sample` for the sample
image).

## Plotter setup

Machine profiles live in `js/machines.js`:

- **CR-10S pen plotter (Marlin, Z set by hand)** – the default. Before starting, lower the pen onto the paper by
  hand; the program sets that height as Z0 (`G92 Z0`), lifts 10 mm, homes X/Y and draws.
- **CR-10S (Marlin, Z homing)**, **GRBL servo pen** and **GRBL Z pen**, plus your own saved profiles.

The paper position on the bed (“Paper corner X/Y on machine”) is always yours to set; profiles never change it. On
export, PenPlot Studio warns when the pen would leave the bed.

**OctoPrint**: browsers may not call OctoPrint directly (CORS), so `serve.py` relays the upload. Enter the address
and an application key under *Output → Send to OctoPrint*. The key is kept in the browser only and is never written
into project files.

## Keyboard

| Key | Action |
| --- | --- |
| Ctrl+Enter | Generate |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+O / Ctrl+S | Open image / save project |
| Ctrl+V | Paste an image |
| F | Fit the paper to the view |
| Esc | Stop painting a mask, or cancel the generation |

## Project layout

| Path | Contents |
| --- | --- |
| `index.html`, `styles.css`, `js/main.js` | The app (plain ES modules, no build) |
| `js/styleDefs.js` | Style registry: parameters and defaults |
| `js/pfm.js`, `sketch.js`, `pointart.js`, `waves.js`, `styles2.js`, `generative.js` | Style generators (run in a Web Worker) |
| `js/optimize.js`, `export.js`, `machines.js` | Path optimiser, exporters, machine profiles |
| `serve.py`, `start.bat` | Local server with the OctoPrint relay |
| `designs/` | Example projects and the scripts that made them |
| `tests/` | Self-test and helpers |

## Tests

Open <http://127.0.0.1:5180/tests/selftest.html> while the server runs. It checks the geometry helpers, image
processing, masks, all exporters and every style with default, minimum and maximum values, on white and black
images, and for reproducibility (about 600 checks). `?quick` skips the extreme values; `?only=styles` (or `unit`,
`image`, `export`, `presets`) runs one group.
