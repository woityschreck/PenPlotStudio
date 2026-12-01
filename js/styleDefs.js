// Style catalogue: shared by the UI (controls) and the worker.
// gen = generator name in pfm.js (defaults to id); fixed = hidden params merged in before generation.
// Params with mm:1 are given in millimetres and converted to processing pixels before generation.

const R = (key, label, min, max, step, def, extra = {}) => ({ type: 'range', key, label, min, max, step, def, ...extra });
const SEL = (key, label, options, def) => ({ type: 'select', key, label, options, def });
const CHK = (key, label, def) => ({ type: 'check', key, label, def });
const TXT = (key, label, def) => ({ type: 'text', key, label, def });

// ---- sketch family ----
const sketchParams = (o = {}) => [
  R('maxLines', 'Max strokes', 100, 100000, 100, o.maxLines ?? 20000),
  R('minLen', 'Min length (mm)', 0.2, 30, 0.1, o.minLen ?? 1, { mm: 1 }),
  R('maxLen', 'Max length (mm)', 0.5, 60, 0.1, o.maxLen ?? 8, { mm: 1 }),
  R('tests', 'Candidates tested', 4, 128, 1, o.tests ?? 32),
  R('lighten', 'Lighten per stroke', 0.02, 1, 0.01, o.lighten ?? 0.5),
  R('brush', 'Lighten width (mm)', 0.1, 3, 0.05, 0.7, { mm: 1 }),
  R('maxSegs', 'Strokes per pen-down', 1, 500, 1, o.maxSegs ?? 60),
  R('maxTurn', 'Max turn (°)', 5, 180, 1, o.maxTurn ?? 180),
  ...(o.noAngles ? [] : [SEL('angles', 'Directions', [['free', 'Free'], ['ortho', 'Orthogonal'], ['diag', '8-way']], o.angles ?? 'free')]),
  ...(o.curvature !== undefined ? [R('curvature', 'Curvature', 0, 1.5, 0.05, o.curvature)] : []),
  ...(o.noise ? [R('noiseSize', 'Field size (mm)', 5, 300, 1, 60, { mm: 1 })] : []),
  ...(o.sf ? sfParams() : []),
  R('stop', 'Stop at darkness', 0, 0.9, 0.01, 0.1),
];
const sfParams = () => [
  R('sfM', 'Superformula m', 0, 20, 1, 6), R('sfN1', 'Superformula n1', 0.1, 10, 0.05, 1),
  R('sfN2', 'Superformula n2', 0.1, 10, 0.05, 1.7), R('sfN3', 'Superformula n3', 0.1, 10, 0.05, 1.7),
];
const sketch = (id, name, candidate, o = {}) => ({ id, name, group: 'Sketch', gen: 'sketch', fixed: { candidate }, params: sketchParams(o) });

// ---- point family (sampler × renderer) ----
const SAMPLERS = { adaptive: 'Adaptive', lbg: 'LBG', voronoi: 'Voronoi', grid: 'Grid' };
const RENDERERS = {
  shapes: 'Shapes', triangulation: 'Triangulation', tree: 'Tree', stippling: 'Stippling', dashes: 'Dashes',
  letters: 'Letters', diagram: 'Diagram', tsp: 'TSP', circular: 'Circular Scribbles',
};
const rendererParams = {
  stippling: [
    SEL('dot', 'Dot', [['point', 'Pen tap'], ['circle', 'Circle'], ['filled', 'Filled circle']], 'circle'),
    R('rMin', 'Min radius (mm)', 0.05, 5, 0.05, 0.2, { mm: 1 }), R('rMax', 'Max radius (mm)', 0.05, 10, 0.05, 1, { mm: 1 }),
  ],
  shapes: [
    SEL('shape', 'Shape', [['circle', 'Circle'], ['square', 'Square'], ['triangle', 'Triangle'], ['hexagon', 'Hexagon'], ['star', 'Star'], ['superformula', 'Flower'], ['mixed', 'Mixed']], 'square'),
    R('sizeMin', 'Min size (mm)', 0.2, 20, 0.1, 0.6, { mm: 1 }), R('sizeMax', 'Max size (mm)', 0.2, 30, 0.1, 3, { mm: 1 }),
    CHK('rotate', 'Random rotation', true),
  ],
  dashes: [
    R('lenMin', 'Min length (mm)', 0.2, 20, 0.1, 1, { mm: 1 }), R('lenMax', 'Max length (mm)', 0.2, 30, 0.1, 4, { mm: 1 }),
    CHK('across', 'Across contours', false),
  ],
  letters: [
    TXT('text', 'Letters', 'PLOT'), CHK('randomLetters', 'Random order', false),
    R('sizeMin', 'Min height (mm)', 0.5, 20, 0.1, 1.5, { mm: 1 }), R('sizeMax', 'Max height (mm)', 0.5, 30, 0.1, 4, { mm: 1 }),
    CHK('rotate', 'Random rotation', false),
  ],
  circular: [
    R('rMin', 'Min radius (mm)', 0.1, 10, 0.05, 0.4, { mm: 1 }), R('rMax', 'Max radius (mm)', 0.1, 20, 0.05, 2, { mm: 1 }),
    R('loops', 'Loops', 1, 12, 1, 3),
  ],
  triangulation: [R('maxEdge', 'Max edge length (mm)', 1, 200, 0.5, 30, { mm: 1 })],
  tree: [],
  diagram: [CHK('border', 'Draw border', true)],
  tsp: [R('optTime', 'Tour optimisation (s)', 0, 30, 0.5, 3)],
};
const defaultPoints = { stippling: 8000, shapes: 3000, dashes: 6000, letters: 2500, circular: 1500, triangulation: 3000, tree: 5000, diagram: 2500, tsp: 5000 };
const LEGACY = { voronoi: { stippling: 'stipple', tsp: 'tsp', triangulation: 'triangulation', diagram: 'voronoi', tree: 'tree' } };

