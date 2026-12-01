// Built-in layer presets: complete layer stacks with pens and colour mode.
// Later layers use "Cut out below", so the layers before them automatically leave their region free.
// Mask positions are % of the drawing area; the "Eye" presets are tuned for a landscape close-up of an eye
// (pupil near 54 % / 49 %, iris filling about half the width).

const IRIS = { type: 'ellipse', x: 29.7, y: 13.8, w: 48.5, h: 70.7, invert: false, clip: true };
const PUPIL = { type: 'ellipse', x: 48.2, y: 39.0, w: 12.4, h: 18.4, invert: false, clip: true };

const pen = (name, color, width = 0.3) => ({ name, color, width, enabled: true });
const layer = (name, styleId, params, { pens = null, tone = 'colour', mask = null, combine = 'over', seed = 1 } = {}) =>
  ({ name, styleId, styleParams: { [styleId]: params }, pens, tone, combine, seed, mask: mask ? { ...mask } : { type: 'all' } });

export const LAYER_PRESETS = {
  'Eye: spiral + blue iris': {
    paper: { orientation: 'landscape' }, mode: 'palette',
    pens: [pen('Black', '#141414'), pen('Blue', '#2a5d8f')],
    layers: [
      layer('Spiral B/W', 'spiral', { spacing: 1.1, amp: 0.55, wlLight: 4, wlDark: 0.7, cx: 54.3, cy: 49.1, skip: 0.04 }, { pens: [0], tone: 'brightness' }),
      layer('Iris scribbles', 'spiralCircular', { spacing: 0.9, amp: 0.5, wlLight: 2.5, wlDark: 0.5, cx: 54.3, cy: 49.1, skip: 0.05 }, { pens: [1], tone: 'brightness', mask: IRIS, combine: 'cut' }),
      layer('Pupil', 'spiral', { spacing: 0.45, amp: 0, wlLight: 4, wlDark: 4, cx: 54.3, cy: 49.1, skip: 0.3 }, { pens: [0], tone: 'brightness', mask: PUPIL, combine: 'cut' }),
    ],
  },
  'Eye: sketch with colour iris': {
    paper: { orientation: 'landscape' }, mode: 'palette',
    pens: [pen('Black', '#141414'), pen('Steel blue', '#3d6f99')],
    layers: [
      layer('Sketch B/W', 'sketchLines', { maxLines: 16000, minLen: 1, maxLen: 6, lighten: 0.5, brush: 0.6, stop: 0.12 }, { pens: [0], tone: 'brightness' }),
      layer('Iris fibres', 'sketchSobel', { maxLines: 20000, minLen: 0.8, maxLen: 4, tests: 24, lighten: 0.55, brush: 0.5, maxSegs: 40, maxTurn: 180, stop: 0.12 }, { pens: [1], tone: 'brightness', mask: IRIS, combine: 'cut' }),
      layer('Pupil', 'hatch', { levels: 3, spacing: 0.45, angle: 45, angleStep: 60, minDark: 0.25, minSeg: 0.3 }, { pens: [0], tone: 'brightness', mask: PUPIL, combine: 'cut' }),
    ],
  },
  'Eye: streamlines + stipple iris': {
    paper: { orientation: 'landscape' }, mode: 'palette',
    pens: [pen('Black', '#141414'), pen('Blue', '#2a5d8f')],
    layers: [
      layer('Streamlines', 'flow', { smooth: 3, sepMin: 0.35, sepMax: 6, step: 0.5, maxLen: 300, minLen: 4, minDark: 0.12, seeds: 50000 }, { pens: [0], tone: 'brightness' }),
      layer('Iris stipple', 'stipple', { points: 9000, iters: 15, gamma: 1.1, dot: 'circle', rMin: 0.15, rMax: 0.7 }, { pens: [1], tone: 'brightness', mask: IRIS, combine: 'cut' }),
      layer('Pupil', 'hatch', { levels: 3, spacing: 0.45, angle: 45, angleStep: 60, minDark: 0.25, minSeg: 0.3 }, { pens: [0], tone: 'brightness', mask: PUPIL, combine: 'cut' }),
    ],
  },
  'Eye: CMYK halftone + edges': {
    paper: { orientation: 'landscape' }, mode: 'cmyk',
    pens: [pen('Cyan', '#00a3e0'), pen('Magenta', '#e0007a'), pen('Yellow', '#ffd400'), pen('Black', '#141414')],
    layers: [
      layer('Halftone CMYK', 'halftone', { cell: 2, shape: 'circle', fill: true, scale: 1.05, angle: 15, penAngle: 30, minDark: 0.04 }),
      layer('Iris edges', 'edges', { smooth: 1.4, low: 0.1, high: 0.24, minLen: 3 }, { pens: [3], tone: 'brightness', mask: IRIS, combine: 'over' }),
    ],
  },
  'Eye: TSP line + iris contours': {
    paper: { orientation: 'landscape' }, mode: 'palette', image: { contrast: 50 },
    pens: [pen('Black', '#141414'), pen('Blue', '#2a5d8f')],
    layers: [
      layer('TSP line', 'tsp', { points: 12000, iters: 12, gamma: 2.2, optTime: 4 }, { pens: [0], tone: 'brightness' }),
      layer('Iris contours', 'contours', { levels: 16, smooth: 0.8, minDark: 0.1, minLen: 1 }, { pens: [1], tone: 'brightness', mask: IRIS, combine: 'cut' }),
      layer('Iris TSP', 'tsp', { points: 7000, iters: 12, gamma: 3, optTime: 3 }, { pens: [0], tone: 'brightness', mask: IRIS, combine: 'over' }),
    ],
  },
  'Eye: colour mosaic + edges': {
    paper: { orientation: 'landscape' }, mode: 'palette', image: { saturation: 190, brightness: 10 },
    pens: [pen('Black', '#141414'), pen('Steel blue', '#3d6f99'), pen('Light blue', '#9cc0d6'), pen('Sienna', '#a0522d'), pen('Peach', '#e0a080')],
    layers: [
      layer('Mosaic', 'mosaicVoronoi', { cells: 1100, gamma: 0.6, fill: 'zigzag', angleMode: 'random', density: 1, outline: false }, { pens: [0, 1, 2, 3, 4] }),
      layer('Edges', 'edges', { smooth: 1.2, low: 0.09, high: 0.22, minLen: 2 }, { pens: [0], tone: 'brightness' }),
    ],
  },
};
