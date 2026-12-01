// PenPlot Studio self-test. Open tests/selftest.html via the local server.
import { rng, blur, PointGrid, DynGrid } from '../js/util.js';
import { optimize } from '../js/optimize.js';
import { delaunay, voronoiEdges, spanningTree, tspTour, triangleEdges } from '../js/points.js';
import { voronoiCells } from '../js/pointart.js';
import { clipLineConvex, clipHalfPlane, superformula } from '../js/helpers.js';
import { textPaths, hasGlyph } from '../js/font.js';
import { STYLES, styleById, defaultParams } from '../js/styleDefs.js';
import { STYLE_PRESETS } from '../js/stylePresets.js';
import { processImage, sampleImage, drawingArea, paperSize, PAPERS } from '../js/image.js';
import { toSVG, toGcode, toHPGL, toPDF } from '../js/export.js';
import { svgToPolylines, nearestPen } from '../js/svgimport.js';
import { computeMaskArray, clipToMask, clipToRect } from '../js/mask.js';
import { PEN_SETS, clonePens } from '../js/pens.js';

const rows = document.getElementById('rows');
const results = [];
window.__results = results;

function addRow(cls, cells) {
  const tr = document.createElement('tr');
  if (cls) tr.className = cls;
  cells.forEach(([text, c]) => { const td = document.createElement('td'); td.textContent = text; if (c) td.className = c; tr.append(td); });
  rows.append(tr);
}
function group(name) { addRow('group', [[name], [''], [''], ['']]); }
function report(name, status, ms, detail = '') {
  results.push({ name, status, ms: Math.round(ms), detail });
  addRow('', [[name], [status, status], [String(Math.round(ms)), 'r'], [detail, 'detail']]);
  updateSummary();
}
function updateSummary(done = false) {
  const c = { PASS: 0, FAIL: 0, WARN: 0 };
  results.forEach((r) => c[r.status]++);
  document.getElementById('summary').textContent = `${done ? 'Fertig' : 'Läuft'} – ${c.PASS} bestanden, ${c.WARN} Warnungen, ${c.FAIL} Fehler (${results.length} Tests)`;
  document.getElementById('summary').style.color = c.FAIL ? 'var(--bad)' : done ? 'var(--ok)' : '';
}
class Warn extends Error {}
const ok = (cond, msg) => { if (!cond) throw new Error(msg); };
const warn = (cond, msg) => { if (!cond) throw new Warn(msg); };
async function test(name, fn) {
  const t = performance.now();
  try { const d = await fn(); report(name, 'PASS', performance.now() - t, d || ''); }
  catch (e) { report(name, e instanceof Warn ? 'WARN' : 'FAIL', performance.now() - t, e.message || String(e)); }
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// ---------- synthetic inputs ----------
function makeField(w, h, kind, seed = 3) {
  const d = new Float32Array(w * h), R = rng(seed);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v;
    if (kind === 'white') v = 0;
    else if (kind === 'black') v = 1;
    else {
      v = 0.15 + 0.5 * (y / h);
      if ((x - w * 0.5) ** 2 + (y - h * 0.35) ** 2 < (w * 0.3) ** 2) v = 0.85 - 0.5 * (x / w);
      if (x > w * 0.1 && x < w * 0.3 && y > h * 0.7 && y < h * 0.9) v = 1;
      v = Math.min(1, Math.max(0, v + (R() - 0.5) * 0.1));
    }
    d[y * w + x] = v;
  }
  return d;
}
const randPts = (n, w, h, seed) => { const R = rng(seed), xs = new Float32Array(n), ys = new Float32Array(n); for (let i = 0; i < n; i++) { xs[i] = R() * w; ys[i] = R() * h; } return { xs, ys }; };
const polyArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; a += x0 * y1 - x1 * y0; } return Math.abs(a) / 2; };
function hullSize(xs, ys, n) {
  const P = Array.from({ length: n }, (_, i) => [xs[i], ys[i]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of P.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.length + up.length - 2;
}

// ---------- unit tests ----------
async function unitTests() {
  group('Grundfunktionen');
  await test('RNG: deterministisch und im Bereich [0,1)', () => {
    const a = rng(42), b = rng(42), c = rng(43);
    let same = true, diff = false, inRange = true;
    for (let i = 0; i < 10000; i++) { const x = a(), y = b(), z = c(); if (x !== y) same = false; if (x !== z) diff = true; if (!(x >= 0 && x < 1)) inRange = false; }
    ok(same, 'gleicher Seed liefert andere Folge'); ok(diff, 'anderer Seed liefert gleiche Folge'); ok(inRange, 'Wert außerhalb [0,1)');
  });
  await test('Weichzeichner: Mittelwert bleibt erhalten, Sigma 0 = Kopie', () => {
    const w = 97, h = 61, d = makeField(w, h, 'scene');
    const m0 = d.reduce((a, b) => a + b) / d.length;
    const b = blur(d, w, h, 4), m1 = b.reduce((a, c) => a + c) / b.length;
    ok(near(m0, m1, 0.01), `Mittelwert ${m0.toFixed(4)} → ${m1.toFixed(4)}`);
    const c = blur(d, w, h, 0);
    ok(c !== d && c.every((v, i) => v === d[i]), 'Sigma 0 ist keine identische Kopie');
    return `Mittelwert ${m0.toFixed(4)} → ${m1.toFixed(4)}`;
  });
  await test('PointGrid.nearest = Brute Force (2000 Abfragen)', () => {
    const { xs, ys } = randPts(800, 300, 200, 7), g = new PointGrid(xs, ys, 800, 300, 200, 12), R = rng(9);
    for (let q = 0; q < 2000; q++) {
      const x = R() * 340 - 20, y = R() * 240 - 20;
      let best = -1, bd = Infinity;
      for (let j = 0; j < 800; j++) { const d = (xs[j] - x) ** 2 + (ys[j] - y) ** 2; if (d < bd) { bd = d; best = j; } }
      const j = g.nearest(x, y);
      ok(near((xs[j] - x) ** 2 + (ys[j] - y) ** 2, bd, 1e-6), `Abfrage ${q}: ${j} statt ${best}`);
    }
  });
  await test('DynGrid: nearest nach Entfernen = Brute Force', () => {
    const n = 500, { xs, ys } = randPts(n, 200, 150, 11), g = new DynGrid(xs, ys, n, 200, 150), alive = new Set(Array.from({ length: n }, (_, i) => i)), R = rng(5);
    for (let k = 0; k < n; k++) {
      const x = R() * 200, y = R() * 150, j = g.nearest(x, y);
      let bd = Infinity;
      for (const i of alive) bd = Math.min(bd, (xs[i] - x) ** 2 + (ys[i] - y) ** 2);
      ok(alive.has(j) && near((xs[j] - x) ** 2 + (ys[j] - y) ** 2, bd, 1e-6), `Schritt ${k}`);
      g.remove(j); alive.delete(j);
    }
    ok(g.nearest(1, 1) === -1, 'leeres Gitter liefert keinen -1');
  });

  group('Pfadoptimierung');
  const len = (ps) => ps.reduce((s, p) => { for (let k = 2; k < p.length; k += 2) s += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]); return s; }, 0);
  await test('Optimierung: Länge bleibt erhalten, Pfade werden verbunden', () => {
    const R = rng(3), paths = [];
    for (let i = 0; i < 400; i++) { const x = R() * 200, y = R() * 200; paths.push([x, y, x + R() * 10, y + R() * 10, x + R() * 10, y + 5]); }
    paths.push([50, 50, 60, 60], [60, 60, 70, 50], [5, 5]);
    const out = optimize(paths.map((p) => p.slice()), { simplify: 0, minLen: 0, joinTol: 0, sort: true }, 200, 200);
    ok(near(len(out), len(paths), 1e-6 * len(paths)), `Länge ${len(paths).toFixed(3)} → ${len(out).toFixed(3)}`);
    ok(out.length === paths.length - 1, `erwartet ${paths.length - 1} Pfade (ein Paar verbunden), erhalten ${out.length}`);
    ok(out.some((p) => p.length === 2), 'Punkt (Pen-Tap) verloren');
    return `${paths.length} → ${out.length} Pfade`;
  });
  await test('Optimierung: Sortierung verkürzt Leerfahrten deutlich', () => {
    const R = rng(8), paths = [];
    for (let i = 0; i < 2000; i++) { const x = R() * 300, y = R() * 300; paths.push([x, y, x + 2, y + 1]); }
    const travel = (ps) => { let t = 0, cx = 0, cy = 0; for (const p of ps) { t += Math.hypot(p[0] - cx, p[1] - cy); cx = p[p.length - 2]; cy = p[p.length - 1]; } return t; };
    const before = travel(paths), after = travel(optimize(paths.map((p) => p.slice()), { simplify: 0, minLen: 0, joinTol: 0, sort: true }, 300, 300));
    ok(after < before * 0.15, `Leerfahrt ${before.toFixed(0)} → ${after.toFixed(0)} mm`);
    return `Leerfahrt ${before.toFixed(0)} → ${after.toFixed(0)} (−${(100 - (after / before) * 100).toFixed(0)} %)`;
  });
  await test('Vereinfachung (RDP): Toleranz eingehalten, Gerade → 2 Punkte', () => {
    const line = []; for (let i = 0; i <= 100; i++) line.push(i, 2 * i);
    ok(optimize([line], { simplify: 0.01, minLen: 0, joinTol: 0, sort: false }, 300, 300)[0].length === 4, 'Gerade nicht auf 2 Punkte reduziert');
    const wave = []; for (let i = 0; i <= 400; i++) wave.push(i * 0.5, Math.sin(i * 0.05) * 20);
    const s = optimize([wave], { simplify: 0.3, minLen: 0, joinTol: 0, sort: false }, 300, 300)[0];
    let maxDev = 0;
    for (let k = 0; k < wave.length; k += 2) {
      let best = Infinity;
      for (let q = 2; q < s.length; q += 2) {
        const ax = s[q - 2], ay = s[q - 1], bx = s[q], by = s[q + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        const t = Math.max(0, Math.min(1, ((wave[k] - ax) * dx + (wave[k + 1] - ay) * dy) / L2));
        best = Math.min(best, Math.hypot(wave[k] - ax - t * dx, wave[k + 1] - ay - t * dy));
      }
      maxDev = Math.max(maxDev, best);
    }
    ok(maxDev <= 0.3 + 1e-6, `max. Abweichung ${maxDev.toFixed(3)} > 0.3`);
    return `${wave.length / 2} → ${s.length / 2} Punkte, max. Abweichung ${maxDev.toFixed(3)}`;
  });
  await test('Mindestlänge filtert kurze Pfade, Punkte bleiben', () => {
    const out = optimize([[0, 0, 1, 0], [0, 0, 10, 0], [5, 5]], { simplify: 0, minLen: 2, joinTol: 0, sort: false }, 20, 20);
    ok(out.length === 2 && out[0].length === 4 && out[1].length === 2, JSON.stringify(out));
  });

  group('Geometrie');
  await test('Delaunay: leere Umkreise und Dreiecksanzahl 2n−h−2', () => {
    const n = 400, { xs, ys } = randPts(n, 500, 300, 21), tris = delaunay(xs, ys, n), nt = tris.length / 3, h = hullSize(xs, ys, n);
    ok(nt === 2 * n - h - 2, `Dreiecke ${nt}, erwartet ${2 * n - h - 2}`);
    let bad = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      const ax = xs[a], ay = ys[a], bx = xs[b], by = ys[b], cx = xs[c], cy = ys[c];
      const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
      const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
      const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
      const r2 = (ax - ux) ** 2 + (ay - uy) ** 2;
      for (let j = 0; j < n; j++) if (j !== a && j !== b && j !== c && (xs[j] - ux) ** 2 + (ys[j] - uy) ** 2 < r2 * (1 - 1e-7)) bad++;
    }
    ok(bad === 0, `${bad} Punkte in Umkreisen`);
    return `${nt} Dreiecke, Hülle ${h}`;
  });
  await test('Voronoi-Zellen: Flächen summieren sich zur Bildfläche', () => {
    const n = 300, { xs, ys } = randPts(n, 400, 250, 4), cells = voronoiCells(xs, ys, n, 400, 250);
    ok(cells.length === n, `${cells.length} Zellen für ${n} Punkte`);
    const total = cells.reduce((s, c) => s + polyArea(c), 0);
    ok(near(total, 400 * 250, 400 * 250 * 0.001), `Summe ${total.toFixed(1)} ≠ ${400 * 250}`);
    const edges = voronoiEdges(xs, ys, delaunay(xs, ys, n), 400, 250);
    ok(edges.every((e) => e.every((v) => isFinite(v))), 'nicht endliche Voronoi-Kante');
    return `Flächensumme ${total.toFixed(1)} / ${400 * 250}`;
  });
  await test('Spannbaum: n−1 Kanten, zusammenhängend', () => {
    const n = 500, { xs, ys } = randPts(n, 300, 300, 13), edges = spanningTree(xs, ys, n, delaunay(xs, ys, n));
    ok(edges.length === n - 1, `${edges.length} Kanten`);
    const key = (x, y) => `${x},${y}`, id = new Map();
    for (let i = 0; i < n; i++) id.set(key(xs[i], ys[i]), i);
    const adj = Array.from({ length: n }, () => []);
    for (const e of edges) { const a = id.get(key(e[0], e[1])), b = id.get(key(e[2], e[3])); adj[a].push(b); adj[b].push(a); }
    const seen = new Set([0]), st = [0];
    while (st.length) for (const v of adj[st.pop()]) if (!seen.has(v)) { seen.add(v); st.push(v); }
    ok(seen.size === n, `nur ${seen.size} von ${n} verbunden`);
  });
  await test('TSP-Tour: gültige Permutation, 2-opt verbessert', () => {
    const n = 1500, { xs, ys } = randPts(n, 400, 400, 17);
    const L = (t) => { let s = 0; for (let i = 1; i < t.length; i++) s += Math.hypot(xs[t[i]] - xs[t[i - 1]], ys[t[i]] - ys[t[i - 1]]); return s; };
    const t0 = tspTour(xs, ys, n, 400, 400, 0, () => {}), t1 = tspTour(xs, ys, n, 400, 400, 1, () => {});
    for (const t of [t0, t1]) ok(new Set(t).size === n && t.length === n, 'keine Permutation');
    ok(L(t1) < L(t0), `2-opt nicht kürzer (${L(t0).toFixed(0)} → ${L(t1).toFixed(0)})`);
    return `Nächster Nachbar ${L(t0).toFixed(0)} → 2-opt ${L(t1).toFixed(0)}`;
  });
  await test('Konvexes Clipping (Linie und Halbebene)', () => {
    const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const s = clipLineConvex(sq, -5, 5, 1, 0);
    ok(s && near(s[0], 5, 1e-9) && near(s[1], 15, 1e-9), JSON.stringify(s));
    ok(clipLineConvex(sq, -5, 20, 1, 0) === null, 'Linie außerhalb nicht verworfen');
    const half = clipHalfPlane(sq, 1, 0, 4);
    ok(near(polyArea(half), 40, 1e-9), `Fläche ${polyArea(half)}`);
  });
  await test('Superformel: endlich für alle Parameter', () => {
    for (const m of [0, 3, 6, 20]) for (const n1 of [0.1, 1, 10]) for (let k = 0; k < 64; k++) {
      const r = superformula((k / 64) * Math.PI * 2, m, n1, 1.7, 0.3);
      ok(isFinite(r) && r > 0, `m=${m} n1=${n1}: ${r}`);
    }
  });
  await test('Schrift: alle Zeichen definiert und zeichenbar', () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789%.-+:/#*!?';
    for (const c of chars) { ok(hasGlyph(c), `Zeichen ${c} fehlt`); ok(textPaths(c, 0, 0, 10).length > 0, `${c} erzeugt keine Pfade`); }
    const p = textPaths('AB', 50, 50, 6).flat();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); y0 = Math.min(y0, p[k + 1]); y1 = Math.max(y1, p[k + 1]); }
    ok(near((x0 + x1) / 2, 50, 0.01) && near(y1 - y0, 6, 0.01), `zentriert/Höhe falsch: x ${x0}–${x1}, y ${y0}–${y1}`);
    return `${chars.length} Zeichen`;
  });
}