function pointStyle(sampler, renderer) {
  const samp = sampler === 'grid'
    ? [R('gridSize', 'Grid spacing (mm)', 0.5, 20, 0.1, renderer === 'letters' ? 4 : 2.5, { mm: 1 }), CHK('hex', 'Hexagonal grid', true), R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0.05)]
    : [
      R('points', 'Points', 100, 60000, 100, defaultPoints[renderer]),
      ...(sampler === 'adaptive' ? [] : [R('iters', sampler === 'lbg' ? 'Max LBG passes' : 'Relaxation steps', 0, 60, 1, sampler === 'lbg' ? 20 : 12)]),
      ...(sampler === 'lbg' ? [R('hysteresis', 'Hysteresis', 0.1, 1.5, 0.05, 0.6)] : []),
      R('gamma', 'Density gamma', 0.3, 3, 0.05, 1),
    ];
  return {
    id: LEGACY[sampler]?.[renderer] || `${sampler}_${renderer}`,
    name: `${SAMPLERS[sampler]} ${RENDERERS[renderer]}`, group: `Points · ${SAMPLERS[sampler]}`,
    gen: 'pointArt', fixed: { sampler, renderer }, params: [...samp, ...rendererParams[renderer]],
  };
}
const pointStyles = [];
for (const s of ['adaptive', 'lbg', 'voronoi']) for (const r of Object.keys(RENDERERS)) pointStyles.push(pointStyle(s, r));
for (const r of ['shapes', 'stippling', 'dashes', 'letters', 'circular']) pointStyles.push(pointStyle('grid', r));

// ---- wave family ----
const waveParams = (o = {}) => [
  ...(o.passes ? [R('passes', 'Directions (tone layers)', 1, 4, 1, o.passes), R('angleStep', 'Angle per direction (°)', 0, 180, 1, 90)] : []),
  R('spacing', 'Row spacing (mm)', 0.3, 10, 0.05, o.spacing ?? 1.5, { mm: 1 }),
  R('amp', 'Amplitude (mm)', 0, 10, 0.05, o.amp ?? 0.7, { mm: 1 }),
  R('wlLight', 'Wavelength light (mm)', 0.3, 30, 0.1, o.wlLight ?? 6, { mm: 1 }),
  R('wlDark', 'Wavelength dark (mm)', 0.2, 30, 0.1, o.wlDark ?? 1, { mm: 1 }),
  ...(o.fixedShape ? [] : [SEL('shape', 'Wave shape', [['sine', 'Sine'], ['triangle', 'Zigzag'], ['sawtooth', 'Sawtooth'], ['square', 'Square'], ['circular', 'Circular scribble']], 'sine')]),
  R('angle', 'Angle (°)', -90, 90, 1, o.angle ?? 0),
  R('penAngle', 'Angle per pen (°)', 0, 90, 1, 15),
  R('skip', 'Lift pen below darkness', 0, 0.9, 0.01, o.skip ?? 0),
];
const spiralParams = (fixedShape) => [
  SEL('mode', 'Mode', [['spiral', 'Spiral'], ['rings', 'Concentric rings']], 'spiral'),
  R('spacing', 'Ring spacing (mm)', 0.3, 10, 0.05, 1.5, { mm: 1 }),
  R('amp', 'Amplitude (mm)', 0, 10, 0.05, fixedShape === 'circular' ? 0.6 : 0.7, { mm: 1 }),
  R('wlLight', 'Wavelength light (mm)', 0.3, 30, 0.1, fixedShape === 'circular' ? 3 : 5, { mm: 1 }),
  R('wlDark', 'Wavelength dark (mm)', 0.2, 30, 0.1, fixedShape === 'circular' ? 0.6 : 0.8, { mm: 1 }),
  ...(fixedShape ? [] : [SEL('shape', 'Wave shape', [['sine', 'Sine'], ['triangle', 'Zigzag'], ['sawtooth', 'Sawtooth'], ['square', 'Square'], ['circular', 'Circular scribble']], 'sine')]),
  R('cx', 'Centre X (%)', 0, 100, 1, 50), R('cy', 'Centre Y (%)', 0, 100, 1, 50),
  R('skip', 'Lift pen below darkness', 0, 0.9, 0.01, 0),
];

