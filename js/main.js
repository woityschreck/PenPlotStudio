import { STYLES, styleById, defaultParams } from './styleDefs.js';
import { processImage, drawingArea, PAPERS, sampleImage, hexToRgb, paperSize } from './image.js';
import { PEN_SETS, clonePens } from './pens.js';
import { toSVG, toGcode, toHPGL, toPDF, download, paperOffset, setSaveHook } from './export.js';
import { sessionGet, sessionSet, sessionDelete } from './session.js';
import { foldersSupported, loadFolders, folderName, chooseFolder, clearFolder, saveToFolder, pickFile } from './folders.js';
import { MACHINE_PROFILES, DEFAULT_MACHINE, PROFILE_REV, RENAMED_PROFILES } from './machines.js';
import { optimize } from './optimize.js';
import { svgToPolylines, nearestPen } from './svgimport.js';
import { computeMaskArray } from './mask.js';
import { LAYER_PRESETS } from './layerPresets.js';
import { STYLE_PRESETS } from './stylePresets.js';

// ---------------- state ----------------

const MASK_RES = 2; // painted-mask pixels per mm of drawing area
let uidCounter = Date.now() % 100000;
const uid = () => ++uidCounter;

function newLayer(styleId = 'sketchLines', name = 'Layer 1') {
  return {
    id: uid(), name, enabled: true, styleId, styleParams: {}, seed: 1, pens: null, tone: 'colour', combine: 'over',
    mask: { type: 'all', invert: false, clip: true, toneMin: 0.5, toneMax: 1, soft: 0.05, x: 20, y: 20, w: 60, h: 60, brush: 8, erase: false },
    place: { x: 0, y: 0, scale: 100, rot: 0 },
    maskData: null, maskRev: 0, svgText: null, svgName: '',
  };
}

const DEFAULTS = {
  paper: { preset: 'A4', orientation: 'landscape', w: 210, h: 297, margin: 10, fit: 'fit', color: '#ffffff' },
  image: { resolution: 3, brightness: 0, contrast: 0, saturation: 100, gamma: 1, blackPoint: 0, whitePoint: 1,
    blur: 0, sharpen: 0, invert: false, rotate: 0, flipH: false, flipV: false, scale: 100, offsetX: 0, offsetY: 0 },
  color: { mode: 'mono', gcr: 1, paletteBlur: 0.6 },
  layers: null,
  activeLayer: 0,
  penSet: 'Black fineliner',
  pens: clonePens('Black fineliner'),
  opt: { simplify: 0.03, minLen: 0, joinTol: 0.2, sort: true, smooth: 2, minSeg: 0.4 },
  auto: true,
  view: { mode: 'drawing', underlay: 0, travel: false, blend: true, showMask: true },
  machineProfile: DEFAULT_MACHINE,
  machine: { ...MACHINE_PROFILES[DEFAULT_MACHINE].machine },
  gcode: { ...MACHINE_PROFILES[DEFAULT_MACHINE].gcode, perPenFiles: true, offsetX: 10, offsetY: 10, centerOnBed: false, bedW: 300, bedH: 300 },
  export: { svgPerPen: false, background: false, dpi: 300, overwrite: false },
  anim: { seconds: 12, fps: 30, height: 1080 },
  octo: { url: 'http://octopi.local', key: '', start: false },
  serial: { baud: 115200, jog: 10, zjog: 0.1, firmware: MACHINE_PROFILES[DEFAULT_MACHINE].firmware },
};

const LS_KEY = 'penplot.settings.v1', LS_PRESETS = 'penplot.presets.v1', LS_LAYER_PRESETS = 'penplot.layerpresets.v1';
const clone = (o) => JSON.parse(JSON.stringify(o));
function merge(base, over) {
  for (const k of Object.keys(over || {})) {
    if (base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) && over[k] && typeof over[k] === 'object') merge(base[k], over[k]);
    else base[k] = over[k];
  }
  return base;
}
function loadLS(key, fallback) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; } }
function saveLS(key, v, quiet = false) { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { if (!quiet) setMsg('Settings too large for browser storage – use Save project', true); return false; } }

function normalise(s) {
  if (!Array.isArray(s.layers) || !s.layers.length) {
    const L = newLayer(styleById[s.styleId] ? s.styleId : 'sketchLines');
    if (s.styleParams) L.styleParams = s.styleParams;
    if (s.seed) L.seed = s.seed;
    s.layers = [L];
  }
  s.layers = s.layers.map((l) => merge(newLayer(), l));
  for (const l of s.layers) if (!styleById[l.styleId]) l.styleId = 'sketchLines';
  delete s.styleId; delete s.styleParams; delete s.seed; delete s.png;
  s.activeLayer = Math.min(Math.max(0, s.activeLayer | 0), s.layers.length - 1);
  return s;
}

const savedSettings = loadLS(LS_KEY, {});
const S = normalise(merge(clone(DEFAULTS), savedSettings));
// Settings saved with an older default profile (or none): switch once to the current default machine.
if (savedSettings.gcode && (savedSettings.profileRev || 0) < PROFILE_REV) {
  const p = MACHINE_PROFILES[DEFAULT_MACHINE];
  Object.assign(S.gcode, clone(p.gcode)); Object.assign(S.machine, clone(p.machine)); S.serial.firmware = p.firmware;
  S.machineProfile = DEFAULT_MACHINE;
}
// rev 3: paper lies landscape on the bed with its corner at X10 Y10; the offset is always set by the user.
if (savedSettings.gcode && (savedSettings.profileRev || 0) < 3) {
  Object.assign(S.gcode, { centerOnBed: false, offsetX: 10, offsetY: 10, bedW: 300, bedH: 300 });
  S.paper.orientation = 'landscape';
}
if ((savedSettings.profileRev || 0) < 5) {
  // rev 5: smooth → resample at even steps → light simplify (smooth curves, no micro-moves)
  Object.assign(S.opt, { simplify: 0.03, smooth: 2, minSeg: 0.4 });
}
S.profileRev = PROFILE_REV;
if (RENAMED_PROFILES[S.machineProfile]) S.machineProfile = RENAMED_PROFILES[S.machineProfile];
const active = () => S.layers[S.activeLayer];
// Returns the layer's parameter object for its current style, filling in missing defaults in place
// (controls keep a reference to this object, so it must never be replaced while they are bound).
function paramsOf(L) {
  const d = defaultParams(L.styleId), cur = (L.styleParams[L.styleId] ||= {});
  for (const k of Object.keys(d)) if (!(k in cur)) cur[k] = d[k];
  return cur;
}

let srcImg = null, srcBlob = null, srcName = 'drawing';
let proc = null, procV = 0, drawing = null, layerPaths = [];
let worker = null, genStart = 0;
const layerCache = new Map();
const maskCanvases = new Map();

// ---------------- dom helpers ----------------

const $ = (id) => document.getElementById(id);
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}

// Default value of a control: the style definition, else the app defaults for that settings group, else a fresh layer.
function defaultOf(def, obj) {
  const k = def.key;
  if (def.def !== undefined) return def.def;
  for (const [g, v] of Object.entries(S)) if (v === obj && DEFAULTS[g] && k in DEFAULTS[g]) return DEFAULTS[g][k];
  const L = S.layers?.[S.activeLayer];
  if (L) { const t = newLayer(L.styleId, ''); for (const [g, v] of Object.entries(L)) if (v === obj && t[g] && typeof t[g] === 'object' && k in t[g]) return t[g][k]; }
  return undefined;
}

function control(def, obj, onChange) {
  const k = def.key;
  if (def.type === 'range') {
    const num = el('input', { type: 'number', class: 'num', step: def.step });
    const rng = el('input', { type: 'range', min: def.min, max: def.max, step: def.step });
    const dflt = defaultOf(def, obj), canReset = typeof dflt === 'number';
    const reset = el('button', { class: 'reset', type: 'button', title: canReset ? `Reset to ${dflt}` : '', 'aria-label': `Reset ${def.label}` }, '↺');
    const label = el('span', {}, def.label);
    const mark = () => { reset.hidden = !canReset || Math.abs(+obj[k] - dflt) < 1e-9; };
    const set = (v) => { obj[k] = v; num.value = rng.value = v; mark(); onChange(k); };
    num.value = rng.value = obj[k];
    mark();
    rng.addEventListener('input', () => { obj[k] = +rng.value; num.value = rng.value; mark(); onChange(k); });
    num.addEventListener('change', () => {
      let v = parseFloat(num.value);
      if (!isFinite(v)) v = canReset ? dflt : +rng.value;
      set(v);
    });
    // Mouse wheel over the number field: one step per notch (Shift = 10 steps), no page scrolling.
    num.addEventListener('wheel', (e) => {
      e.preventDefault();
      const st = +def.step || 1, dec = (String(def.step).split('.')[1] || '').length;
      const n = Math.round(((+obj[k] || 0) + (e.deltaY < 0 ? 1 : -1) * st * (e.shiftKey ? 10 : 1)) / st) * st;
      set(+Math.min(+def.max, Math.max(+def.min, n)).toFixed(dec));
    }, { passive: false });
    num.title = 'Mouse wheel: ±1 step, Shift + wheel: ±10 steps';
    if (canReset) {
      reset.addEventListener('click', () => set(dflt));
      for (const t of [rng, label]) t.addEventListener('dblclick', () => set(dflt));
      rng.title = label.title = `Double-click to reset to ${dflt}`;
    }
    return el('div', { class: 'ctl' }, el('div', { class: 'ctl-head' }, label, el('span', { class: 'ctl-val' }, reset, num)), rng);
  }
  if (def.type === 'select') {
    const s = el('select');
    for (const o of def.options) { const [v, l] = Array.isArray(o) ? o : [o, o]; s.append(el('option', { value: v }, l)); }
    s.value = obj[k];
    s.addEventListener('change', () => { obj[k] = typeof obj[k] === 'number' ? +s.value : s.value; onChange(k); });
    return el('div', { class: 'ctl row' }, el('label', {}, def.label), s);
  }
  if (def.type === 'check') {
    const c = el('input', { type: 'checkbox' });
    c.checked = !!obj[k];
    c.addEventListener('change', () => { obj[k] = c.checked; onChange(k); });
    return el('label', { class: 'ctl check' }, c, def.label);
  }
  if (def.type === 'text' || def.type === 'number' || def.type === 'color') {
    const i = el('input', { type: def.type, step: def.step || 'any' });
    i.value = obj[k];
    if (def.type === 'number') i.style.width = '90px';
    i.addEventListener('change', () => { obj[k] = def.type === 'number' ? +i.value : i.value; onChange(k); });
    return el('div', { class: 'ctl row' }, el('label', {}, def.label), i);
  }
  if (def.type === 'textarea') {
    const t = el('textarea', { rows: def.rows || 2 });
    t.value = obj[k];
    t.addEventListener('change', () => { obj[k] = t.value; onChange(k); });
    return el('div', { class: 'ctl' }, el('div', { class: 'ctl-head' }, def.label), t);
  }
}
const R = (key, label, min, max, step) => ({ type: 'range', key, label, min, max, step });
const SEL = (key, label, options) => ({ type: 'select', key, label, options });
const CHK = (key, label) => ({ type: 'check', key, label });
const TXT = (key, label) => ({ type: 'text', key, label });
const NUM = (key, label, step) => ({ type: 'number', key, label, step });
const COL = (key, label) => ({ type: 'color', key, label });
const TA = (key, label, rows) => ({ type: 'textarea', key, label, rows });

