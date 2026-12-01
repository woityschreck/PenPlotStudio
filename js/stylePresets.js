// Built-in style presets (Style section → preset list). Only the listed parameters change; the rest keep the
// style's defaults. Sizes in mm, as shown in the UI. Tuned for A4/A5 and the 10×15 photo format.
export const STYLE_PRESETS = {
  harmonograph: {
    'Rose window': { f1: 3, f2: 2, f3: 3.004, f4: 2, p1: 0, p2: 90, p3: 0, damping: 0.002, duration: 900 },
    'Feather (dense)': { f1: 2.002, f2: 2, f3: 3, f4: 3.003, p1: 90, p2: 0, p3: 60, damping: 0.0015, duration: 1500 },
    'Knot': { f1: 3.001, f2: 4, f3: 4, f4: 3.002, p1: 45, p2: 0, p3: 90, damping: 0.004, duration: 600 },
  },
  spirograph: {
    'Flower': { bigR: 100, smallR: 20, pen: 40, copies: 1, shrink: 0 },
    'Guilloche rosette': { bigR: 96, smallR: 36, pen: 60, copies: 12, shrink: 0 },
    'Lace rings': { bigR: 90, smallR: 50, pen: 70, copies: 10, shrink: 0.03 },
  },
  phyllotaxis: {
    'Sunflower seeds': { count: 1500, rMin: 0.3, rMax: 1.6, filled: false, useImage: false },
    'Filled dots': { count: 500, rMin: 0.6, rMax: 3.2, filled: true, useImage: false },
    'Photo dots': { count: 3500, rMin: 0.2, rMax: 1.8, filled: false, useImage: true },
  },
  truchet: {
    'Fine waves': { tile: 5, shape: 'arcs', double: false, useImage: false },
    'Big arcs': { tile: 16, shape: 'arcs', double: true, useImage: false },
    'Diagonal maze': { tile: 6, shape: 'lines', useImage: false },
  },
  roseCurves: {
    'Mandala': { n: 7, d: 3, copies: 8, step: 0.08, twist: 10 },
    'Star burst': { n: 5, d: 1, copies: 12, step: 0.07, twist: 0 },
    'Web': { n: 8, d: 5, copies: 3, step: 0.15, twist: 22.5 },
  },
  moireCircles: {
    'Fine': { spacing: 0.8, offset: 10, sets: 2 },
    'Three centres': { spacing: 1.5, offset: 30, sets: 3 },
    'Bold': { spacing: 2.5, offset: 40, sets: 2 },
  },
  noiseFlow: {
    'Hair': { noiseSize: 60, swirl: 1.5, separation: 0.8, maxLen: 600, minLen: 10 },
    'Calm currents': { noiseSize: 200, swirl: 0.6, separation: 2, maxLen: 1000, minLen: 20 },
    'Whirls': { noiseSize: 40, swirl: 3, separation: 1.2, maxLen: 400, minLen: 6 },
  },
  noiseRidges: {
    'Pulsar': { spacing: 3, amp: 30, noiseSize: 14, width: 0.45, sharpness: 3, hidden: true },
    'Mountain range': { spacing: 2, amp: 18, noiseSize: 30, width: 1.6, sharpness: 1.5, hidden: true },
    'Dunes': { spacing: 1.6, amp: 8, noiseSize: 50, width: 2, sharpness: 1, hidden: true },
  },
  maze: {
    'Fine': { cell: 3, solution: false },
    'Puzzle (big cells)': { cell: 12, solution: false },
    'With solution': { cell: 6, solution: true },
  },
  subdivision: {
    'Mondrian': { depth: 5, minSize: 20, stopChance: 0.25, empty: 0.6, density: 0.5, useImage: false },
    'Dense': { depth: 9, minSize: 4, stopChance: 0.1, empty: 0.1, density: 1, useImage: false },
    'Photo tiles': { depth: 10, minSize: 3, stopChance: 0.05, empty: 0, density: 1, useImage: true },
  },
  lsystem: {
    'Snowflake': { system: 'koch', iterations: 4 },
    'Dragon': { system: 'dragon', iterations: 12 },
    'Sierpinski': { system: 'sierpinski', iterations: 7 },
    'Gosper': { system: 'gosper', iterations: 4 },
    'Plant': { system: 'plant', iterations: 6 },
  },
  polygonTunnel: {
    'Square whirl': { sides: 4, twist: 0.06, count: 120 },
    'Triangle': { sides: 3, twist: 0.08, count: 150 },
    'Hexagon fine': { sides: 6, twist: 0.04, count: 250 },
  },
  bubbles: {
    'Foam': { rMin: 0.6, rMax: 6, sizeBias: 2, gap: 0.3, attempts: 150000, rings: false },
    'Big bubbles': { rMin: 1, rMax: 30, sizeBias: 3, gap: 0.8, attempts: 120000, rings: true },
    'Dense & small': { rMin: 0.4, rMax: 3, sizeBias: 1.5, gap: 0.2, attempts: 300000, rings: false },
  },
};