// ---- flow family ----
const flowParams = (mode) => [
  ...(mode === 'superformula' ? [...sfParams(), R('sfCx', 'Centre X (%)', 0, 100, 1, 50), R('sfCy', 'Centre Y (%)', 0, 100, 1, 50), R('sfRot', 'Rotation (°)', -180, 180, 1, 0)] : []),
  ...(mode === 'tangent' ? [R('smooth', 'Smoothing (mm)', 0, 15, 0.1, 3, { mm: 1 })] : []),
  ...(mode === 'noise' ? [R('noiseSize', 'Noise size (mm)', 2, 300, 1, 40, { mm: 1 })] : []),
  R('sepMin', 'Spacing dark (mm)', 0.2, 10, 0.05, 0.5, { mm: 1 }),
  R('sepMax', 'Spacing light (mm)', 0.3, 20, 0.05, 4, { mm: 1 }),
  R('step', 'Step (mm)', 0.1, 3, 0.05, 0.5, { mm: 1 }),
  R('maxLen', 'Max length (mm)', 5, 2000, 5, 300, { mm: 1 }),
  R('minLen', 'Min length (mm)', 0, 50, 0.5, 3, { mm: 1 }),
  R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0.05),
  R('seeds', 'Seed attempts', 1000, 200000, 1000, 30000),
];
const flowFixedDefaults = { smooth: 6, noiseSize: 40, sfM: 6, sfN1: 1, sfN2: 1.7, sfN3: 1.7, sfCx: 50, sfCy: 50 };

// ---- mosaic family ----
const fillParams = [
  SEL('fill', 'Fill', [['hatch', 'Hatch'], ['zigzag', 'Zigzag'], ['crosshatch', 'Cross-hatch'], ['concentric', 'Concentric'], ['dots', 'Dots'], ['none', 'None']], 'zigzag'),
  SEL('angleMode', 'Hatch angle', [['random', 'Random per tile'], ['tone', 'By tone'], ['fixed', 'Fixed / alternating']], 'random'),
  R('angle', 'Fixed angle (°)', -90, 90, 1, 45),
  R('density', 'Fill density', 0.1, 2, 0.05, 0.8),
  CHK('outline', 'Tile outlines', true),
];