const openState = loadLS('penplot.sections', {});
function innerDetails(title, ...kids) {
  const d = el('details', { class: 'inner' }, el('summary', {}, title), el('div', { class: 'sec' }, ...kids));
  if (openState[title]) d.open = true;
  d.addEventListener('toggle', () => { openState[title] = d.open; saveLS('penplot.sections', openState); });
  return d;
}
function section(title, open, ...kids) {
  const body = el('div', { class: 'sec' }, ...kids);
  const d = el('details', (openState[title] ?? open) ? { open: '' } : {}, el('summary', {}, title), body);
  d.addEventListener('toggle', () => { openState[title] = d.open; saveLS('penplot.sections', openState); render(); });
  d.dataset.title = title;
  return d;
}

// ---------------- change routing ----------------

let persistTimer = 0, processTimer = 0;
function persist() { clearTimeout(persistTimer); persistTimer = setTimeout(saveSettingsNow, 300); }
function saveSettingsNow() {
  clearTimeout(persistTimer);
  const t = Date.now();
  if (saveLS(LS_KEY, S, true)) { try { localStorage.setItem('penplot.savedAt', String(t)); } catch {} }
  sessionSet('settings', { t, S: JSON.parse(JSON.stringify(S)) });
  recordHistory();
}
window.addEventListener('pagehide', saveSettingsNow);   // F5 right after a change: nothing is lost

// ---------------- undo / redo (settings snapshots, recorded after each settled change) ----------------
const history = [], future = [];
let lastSnap = null, restoring = false;
function recordHistory() {
  if (restoring) return;
  const snap = JSON.stringify(S);
  if (lastSnap === null) { lastSnap = snap; return; }
  if (snap === lastSnap) return;
  history.push(lastSnap); if (history.length > 80) history.shift();
  future.length = 0; lastSnap = snap; updateUndoButtons();
}
function updateUndoButtons() {
  $('btnUndo').disabled = !history.length; $('btnRedo').disabled = !future.length;
}
async function applySnapshot(snap) {
  restoring = true;
  try {
    const data = JSON.parse(snap);
    for (const k of Object.keys(S)) delete S[k];
    merge(S, data);
    maskCanvases.clear(); overlayKey = '';
    await loadMasks();
    buildSidebar(); syncToolbar(); saveLS(LS_KEY, S);
    if (srcImg) { reprocess(); autoGenerate(); } else render();
  } finally { restoring = false; updateUndoButtons(); }
}
function undo() { if (!history.length) return; future.push(lastSnap); lastSnap = history.pop(); applySnapshot(lastSnap); setMsg('Undone'); }
function redo() { if (!future.length) return; history.push(lastSnap); lastSnap = future.pop(); applySnapshot(lastSnap); setMsg('Redone'); }
function onImageChange() { persist(); if (!S.auto) imageStale = true; clearTimeout(processTimer); processTimer = setTimeout(() => { reprocess(); autoGenerate(); }, 200); }
function onStyleChange() { persist(); render(); if (S.auto) { clearTimeout(processTimer); processTimer = setTimeout(generate, 250); } else markStale(); }

// With "Auto" off nothing is drawn until Generate is pressed; the button and status line show that the drawing is outdated.
let stale = false, imageStale = false; // imageStale: image settings changed since the last Generate (shows the image preview)
function autoGenerate() { if (S.auto) generate(); else markStale(); }
function markStale() {
  if (!srcImg) return;
  stale = true;
  $('btnGenerate').classList.add('pending');
  if (!drawing) $('stats').textContent = 'Auto is off – press Generate (Ctrl+Enter) to draw';
  else if (!$('stats').querySelector('.stale')) $('stats').append(el('span', { class: 'stat stale' }, 'Outdated: press Generate (Ctrl+Enter)'));
}
function onViewChange() { persist(); render(); }
function onMachineChange() { persist(); updateStats(); }

// ---------------- sidebar ----------------

const sidebar = $('sidebar');
let layerBody, styleBody, maskBody, penBody;