// ---------- masks ----------
async function maskTests() {
  group('Masken & Clipping');
  await test('Rechteck-, Ellipsen- und invertierte Maske', () => {
    const W = 100, H = 50;
    const rect = computeMaskArray({ type: 'rect', x: 10, y: 20, w: 30, h: 40 }, W, H);
    const sum = (a) => a.reduce((s, v) => s + v, 0);
    ok(sum(rect) === 30 * 20, `Rechteck ${sum(rect)} statt 600`);
    const inv = computeMaskArray({ type: 'rect', x: 10, y: 20, w: 30, h: 40, invert: true }, W, H);
    ok(sum(inv) === W * H - 600, 'Invertierung falsch');
    const el = computeMaskArray({ type: 'ellipse', x: 0, y: 0, w: 100, h: 100 }, W, H);
    ok(near(sum(el), Math.PI * 50 * 25, 60), `Ellipse ${sum(el)} vs ${(Math.PI * 50 * 25).toFixed(0)}`);
    ok(computeMaskArray({ type: 'all' }, W, H) === null, '"Ganzes Bild" sollte null liefern');
  });
  await test('Tonwert-Maske mit weicher Kante', () => {
    const W = 101, lum = new Float32Array(W); for (let i = 0; i < W; i++) lum[i] = i / 100;
    const m = computeMaskArray({ type: 'tone', toneMin: 0.3, toneMax: 0.7, soft: 0.1 }, W, 1, lum);
    ok(m[10] === 0 && m[50] === 1 && m[90] === 0, `Werte ${m[10]}, ${m[50]}, ${m[90]}`);
    ok(near(m[30], 0.5, 0.02) && near(m[70], 0.5, 0.02), `Kanten ${m[30]}, ${m[70]}`);
    const top = computeMaskArray({ type: 'tone', toneMin: 0.75, toneMax: 1, soft: 0.05 }, W, 1, lum);
    ok(top[100] === 1 && top[90] === 1, `Bereich bis 1,0: Schwarz zählt nur ${top[100]}`);
    const bottom = computeMaskArray({ type: 'tone', toneMin: 0, toneMax: 0.2, soft: 0.05 }, W, 1, lum);
    ok(bottom[0] === 1, `Bereich ab 0: Weiß zählt nur ${bottom[0]}`);
  });
  await test('Gemalte Maske aus Alphakanal', () => {
    const a = new Uint8ClampedArray(4 * 4); a[3] = 255; a[7] = 128;
    const m = computeMaskArray({ type: 'paint' }, 4, 1, null, a);
    ok(m[0] === 1 && near(m[1], 0.5, 0.01) && m[2] === 0, Array.from(m).join(','));
  });
  await test('Pfade an Maske schneiden', () => {
    const W = 90, H = 10, mask = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 30; x < 60; x++) mask[y * W + x] = 1;
    const out = clipToMask([[0, 5, 89, 5], [45, 5], [10, 5]], mask, W, H);
    ok(out.length === 2, `${out.length} Pfade`);
    const line = out.find((p) => p.length > 2);
    ok(line[0] >= 29.9 && line[0] <= 31 && line[2] >= 59 && line[2] <= 60.1, `Segment ${line.map((v) => v.toFixed(1))}`);
  });
  await test('Pfade an Zeichenfläche schneiden', () => {
    const out = clipToRect([[-10, 5, 110, 5], [50, 50, 60, 60], [-5, -5], [20, 20, 30, 30]], 100, 100);
    ok(out.length === 3, `${out.length} Pfade`);
    const l = out.find((p) => p[1] === 5);
    ok(l[0] >= 0 && l[0] <= 1 && l[l.length - 2] <= 100 && l[l.length - 2] >= 99, `Linie ${l.map((v) => v.toFixed(1))}`);
    ok(out.flat().every((v) => v >= 0 && v <= 100), 'Koordinate außerhalb');
  });
}