export const STYLES = [
  sketch('sketchLines', 'Sketch Lines', 'line'),
  sketch('sketchSquares', 'Sketch Squares', 'line', { angles: 'ortho' }),
  sketch('sketchCurves', 'Sketch Quad Curves', 'quad', { minLen: 2, maxLen: 10, maxTurn: 90, curvature: 0.6 }),
  sketch('sketchCubic', 'Sketch Cubic Beziers', 'cubic', { minLen: 3, maxLen: 12, maxTurn: 90, curvature: 0.6, noAngles: true }),
  sketch('sketchCatmull', 'Sketch Catmull-Rom', 'catmull', { minLen: 3, maxLen: 12, maxTurn: 90, curvature: 0.8, noAngles: true }),
  sketch('sketchSweep', 'Sketch Sweeping Curves', 'sweep', { minLen: 4, maxLen: 16, maxTurn: 45, curvature: 0.6, noAngles: true }),
  sketch('sketchWaves', 'Sketch Waves', 'wave', { minLen: 3, maxLen: 12, curvature: 0.6, noAngles: true }),
  sketch('sketchSobel', 'Sketch Sobel Edges', 'sobel', { noAngles: true }),
  sketch('sketchFlow', 'Sketch Flow Field', 'flow', { minLen: 3, maxLen: 14, noAngles: true, noise: true }),
  sketch('sketchSuperformula', 'Sketch Superformula', 'superformula', { minLen: 1.5, maxLen: 8, maxSegs: 1, noAngles: true, sf: true, maxLines: 6000, tests: 24 }),
  { id: 'shapes', name: 'Sketch Shapes', group: 'Sketch', params: [
    SEL('shape', 'Shape', [['square', 'Square'], ['circle', 'Circle'], ['triangle', 'Triangle'], ['hexagon', 'Hexagon'], ['mixed', 'Mixed']], 'square'),
    R('maxShapes', 'Max shapes', 100, 50000, 100, 8000),
    R('sizeMin', 'Min size (mm)', 0.3, 30, 0.1, 1, { mm: 1 }), R('sizeMax', 'Max size (mm)', 0.3, 40, 0.1, 5, { mm: 1 }),
    R('tests', 'Candidates tested', 2, 64, 1, 16), R('lighten', 'Lighten per shape', 0.02, 1, 0.01, 0.5),
    R('brush', 'Lighten width (mm)', 0.1, 3, 0.05, 0.7, { mm: 1 }), CHK('rotate', 'Random rotation', true),
    R('stop', 'Stop at darkness', 0, 0.9, 0.01, 0.12),
  ] },
  { id: 'scribble', name: 'Scribble', group: 'Sketch', params: [
    R('maxSteps', 'Max steps', 1000, 400000, 1000, 120000),
    R('step', 'Step (mm)', 0.1, 3, 0.05, 0.4, { mm: 1 }), R('look', 'Look ahead (mm)', 0.3, 10, 0.1, 1.5, { mm: 1 }),
    R('turn', 'Max turn (°)', 5, 180, 1, 50), R('tests', 'Directions tested', 3, 32, 1, 10),
    R('lighten', 'Lighten', 0.02, 1, 0.01, 0.35), R('brush', 'Lighten width (mm)', 0.1, 3, 0.05, 0.7, { mm: 1 }),
    R('maxPoints', 'Points per pen-down', 100, 100000, 100, 20000), R('stop', 'Stop at darkness', 0, 0.9, 0.01, 0.12),
  ] },

  { id: 'hatch', name: 'Cross Hatching', group: 'Lines', params: [
    R('levels', 'Tone levels', 1, 8, 1, 4),
    R('spacing', 'Line spacing (mm)', 0.2, 10, 0.05, 1.2, { mm: 1 }),
    R('angle', 'Base angle (°)', -90, 90, 1, 45),
    R('angleStep', 'Angle per level (°)', 0, 180, 1, 45),
    R('penAngle', 'Angle per pen (°)', 0, 90, 1, 15),
    R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0.1),
    R('minSeg', 'Min segment (mm)', 0, 10, 0.1, 0.5, { mm: 1 }),
    CHK('serpentine', 'Serpentine order', true),
  ] },
  { id: 'hatchSawtooth', name: 'Hatch Sawtooth', group: 'Lines', gen: 'waves', fixed: { shape: 'sawtooth' }, params: waveParams({ fixedShape: true, passes: 2, spacing: 1.6, amp: 0.8, wlLight: 3, wlDark: 1.2, angle: 45 }) },
  { id: 'hatchCircular', name: 'Hatch Circular Scribbles', group: 'Lines', gen: 'waves', fixed: { shape: 'circular' }, params: waveParams({ fixedShape: true, passes: 2, spacing: 1.6, amp: 0.7, wlLight: 3, wlDark: 0.7, angle: 45 }) },
  { id: 'waves', name: 'Waves', group: 'Lines', params: waveParams() },
  { id: 'engraving', name: 'Engraving', group: 'Lines', params: [
    R('spacing', 'Line spacing (mm)', 0.5, 10, 0.05, 1.6, { mm: 1 }), R('strands', 'Strands per line', 1, 8, 1, 4),
    R('fill', 'Spread', 0.1, 1.5, 0.05, 0.9), R('angle', 'Angle (°)', -90, 90, 1, 30),
    R('penAngle', 'Angle per pen (°)', 0, 90, 1, 15),
    R('waveAmp', 'Wave amplitude (mm)', 0, 20, 0.1, 3, { mm: 1 }), R('waveLen', 'Wave length (mm)', 5, 300, 1, 80, { mm: 1 }),
    R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0.04),
  ] },
  { id: 'ridgelines', name: 'Ridgelines', group: 'Lines', params: [
    R('spacing', 'Row spacing (mm)', 0.5, 15, 0.1, 2.5, { mm: 1 }), R('amp', 'Height (mm)', 0, 60, 0.5, 9, { mm: 1 }),
    R('smooth', 'Smoothing (mm)', 0, 10, 0.1, 1.2, { mm: 1 }), R('noise', 'Roughness (mm)', 0, 10, 0.1, 0, { mm: 1 }),
    CHK('hidden', 'Hide lines behind ridges', true), R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0),
  ] },
  { id: 'meshSurface', name: 'Mesh Surface (3D grid)', group: 'Lines', params: [
    SEL('source', 'Height from', [['noise', 'Noise terrain'], ['image', 'Image darkness'], ['mix', 'Image + noise']], 'noise'),
    R('spacing', 'Grid spacing (mm)', 0.5, 10, 0.1, 1.6, { mm: 1 }),
    R('amp', 'Height (mm)', 0, 120, 0.5, 45, { mm: 1 }),
    R('squash', 'Tilt (1 = top view)', 0.15, 1, 0.01, 0.75),
    R('shear', 'Side view', -1, 1, 0.01, 0.45),
    R('noiseSize', 'Noise size (mm)', 10, 400, 1, 130, { mm: 1 }),
    R('roughness', 'Roughness', 0, 1, 0.01, 0.12),
    R('smooth', 'Image smoothing (mm)', 0, 15, 0.1, 3, { mm: 1 }),
    SEL('lines', 'Lines', [['both', 'Grid (both)'], ['rows', 'Rows only'], ['cols', 'Columns only']], 'both'),
    CHK('hidden', 'Hide lines behind the surface', true),
    CHK('invert', 'Invert height', false),
  ] },
  { id: 'spiral', name: 'Spiral', group: 'Lines', params: spiralParams() },
  { id: 'spiralSawtooth', name: 'Spiral Sawtooth', group: 'Lines', gen: 'spiral', fixed: { shape: 'sawtooth' }, params: spiralParams('sawtooth') },
  { id: 'spiralCircular', name: 'Spiral Circular Scribbles', group: 'Lines', gen: 'spiral', fixed: { shape: 'circular' }, params: spiralParams('circular') },
  { id: 'hilbert', name: 'Hilbert Curve', group: 'Lines', params: [
    R('minDepth', 'Min depth', 1, 8, 1, 3), R('maxDepth', 'Max depth', 2, 10, 1, 8), R('gamma', 'Tone gamma', 0.3, 3, 0.05, 0.8),
    CHK('skipLight', 'Lift pen on white', false),
  ] },
  { id: 'stringArt', name: 'String Art', group: 'Lines', params: [
    SEL('frame', 'Frame', [['circle', 'Circle'], ['rect', 'Rectangle']], 'circle'),
    R('pins', 'Pins', 24, 600, 1, 240), R('lines', 'Threads', 100, 12000, 50, 1500),
    R('minSkip', 'Min pin skip', 1, 100, 1, 20), R('lighten', 'Lighten per thread', 0.02, 1, 0.01, 0.3),
    R('brush', 'Lighten width (mm)', 0.1, 3, 0.05, 0.5, { mm: 1 }), R('stop', 'Stop at darkness', 0, 0.9, 0.01, 0.03),
  ] },

  { id: 'flow', name: 'Streamlines Edge Field', group: 'Streamlines', fixed: { mode: 'tangent', ...flowFixedDefaults }, params: flowParams('tangent') },
  { id: 'flowNoise', name: 'Streamlines Flow Field', group: 'Streamlines', gen: 'flow', fixed: { mode: 'noise', ...flowFixedDefaults }, params: flowParams('noise') },
  { id: 'flowSuperformula', name: 'Streamlines Superformula', group: 'Streamlines', gen: 'flow', fixed: { mode: 'superformula', ...flowFixedDefaults }, params: flowParams('superformula') },
  { id: 'dashes', name: 'Brush Strokes', group: 'Streamlines', params: [
    R('count', 'Strokes', 200, 100000, 100, 12000), R('lenMin', 'Min length (mm)', 0.5, 30, 0.1, 2, { mm: 1 }),
    R('lenMax', 'Max length (mm)', 0.5, 60, 0.1, 7, { mm: 1 }), R('smooth', 'Smoothing (mm)', 0, 10, 0.1, 2, { mm: 1 }),
    R('jitter', 'Angle jitter (°)', 0, 90, 1, 12), R('gamma', 'Density gamma', 0.3, 3, 0.05, 1.3),
    CHK('across', 'Across contours', false), R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0.05),
  ] },
  { id: 'contours', name: 'Contours', group: 'Streamlines', params: [
    R('levels', 'Levels', 2, 80, 1, 14), R('smooth', 'Smoothing (mm)', 0, 10, 0.1, 1.5, { mm: 1 }),
    R('minDark', 'Lightest level', 0, 0.9, 0.01, 0.03), R('minLen', 'Min length (mm)', 0, 20, 0.1, 1, { mm: 1 }),
  ] },
  { id: 'edges', name: 'Edges', group: 'Streamlines', params: [
    R('smooth', 'Smoothing (mm)', 0, 6, 0.1, 1.2, { mm: 1 }), R('low', 'Low threshold', 0.01, 1, 0.01, 0.08),
    R('high', 'High threshold', 0.01, 1, 0.01, 0.2), R('minLen', 'Min length (mm)', 0, 30, 0.1, 2, { mm: 1 }),
  ] },

  ...pointStyles,

  { id: 'halftone', name: 'Halftone', group: 'Grids & Mosaics', params: [
    R('cell', 'Cell size (mm)', 0.5, 20, 0.1, 3, { mm: 1 }),
    SEL('shape', 'Shape', [['circle', 'Circle'], ['square', 'Square'], ['lines', 'Lines'], ['cross', 'Cross']], 'circle'),
    CHK('fill', 'Fill shapes', true), R('scale', 'Size scale', 0.3, 1.6, 0.05, 1),
    R('angle', 'Screen angle (°)', -90, 90, 1, 45), R('penAngle', 'Angle per pen (°)', 0, 90, 1, 15),
    R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0.03),
  ] },
  { id: 'dither', name: 'Dither', group: 'Grids & Mosaics', params: [
    R('cell', 'Dot pitch (mm)', 0.2, 6, 0.05, 0.8, { mm: 1 }),
    SEL('algo', 'Algorithm', [['fs', 'Floyd–Steinberg'], ['atkinson', 'Atkinson'], ['bayer', 'Ordered (Bayer)']], 'fs'),
    SEL('dot', 'Dot', [['point', 'Pen tap'], ['circle', 'Circle'], ['filled', 'Filled circle']], 'filled'),
    R('r', 'Dot radius (mm)', 0.05, 3, 0.05, 0.4, { mm: 1 }),
  ] },
  { id: 'circlePack', name: 'Circle Packing', group: 'Grids & Mosaics', params: [
    R('rMin', 'Min radius (mm)', 0.2, 20, 0.1, 0.6, { mm: 1 }), R('rMax', 'Max radius (mm)', 0.3, 40, 0.1, 6, { mm: 1 }),
    CHK('darkSmall', 'Small circles in dark areas', true), CHK('rings', 'Inner rings by tone', true),
    R('gap', 'Gap (mm)', 0, 5, 0.05, 0.3, { mm: 1 }), R('attempts', 'Attempts', 1000, 1000000, 1000, 200000),
    R('minDark', 'Lightest tone drawn', 0, 0.9, 0.01, 0.04),
  ] },
  { id: 'quadtree', name: 'Quadtree Mosaic', group: 'Grids & Mosaics', params: [
    R('minCell', 'Min cell (mm)', 0.5, 20, 0.1, 1.5, { mm: 1 }), R('maxCell', 'Max cell (mm)', 2, 100, 0.5, 30, { mm: 1 }),
    R('detail', 'Split threshold', 0.0005, 0.05, 0.0005, 0.006), CHK('outline', 'Draw cell outlines', true),
    SEL('fill', 'Fill', [['hatch', 'Hatch'], ['squares', 'Nested squares'], ['none', 'None']], 'hatch'),
    R('density', 'Fill density', 0.1, 2, 0.05, 0.8),
  ] },
  { id: 'mosaicRect', name: 'Mosaic Rectangles', group: 'Grids & Mosaics', gen: 'mosaic', fixed: { tiles: 'rect' }, params: [
    R('minCell', 'Min tile (mm)', 1, 30, 0.5, 4, { mm: 1 }), R('maxCell', 'Max tile (mm)', 3, 150, 1, 40, { mm: 1 }),
    R('detail', 'Split threshold', 0.0005, 0.05, 0.0005, 0.004), ...fillParams,
  ] },
  { id: 'mosaicVoronoi', name: 'Mosaic Voronoi', group: 'Grids & Mosaics', gen: 'mosaic', fixed: { tiles: 'voronoi' }, params: [
    R('cells', 'Tiles', 20, 5000, 10, 400), R('gamma', 'Density gamma', 0, 3, 0.05, 0.5), ...fillParams,
  ] },
  { id: 'mosaicSegments', name: 'Mosaic Segments', group: 'Grids & Mosaics', gen: 'segments', params: [
    R('levels', 'Tone segments', 2, 12, 1, 5), R('smooth', 'Smoothing (mm)', 0, 10, 0.1, 2, { mm: 1 }),
    R('angle', 'Base angle (°)', -90, 90, 1, 30), R('angleStep', 'Angle per segment (°)', 0, 180, 1, 55),
    R('density', 'Fill density', 0.1, 2, 0.05, 0.8),
  ] },
  { id: 'mosaicGrid', name: 'Mosaic Custom Tiles', group: 'Grids & Mosaics', gen: 'mosaic', fixed: { tiles: 'grid' }, params: [
    SEL('tileShape', 'Tile shape', [['square', 'Square'], ['hex', 'Hexagon'], ['triangle', 'Triangle']], 'hex'),
    R('tile', 'Tile size (mm)', 2, 80, 0.5, 10, { mm: 1 }), ...fillParams,
  ] },

  { id: 'svgImport', name: 'SVG Converter', group: 'Special', params: [
    SEL('fit', 'Fit', [['fit', 'Fit drawing area'], ['actual', 'Actual size']], 'fit'),
    SEL('penMode', 'Pen', [['colour', 'Nearest pen colour'], ['first', 'First enabled pen']], 'colour'),
    R('tolerance', 'Curve precision (mm)', 0.02, 2, 0.01, 0.1),
  ] },
  { id: 'harmonograph', name: 'Harmonograph', group: 'Generative', params: [
    R('f1', 'Frequency X1', 1, 8, 0.001, 2.01), R('f2', 'Frequency X2', 1, 8, 0.001, 3),
    R('f3', 'Frequency Y1', 1, 8, 0.001, 3.002), R('f4', 'Frequency Y2', 1, 8, 0.001, 2),
    R('p1', 'Phase X1 (°)', 0, 360, 1, 90), R('p2', 'Phase X2 (°)', 0, 360, 1, 0), R('p3', 'Phase Y1 (°)', 0, 360, 1, 30),
    R('damping', 'Damping', 0.0002, 0.02, 0.0001, 0.0035), R('duration', 'Duration', 50, 2000, 10, 600),
    R('scale', 'Size (%)', 10, 100, 1, 95),
  ] },
  { id: 'spirograph', name: 'Spirograph / Guilloche', group: 'Generative', params: [
    R('bigR', 'Ring radius R', 10, 200, 1, 96), R('smallR', 'Wheel radius r', 2, 150, 1, 36),
    R('pen', 'Pen distance d', 0, 150, 1, 60), R('copies', 'Rotated copies', 1, 24, 1, 6),
    R('shrink', 'Shrink per copy', 0, 0.1, 0.005, 0), R('scale', 'Size (%)', 10, 100, 1, 95),
  ] },
  { id: 'phyllotaxis', name: 'Phyllotaxis (golden spiral)', group: 'Generative', params: [
    R('count', 'Dots', 50, 6000, 10, 900), R('angle', 'Divergence angle (°)', 130, 145, 0.001, 137.508),
    R('rMin', 'Min dot radius (mm)', 0.1, 5, 0.05, 0.4, { mm: 1 }), R('rMax', 'Max dot radius (mm)', 0.1, 8, 0.05, 2.2, { mm: 1 }),
    CHK('filled', 'Filled dots', false), CHK('useImage', 'Dot size from image', false), R('scale', 'Size (%)', 10, 100, 1, 95),
  ] },
  { id: 'truchet', name: 'Truchet Tiles', group: 'Generative', params: [
    R('tile', 'Tile size (mm)', 2, 40, 0.5, 8, { mm: 1 }), SEL('shape', 'Tile', [['arcs', 'Quarter arcs'], ['lines', 'Diagonals']], 'arcs'),
    CHK('double', 'Double arcs', true), CHK('useImage', 'Orientation from image', false),
  ] },
  { id: 'roseCurves', name: 'Rose Curves', group: 'Generative', params: [
    R('n', 'Petals n', 1, 12, 1, 5), R('d', 'Denominator d', 1, 9, 1, 4), R('copies', 'Nested copies', 1, 20, 1, 6),
    R('step', 'Shrink per copy', 0, 0.2, 0.005, 0.06), R('twist', 'Twist per copy (°)', 0, 45, 0.5, 6), R('scale', 'Size (%)', 10, 100, 1, 95),
  ] },
  { id: 'moireCircles', name: 'Moiré Circles', group: 'Generative', params: [
    R('spacing', 'Ring spacing (mm)', 0.4, 5, 0.05, 1.2, { mm: 1 }), R('offset', 'Centre offset (mm)', 0, 80, 0.5, 18, { mm: 1 }),
    SEL('sets', 'Circle sets', [[2, '2'], [3, '3']], 2),
  ] },
  { id: 'noiseFlow', name: 'Noise Flow', group: 'Generative', params: [
    R('noiseSize', 'Noise size (mm)', 10, 400, 1, 90, { mm: 1 }), R('swirl', 'Swirl', 0.2, 4, 0.05, 1.2),
    R('separation', 'Line spacing (mm)', 0.4, 8, 0.05, 1.4, { mm: 1 }), R('step', 'Step (mm)', 0.2, 2, 0.05, 0.5, { mm: 1 }),
    R('maxLen', 'Max length (mm)', 10, 2000, 5, 400, { mm: 1 }), R('minLen', 'Min length (mm)', 0, 100, 0.5, 8, { mm: 1 }),
    R('seeds', 'Seed attempts', 500, 100000, 500, 20000),
  ] },
  { id: 'noiseRidges', name: 'Noise Ridges', group: 'Generative', params: [
    R('spacing', 'Row spacing (mm)', 0.6, 8, 0.1, 2.4, { mm: 1 }), R('amp', 'Peak height (mm)', 0, 80, 0.5, 22, { mm: 1 }),
    R('noiseSize', 'Noise size (mm)', 3, 200, 0.5, 18, { mm: 1 }), R('width', 'Peak zone width', 0.1, 2, 0.05, 0.55),
    R('sharpness', 'Sharpness', 0.5, 6, 0.1, 2.4), CHK('hidden', 'Hide lines behind peaks', true),
  ] },
  { id: 'maze', name: 'Maze', group: 'Generative', params: [
    R('cell', 'Cell size (mm)', 1, 30, 0.5, 5, { mm: 1 }), CHK('solution', 'Draw the solution path', false),
  ] },
  { id: 'subdivision', name: 'Subdivision', group: 'Generative', params: [
    R('depth', 'Max depth', 1, 12, 1, 7), R('minSize', 'Min tile (mm)', 2, 60, 0.5, 8, { mm: 1 }),
    R('stopChance', 'Early stop chance', 0, 0.8, 0.01, 0.18), R('empty', 'Empty tiles', 0, 1, 0.01, 0.25),
    R('density', 'Hatch density', 0.1, 2, 0.05, 0.7), CHK('useImage', 'Density from image', false),
  ] },
  { id: 'lsystem', name: 'L-System Fractals', group: 'Generative', params: [
    SEL('system', 'Fractal', [['koch', 'Koch snowflake'], ['dragon', 'Dragon curve'], ['sierpinski', 'Sierpinski arrowhead'], ['gosper', 'Gosper curve'], ['plant', 'Fractal plant']], 'koch'),
    R('iterations', 'Iterations', 1, 15, 1, 4), R('scale', 'Size (%)', 10, 100, 1, 95),
  ] },
  { id: 'polygonTunnel', name: 'Polygon Tunnel', group: 'Generative', params: [
    R('sides', 'Sides', 3, 12, 1, 4), R('twist', 'Twist (corner shift)', 0.01, 0.49, 0.01, 0.06),
    R('count', 'Max polygons', 5, 400, 1, 120), R('scale', 'Size (%)', 10, 100, 1, 95),
  ] },
  { id: 'bubbles', name: 'Bubbles', group: 'Generative', params: [
    R('rMin', 'Min radius (mm)', 0.3, 20, 0.1, 0.8, { mm: 1 }), R('rMax', 'Max radius (mm)', 0.5, 60, 0.5, 14, { mm: 1 }),
    R('sizeBias', 'Small-circle bias', 0.3, 6, 0.1, 2.5), R('gap', 'Gap (mm)', 0, 5, 0.05, 0.5, { mm: 1 }),
    R('attempts', 'Attempts', 1000, 400000, 1000, 120000), CHK('rings', 'Inner rings', true),
  ] },
  { id: 'text', name: 'Text / Dedication', group: 'Special', params: [
    TXT('text', 'Text (| = new line)', 'Für dich ♥'),
    R('size', 'Letter height (mm)', 2, 40, 0.5, 7, { mm: 1 }),
    R('x', 'Position X (%)', 0, 100, 0.5, 50), R('y', 'Position Y (%)', 0, 100, 0.5, 90),
    SEL('align', 'Alignment', [['center', 'Centred'], ['left', 'Left'], ['right', 'Right']], 'center'),
    R('angle', 'Rotation (°)', -90, 90, 1, 0),
    R('lineSpacing', 'Line spacing', 1, 3, 0.05, 1.6), R('letterSpacing', 'Letter spacing', 0.3, 3, 0.1, 1),
    R('weight', 'Stroke weight (passes)', 1, 3, 1, 1),
  ] },
  { id: 'frame', name: 'Frame', group: 'Special', params: [
    SEL('shape', 'Shape', [['single', 'Single'], ['double', 'Double'], ['rounded', 'Rounded'], ['double-rounded', 'Double rounded']], 'double'),
    R('inset', 'Inset (mm)', 0, 30, 0.5, 0, { mm: 1 }), R('gap', 'Gap double line (mm)', 0.5, 10, 0.25, 1.5, { mm: 1 }),
    R('radius', 'Corner radius (mm)', 0, 30, 0.5, 6, { mm: 1 }),
    SEL('corners', 'Corner ornaments', [['none', 'None'], ['hearts', 'Hearts'], ['dots', 'Dots'], ['brackets', 'Brackets']], 'none'),
    R('cornerSize', 'Ornament size (mm)', 1, 15, 0.5, 4, { mm: 1 }),
  ] },
  { id: 'penCalibration', name: 'Pen Calibration', group: 'Special', params: [
    R('swatch', 'Swatch size (mm)', 5, 40, 1, 12), R('steps', 'Density steps', 2, 12, 1, 10),
  ] },
  { id: 'areaCalibration', name: 'Area Calibration', group: 'Special', params: [CHK('diagonals', 'Diagonals', true)] },
];

export const styleById = Object.fromEntries(STYLES.map((s) => [s.id, s]));

export function defaultParams(id) {
  const out = {};
  for (const p of (styleById[id] || STYLES[0]).params) out[p.key] = p.def;
  return out;
}