function buildSidebar() {
  syncPaperSize();
  sidebar.innerHTML = '';
  const imgSec = section('Image', true,
    el('div', { class: 'btnrow' },
      el('button', { onclick: () => openDialog('image') }, 'Open image…'),
      el('button', { onclick: loadSample }, 'Sample image'),
    ),
    control(SEL('fit', 'Fit', [['fit', 'Fit (contain)'], ['fill', 'Fill (crop)'], ['stretch', 'Stretch']]), S.paper, onImageChange),
    control(R('scale', 'Scale (%)', 10, 400, 1), S.image, onImageChange),
    control(R('offsetX', 'Offset X (%)', -100, 100, 1), S.image, onImageChange),
    control(R('offsetY', 'Offset Y (%)', -100, 100, 1), S.image, onImageChange),
    control(SEL('rotate', 'Rotate', [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']]), S.image, onImageChange),
    control(CHK('flipH', 'Mirror horizontally'), S.image, onImageChange),
    control(CHK('flipV', 'Mirror vertically'), S.image, onImageChange),
  );

  const paperSec = section('Paper', false,
    control(SEL('preset', 'Size', [...Object.keys(PAPERS), 'Custom']), S.paper, onPaperFormat),
    control(SEL('orientation', 'Orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']]), S.paper, onPaperFormat),
    control(NUM('w', 'Width (mm)', 1), S.paper, onPaperSize),
    control(NUM('h', 'Height (mm)', 1), S.paper, onPaperSize),
    control(R('margin', 'Margin (mm)', 0, 60, 0.5), S.paper, onImageChange),
    control(COL('color', 'Paper colour'), S.paper, onViewChange),
  );

  const adjSec = section('Adjust', false,
    control(R('resolution', 'Detail (px per mm)', 0.5, 10, 0.1), S.image, onImageChange),
    el('div', { class: 'hint' }, 'Higher detail = finer result but slower. 3 px/mm is a good start.'),
    control(R('brightness', 'Brightness', -100, 100, 1), S.image, onImageChange),
    control(R('contrast', 'Contrast', -100, 200, 1), S.image, onImageChange),
    control(R('saturation', 'Saturation (%)', 0, 300, 1), S.image, onImageChange),
    control(R('gamma', 'Gamma', 0.2, 4, 0.05), S.image, onImageChange),
    control(R('blackPoint', 'Black point', 0, 0.95, 0.01), S.image, onImageChange),
    control(R('whitePoint', 'White point', 0.05, 1, 0.01), S.image, onImageChange),
    control(R('blur', 'Blur (mm)', 0, 5, 0.05), S.image, onImageChange),
    control(R('sharpen', 'Sharpen', 0, 4, 0.05), S.image, onImageChange),
    control(CHK('invert', 'Invert (light ink on dark paper)'), S.image, onImageChange),
    el('button', { onclick: () => { S.image = merge(clone(DEFAULTS.image), { resolution: S.image.resolution }); buildSidebar(); onImageChange(); } }, 'Reset adjustments'),
  );

  layerBody = el('div', { class: 'sec' });
  styleBody = el('div', { class: 'sec' });
  maskBody = el('div', { class: 'sec' });
  penBody = el('div', { class: 'sec' });
  const layerSec = section('Layers', true, layerBody);
  const styleSec = section('Style', true, styleBody);
  const maskSec = section('Mask', false, maskBody);
  const penSec = section('Pens & colour', false, penBody);
  buildLayerSection(); buildStyleSection(); buildMaskSection(); buildPenSection();

  const optSec = section('Optimise', false,
    control(R('simplify', 'Simplify tolerance (mm)', 0, 1, 0.01), S.opt, onOptChange),
    control(R('minLen', 'Drop paths shorter than (mm)', 0, 10, 0.1), S.opt, onOptChange),
    control(R('joinTol', 'Join gaps up to (mm)', 0, 3, 0.05), S.opt, onOptChange),
    control(CHK('sort', 'Sort paths to minimise travel'), S.opt, onOptChange),
    control(R('smooth', 'Smooth curves (passes)', 0, 3, 1), S.opt, onOptChange),
    control(R('minSeg', 'Merge moves shorter than (mm)', 0, 2, 0.05), S.opt, onOptChange),
    el('div', { class: 'hint' }, 'Curves are smoothed, then re-sampled at the "merge" step, so the plotter gets even moves without micro-steps. CR-10S: smooth 2, merge 0.4 mm, simplify 0.03 mm.'),
  );

  const exportSec = section('Save & export', true,
    el('div', { class: 'btnrow' },
      el('button', { class: 'primary-soft', onclick: exportGcode }, 'G-code'),
      el('button', { onclick: exportSVG }, 'SVG'),
      el('button', { onclick: exportPDF }, 'PDF'),
    ),
    el('div', { class: 'btnrow' },
      el('button', { onclick: exportPNG }, 'PNG'),
      el('button', { onclick: exportHPGL }, 'HPGL'),
      el('button', { onclick: exportAnimation }, 'Video'),
    ),
    el('div', { class: 'btnrow' },
      el('button', { onclick: saveProject }, 'Save project'),
      el('button', { onclick: () => openDialog('project') }, 'Open project'),
    ),
    folderPanel(),
    control(CHK('perPenFiles', 'G-code: one program per pen (each starts with homing)'), S.gcode, () => { persist(); buildSidebar(); }),
    ...(S.gcode.perPenFiles ? [] : [control(SEL('penChange', 'Pen change (single file)', [['rezero', 'Pause, set Z by hand, G92 Z0'], ['touch', 'Wait at paper height (equal pens)'], ['plain', 'M0 pause only']]), S.gcode, persist)]),
    innerDetails('SVG, PDF, PNG and video options',
      control(CHK('svgPerPen', 'One SVG file per pen'), S.export, persist),
      control(CHK('background', 'Include paper colour in SVG/PDF'), S.export, persist),
      control(R('dpi', 'PNG resolution (dpi)', 72, 600, 1), S.export, persist),
      el('div', { class: 'sub' }, 'Video (WebM)'),
      control(R('seconds', 'Duration (s)', 2, 120, 1), S.anim, persist),
      control(SEL('fps', 'Frame rate', [[24, '24 fps'], [30, '30 fps'], [60, '60 fps']]), S.anim, persist),
      control(SEL('height', 'Video height', [[720, '720 px'], [1080, '1080 px'], [1440, '1440 px'], [2160, '2160 px']]), S.anim, persist),
    ),
  );

  const machineSec = section('Machine & G-code', false,
    machineProfileRow(),
    el('div', { class: 'sub' }, 'Paper position'),
    control(NUM('offsetX', 'Paper corner X on machine (mm)', 0.1), S.gcode, persist),
    control(NUM('offsetY', 'Paper corner Y on machine (mm)', 0.1), S.gcode, persist),
    el('div', { class: 'hint' }, 'Where the paper’s front-left corner lies on the machine. Machine profiles never change this.'),
    el('div', { class: 'sub' }, 'Speeds (G-code and time estimate)'),
    control(NUM('drawSpeed', 'Draw speed (mm/min)', 10), S.machine, onMachineChange),
    control(NUM('travelSpeed', 'Travel speed (mm/min)', 10), S.machine, onMachineChange),
    control(NUM('liftTime', 'Pen lift time (s)', 0.01), S.machine, onMachineChange),
    innerDetails('G-code commands (advanced)',
      control(CHK('originBottomLeft', 'Origin bottom-left (Y up)'), S.gcode, persist),
      control(NUM('bedW', 'Bed width (range check, mm)', 1), S.gcode, persist),
      control(NUM('bedH', 'Bed depth (range check, mm)', 1), S.gcode, persist),
      control(TXT('penUp', 'Pen up'), S.gcode, persist),
      control(TXT('penDown', 'Pen down'), S.gcode, persist),
      control(NUM('dwellUp', 'Dwell after up (s)', 0.01), S.gcode, persist),
      control(NUM('dwellDown', 'Dwell after down (s)', 0.01), S.gcode, persist),
      control(CHK('useG0', 'Rapid (G0) for travel'), S.gcode, persist),
      control(NUM('decimals', 'Decimals', 1), S.gcode, persist),
      control(TA('header', 'Header', 3), S.gcode, persist),
      control(TA('footer', 'Footer', 2), S.gcode, persist),
      el('div', { class: 'hint' }, 'Servo plotters: e.g. pen up "M3 S30", pen down "M3 S90" with a short dwell.'),
    ),
  );

  const octoSec = section('Send to OctoPrint', true, buildOctoPanel());

  const tabs = [
    ['image', 'Image', [paperSec, imgSec, adjSec]],
    ['draw', 'Drawing', [layerSec, maskSec, penSec, styleSec]],
    ['output', 'Output', [exportSec, octoSec, optSec, machineSec]],
  ];
  if (!tabs.some((t) => t[0] === sidebarTab)) sidebarTab = 'draw';
  const bar = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Workflow' });
  const panes = [];
  tabs.forEach(([id, label, secs], i) => {
    const pane = el('div', { class: 'pane', role: 'tabpanel', id: `pane-${id}`, 'aria-labelledby': `tab-${id}` }, ...secs);
    pane.hidden = id !== sidebarTab;
    panes.push(pane);
    const btn = el('button', { class: 'tab', role: 'tab', id: `tab-${id}`, 'aria-controls': `pane-${id}`, 'aria-selected': String(id === sidebarTab), onclick: () => showTab(id) },
      el('span', { class: 'step' }, String(i + 1)), el('span', { class: 'tlabel' }, label), el('span', { class: 'tsum' }));
    btn.dataset.tab = id;
    bar.append(btn);
  });
  sidebar.append(bar, ...panes);
  updateTabSummaries();
}

// Short context under each tab name (paper, layers/pens, plot time).
function updateTabSummaries() {
  const set = (id, t) => { const e = sidebar.querySelector(`#tab-${id} .tsum`); if (e) e.textContent = t; };
  const a = drawingArea(S.paper), nl = S.layers.filter((l) => l.enabled).length, np = S.pens.filter((q) => q.enabled).length;
  set('image', S.paper.preset === 'Custom' ? `${Math.round(a.paperW)}×${Math.round(a.paperH)} mm` : `${S.paper.preset} ${S.paper.orientation}`);
  set('draw', `${nl} layer${nl === 1 ? '' : 's'}, ${np} pen${np === 1 ? '' : 's'}`);
  set('output', plotTimeText || 'Files, plotter');
}

// ---------------- default folders ----------------

const OPEN_TYPES = {
  image: { input: 'fileImage', types: [{ description: 'Images', accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'] } }], load: (f) => loadFile(f) },
  project: { input: 'fileProject', types: [{ description: 'PenPlot projects', accept: { 'application/json': ['.ppsproj', '.json'] } }], load: (f) => loadProject(f) },
  svg: { input: 'fileSvg', types: [{ description: 'SVG', accept: { 'image/svg+xml': ['.svg'] } }], load: (f) => loadSvgIntoLayer(f) },
};
async function openDialog(kind) {
  const t = OPEN_TYPES[kind];
  if (!window.showOpenFilePicker) { $(t.input).click(); return; }
  try { const f = await pickFile(t.types); if (f) t.load(f); }
  catch (e) { setMsg(`Could not open the file: ${e.message}`, true); }
}

setSaveHook(async (name, blob) => {
  if (!folderName('export')) return false;
  const file = await saveToFolder(name, blob, S.export.overwrite);
  if (file) setMsg(`Saved ${file} in “${folderName('export')}”`);
  else setMsg('No permission for the export folder – the file went to Downloads instead', true);
  return !!file;
});

function folderPanel() {
  if (!foldersSupported()) return el('div', { class: 'hint' }, 'Files go to the browser’s download folder. Default folders need Chrome or Edge.');
  const row = (kind, label, empty) => {
    const name = folderName(kind);
    return el('div', { class: 'folder' },
      el('span', { class: 'flabel' }, label),
      el('span', { class: `fname${name ? '' : ' none'}`, title: name ? `Folder “${name}”` : '' }, name ? `📁 ${name}` : empty),
      el('button', { onclick: async () => {
        try { await chooseFolder(kind); buildSidebar(); setMsg(`${label}: “${folderName(kind)}”`); }
        catch (e) { if (e.name !== 'AbortError') setMsg(`Could not use that folder: ${e.message}`, true); }
      } }, name ? 'Change…' : 'Choose…'),
      name ? el('button', { class: 'icon', title: `Stop using “${name}”`, 'aria-label': `Remove ${label.toLowerCase()}`, onclick: async () => { await clearFolder(kind); buildSidebar(); } }, '×') : null);
  };
  return el('div', { class: 'folders' },
    row('export', 'Export folder', 'Downloads'),
    row('import', 'Import folder', 'Last used'),
    folderName('export') ? control(CHK('overwrite', 'Overwrite files with the same name'), S.export, persist) : null);
}

let sidebarTab = loadLS('penplot.tab', 'draw');
function showTab(id) {
  sidebarTab = id; saveLS('penplot.tab', id);
  for (const b of sidebar.querySelectorAll('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === id));
  for (const p of sidebar.querySelectorAll('.pane')) p.hidden = p.id !== `pane-${id}`;
  sidebar.scrollTop = 0;
}

// Width/height always show the real paper size; typing a size switches to "Custom".
function syncPaperSize() {
  if (S.paper.preset === 'Custom') {
    const land = S.paper.orientation === 'landscape';
    if (land ? S.paper.h > S.paper.w : S.paper.w > S.paper.h) [S.paper.w, S.paper.h] = [S.paper.h, S.paper.w];
  } else {
    const { w, h } = paperSize(S.paper);
    S.paper.w = w; S.paper.h = h;
  }
}
function onPaperFormat() { syncPaperSize(); buildSidebar(); onImageChange(); fitView(); }
function onPaperSize() {
  S.paper.preset = 'Custom';
  S.paper.orientation = S.paper.w > S.paper.h ? 'landscape' : 'portrait';
  buildSidebar(); onImageChange(); fitView();
}

function onOptChange() { layerCache.clear(); onStyleChange(); }

function refreshLayerUI() { buildLayerSection(); buildStyleSection(); buildMaskSection(); }

function buildLayerSection() {
  const b = layerBody;
  b.innerHTML = '';
  S.layers.forEach((L, i) => {
    const on = el('input', { type: 'checkbox', title: 'Include in drawing' });
    on.checked = L.enabled;
    on.addEventListener('change', () => { L.enabled = on.checked; onStyleChange(); });
    const name = el('span', { class: 'lname' }, L.name);
    const row = el('div', { class: `layer${i === S.activeLayer ? ' active' : ''}`, onclick: (e) => {
      if (e.target.closest('button, input')) return;
      S.activeLayer = i; persist(); refreshLayerUI(); render();
    } }, on, el('div', { class: 'lmain' }, name, el('span', { class: 'lstyle' }, [styleById[L.styleId].name, L.mask.type !== 'all' && 'masked', L.combine === 'cut' ? 'cuts below' : L.combine === 'share' ? 'shares tone' : ''].filter(Boolean).join(', '))),
    el('span', { class: 'lpens', title: 'Pens this layer draws with' }, ...S.pens.map((pn, k) => (pn.enabled && (L.pens === null || L.pens.includes(k)) ? el('i', { class: 'dot', style: `background:${pn.color}`, title: pn.name }) : null)).filter(Boolean)),
    el('button', { title: 'Move up', onclick: () => moveLayer(i, -1) }, '▲'),
    el('button', { title: 'Move down', onclick: () => moveLayer(i, 1) }, '▼'),
    el('button', { title: 'Duplicate', onclick: () => {
      const c = clone(L); c.id = uid(); c.name = `${L.name} copy`;
      S.layers.splice(i + 1, 0, c); S.activeLayer = i + 1;
      if (maskCanvases.has(L.id)) { const mc = cloneCanvas(maskCanvases.get(L.id)); maskCanvases.set(c.id, mc); }
      refreshLayerUI(); onStyleChange();
    } }, '⧉'),
    el('button', { title: 'Delete', onclick: () => {
      if (S.layers.length === 1) return setMsg('A drawing needs at least one layer', true);
      S.layers.splice(i, 1); S.activeLayer = Math.min(S.activeLayer, S.layers.length - 1);
      refreshLayerUI(); onStyleChange();
    } }, '×'));
    b.append(row);
  });
  b.append(el('div', { class: 'btnrow' },
    el('button', { onclick: () => {
      S.layers.push(newLayer('hatch', `Layer ${S.layers.length + 1}`)); S.activeLayer = S.layers.length - 1;
      refreshLayerUI(); onStyleChange();
    } }, '+ Add layer'),
    el('button', { onclick: () => {
      const n = prompt('Layer name', active().name);
      if (n) { active().name = n; persist(); buildLayerSection(); }
    } }, 'Rename'),
  ));
  b.append(el('div', { class: 'hint' }, 'Each layer has its own style, mask and pens. Click a layer to edit it below.'));

  // layer presets: whole layer stacks with pens and colour mode
  const mine = loadLS(LS_LAYER_PRESETS, {});
  const pSel = el('select', { class: 'stylesel' }, el('option', { value: '' }, 'Layer presets…'));
  const gB = el('optgroup', { label: 'Built-in' }), gM = el('optgroup', { label: 'My presets' });
  Object.keys(LAYER_PRESETS).forEach((n) => gB.append(el('option', { value: `b:${n}` }, n)));
  Object.keys(mine).forEach((n) => gM.append(el('option', { value: `m:${n}` }, n)));
  pSel.append(gB); if (gM.children.length) pSel.append(gM);
  b.append(innerDetails('Layer presets', pSel, el('div', { class: 'btnrow' },
    el('button', { onclick: () => {
      if (!pSel.value) return setMsg('Choose a layer preset first', true);
      const [kind, ...rest] = pSel.value.split(':'), name = rest.join(':');
      applyLayerPreset(kind === 'b' ? LAYER_PRESETS[name] : mine[name], name);
    } }, 'Apply'),
    el('button', { onclick: () => {
      const name = prompt('Name for this layer preset');
      if (!name) return;
      for (const L of S.layers) if (maskCanvases.has(L.id)) L.maskData = maskCanvas(L).toDataURL('image/png');
      mine[name] = { mode: S.color.mode, pens: clone(S.pens), layers: clone(S.layers) };
      saveLS(LS_LAYER_PRESETS, mine); buildLayerSection(); setMsg(`Layer preset "${name}" saved`);
    } }, 'Save current'),
    el('button', { onclick: () => {
      if (!pSel.value.startsWith('m:')) return setMsg('Only your own presets can be deleted', true);
      delete mine[pSel.value.slice(2)]; saveLS(LS_LAYER_PRESETS, mine); buildLayerSection();
    } }, 'Delete'),
  )));
}

async function applyLayerPreset(p, name) {
  if (!p) return;
  S.pens = clone(p.pens); S.penSet = name;
  S.color.mode = p.mode || S.color.mode;
  if (p.paper?.orientation) S.paper.orientation = p.paper.orientation;
  if (p.image) Object.assign(S.image, p.image); // optional image adjustments the preset was tuned with
  S.layers = p.layers.map((l, i) => merge(newLayer(l.styleId, l.name || `Layer ${i + 1}`), { ...clone(l), id: uid(), maskRev: 0 }));
  S.activeLayer = 0;
  maskCanvases.clear();
  await loadMasks();
  layerCache.clear(); overlayKey = '';
  buildSidebar(); persist();
  if (srcImg) { reprocess(); fitView(); autoGenerate(); }
  setMsg(`Layer preset "${name}" applied`);
}

function moveLayer(i, d) {
  const j = i + d;
  if (j < 0 || j >= S.layers.length) return;
  [S.layers[i], S.layers[j]] = [S.layers[j], S.layers[i]];
  if (S.activeLayer === i) S.activeLayer = j; else if (S.activeLayer === j) S.activeLayer = i;
  refreshLayerUI(); onStyleChange();
}

function styleSelect(L) {
  const sel = el('select', { class: 'stylesel' });
  const fill = (q) => {
    sel.innerHTML = '';
    const groups = {};
    for (const s of STYLES) {
      if (q && !`${s.name} ${s.group}`.toLowerCase().includes(q)) continue;
      (groups[s.group] ||= el('optgroup', { label: s.group })).append(el('option', { value: s.id }, s.name));
    }
    Object.values(groups).forEach((g) => sel.append(g));
    if ([...sel.options].some((o) => o.value === L.styleId)) sel.value = L.styleId;
    else sel.selectedIndex = -1;
  };
  fill('');
  sel.addEventListener('change', () => { L.styleId = sel.value; buildStyleSection(); buildLayerSection(); onStyleChange(); });
  const search = el('input', { type: 'search', placeholder: `Search ${STYLES.length} styles…` });
  search.addEventListener('input', () => fill(search.value.trim().toLowerCase()));
  return [search, sel];
}

function buildStyleSection() {
  const b = styleBody, L = active();
  b.innerHTML = '';
  const [search, sel] = styleSelect(L);
  b.append(el('div', { class: 'hint' }, `Style of “${L.name}”`), search, sel);

  const presets = loadLS(LS_PRESETS, {});
  const mine = Object.entries(presets).filter(([, v]) => v.styleId === L.styleId);
  const builtIn = STYLE_PRESETS[L.styleId] || {};
  const pSel = el('select', {}, el('option', { value: '' }, mine.length || Object.keys(builtIn).length ? 'Presets…' : 'No presets'));
  if (Object.keys(builtIn).length) {
    const g = el('optgroup', { label: 'Built-in' });
    Object.keys(builtIn).forEach((name) => g.append(el('option', { value: `b:${name}` }, name)));
    pSel.append(g);
  }
  if (mine.length) {
    const g = el('optgroup', { label: 'My presets' });
    mine.forEach(([name]) => g.append(el('option', { value: `m:${name}` }, name)));
    pSel.append(g);
  }
  pSel.addEventListener('change', () => {
    if (!pSel.value) return;
    const name = pSel.value.slice(2);
    L.styleParams[L.styleId] = pSel.value[0] === 'b' ? { ...defaultParams(L.styleId), ...builtIn[name] } : { ...presets[name].params };
    buildStyleSection(); onStyleChange(); setMsg(`Preset "${name}"`);
  });
  b.append(el('div', { class: 'btnrow' }, pSel,
    el('button', { onclick: () => {
      const name = prompt('Preset name');
      if (!name) return;
      presets[name] = { styleId: L.styleId, params: { ...paramsOf(L) } };
      saveLS(LS_PRESETS, presets); buildStyleSection(); setMsg(`Preset "${name}" saved`);
    } }, 'Save'),
    el('button', { title: 'Delete the selected own preset', onclick: () => { if (!pSel.value.startsWith('m:')) return; delete presets[pSel.value.slice(2)]; saveLS(LS_PRESETS, presets); buildStyleSection(); } }, 'Delete'),
    el('button', { onclick: () => { L.styleParams[L.styleId] = defaultParams(L.styleId); buildStyleSection(); onStyleChange(); } }, 'Reset'),
  ));

  if (L.styleId === 'svgImport') {
    b.append(el('div', { class: 'btnrow' },
      el('button', { onclick: () => openDialog('svg') }, L.svgText ? 'Replace SVG…' : 'Load SVG…')),
      el('div', { class: 'hint' }, L.svgText ? `Loaded: ${L.svgName}` : 'Load an SVG file to convert it into plotter paths. Strokes and fills become outlines.'));
  }
  if (L.styleId === 'penCalibration') b.append(el('div', { class: 'hint' }, 'Draws a density swatch row for each enabled pen (use Tone or Palette mode to include all pens).'));

  const p = paramsOf(L);
  for (const def of styleById[L.styleId].params) b.append(control(def, p, onStyleChange));
  L.place ||= { x: 0, y: 0, scale: 100, rot: 0 };
  const onPlace = () => { persist(); if (proc) buildDrawing(); };
  b.append(el('div', { class: 'sub' }, 'Placement of this layer'),
    control(R('x', 'Move right (mm)', -150, 150, 0.5), L.place, onPlace),
    control(R('y', 'Move down (mm)', -150, 150, 0.5), L.place, onPlace),
    control(R('scale', 'Scale (%)', 10, 200, 1), L.place, onPlace),
    control(R('rot', 'Rotate (°)', -180, 180, 1), L.place, onPlace),
    el('button', { onclick: () => { L.place = { x: 0, y: 0, scale: 100, rot: 0 }; buildStyleSection(); onPlace(); } }, 'Reset placement'));
  const seedRow = control(NUM('seed', 'Random seed', 1), L, onStyleChange);
  seedRow.append(el('button', { title: 'New random seed', onclick: () => { L.seed = Math.floor(Math.random() * 99999) + 1; buildStyleSection(); onStyleChange(); } }, '🎲'));
  b.append(seedRow);

  // pens used by this layer
  const enabledPens = S.pens.map((pen, i) => ({ pen, i })).filter((x) => x.pen.enabled);
  if (enabledPens.length > 1) {
    b.append(el('div', { class: 'sub' }, 'Pens used by this layer'));
    b.append(control(SEL('tone', 'Tone source', [['colour', 'Colour separation'], ['brightness', 'Image brightness (B/W)']]), L, () => { buildStyleSection(); onStyleChange(); }));
    b.append(el('div', { class: 'hint' }, L.tone === 'brightness'
      ? 'Every pen of this layer draws the full brightness of the image – usually pick just one pen (e.g. black).'
      : 'Each pen draws its own share from the colour mode (CMYK, tone layers or matched colours).'));
    const box = el('div', { class: 'penpick' });
    enabledPens.forEach(({ pen, i }) => {
      const c = el('input', { type: 'checkbox' });
      c.checked = L.pens === null || L.pens.includes(i);
      c.addEventListener('change', () => {
        const cur = L.pens === null ? enabledPens.map((x) => x.i) : [...L.pens];
        const next = c.checked ? [...new Set([...cur, i])] : cur.filter((x) => x !== i);
        L.pens = next.length === enabledPens.length ? null : next;
        onStyleChange();
      });
      box.append(el('label', {}, c, el('span', { class: 'swatch', style: `background:${pen.color}` }), pen.name));
    });
    b.append(box);
  }
}

function buildMaskSection() {
  const b = maskBody, L = active(), m = L.mask;
  b.innerHTML = '';
  const changed = () => { L.maskRev++; overlayKey = ''; buildLayerSection(); onStyleChange(); };
  b.append(el('div', { class: 'hint' }, `Mask for: ${L.name}`));
  b.append(control(SEL('combine', 'Overlap with layers above in the list', [['over', 'Draw over'], ['cut', 'Cut out below'], ['share', 'Share tone']]), L, () => { buildMaskSection(); changed(); }));
  b.append(el('div', { class: 'hint' }, {
    over: 'Earlier layers keep drawing underneath this layer.',
    cut: 'Earlier layers (higher in the list) leave this layer’s region empty – their paths stop at its edge.',
    share: 'In this layer’s region it and the earlier layers each draw half the tone, so the overlap is not doubled.',
  }[L.combine]));
  b.append(control(SEL('type', 'Region', [['all', 'Whole image'], ['paint', 'Painted'], ['tone', 'Tone range'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse']]), m, () => { buildMaskSection(); changed(); }));
  if (m.type === 'paint') {
    const paintBtn = el('button', { class: paint.on ? 'primary' : '' }, paint.on ? 'Painting… (click to stop)' : 'Paint on canvas');
    paintBtn.addEventListener('click', () => { paint.on = !paint.on; canvas.classList.toggle('painting', paint.on); buildMaskSection(); render(); });
    b.append(paintBtn,
      control(R('brush', 'Brush size (mm)', 0.5, 60, 0.5), m, persist),
      control(CHK('erase', 'Erase instead of paint'), m, persist),
      el('div', { class: 'btnrow' },
        el('button', { onclick: () => { const c = maskCanvas(L); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); saveMask(L); changed(); } }, 'Fill all'),
        el('button', { onclick: () => { const c = maskCanvas(L); c.getContext('2d').clearRect(0, 0, c.width, c.height); saveMask(L); changed(); } }, 'Clear'),
      ),
      el('div', { class: 'hint' }, 'While painting: left mouse paints, right mouse pans, wheel zooms.'));
  }
  if (m.type === 'tone') {
    b.append(control(R('toneMin', 'From darkness', 0, 1, 0.01), m, changed), control(R('toneMax', 'To darkness', 0, 1, 0.01), m, changed), control(R('soft', 'Softness', 0, 0.3, 0.01), m, changed));
  }
  if (m.type === 'rect' || m.type === 'ellipse') {
    b.append(control(R('x', 'Left (%)', 0, 100, 0.5), m, changed), control(R('y', 'Top (%)', 0, 100, 0.5), m, changed),
      control(R('w', 'Width (%)', 1, 100, 0.5), m, changed), control(R('h', 'Height (%)', 1, 100, 0.5), m, changed));
  }
  if (m.type !== 'all') {
    b.append(control(CHK('invert', 'Invert mask'), m, changed), control(CHK('clip', 'Cut paths at mask edge'), m, changed));
  }
  b.append(control(CHK('showMask', 'Show mask overlay'), S.view, onViewChange));
}

function buildPenSection() {
  const b = penBody;
  b.innerHTML = '';
  b.append(control(SEL('mode', 'Colour mode', [['mono', 'Single pen'], ['cmyk', 'CMYK separation'], ['tone', 'Tone layers (light → dark)'], ['palette', 'Match pen colours']]), S.color, () => {
    if (S.color.mode === 'cmyk' && S.pens.filter((p) => p.enabled).length < 4) { S.pens = clonePens('CMYK'); S.penSet = 'CMYK'; }
    buildPenSection(); buildStyleSection(); onImageChange();
  }));
  const hints = {
    mono: 'Only the first enabled pen is used.',
    cmyk: 'Enabled pens 1–4 receive cyan, magenta, yellow and black. Use "Angle per pen" in hatch/halftone styles to avoid moiré.',
    tone: 'Enabled pens are stacked: pen 1 covers light tones, each further pen adds darker tones. Order pens light → dark.',
    palette: 'Each pixel is matched to the nearest pen colour (or paper), so any set of coloured pens works.',
  };
  b.append(el('div', { class: 'hint' }, hints[S.color.mode]));
  if (S.color.mode === 'cmyk') b.append(control(R('gcr', 'Black generation', 0, 1, 0.05), S.color, onImageChange));
  if (S.color.mode === 'palette') b.append(control(R('paletteBlur', 'Colour smoothing (mm)', 0.1, 3, 0.05), S.color, onImageChange));

  const setSel = el('select');
  Object.keys(PEN_SETS).forEach((n) => setSel.append(el('option', { value: n }, n)));
  setSel.value = PEN_SETS[S.penSet] ? S.penSet : Object.keys(PEN_SETS)[0];
  b.append(el('div', { class: 'btnrow' }, setSel, el('button', { onclick: () => {
    const name = setSel.value, wasInverted = /inverted/i.test(S.penSet);
    S.penSet = name; S.pens = clonePens(name);
    if (name === 'CMYK') S.color.mode = 'cmyk';
    else if (S.pens.length === 1) S.color.mode = 'mono';
    else if (/tone/i.test(name)) S.color.mode = 'tone';
    else if (S.color.mode === 'mono' || S.color.mode === 'cmyk') S.color.mode = 'palette';
    // light ink on dark paper
    if (/inverted/i.test(name)) { S.image.invert = true; S.paper.color = '#151515'; }
    else if (wasInverted) { S.image.invert = false; S.paper.color = '#ffffff'; }
    if (/inverted/i.test(name) || wasInverted) buildSidebar();
    S.layers.forEach((L) => { L.pens = null; });
    buildPenSection(); buildStyleSection(); onImageChange();
  } }, 'Load pen set')));

  S.pens.forEach((pen, i) => {
    const on = el('input', { type: 'checkbox', title: 'Enabled' }); on.checked = pen.enabled;
    on.addEventListener('change', () => { pen.enabled = on.checked; buildPenSection(); buildStyleSection(); onImageChange(); });
    const col = el('input', { type: 'color' }); col.value = pen.color;
    col.addEventListener('change', () => { pen.color = col.value; onImageChange(); });
    const name = el('input', { type: 'text' }); name.value = pen.name;
    name.addEventListener('change', () => { pen.name = name.value; persist(); buildStyleSection(); });
    const wd = el('input', { type: 'number', step: 0.05, min: 0.05, title: 'Pen width (mm)' }); wd.value = pen.width;
    wd.addEventListener('change', () => { pen.width = Math.max(0.05, +wd.value || 0.3); onImageChange(); });
    const del = el('button', { title: 'Remove pen', onclick: () => {
      S.pens.splice(i, 1);
      S.layers.forEach((L) => { if (L.pens) L.pens = L.pens.filter((x) => x !== i).map((x) => (x > i ? x - 1 : x)); if (L.pens && !L.pens.length) L.pens = null; });
      buildPenSection(); buildStyleSection(); onImageChange();
    } }, '×');
    b.append(el('div', { class: `pen${pen.enabled ? '' : ' off'}` }, on, col, name, wd, del));
  });
  b.append(el('div', { class: 'btnrow' },
    el('button', { onclick: () => { S.pens.push({ name: `Pen ${S.pens.length + 1}`, color: '#333333', width: 0.3, enabled: true }); buildPenSection(); buildStyleSection(); onImageChange(); } }, '+ Add pen'),
  ));
  b.append(el('div', { class: 'hint' }, 'Width (mm) sets the preview stroke and the fill spacing of filled shapes.'));
}

// ---------------- masks ----------------

function cloneCanvas(c) { const n = document.createElement('canvas'); n.width = c.width; n.height = c.height; n.getContext('2d').drawImage(c, 0, 0); return n; }

function maskCanvas(L) {
  const a = drawingArea(S.paper), W = Math.max(4, Math.round(a.w * MASK_RES)), H = Math.max(4, Math.round(a.h * MASK_RES));
  let c = maskCanvases.get(L.id);
  if (!c) { c = document.createElement('canvas'); c.width = W; c.height = H; maskCanvases.set(L.id, c); }
  else if (c.width !== W || c.height !== H) { const n = document.createElement('canvas'); n.width = W; n.height = H; n.getContext('2d').drawImage(c, 0, 0, W, H); maskCanvases.set(L.id, n); c = n; }
  return c;
}
function saveMask(L) { try { L.maskData = maskCanvas(L).toDataURL('image/png'); } catch {} persist(); }
function loadMasks() {
  return Promise.all(S.layers.filter((L) => L.maskData).map((L) => new Promise((res) => {
    const img = new Image();
    img.onload = () => { const c = maskCanvas(L); const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); res(); };
    img.onerror = res;
    img.src = L.maskData;
  })));
}

// Mask at processing resolution (Float32Array 0..1) or null for "whole image".
function computeMask(L) {
  if (!proc || L.mask.type === 'all') return null;
  const { W, H } = proc;
  let alpha = null;
  if (L.mask.type === 'paint') {
    const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(maskCanvas(L), 0, 0, W, H);
    alpha = x.getImageData(0, 0, W, H).data;
  }
  return computeMaskArray(L.mask, W, H, proc.lum, alpha);
}

// Layers later in the list sit on top. Their "combine" setting changes what the earlier layers may draw:
// cut = earlier layers skip the region, share = both draw half the tone there.
function overlapDeps(L) {
  const i = S.layers.indexOf(L), deps = [];
  S.layers.slice(i + 1).forEach((U) => { if (U.enabled && U.combine !== 'over') deps.push([U.combine, U.mask.type === 'all' ? 'all' : [U.mask, U.maskRev]]); });
  if (L.combine === 'share') deps.push(['self', S.layers.slice(0, i).some((l) => l.enabled)]);
  return deps;
}

// dark = darkness multiplier, region = where the layer may draw (for clipping/overlay), clip = cut paths at the region edge.
function effectiveMask(L) {
  const n = proc.W * proc.H, own = computeMask(L), i = S.layers.indexOf(L);
  let dark = own ? Float32Array.from(own) : null, region = own ? Float32Array.from(own) : null, cut = false;
  const ensure = () => { if (!dark) { dark = new Float32Array(n).fill(1); region = new Float32Array(n).fill(1); } };
  for (const U of S.layers.slice(i + 1)) {
    if (!U.enabled || U.combine === 'over') continue;
    const m = computeMask(U);
    ensure();
    if (U.combine === 'cut') { cut = true; for (let k = 0; k < n; k++) { const f = m ? 1 - m[k] : 0; dark[k] *= f; region[k] *= f; } }
    else for (let k = 0; k < n; k++) dark[k] *= 1 - 0.5 * (m ? m[k] : 1);
  }
  if (L.combine === 'share' && S.layers.slice(0, i).some((l) => l.enabled)) { ensure(); for (let k = 0; k < n; k++) dark[k] *= 0.5; }
  return { dark, region, clip: cut || (L.mask.clip && L.mask.type !== 'all') };
}

let overlayKey = '', overlayCanvas = null;
function maskOverlay() {
  const L = active();
  if (!proc || (L.mask.type === 'all' && !overlapDeps(L).some((d) => d[0] === 'cut'))) return null;
  const key = `${procV}|${L.id}|${L.maskRev}|${JSON.stringify(L.mask)}|${JSON.stringify(overlapDeps(L))}|${paint.dirty}`;
  if (key === overlayKey && overlayCanvas) return overlayCanvas;
  const region = effectiveMask(L).region;
  if (!region) return null;
  const mask = region, { W, H } = proc, img = new ImageData(W, H);
  for (let i = 0; i < mask.length; i++) { const v = 1 - mask[i]; img.data[4 * i] = 210; img.data[4 * i + 1] = 40; img.data[4 * i + 2] = 60; img.data[4 * i + 3] = v * 110; }
  overlayCanvas = new OffscreenCanvas(W, H);
  overlayCanvas.getContext('2d').putImageData(img, 0, 0);
  overlayKey = key;
  return overlayCanvas;
}

// ---------------- image loading ----------------

function setImage(img, name, blob = null) {
  srcImg = img; srcBlob = blob; srcName = (name || 'drawing').replace(/\.[^.]+$/, '');
  if (blob) sessionSet('image', { blob, name: srcName }); else sessionDelete('image');
  $('dropHint').hidden = true;
  reprocess();
  fitView();
  if (!S.auto) { drawing = null; layerPaths = []; updateStats(); }
  autoGenerate();
}

function loadFile(file) {
  if (!file || !file.type.startsWith('image/')) { setMsg('Not an image file', true); return; }
  if (file.type === 'image/svg+xml') { loadSvgIntoLayer(file); return; }
  createImageBitmap(file).then((bmp) => setImage(bmp, file.name, file)).catch((e) => setMsg(`Could not read image: ${e.message}`, true));
}

// The sample goes through a PNG file like a real image, so saved projects reproduce it exactly.
function loadSample() {
  sampleImage().toBlob(async (blob) => setImage(await createImageBitmap(blob), 'sample', blob), 'image/png');
}

async function loadSvgIntoLayer(file) {
  const L = active();
  L.svgText = await file.text(); L.svgName = file.name;
  if (L.styleId !== 'svgImport') L.styleId = 'svgImport';
  try { svgToPolylines(L.svgText, drawingArea(S.paper)); }
  catch (e) { setMsg(`SVG: ${e.message}`, true); return; }
  refreshLayerUI(); persist();
  if (!srcImg) { $('dropHint').hidden = true; reprocess(true); fitView(); }
  autoGenerate();
}

// ---------------- processing & generation ----------------

function reprocess(blank = false) {
  if (!srcImg && !blank) return;
  try {
    if (!srcImg) { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 16, 16); srcImg = c; srcName = 'drawing'; }
    proc = processImage(srcImg, S); procV++; layerCache.clear(); overlayKey = '';
  } catch (e) { setMsg(`Processing failed: ${e.message}`, true); return; }
  render();
}

function layerJob(L) {
  const def = styleById[L.styleId], res = proc.res;
  // Only keys the style defines may override its fixed values (old saved settings can carry stale keys).
  const user = paramsOf(L), params = { ...(def.fixed || {}) };
  for (const d of def.params) params[d.key] = d.mm ? user[d.key] * res : user[d.key];
  const enabled = S.pens.map((p, i) => (p.enabled ? i : -1)).filter((i) => i >= 0);
  const pens = L.pens === null ? null : L.pens.filter((i) => enabled.includes(i));
  const key = JSON.stringify({ procV, s: L.styleId, params, seed: L.seed, pens, tone: L.tone, m: L.mask.type === 'all' ? 'all' : [L.mask, L.maskRev], c: L.combine, deps: overlapDeps(L), svg: L.styleId === 'svgImport' ? (L.svgText || '').length + L.svgName : 0 });
  return { key, gen: def.gen || def.id, params, seed: L.seed, pens, tone: L.tone, name: L.name, clip: L.mask.clip };
}

// SVG layers are converted on the main thread (needs the DOM).
function svgLayerResults(L, job) {
  if (!L.svgText) return [];
  const area = proc.area, res = proc.res;
  const pens = S.pens.map((p, i) => ({ ...p, index: i })).filter((p) => p.enabled && (job.pens === null || job.pens.includes(p.index)));
  if (!pens.length) return [];
  let polys;
  try { polys = svgToPolylines(L.svgText, area, { fit: job.params.fit, tolerance: job.params.tolerance }); }
  catch (e) { setMsg(`SVG: ${e.message}`, true); return []; }
  const byPen = new Map();
  for (const { colour, pts } of polys) {
    const pi = job.params.penMode === 'colour' ? nearestPen(colour, pens) : pens[0].index;
    const px = new Array(pts.length);
    for (let k = 0; k < pts.length; k += 2) { px[k] = (pts[k] - area.x) * res; px[k + 1] = (pts[k + 1] - area.y) * res; }
    (byPen.get(pi) || byPen.set(pi, []).get(pi)).push(px);
  }
  const opt = optPx(res);
  return [...byPen].map(([penIndex, paths]) => ({ penIndex, paths: optimize(paths, opt, proc.W, proc.H).map((p) => Float32Array.from(p)) }));
}

function generate() {
  stale = false; imageStale = false; $('btnGenerate').classList.remove('pending');
  // no image yet: use a blank sheet, so styles that need no image (calibration, SVG, noise mesh) still draw
  if (!proc) { reprocess(!srcImg); if (!proc) return; }
  if (!proc.channels.length) { setMsg('No enabled pens', true); return; }
  if (worker) { worker.terminate(); worker = null; }
  genStart = performance.now();
  const jobs = [];
  for (const L of S.layers.filter((l) => l.enabled)) {
    const job = layerJob(L);
    if (layerCache.has(job.key)) continue;
    if (L.styleId === 'svgImport') { layerCache.set(job.key, svgLayerResults(L, job)); continue; }
    const eff = effectiveMask(L);
    job.mask = eff.dark; job.clipMask = eff.region && eff.clip ? eff.region : null;
    jobs.push(job);
  }
  if (!jobs.length) { buildDrawing(); return; }
  const res = proc.res;
  const channels = proc.channels.map((c) => ({ ...c, data: Float32Array.from(c.data) }));
  const lum = Float32Array.from(proc.lum);
  const transfer = [lum.buffer, ...channels.map((c) => c.data.buffer), ...jobs.filter((j) => j.mask).map((j) => j.mask.buffer), ...jobs.filter((j) => j.clipMask).map((j) => j.clipMask.buffer)];
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const me = worker;
  worker.onmessage = (e) => {
    if (worker !== me) return;
    const m = e.data;
    if (m.type === 'progress') showProgress(m.value, m.label);
    else if (m.type === 'layer') layerCache.set(m.key, m.results);
    else if (m.type === 'error') { hideProgress(); setMsg(`Generation failed: ${m.message.split('\n')[0]}`, true); console.error(m.message); }
    else if (m.type === 'done') { hideProgress(); worker.terminate(); worker = null; buildDrawing(); }
  };
  worker.onerror = (e) => { hideProgress(); setMsg(`Worker error: ${e.message}`, true); };
  showProgress(0, 'Starting…');
  worker.postMessage({
    w: proc.W, h: proc.H, channels, lum, jobs, pxPerMm: res,
    opt: optPx(res),
  }, transfer);
}

function cancel() {
  if (worker) { worker.terminate(); worker = null; hideProgress(); setMsg('Cancelled'); }
}

function buildDrawing() {
  const { res, area } = proc;
  const keys = new Set(), byPen = new Map();
  for (const L of S.layers.filter((l) => l.enabled)) {
    const { key } = layerJob(L);
    keys.add(key);
    // per-layer placement: scale/rotate about the centre of the drawing area, then shift (mm)
    const pl = L.place || {}, sc = (pl.scale ?? 100) / 100, rot = ((pl.rot || 0) * Math.PI) / 180;
    const ca = Math.cos(rot) * sc, sa = Math.sin(rot) * sc, mx = area.x + area.w / 2, my = area.y + area.h / 2;
    const dx = pl.x || 0, dy = pl.y || 0, moved = sc !== 1 || rot !== 0 || dx || dy;
    for (const r of layerCache.get(key) || []) {
      const list = byPen.get(r.penIndex) || byPen.set(r.penIndex, []).get(r.penIndex);
      for (const p of r.paths) {
        const q = new Float32Array(p.length);
        for (let k = 0; k < p.length; k += 2) {
          let x = p[k] / res + area.x, y = p[k + 1] / res + area.y;
          if (moved) { const u = x - mx, v = y - my; x = mx + u * ca - v * sa + dx; y = my + u * sa + v * ca + dy; }
          q[k] = x; q[k + 1] = y;
        }
        list.push(q);
      }
    }
  }
  for (const k of [...layerCache.keys()]) if (!keys.has(k)) layerCache.delete(k);
  const layers = [...byPen.keys()].sort((a, b) => a - b).filter((i) => S.pens[i])
    .map((i) => ({ penIndex: i, pen: { ...S.pens[i] }, paths: byPen.get(i) }));
  drawing = { paperW: area.paperW, paperH: area.paperH, layers };
  layerPaths = layers.map((L) => buildPath2D(L.paths, Infinity));
  if (layers.some((L) => L.paths.length)) $('dropHint').hidden = true;
  if (!layers.some((L) => L.paths.length)) setMsg('Nothing was drawn – check layer masks, pen selection and "Stop at darkness"/"Lightest tone" settings', true);
  else setMsg(`Generated in ${((performance.now() - genStart) / 1000).toFixed(1)} s`);
  updateStats();
  render();
}

// ---------------- stats ----------------

let plotTimeText = '';
function updateStats() {
  if (!drawing) { $('stats').textContent = 'No drawing yet'; plotTimeText = ''; updateTabSummaries(); return; }
  let paths = 0, pts = 0, draw = 0, travel = 0, cx = 0, cy = 0;
  for (const L of drawing.layers) {
    for (const p of L.paths) {
      paths++; pts += p.length / 2;
      travel += Math.hypot(p[0] - cx, p[1] - cy);
      for (let k = 2; k < p.length; k += 2) draw += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
      cx = p[p.length - 2]; cy = p[p.length - 1];
    }
  }
  const M = S.machine;
  const secs = (draw / Math.max(1, M.drawSpeed)) * 60 + (travel / Math.max(1, M.travelSpeed)) * 60 + paths * M.liftTime * 2;
  const hms = `${Math.floor(secs / 3600)}h ${String(Math.floor((secs % 3600) / 60)).padStart(2, '0')}m`;
  const nl = S.layers.filter((l) => l.enabled).length;
  const item = (v, l, title) => el('span', { class: 'stat', title: title || '' }, el('b', {}, v), ` ${l}`);
  const time = secs < 3600 ? `${Math.max(1, Math.round(secs / 60))} min` : hms;
  $('stats').replaceChildren(
    item(time, 'plot time', 'Estimated with the machine speeds'),
    item(`${(draw / 1000).toFixed(1)} m`, 'drawn'), item(`${(travel / 1000).toFixed(1)} m`, 'travel'),
    item(paths.toLocaleString(), 'paths'), item(pts.toLocaleString(), 'points'),
    item(String(nl), nl === 1 ? 'layer' : 'layers'), item(String(drawing.layers.length), drawing.layers.length === 1 ? 'pen' : 'pens'));
  plotTimeText = `${time} plot`; updateTabSummaries();
}

// ---------------- rendering ----------------

const canvas = $('view'), ctx = canvas.getContext('2d');
const view = { s: 2, x: 0, y: 0 };
const paint = { on: false, down: false, dirty: 0, last: null };

function buildPath2D(paths, limit) {
  const p2 = new Path2D();
  const n = Math.min(paths.length, limit);
  for (let i = 0; i < n; i++) {
    const p = paths[i];
    p2.moveTo(p[0], p[1]);
    if (p.length === 2) { p2.lineTo(p[0] + 0.01, p[1]); continue; }
    for (let k = 2; k < p.length; k += 2) p2.lineTo(p[k], p[k + 1]);
  }
  return p2;
}

const paperIsDark = () => { const [r, g, b] = hexToRgb(S.paper.color); return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5; };

function fitView() {
  const a = drawingArea(S.paper), cw = canvas.clientWidth, ch = canvas.clientHeight;
  view.s = Math.min((cw - 40) / a.paperW, (ch - 40) / a.paperH);
  view.x = (cw - a.paperW * view.s) / 2; view.y = (ch - a.paperH * view.s) / 2;
  render();
}

let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; draw(); });
}

// Cutting-mat grid behind the paper, in real millimetres from the paper's corner (1 cm lines, 5 cm stronger).
function drawMat(cw, ch) {
  const x0 = -view.x / view.s, y0 = -view.y / view.s, x1 = (cw - view.x) / view.s, y1 = (ch - view.y) / view.s;
  const step = view.s < 0.6 ? 50 : 10, px = 1 / view.s;
  for (const [every, colour, wdt] of [[step, 'rgba(160,200,180,.07)', 1], [50, 'rgba(160,200,180,.16)', 1.2]]) {
    if (every < step) continue;
    ctx.beginPath();
    for (let x = Math.ceil(x0 / every) * every; x <= x1; x += every) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
    for (let y = Math.ceil(y0 / every) * every; y <= y1; y += every) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
    ctx.strokeStyle = colour; ctx.lineWidth = wdt * px; ctx.stroke();
  }
}

function draw() {
  const dpr = window.devicePixelRatio || 1, cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#23302b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.x, dpr * view.y);
  const a = drawingArea(S.paper);
  drawMat(cw, ch);

  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 18 * dpr; ctx.shadowOffsetY = 4 * dpr;
  ctx.fillStyle = S.paper.color;
  ctx.fillRect(0, 0, a.paperW, a.paperH);
  ctx.shadowColor = 'transparent';
  ctx.setLineDash([2, 2]); ctx.lineWidth = 0.3; ctx.strokeStyle = 'rgba(120,140,170,.5)';
  ctx.strokeRect(a.x, a.y, a.w, a.h); ctx.setLineDash([]);

  const mode = S.view.mode;
  if (proc && mode === 'processed' && proc.processedCanvas) ctx.drawImage(proc.processedCanvas, a.x, a.y, a.w, a.h);
  if (proc && mode === 'source') ctx.drawImage(proc.colorCanvas, a.x, a.y, a.w, a.h);
  if (proc && mode === 'drawing' && S.view.underlay > 0) {
    ctx.globalAlpha = S.view.underlay; ctx.drawImage(proc.colorCanvas, a.x, a.y, a.w, a.h); ctx.globalAlpha = 1;
  }

  const preview = proc && mode === 'drawing' && (!drawing || (imageStale && !S.auto));
  if (preview) {
    // No drawing yet (or image settings changed with Auto off): show the adjusted photo at full strength.
    ctx.drawImage(proc.adjustedCanvas || proc.colorCanvas, a.x, a.y, a.w, a.h);
    const fs = Math.min(a.w / 40, 5);
    ctx.font = `600 ${fs}px "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(22,24,28,.8)';
    ctx.fillRect(a.x, a.y, a.w, fs * 2);
    ctx.fillStyle = '#e8a33d'; ctx.fillText('Image preview – press Generate (Ctrl+Enter) to draw', a.x + a.w / 2, a.y + fs);
    ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
  }
  if (drawing && mode === 'drawing' && !preview) {
    const total = drawing.layers.reduce((n, L) => n + L.paths.length, 0);
    const sim = +$('simulate').value / 1000;
    let budget = sim >= 1 ? Infinity : Math.round(total * sim);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = S.view.blend && !paperIsDark() ? 'multiply' : 'source-over';
    drawing.layers.forEach((L, i) => {
      if (budget <= 0) return;
      const pen = S.pens[L.penIndex] || L.pen;
      ctx.strokeStyle = pen.color;
      ctx.lineWidth = Math.max(pen.width, 0.6 / view.s);
      ctx.stroke(budget >= L.paths.length ? layerPaths[i] : buildPath2D(L.paths, budget));
      budget -= L.paths.length;
    });
    ctx.globalCompositeOperation = 'source-over';

    if (S.view.travel) {
      ctx.strokeStyle = 'rgba(230,60,60,.55)'; ctx.lineWidth = 1 / view.s;
      ctx.beginPath();
      let cx = 0, cy = 0, left = sim >= 1 ? Infinity : Math.round(total * sim);
      for (const L of drawing.layers) for (const p of L.paths) {
        if (left-- <= 0) break;
        ctx.moveTo(cx, cy); ctx.lineTo(p[0], p[1]);
        cx = p[p.length - 2]; cy = p[p.length - 1];
      }
      ctx.stroke();
    }
  }

  const maskOpen = document.querySelector('details[data-title="Mask"]')?.open;
  if (S.view.showMask && (maskOpen || paint.on)) {
    const ov = maskOverlay();
    if (ov) ctx.drawImage(ov, a.x, a.y, a.w, a.h);
  }
  if (paint.on && paint.hover) {
    ctx.strokeStyle = active().mask.erase ? '#e2584f' : '#e8a33d'; ctx.lineWidth = 1 / view.s;
    ctx.beginPath(); ctx.arc(paint.hover[0], paint.hover[1], active().mask.brush / 2, 0, Math.PI * 2); ctx.stroke();
  }
}

// pan / zoom / paint
const toMm = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left - view.x) / view.s, (e.clientY - r.top - view.y) / view.s]; };
function paintAt(mm) {
  const L = active(), a = drawingArea(S.paper), c = maskCanvas(L), x = c.getContext('2d');
  const px = (mm[0] - a.x) * MASK_RES, py = (mm[1] - a.y) * MASK_RES, r = (L.mask.brush / 2) * MASK_RES;
  x.globalCompositeOperation = L.mask.erase ? 'destination-out' : 'source-over';
  x.fillStyle = '#fff'; x.strokeStyle = '#fff'; x.lineWidth = r * 2; x.lineCap = 'round';
  if (paint.last) { x.beginPath(); x.moveTo(paint.last[0], paint.last[1]); x.lineTo(px, py); x.stroke(); }
  x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  x.globalCompositeOperation = 'source-over';
  paint.last = [px, py]; paint.dirty++;
  render();
}
let drag = null;
canvas.addEventListener('contextmenu', (e) => { if (paint.on) e.preventDefault(); });
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  if (paint.on && e.button === 0 && active().mask.type === 'paint') { paint.down = true; paint.last = null; paintAt(toMm(e)); return; }
  drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', (e) => {
  if (paint.on) { paint.hover = toMm(e); if (paint.down) paintAt(paint.hover); else render(); }
  if (!drag) return;
  view.x = drag.vx + e.clientX - drag.x; view.y = drag.vy + e.clientY - drag.y; render();
});
canvas.addEventListener('pointerup', () => {
  if (paint.down) { paint.down = false; paint.last = null; const L = active(); saveMask(L); L.maskRev++; onStyleChange(); }
  drag = null; canvas.classList.remove('dragging');
});
canvas.addEventListener('pointerleave', () => { paint.hover = null; render(); });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const f = Math.exp(-e.deltaY * 0.0015), ns = Math.min(200, Math.max(0.2, view.s * f));
  view.x = mx - ((mx - view.x) * ns) / view.s; view.y = my - ((my - view.y) * ns) / view.s; view.s = ns;
  render();
}, { passive: false });
new ResizeObserver(() => render()).observe(canvas);

// ---------------- progress & messages ----------------

function showProgress(v, label) {
  $('progress').hidden = false; $('btnCancel').hidden = false;
  $('progress').querySelector('.bar span').style.width = `${Math.round(v * 100)}%`;
  $('progress').querySelector('.label').textContent = label || '';
}
function hideProgress() { $('progress').hidden = true; $('btnCancel').hidden = true; }
let msgTimer = 0;
function setMsg(text, err = false) {
  const m = $('msg'); m.textContent = text; m.classList.toggle('err', err);
  clearTimeout(msgTimer); msgTimer = setTimeout(() => { m.textContent = ''; }, err ? 10000 : 4000);
}

// ---------------- export ----------------

const safe = (s) => String(s).replace(/[^\w.-]+/g, '_');
function need() { if (!drawing) { setMsg('Generate a drawing first', true); return false; } return true; }
const bg = () => (S.export.background ? S.paper.color : null);
function exportSVG() {
  if (!need()) return;
  if (S.export.svgPerPen && drawing.layers.length > 1) {
    drawing.layers.forEach((L, i) => setTimeout(() => download(`${srcName}_${i + 1}_${safe(L.pen.name)}.svg`, toSVG({ ...drawing, layers: [L] }, { background: bg() }), 'image/svg+xml'), i * 400));
  } else download(`${srcName}.svg`, toSVG(drawing, { background: bg() }), 'image/svg+xml');
}
async function exportPDF() {
  if (!need()) return;
  try { download(`${srcName}.pdf`, await toPDF(drawing, { background: bg() })); }
  catch (e) { setMsg(`PDF export failed: ${e.message}`, true); }
}
const LS_MACHINES = 'penplot.machines.v1';
function machineProfileRow() {
  const mine = loadLS(LS_MACHINES, {});
  const sel = el('select', { class: 'stylesel' });
  const gB = el('optgroup', { label: 'Built-in' }), gM = el('optgroup', { label: 'My machines' });
  Object.keys(MACHINE_PROFILES).forEach((n) => gB.append(el('option', { value: `b:${n}` }, n)));
  Object.keys(mine).forEach((n) => gM.append(el('option', { value: `m:${n}` }, n)));
  sel.append(gB); if (gM.children.length) sel.append(gM);
  const cur = MACHINE_PROFILES[S.machineProfile] ? `b:${S.machineProfile}` : mine[S.machineProfile] ? `m:${S.machineProfile}` : '';
  if (cur) sel.value = cur; else sel.selectedIndex = -1;
  return el('div', { class: 'sec', style: 'padding:0' },
    el('div', { class: 'ctl-head' }, 'Machine profile'), sel,
    el('div', { class: 'btnrow' },
      el('button', { onclick: () => {
        if (!sel.value) return;
        const name = sel.value.slice(2), p = sel.value.startsWith('b:') ? MACHINE_PROFILES[name] : mine[name];
        const keep = { perPenFiles: S.gcode.perPenFiles, offsetX: S.gcode.offsetX, offsetY: S.gcode.offsetY, bedW: S.gcode.bedW, bedH: S.gcode.bedH, centerOnBed: false };
        S.gcode = { penChange: 'plain', ...clone(p.gcode), ...keep }; Object.assign(S.machine, clone(p.machine)); S.serial.firmware = p.firmware;
        S.machineProfile = name; persist(); buildSidebar(); updateStats(); setMsg(`Machine profile "${name}" applied`);
      } }, 'Apply'),
      el('button', { onclick: () => {
        const name = prompt('Name for this machine profile', S.machineProfile);
        if (!name) return;
        const { perPenFiles, offsetX, offsetY, bedW, bedH, centerOnBed, ...g } = S.gcode;
        mine[name] = { firmware: S.serial.firmware, note: (MACHINE_PROFILES[S.machineProfile] || mine[S.machineProfile] || {}).note, machine: clone(S.machine), gcode: clone(g) };
        saveLS(LS_MACHINES, mine); S.machineProfile = name; persist(); buildSidebar(); setMsg(`Machine profile "${name}" saved`);
      } }, 'Save current'),
      el('button', { onclick: () => {
        if (!sel.value.startsWith('m:')) return setMsg('Only your own profiles can be deleted', true);
        delete mine[sel.value.slice(2)]; saveLS(LS_MACHINES, mine); buildSidebar();
      } }, 'Delete')),
    el('div', { class: 'hint' }, (MACHINE_PROFILES[S.machineProfile] || mine[S.machineProfile] || {}).note || ''));
}

// Warn when the pen would have to move outside the machine bed (the paper itself may overhang).
function checkMachineRange() {
  const g = S.gcode, off = paperOffset(drawing, g), H = drawing.paperH;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const L of drawing.layers) for (const p of L.paths) for (let k = 0; k < p.length; k += 2) {
    const x = p[k] + off.x, y = (g.originBottomLeft ? H - p[k + 1] : p[k + 1]) + off.y;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x0 < 0 || y0 < 0 || x1 > g.bedW || y1 > g.bedH) {
    setMsg(`Warning: the pen would move to X${x0.toFixed(1)}–${x1.toFixed(1)}, Y${y0.toFixed(1)}–${y1.toFixed(1)} – outside the ${g.bedW}×${g.bedH} mm bed`, true);
    return false;
  }
  return true;
}

// Optimiser settings in processing pixels.
function optPx(res) {
  const o = S.opt;
  return { simplify: o.simplify * res, minLen: o.minLen * res, joinTol: o.joinTol * res, sort: o.sort, smooth: o.smooth | 0, minSeg: (o.minSeg || 0) * res };
}

function gcodeSettings() { return { ...S.gcode, drawFeed: S.machine.drawSpeed, travelFeed: S.machine.travelSpeed }; }
function exportGcode() {
  if (!need()) return;
  checkMachineRange();
  const g = gcodeSettings();
  if (S.gcode.perPenFiles && drawing.layers.length > 1) {
    drawing.layers.forEach((L, i) => setTimeout(() => download(`${srcName}_${i + 1}_${safe(L.pen.name)}.gcode`, toGcode(drawing, [L], g), 'text/plain'), i * 400));
  } else download(`${srcName}.gcode`, toGcode(drawing, drawing.layers, g), 'text/plain');
}
function exportHPGL() { if (need()) download(`${srcName}.hpgl`, toHPGL(drawing, drawing.layers), 'text/plain'); }
function exportPNG() {
  if (!need()) return;
  const sc = S.export.dpi / 25.4, W = Math.round(drawing.paperW * sc), H = Math.round(drawing.paperH * sc);
  if (W * H > 200e6) { setMsg('PNG too large – lower the dpi', true); return; }
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = S.paper.color; x.fillRect(0, 0, W, H);
  x.setTransform(sc, 0, 0, sc, 0, 0);
  x.lineCap = 'round'; x.lineJoin = 'round';
  x.globalCompositeOperation = paperIsDark() ? 'source-over' : 'multiply';
  drawing.layers.forEach((L, i) => { x.strokeStyle = L.pen.color; x.lineWidth = L.pen.width; x.stroke(layerPaths[i]); });
  c.toBlob((b) => download(`${srcName}.png`, b), 'image/png');
}

let recording = false;
async function exportAnimation() {
  if (!need() || recording) return;
  if (typeof MediaRecorder === 'undefined') { setMsg('This browser cannot record video', true); return; }
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  if (!mime) { setMsg('WebM recording not supported in this browser', true); return; }
  recording = true;
  const Hpx = +S.anim.height, sc = Hpx / drawing.paperH, Wpx = Math.round((drawing.paperW * sc) / 2) * 2;
  const c = document.createElement('canvas'); c.width = Wpx; c.height = Hpx;
  const x = c.getContext('2d');
  x.fillStyle = S.paper.color; x.fillRect(0, 0, Wpx, Hpx);
  x.setTransform(sc, 0, 0, sc, 0, 0); x.lineCap = 'round'; x.lineJoin = 'round';
  x.globalCompositeOperation = paperIsDark() ? 'source-over' : 'multiply';
  const items = [];
  let total = 0;
  for (const L of drawing.layers) for (const p of L.paths) {
    let len = 0.5;
    for (let k = 2; k < p.length; k += 2) len += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
    total += len; items.push({ pen: L.pen, p, end: total });
  }
  const fps = +S.anim.fps, frames = Math.max(1, Math.round(S.anim.seconds * fps));
  const stream = c.captureStream(fps), rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Hpx >= 2000 ? 24e6 : 10e6 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((res) => { rec.onstop = res; });
  rec.start(500);
  let idx = 0;
  try {
    for (let f = 1; f <= frames + fps; f++) {
      const target = (Math.min(f, frames) / frames) * total;
      while (idx < items.length && items[idx].end <= target + 1e-6) {
        const { pen, p } = items[idx++];
        x.strokeStyle = pen.color; x.lineWidth = Math.max(pen.width, 1 / sc);
        x.beginPath(); x.moveTo(p[0], p[1]);
        if (p.length === 2) x.lineTo(p[0] + 0.01, p[1]);
        for (let k = 2; k < p.length; k += 2) x.lineTo(p[k], p[k + 1]);
        x.stroke();
      }
      showProgress(f / (frames + fps), `Recording animation ${Math.min(f, frames)}/${frames} frames`);
      await new Promise((r) => setTimeout(r, 1000 / fps));
    }
  } finally {
    rec.stop(); await done; hideProgress(); recording = false;
  }
  download(`${srcName}.webm`, new Blob(chunks, { type: 'video/webm' }));
}

const blobToDataURL = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

// The original image file is embedded unchanged, so a loaded project reproduces the drawing exactly.
async function saveProject() {
  const settings = clone(S); if (settings.octo) settings.octo.key = '';      // API key never leaves the browser
  const out = { app: 'PenPlot Studio', version: 2, settings, imageName: srcName, image: null };
  for (const L of S.layers) if (maskCanvases.has(L.id)) L.maskData = maskCanvas(L).toDataURL('image/png');
  if (srcBlob) out.image = await blobToDataURL(srcBlob);
  else if (srcImg) {
    const c = document.createElement('canvas');
    c.width = srcImg.width; c.height = srcImg.height;
    c.getContext('2d').drawImage(srcImg, 0, 0);
    out.image = c.toDataURL('image/png');
  }
  download(`${srcName}.ppsproj`, JSON.stringify(out), 'application/json');
}

// Start over: everything back to defaults except the machine setup (paper corner, profile, speeds, firmware).
// Style/layer/machine presets live in their own storage and are not touched.
function resetProject() {
  if (!confirm('Start a new project? Image, layers, pens, masks, paper and adjustments are reset. Machine settings and presets are kept.')) return;
  if (worker) { worker.terminate(); worker = null; hideProgress(); }
  const keep = {};
  for (const k of ['gcode', 'machine', 'serial', 'machineProfile', 'profileRev', 'octo']) keep[k] = clone(S[k]);
  for (const k of Object.keys(S)) delete S[k];
  merge(S, normalise(merge(clone(DEFAULTS), keep)));
  srcImg = null; srcBlob = null; srcName = 'drawing'; proc = null; drawing = null; layerPaths = [];
  sessionDelete('image');
  layerCache.clear(); maskCanvases.clear(); overlayKey = ''; stale = false; imageStale = false;
  $('btnGenerate').classList.remove('pending');
  $('dropHint').hidden = false;
  buildSidebar(); syncToolbar(); persist(); updateStats(); fitView();
  setMsg('New project – open an image to start');
}

async function loadProject(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data.settings) throw new Error('not a PenPlot Studio project');
    // sections the project does not contain (e.g. machine/G-code setup) keep the current values
    const keep = {};
    for (const k of ['gcode', 'machine', 'serial', 'machineProfile', 'profileRev', 'export', 'anim', 'view', 'opt'])
      if (!(k in data.settings)) keep[k] = clone(S[k]);
    keep.octo = clone(S.octo);                                               // OctoPrint access always stays
    for (const k of Object.keys(S)) delete S[k];
    merge(S, normalise(merge(clone(DEFAULTS), { ...data.settings, ...keep })));
    maskCanvases.clear();
    await loadMasks();
    buildSidebar(); syncToolbar(); persist();
    if (data.image) {
      const blob = await (await fetch(data.image)).blob();
      setImage(await createImageBitmap(blob), data.imageName, blob);
    } else { reprocess(true); autoGenerate(); }
    setMsg('Project loaded');
  } catch (e) { setMsg(`Could not load project: ${e.message}`, true); }
}

// ---------------- OctoPrint (relayed by serve.py, the browser may not call it directly) ----------------
async function octo(path, { method = 'GET', body = null, headers = {} } = {}) {
  const r = await fetch(path, { method, body, headers: { 'X-Octo-Url': S.octo.url, 'X-Api-Key': S.octo.key, ...headers } });
  if (r.status === 404 || r.status === 501) throw new Error('The local server does not support OctoPrint yet – restart start.bat');
  return r.json();
}

function buildOctoPanel() {
  const box = el('div', { class: 'sec', style: 'padding:0' });
  const status = el('div', { class: 'mstat' }, S.octo.key ? 'Not tested yet' : 'Enter the API key (OctoPrint → Settings → Application Keys)');
  const keyIn = el('input', { type: 'password', placeholder: 'API key', autocomplete: 'off' }); keyIn.value = S.octo.key;
  keyIn.addEventListener('change', () => { S.octo.key = keyIn.value.trim(); persist(); });
  const testBtn = el('button', {}, 'Test connection');
  testBtn.addEventListener('click', async () => {
    status.textContent = 'Connecting…';
    try {
      const r = await octo('/octoprint/version');
      if (r.ok) { const v = JSON.parse(r.body); status.textContent = `Connected – OctoPrint ${v.server || v.text || ''}`; }
      else status.textContent = r.status === 403 ? 'Rejected – API key wrong?' : `Error ${r.status}: ${r.body.slice(0, 120)}`;
    } catch (e) { status.textContent = e.message; }
  });
  const upBtn = el('button', { class: 'primary' }, 'Upload G-code');
  upBtn.addEventListener('click', async () => {
    if (!need()) return;
    if (!S.octo.key) { status.textContent = 'Enter the API key first'; return; }
    checkMachineRange();
    const g = gcodeSettings();
    const files = S.gcode.perPenFiles && drawing.layers.length > 1
      ? drawing.layers.map((L, i) => ({ name: `${safe(srcName)}_${i + 1}_${safe(L.pen.name)}.gcode`, code: toGcode(drawing, [L], g) }))
      : [{ name: `${safe(srcName)}.gcode`, code: toGcode(drawing, drawing.layers, g) }];
    const start = S.octo.start && files.length === 1;
    if (S.octo.start && files.length > 1) setMsg('Several pen programs: uploaded only – start each one in OctoPrint after changing the pen', true);
    if (start && !confirm(`Upload "${files[0].name}" and START plotting now?
Z must already be set by hand to paper height.`)) return;
    for (const [i, f] of files.entries()) {
      status.textContent = `Uploading ${i + 1}/${files.length}: ${f.name}…`;
      try {
        const r = await octo('/octoprint/upload', { method: 'POST', body: f.code, headers: { 'X-Filename': f.name, 'X-Print': start ? '1' : '0' } });
        if (!r.ok) { status.textContent = `Upload failed (${r.status}): ${r.body.slice(0, 120)}`; return; }
      } catch (e) { status.textContent = e.message; return; }
    }
    status.textContent = start ? `Uploaded and started: ${files[0].name}` : `Uploaded ${files.length} file(s) to OctoPrint`;
    setMsg(status.textContent);
  });
  box.append(
    control(TXT('url', 'OctoPrint address'), S.octo, persist),
    el('div', { class: 'ctl row' }, el('label', {}, 'API key'), keyIn),
    control(CHK('start', 'Start plotting after upload (single program only)'), S.octo, persist),
    el('div', { class: 'btnrow' }, testBtn, upBtn),
    status,
    el('div', { class: 'hint' }, 'The key stays in this browser and is never written into project files.'),
  );
  return box;
}

// ---------------- toolbar & events ----------------

function syncToolbar() {
  $('chkAuto').checked = S.auto;
  $('viewMode').value = S.view.mode;
  $('underlay').value = S.view.underlay;
  $('chkTravel').checked = S.view.travel;
  $('chkBlend').checked = S.view.blend;
}

$('btnOpen').onclick = () => openDialog('image');
$('btnNew').onclick = resetProject;
$('btnUndo').onclick = undo;
$('btnRedo').onclick = redo;
$('btnSample').onclick = loadSample;
$('btnOpenProject').onclick = () => openDialog('project');
$('btnSaveProject').onclick = () => saveProject();
$('btnGenerate').onclick = generate;
$('btnCancel').onclick = cancel;
$('btnSvg').onclick = exportSVG;
$('btnGcode').onclick = exportGcode;
$('btnPng').onclick = exportPNG;
$('btnPdf').onclick = exportPDF;
$('btnFit').onclick = fitView;
$('chkAuto').onchange = (e) => { S.auto = e.target.checked; persist(); if (S.auto && stale) generate(); };
$('viewMode').onchange = (e) => { S.view.mode = e.target.value; onViewChange(); };
$('underlay').oninput = (e) => { S.view.underlay = +e.target.value; onViewChange(); };
$('chkTravel').onchange = (e) => { S.view.travel = e.target.checked; onViewChange(); };
$('chkBlend').onchange = (e) => { S.view.blend = e.target.checked; onViewChange(); };
$('simulate').oninput = render;
$('fileImage').onchange = (e) => { loadFile(e.target.files[0]); e.target.value = ''; };
$('fileProject').onchange = (e) => { if (e.target.files[0]) loadProject(e.target.files[0]); e.target.value = ''; };
$('fileSvg').onchange = (e) => { if (e.target.files[0]) loadSvgIntoLayer(e.target.files[0]); e.target.value = ''; };

const stage = $('stage');
stage.addEventListener('dragover', (e) => { e.preventDefault(); $('dropHint').classList.add('over'); });
stage.addEventListener('dragleave', () => $('dropHint').classList.remove('over'));
stage.addEventListener('drop', (e) => {
  e.preventDefault(); $('dropHint').classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (/\.(ppsproj|json)$/i.test(f.name)) loadProject(f);
  else if (/\.svg$/i.test(f.name)) loadSvgIntoLayer(f);
  else loadFile(f);
});
window.addEventListener('paste', (e) => {
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
  if (item) loadFile(item.getAsFile());
});
window.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if (e.ctrlKey && !typing && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (e.ctrlKey && !typing && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); return; }
  if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); generate(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openDialog('image'); }
  else if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveProject(); }
  else if (!typing && e.key.toLowerCase() === 'f') fitView();
  else if (e.key === 'Escape') { if (paint.on) { paint.on = false; canvas.classList.remove('painting'); buildMaskSection(); render(); } else cancel(); }
});

buildSidebar();
syncToolbar();
loadMasks().then(render);
loadFolders().then(() => { if (folderName('export') || folderName('import')) buildSidebar(); });
lastSnap = JSON.stringify(S); updateUndoButtons();

// After a reload: bring back the image and, if localStorage could not keep up (big masks/SVGs), the newer settings.
async function restoreSession() {
  const saved = await sessionGet('settings'), lsT = +(localStorage.getItem('penplot.savedAt') || 0);
  if (saved?.S && saved.t > lsT + 500) {
    for (const k of Object.keys(S)) delete S[k];
    merge(S, normalise(merge(clone(DEFAULTS), saved.S)));
    maskCanvases.clear(); await loadMasks();
    buildSidebar(); syncToolbar();
    lastSnap = JSON.stringify(S);
  }
  const img = await sessionGet('image');
  if (!img?.blob) return false;
  try {
    srcImg = await createImageBitmap(img.blob); srcBlob = img.blob; srcName = img.name || 'drawing';
    $('dropHint').hidden = true;
    reprocess(); fitView(); generate();
    buildSidebar();
    setMsg(`Restored “${srcName}” from the last session`);
    return true;
  } catch { return false; }
}
// Styles that need no image (calibration, SVG import, noise mesh) draw right away on a blank sheet.
const NO_IMAGE = (L) => ['penCalibration', 'areaCalibration', 'text', 'frame', 'harmonograph', 'spirograph', 'phyllotaxis', 'truchet', 'roseCurves', 'moireCircles', 'noiseFlow', 'noiseRidges', 'maze', 'subdivision', 'lsystem', 'polygonTunnel', 'bubbles'].includes(L.styleId) || (L.styleId === 'svgImport' && L.svgText)
  || (L.styleId === 'meshSurface' && (L.styleParams.meshSurface || {}).source === 'noise');
// Links like index.html?project=designs/02_sonnenblume.ppsproj or ?sample open that instead of the last session.
const urlArgs = new URLSearchParams(location.search);
if (urlArgs.get('tab')) showTab(urlArgs.get('tab'));
if (urlArgs.get('project')) {
  fetch(urlArgs.get('project')).then((r) => { if (!r.ok) throw new Error(`${r.status} ${r.statusText}`); return r.blob(); })
    .then(loadProject).catch((e) => setMsg(`Could not open ${urlArgs.get('project')}: ${e.message}`, true));
} else if (urlArgs.has('sample')) loadSample();
else restoreSession().then((restored) => { if (!restored && S.auto && S.layers.some((L) => L.enabled && NO_IMAGE(L))) generate(); });
requestAnimationFrame(fitView);