// ---------- style tests ----------
const SW = 160, SH = 220, RES = 2; // field pixels; RES px per mm
let styleWorker = null;
function runStyle(gen, params, data, seed, timeout = 60000) {
  return new Promise((resolve) => {
    if (!styleWorker) styleWorker = new Worker(new URL('./styleworker.js', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => { styleWorker.terminate(); styleWorker = null; resolve({ ok: false, error: `Zeitüberschreitung (${timeout / 1000} s)`, ms: timeout }); }, timeout);
    styleWorker.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
    styleWorker.postMessage({ gen, params, w: SW, h: SH, data: Float32Array.from(data), seed });
  });
}
function paramsFor(st, variant, penIndex = 0) {
  const p = { ...(st.fixed || {}), ...defaultParams(st.id) };
  for (const d of st.params) {
    if (variant === 'min') p[d.key] = d.type === 'range' ? d.min : d.type === 'select' ? (Array.isArray(d.options[0]) ? d.options[0][0] : d.options[0]) : d.type === 'check' ? false : d.def;
    if (variant === 'max') p[d.key] = d.type === 'range' ? d.max : d.type === 'select' ? (Array.isArray(d.options.at(-1)) ? d.options.at(-1)[0] : d.options.at(-1)) : d.type === 'check' ? true : d.def;
    if (d.mm) p[d.key] *= RES;
  }
  if (variant === 'min' && p.text !== undefined) p.text = '';
  return Object.assign(p, { penPx: 0.3 * RES, penIndex, seed: 1, pxPerMm: RES });
}
function judge(r, { expectEmpty = false, allowEmpty = false, slow = 10000 } = {}) {
  if (!r.ok) throw new Error(r.error.split('\n').slice(0, 2).join(' '));
  ok(r.nonFinite === 0, `${r.nonFinite} ungültige Koordinaten (NaN/∞)`);
  ok(r.outside === 0, `${r.outside} Punkte außerhalb der Fläche`);
  ok(r.short === 0, `${r.short} fehlerhafte Pfade`);
  if (expectEmpty) ok(r.paths <= 2, `leeres Bild erzeugt ${r.paths} Pfade`);
  else if (!allowEmpty) ok(r.paths > 0, 'keine Pfade erzeugt');
  const d = `${r.paths} Pfade, ${r.pts} Punkte${r.rawOut ? `, ${r.rawOut} Pkt. am Rand gekappt` : ''}`;
  warn(r.ms < slow, `langsam (${(r.ms / 1000).toFixed(1)} s) – ${d}`);
  return d;
}

async function styleTests(quick) {
  const scene = makeField(SW, SH, 'scene'), white = makeField(SW, SH, 'white'), black = makeField(SW, SH, 'black');
  const styles = STYLES.filter((s) => s.id !== 'svgImport');
  // Styles that intentionally draw base lines/frames even on a white image.
  const drawsOnWhite = new Set(['penCalibration', 'areaCalibration', 'hilbert', 'waves', 'spiral', 'spiralSawtooth', 'spiralCircular', 'ridgelines', 'voronoi', 'meshSurface', 'text', 'frame', 'harmonograph', 'spirograph', 'phyllotaxis', 'truchet', 'roseCurves', 'moireCircles', 'noiseFlow', 'noiseRidges', 'maze', 'subdivision', 'lsystem', 'polygonTunnel', 'bubbles']);
  const timeBased = (p) => p.optTime !== undefined;
  for (const st of styles) {
    group(`Stil: ${st.name}`);
    const gen = st.gen || st.id;
    let first = null;
    await test(`${st.name} – Standardwerte`, async () => { first = await runStyle(gen, paramsFor(st, 'default'), scene, 1); return judge(first); });
    await test(`${st.name} – Minimalwerte`, async () => judge(await runStyle(gen, paramsFor(st, 'min'), scene, 2), { allowEmpty: true }));
    if (!quick) await test(`${st.name} – Maximalwerte (Stift 3)`, async () => judge(await runStyle(gen, paramsFor(st, 'max', 2), scene, 3), { allowEmpty: true, slow: 20000 }));
    await test(`${st.name} – weißes Bild`, async () => judge(await runStyle(gen, paramsFor(st, 'default'), white, 4), { expectEmpty: !drawsOnWhite.has(st.id), allowEmpty: true }));
    // A uniform black image has no edges or contour lines, so those styles may legitimately return nothing.
    await test(`${st.name} – schwarzes Bild`, async () => judge(await runStyle(gen, paramsFor(st, 'default'), black, 5), { allowEmpty: ['contours', 'edges'].includes(st.id) }));
    await test(`${st.name} – reproduzierbar (gleicher Seed)`, async () => {
      const p = paramsFor(st, 'default');
      if (timeBased(p)) p.optTime = 0;
      const a = await runStyle(gen, p, scene, 7), b = await runStyle(gen, p, scene, 7);
      ok(a.ok && b.ok, 'Fehler beim Lauf');
      ok(a.paths === b.paths && a.pts === b.pts && near(a.hash, b.hash, 1e-3), `Ergebnis unterschiedlich (${a.paths}/${b.paths} Pfade)`);
    });
  }
}

// Every built-in style preset: keys exist, values within the slider range, generation draws something.
async function presetTests() {
  const scene = makeField(SW, SH, 'scene');
  group('Stil-Presets');
  for (const [styleId, set] of Object.entries(STYLE_PRESETS)) {
    const st = STYLES.find((x) => x.id === styleId);
    for (const [name, vals] of Object.entries(set)) {
      await test(`${st ? st.name : styleId} – Preset "${name}"`, async () => {
        ok(st, `Stil ${styleId} unbekannt`);
        for (const [k, v] of Object.entries(vals)) {
          const d = st.params.find((q) => q.key === k);
          ok(d, `Parameter ${k} unbekannt`);
          if (d.type === 'range') ok(v >= d.min && v <= d.max, `${k}=${v} außerhalb ${d.min}…${d.max}`);
          if (d.type === 'select') ok(d.options.some((o) => (Array.isArray(o) ? o[0] : o) === v), `${k}=${v} keine Option`);
        }
        const p = paramsFor(st, 'default');
        for (const [k, v] of Object.entries(vals)) p[k] = st.params.find((q) => q.key === k).mm ? v * RES : v;
        return judge(await runStyle(st.gen || st.id, p, scene, 1), { slow: 15000 });
      });
    }
  }
}

// ---------- image processing ----------
async function imageTests() {
  group('Bildverarbeitung');
  const img = sampleImage();
  const base = () => ({
    paper: { preset: 'A5', orientation: 'portrait', margin: 10, fit: 'fit', w: 100, h: 100 },
    image: { resolution: 2, brightness: 0, contrast: 0, saturation: 100, gamma: 1, blackPoint: 0, whitePoint: 1, blur: 0, sharpen: 0, invert: false, rotate: 0, flipH: false, flipV: false, scale: 100, offsetX: 0, offsetY: 0 },
    color: { mode: 'mono', gcr: 1, paletteBlur: 0.6 }, pens: clonePens('CMYK'),
  });
  const check = (pr, nCh) => {
    ok(pr.channels.length === nCh, `${pr.channels.length} Kanäle statt ${nCh}`);
    for (const c of pr.channels) for (let i = 0; i < c.data.length; i += 7) ok(c.data[i] >= 0 && c.data[i] <= 1 && isFinite(c.data[i]), `Kanalwert ${c.data[i]}`);
    ok(pr.lum.length === pr.W * pr.H, 'Luminanz fehlt');
  };
  for (const [mode, n] of [['mono', 1], ['cmyk', 4], ['tone', 4], ['palette', 4]]) {
    await test(`Farbmodus ${mode}`, () => { const S = base(); S.color.mode = mode; const pr = processImage(img, S); check(pr, n); return `${pr.W}×${pr.H} px, ${n} Kanäle`; });
  }
  await test('CMYK: reines Rot → Magenta + Gelb, kein Cyan', () => {
    const c = document.createElement('canvas'); c.width = c.height = 20; const x = c.getContext('2d'); x.fillStyle = '#ff0000'; x.fillRect(0, 0, 20, 20);
    const S = base(); S.color.mode = 'cmyk'; S.paper.margin = 0; S.paper.preset = 'Custom'; S.paper.w = S.paper.h = 20; S.paper.fit = 'stretch';
    const pr = processImage(c, S), mid = (ch) => ch.data[Math.floor(pr.H / 2) * pr.W + Math.floor(pr.W / 2)];
    const [C, M, Y, K] = pr.channels.map(mid);
    ok(C < 0.05 && M > 0.9 && Y > 0.9 && K < 0.05, `C ${C.toFixed(2)} M ${M.toFixed(2)} Y ${Y.toFixed(2)} K ${K.toFixed(2)}`);
  });
  await test('Tonschichten: Stift 1 deckt helle, Stift 4 nur dunkle Töne', () => {
    const S = base(); S.color.mode = 'tone'; const pr = processImage(img, S);
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length, m = pr.channels.map((c) => mean(c.data));
    ok(m[0] >= m[1] && m[1] >= m[2] && m[2] >= m[3], `Mittelwerte ${m.map((v) => v.toFixed(3)).join(', ')}`);
    return m.map((v) => v.toFixed(3)).join(' ≥ ');
  });
  await test('Invertieren, Helligkeit, Gamma wirken in die richtige Richtung', () => {
    const mean = (S) => { const pr = processImage(img, S); return pr.channels[0].data.reduce((s, v) => s + v, 0) / pr.channels[0].data.length; };
    const S0 = base(), m0 = mean(S0);
    const S1 = base(); S1.image.invert = true; const m1 = mean(S1);
    const S2 = base(); S2.image.brightness = 50; const m2 = mean(S2);
    const S3 = base(); S3.image.gamma = 2; const m3 = mean(S3);
    const S4 = base(); S4.image.sharpen = 2; const m4 = mean(S4);
    ok(near(m1, 1 - m0, 0.03), `invertiert ${m1.toFixed(3)} vs ${(1 - m0).toFixed(3)}`);
    ok(m2 < m0 && m3 < m0, `heller/Gamma: ${m2.toFixed(3)}, ${m3.toFixed(3)} vs ${m0.toFixed(3)}`);
    ok(isFinite(m4), 'Schärfen');
    return `Dunkelheit: normal ${m0.toFixed(3)}, invertiert ${m1.toFixed(3)}, +50 % hell ${m2.toFixed(3)}, Gamma 2 ${m3.toFixed(3)}`;
  });
  await test('Drehen 90°, Spiegeln, Füllen/Strecken, Skalierung, Versatz', () => {
    for (const rotate of [0, 90, 180, 270]) for (const fit of ['fit', 'fill', 'stretch']) {
      const S = base(); Object.assign(S.image, { rotate, flipH: rotate === 90, flipV: rotate === 180, scale: 140, offsetX: 20, offsetY: -10 }); S.paper.fit = fit;
      check(processImage(img, S), 1);
    }
  });
  await test('Papierformate, Ausrichtung, Rand', () => {
    for (const preset of Object.keys(PAPERS)) for (const orientation of ['portrait', 'landscape']) {
      const p = { preset, orientation, margin: 15, w: 0, h: 0 }, s = paperSize(p), a = drawingArea(p);
      ok(orientation === 'landscape' ? s.w >= s.h : s.h >= s.w, `${preset} ${orientation}: ${s.w}×${s.h}`);
      ok(near(a.w, s.w - 30, 1e-9) && near(a.h, s.h - 30, 1e-9), `${preset}: Fläche falsch`);
    }
    const huge = drawingArea({ preset: 'Custom', w: 50, h: 50, margin: 100, orientation: 'portrait' });
    ok(huge.w > 0 && huge.h > 0, 'zu großer Rand erzeugt negative Fläche');
  });
  await test('Pixel-Obergrenze bei großem Format/hoher Auflösung', () => {
    const S = base(); S.paper.preset = 'A1'; S.image.resolution = 10;
    const pr = processImage(img, S);
    ok(pr.W * pr.H <= 2.6e6, `${pr.W}×${pr.H}`);
    return `A1 @10 px/mm → ${pr.W}×${pr.H} (${pr.res.toFixed(2)} px/mm)`;
  });
  await test('Keine aktiven Stifte → keine Kanäle, kein Absturz', () => {
    const S = base(); S.pens.forEach((p) => { p.enabled = false; });
    ok(processImage(img, S).channels.length === 0, 'Kanäle trotz deaktivierter Stifte');
  });
  await test('Stiftsets vollständig', () => {
    for (const [n, set] of Object.entries(PEN_SETS)) for (const p of set) ok(/^#[0-9a-f]{6}$/i.test(p.color) && p.width > 0 && p.name, `${n}: ${JSON.stringify(p)}`);
    return `${Object.keys(PEN_SETS).length} Sets`;
  });
}

// ---------- exporters ----------
function sampleDrawing() {
  return {
    paperW: 210, paperH: 297,
    layers: [
      { penIndex: 0, pen: { name: 'Cyan (1)', color: '#00a3e0', width: 0.3 }, paths: [Float32Array.from([10, 10, 20, 10, 20, 20]), Float32Array.from([30, 30])] },
      { penIndex: 3, pen: { name: 'Black <&>', color: '#141414', width: 0.5 }, paths: [Float32Array.from([100, 200, 150, 250]), Float32Array.from([5, 290, 205, 290, 205, 5])] },
    ],
  };
}
async function exportTests() {
  group('Export');
  const D = sampleDrawing();
  await test('SVG: gültiges XML, Ebenen, Pfadanzahl, Sonderzeichen', () => {
    const svg = toSVG(D, { background: '#fafafa' }), doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    ok(!doc.querySelector('parsererror'), 'XML-Fehler');
    ok(doc.querySelectorAll('g').length === 2 && doc.querySelectorAll('path').length === 4, 'Ebenen/Pfade falsch');
    ok(doc.documentElement.getAttribute('width') === '210mm', 'Breite');
    ok(doc.querySelector('rect')?.getAttribute('fill') === '#fafafa', 'Hintergrund');
    ok(doc.querySelectorAll('g')[1].getAttribute('inkscape:label').includes('Black <&>'), 'Name falsch maskiert');
  });
  await test('G-Code: Bewegungen, Y-Spiegelung, Versatz, Stiftwechsel', () => {
    const g = { originBottomLeft: true, offsetX: 5, offsetY: 7, penUp: 'G0 Z5', penDown: 'G1 Z0 F1000', dwellUp: 0.1, dwellDown: 0, useG0: true, header: 'G21\nG90', footer: 'M2', decimals: 3, drawFeed: 3000, travelFeed: 6000 };
    const code = toGcode(D, D.layers, g), L = code.split('\n');
    const g1 = L.filter((l) => /^G1 X/.test(l)).length, g0 = L.filter((l) => /^G0 X/.test(l)).length;
    ok(g1 === 2 + 0 + 1 + 2, `${g1} Zeichenbewegungen statt 5`);
    ok(g0 === 4 + 1, `${g0} Leerfahrten statt 5`);
    ok(L.includes('G0 X15 Y294 F6000'), 'erste Leerfahrt (10+5, 297−10+7, mit Vorschub) fehlt');
    const bed = toGcode(D, [D.layers[0]], { ...g, centerOnBed: true, bedW: 300, bedH: 300, offsetX: 0, offsetY: 0 });
    ok(bed.includes('G0 X55 Y288.5 F6000'), 'Zentrierung auf 300er-Bett: erste Leerfahrt sollte X55 (45+10) Y288.5 (1.5+297−10) sein');
    ok(L.filter((l) => l.startsWith('M0')).length === 1, 'Pausenbefehl M0 fehlt/doppelt');
    ok(L.filter((l) => l === 'G4 P0.1').length === L.filter((l) => l === 'G0 Z5').length, 'Verweilzeit nach Pen-Up');
    ok(L[2] === 'G21' && L.at(-2) === 'M2', 'Header/Footer');
    const top = toGcode(D, [D.layers[0]], { ...g, originBottomLeft: false, offsetX: 0, offsetY: 0, useG0: false });
    ok(top.includes('G1 X10 Y10 F6000'), 'Ursprung oben links / G1-Leerfahrt');
    return `${L.length} Zeilen`;
  });
  await test('HPGL: Stifte, PU/PD, Einheiten (40/mm)', () => {
    const h = toHPGL(D, D.layers);
    ok(h.startsWith('IN;') && h.includes('SP1;') && h.includes('SP4;') && h.trim().endsWith('SP0;'), 'Struktur');
    ok(h.includes('PU400,11480;PD800,11480,800,11080;'.replace(/;PD/, ';\nPD')), 'Koordinaten');
  });
  await test('PDF: Struktur, xref-Offsets, Inhalt dekomprimierbar', async () => {
    const blob = await toPDF(D, { background: '#ffffff' }), bytes = new Uint8Array(await blob.arrayBuffer());
    const text = new TextDecoder('latin1').decode(bytes);
    ok(text.startsWith('%PDF-1.5') && text.trimEnd().endsWith('%%EOF'), 'Kopf/Ende');
    const sx = +/startxref\n(\d+)/.exec(text)[1];
    ok(text.slice(sx, sx + 4) === 'xref', 'startxref zeigt nicht auf xref');
    const entries = text.slice(sx).split('\n').slice(3).filter((l) => / n $/.test(l)).map((l) => +l.slice(0, 10));
    entries.forEach((off, i) => ok(text.slice(off).startsWith(`${i + 1} 0 obj`), `Objekt ${i + 1}: Offset falsch`));
    const m = /4 0 obj\n<< \/Length (\d+) \/Filter \/FlateDecode >>\nstream\n/.exec(text), start = m.index + m[0].length;
    const raw = await new Response(new Blob([bytes.slice(start, start + +m[1])]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
    ok((raw.match(/ S$/gm) || []).length === 4, 'Pfadanzahl im Inhalt');
    ok((raw.match(/BDC/g) || []).length === 2 && text.includes('/OCProperties'), 'PDF-Ebenen');
    return `${bytes.length} Bytes, ${entries.length} Objekte`;
  });
}

// ---------- SVG import ----------
async function svgTests() {
  group('SVG-Import');
  const area = { x: 10, y: 10, w: 190, h: 277 };
  await test('Formen, Transformationen, Farben, Teilpfade', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100mm" height="100mm">
      <g transform="translate(10 10) scale(0.8)"><circle cx="50" cy="50" r="40" stroke="red" fill="none"/>
      <path d="M0 0 L100 0 M0 100 L100 100" stroke="#0000ff"/><ellipse cx="50" cy="50" rx="10" ry="5" fill="green"/>
      <polyline points="0,0 10,10 20,0" stroke="black" fill="none"/><polygon points="40,40 60,40 50,60" stroke="black"/>
      <line x1="0" y1="50" x2="100" y2="50" stroke="black"/><rect x="20" y="20" width="10" height="10" stroke="black" fill="none"/></g>
      <rect x="0" y="0" width="5" height="5" style="display:none" stroke="black"/></svg>`;
    const out = svgToPolylines(svg, area, { fit: 'fit', tolerance: 0.2 });
    ok(out.length === 8, `${out.length} Polylinien statt 8`);
    let x0 = Infinity, x1 = -Infinity;
    for (const o of out) for (let k = 0; k < o.pts.length; k += 2) { ok(isFinite(o.pts[k]) && isFinite(o.pts[k + 1]), 'NaN'); x0 = Math.min(x0, o.pts[k]); x1 = Math.max(x1, o.pts[k]); }
    ok(near(x1 - x0, 190, 0.5), `Breite ${(x1 - x0).toFixed(2)} statt 190 (Fit)`);
    const red = out.filter((o) => o.colour && o.colour[0] > 0.9 && o.colour[1] < 0.1);
    ok(red.length === 1, 'Kreisfarbe');
    return `${out.length} Polylinien`;
  });
  await test('Originalgröße in mm', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 200 100"><rect x="20" y="10" width="80" height="40" stroke="black" fill="none"/></svg>';
    const o = svgToPolylines(svg, area, { fit: 'actual', tolerance: 0.1 })[0].pts;
    let x0 = Infinity, x1 = -Infinity;
    for (let k = 0; k < o.length; k += 2) { x0 = Math.min(x0, o[k]); x1 = Math.max(x1, o[k]); }
    ok(near(x1 - x0, 40, 0.05) && near(x0, 20, 0.05), `Rechteck ${x0.toFixed(2)}–${x1.toFixed(2)} statt 20–60 mm`);
  });
  await test('Ungültige/leere SVG werden sauber abgelehnt', () => {
    let a = false, b = false;
    try { svgToPolylines('<html>kein svg</html>', area); } catch { a = true; }
    try { svgToPolylines('<svg xmlns="http://www.w3.org/2000/svg"></svg>', area); } catch { b = true; }
    ok(a && b, `ungültig: ${a}, leer: ${b}`);
  });
  await test('Skripte in SVG werden nicht ausgeführt', () => {
    window.__svgHack = false;
    svgToPolylines('<svg xmlns="http://www.w3.org/2000/svg"><script>window.__svgHack=true</script><rect width="10" height="10" stroke="black" onload="window.__svgHack=true"/></svg>', area);
    ok(window.__svgHack === false, 'Skript wurde ausgeführt');
  });
  await test('Nächste Stiftfarbe', () => {
    const pens = [{ index: 0, color: '#000000' }, { index: 2, color: '#ff0000' }, { index: 5, color: '#0000ff' }];
    ok(nearestPen([0.9, 0.1, 0.1], pens) === 2 && nearestPen([0, 0, 0.8], pens) === 5 && nearestPen(null, pens) === 0, 'Zuordnung');
  });
}


// ---------- run ----------
async function runAll() {
  rows.innerHTML = ''; results.length = 0;
  const quick = document.getElementById('quick').checked || new URLSearchParams(location.search).has('quick');
  const only = new URLSearchParams(location.search).get('only');
  const t0 = performance.now();
  if (!only || only === 'unit') { await unitTests(); await maskTests(); }
  if (!only || only === 'image') await imageTests();
  if (!only || only === 'export') { await exportTests(); await svgTests(); }
  if (!only || only === 'styles') await styleTests(quick);
  if (!only || only === 'presets') await presetTests();
  updateSummary(true);
  window.__done = { seconds: (performance.now() - t0) / 1000 };
}
document.getElementById('rerun').onclick = runAll;
runAll();
