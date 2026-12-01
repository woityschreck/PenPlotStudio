// Additional styles: scribble, ridgelines, engraving, hilbert, circle packing, string art, dashes, sketch shapes.
import { Field, blur, sobel, makeNoise, clamp } from './util.js';
import { circlePath, lineFrame, Ink } from './helpers.js';
import { textPaths } from './font.js';

const TAU = Math.PI * 2;

// Continuous wandering line attracted to dark areas.
function scribble(field, p, R, progress) {
  const f = new Field(Float32Array.from(field.d), field.w, field.h), { w, h } = f;
  const ink = new Ink(f, p.brush, p.lighten), paths = [];
  const turn = (p.turn * Math.PI) / 180;
  let cur = null, x = 0, y = 0, heading = 0;
  const finish = () => { if (cur && cur.length >= 4) paths.push(cur); cur = null; };
  for (let i = 0; i < p.maxSteps; i++) {
    if (!cur) {
      const [dx, dy, dv] = ink.grid.darkest();
      if (dv < p.stop || dv <= 0) break;
      x = dx + 0.5; y = dy + 0.5; cur = [x, y]; heading = R() * TAU;
    }
    let best = -1, bestA = 0;
    for (let t = 0; t < p.tests; t++) {
      const a = heading + (R() * 2 - 1) * turn, lx = x + Math.cos(a) * p.look, ly = y + Math.sin(a) * p.look;
      if (lx < 0 || ly < 0 || lx >= w || ly >= h) continue;
      const sc = ink.score([x, y, lx, ly]);
      if (sc > best) { best = sc; bestA = a; }
    }
    if (best < p.stop) {
      if (cur.length === 2) ink.grid.sub(Math.floor(y) * w + Math.floor(x), 1);
      finish(); continue;
    }
    const ex = clamp(x + Math.cos(bestA) * p.step, 0, w - 0.01), ey = clamp(y + Math.sin(bestA) * p.step, 0, h - 0.01);
    ink.mark([x, y, ex, ey]);
    cur.push(ex, ey); x = ex; y = ey; heading = bestA;
    if (cur.length / 2 > p.maxPoints) finish();
    if ((i & 1023) === 0) progress(i / p.maxSteps, 'Scribbling');
  }
  finish();
  return paths;
}

// Stacked horizontal profiles lifted by darkness, with hidden-line removal.
function ridgelines(field, p, R, progress) {
  const { w, h } = field, paths = [];
  const sm = new Field(blur(field.d, w, h, p.smooth / 2), w, h);
  const noise = makeNoise(p.seed || 1);
  const step = 0.5, n = Math.ceil(w / step) + 1;
  const horizon = new Float32Array(n).fill(Infinity);
  const spacing = Math.max(0.5, p.spacing);
  let row = 0;
  for (let by = h - spacing / 2; by > -p.amp; by -= spacing, row++) {
    const rowPaths = [];
    let cur = null;
    for (let i = 0; i < n; i++) {
      const x = Math.min(w - 0.01, i * step);
      const d = sm.sample(x, clamp(by, 0, h - 0.01));
      const jitter = p.noise > 0 ? (noise(x * 0.05, by * 0.05) - 0.5) * p.noise * d : 0;
      const y = by - d * p.amp + jitter;
      const visible = (!p.hidden || y <= horizon[i] + 0.01) && y >= 0 && y < h && d >= p.minDark;
      if (y < horizon[i]) horizon[i] = y;
      if (visible) (cur || (cur = [])).push(x, y);
      else if (cur) { if (cur.length >= 4) rowPaths.push(cur); cur = null; }
    }
    if (cur && cur.length >= 4) rowPaths.push(cur);
    paths.push(...rowPaths);
    if ((row & 7) === 0) progress(1 - by / h, 'Ridgelines');
  }
  return paths;
}

// Parallel strands that spread apart in dark areas (banknote-style engraving).
function engraving(field, p, R, progress) {
  const { w, h } = field, paths = [];
  const F = lineFrame(w, h, p.angle + p.penIndex * p.penAngle);
  const spacing = Math.max(0.5, p.spacing), n = Math.max(1, Math.round(p.strands));
  let row = 0;
  for (let s = -F.half; s <= F.half; s += spacing, row++) {
    const ox = F.cx + F.nx * s, oy = F.cy + F.ny * s;
    for (let k = 0; k < n; k++) {
      const dir = (row * n + k) % 2 ? -1 : 1, spread = n > 1 ? k / (n - 1) - 0.5 : 0;
      let cur = null;
      for (let tt = -F.half; tt <= F.half; tt += 0.75) {
        const t = tt * dir, bx = ox + F.dx * t, by = oy + F.dy * t;
        const wave = p.waveAmp * Math.sin((TAU * t) / Math.max(1, p.waveLen));
        const cx = bx + F.nx * wave, cy = by + F.ny * wave;
        const d = field.inside(cx, cy) ? field.sample(cx, cy) : 0;
        if (d < p.minDark) { if (cur && cur.length >= 4) paths.push(cur); cur = null; continue; }
        const off = spread * d * spacing * p.fill;
        const x = cx + F.nx * off, y = cy + F.ny * off;
        if (!field.inside(x, y)) { if (cur && cur.length >= 4) paths.push(cur); cur = null; continue; }
        (cur || (cur = [])).push(x, y);
      }
      if (cur && cur.length >= 4) paths.push(cur);
    }
    if ((row & 15) === 0) progress((s + F.half) / (2 * F.half), 'Engraving');
  }
  return paths;
}

// Adaptive Hilbert curve: cells subdivide deeper where the image is darker.
function hilbert(field, p, R, progress) {
  const { w, h, d } = field;
  const W1 = w + 1, S = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) { let r = 0; for (let x = 0; x < w; x++) { r += d[y * w + x]; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + r; } }
  const mean = (x0, y0, x1, y1) => {
    x0 = clamp(Math.floor(x0), 0, w); x1 = clamp(Math.ceil(x1), 0, w); y0 = clamp(Math.floor(y0), 0, h); y1 = clamp(Math.ceil(y1), 0, h);
    const n = (x1 - x0) * (y1 - y0);
    return n > 0 ? (S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0]) / n : 0;
  };
  const pts = [], minCell = Math.max(1, p.penPx * 1.2);
  const rec = (x0, y0, xi, xj, yi, yj, depth) => {
    const ax = Math.min(x0, x0 + xi, x0 + yi, x0 + xi + yi), bx = Math.max(x0, x0 + xi, x0 + yi, x0 + xi + yi);
    const ay = Math.min(y0, y0 + xj, y0 + yj, y0 + xj + yj), by = Math.max(y0, y0 + xj, y0 + yj, y0 + xj + yj);
    const size = Math.max(bx - ax, by - ay);
    const m = Math.pow(mean(ax, ay, bx, by), p.gamma);
    const want = p.minDepth + m * (p.maxDepth - p.minDepth);
    if (depth >= p.maxDepth || depth >= want || size / 2 < minCell) { pts.push(x0 + (xi + yi) / 2, y0 + (xj + yj) / 2); return; }
    rec(x0, y0, yi / 2, yj / 2, xi / 2, xj / 2, depth + 1);
    rec(x0 + xi / 2, y0 + xj / 2, xi / 2, xj / 2, yi / 2, yj / 2, depth + 1);
    rec(x0 + xi / 2 + yi / 2, y0 + xj / 2 + yj / 2, xi / 2, xj / 2, yi / 2, yj / 2, depth + 1);
    rec(x0 + xi / 2 + yi, y0 + xj / 2 + yj, -yi / 2, -yj / 2, -xi / 2, -xj / 2, depth + 1);
  };
  const L = Math.max(w, h);
  rec(0, 0, L, 0, 0, L, 0);
  progress(0.9, 'Hilbert curve');
  const paths = [];
  let cur = null;
  for (let k = 0; k < pts.length; k += 2) {
    const x = pts[k], y = pts[k + 1];
    if (x < 0 || y < 0 || x >= w || y >= h || (p.skipLight && field.sample(x, y) < 0.02)) { if (cur && cur.length >= 4) paths.push(cur); cur = null; continue; }
    (cur || (cur = [])).push(x, y);
  }
  if (cur && cur.length >= 4) paths.push(cur);
  return paths;
}

// Non-overlapping circles; size and inner rings follow the tone.
function circlePack(field, p, R, progress) {
  const { w, h } = field, paths = [];
  const rMin = Math.max(0.5, Math.min(p.rMin, p.rMax)), rMax = Math.max(p.rMin, p.rMax, rMin + 0.1);
  const cs = 2 * rMax + p.gap, gw = Math.ceil(w / cs) + 1, gh = Math.ceil(h / cs) + 1;
  const cells = Array.from({ length: gw * gh }, () => []);
  const pen = Math.max(0.5, p.penPx);
  let placed = 0;
  for (let a = 0; a < p.attempts; a++) {
    const x = R() * w, y = R() * h, d = field.sample(x, y);
    if (d < p.minDark || R() > d + 0.1) continue;
    const r = p.darkSmall ? rMax - d * (rMax - rMin) : rMin + d * (rMax - rMin);
    const gx = Math.floor(x / cs), gy = Math.floor(y / cs);
    let ok = true;
    for (let yy = Math.max(0, gy - 1); ok && yy <= Math.min(gh - 1, gy + 1); yy++)
      for (let xx = Math.max(0, gx - 1); ok && xx <= Math.min(gw - 1, gx + 1); xx++)
        for (const c of cells[yy * gw + xx]) if (Math.hypot(c[0] - x, c[1] - y) < c[2] + r + p.gap) { ok = false; break; }
    if (!ok) continue;
    cells[gy * gw + gx].push([x, y, r]);
    placed++;
    const out = circlePath(x, y, r);
    if (p.rings) {
      const n = Math.floor((d * r) / (pen * 1.3));
      for (let k = 1; k <= n; k++) { const rr = r - (k * r) / (n + 1); if (rr > pen * 0.5) out.push(...circlePath(x, y, rr)); }
    }
    paths.push(out);
    if ((a & 4095) === 0) progress(a / p.attempts, `Packing circles (${placed})`);
  }
  return paths;
}

// Greedy string art: one thread between pins on a circle or rectangle.
function stringArt(field, p, R, progress) {
  const f = new Field(Float32Array.from(field.d), field.w, field.h), { w, h } = f;
  const ink = new Ink(f, p.brush, p.lighten);
  const N = Math.max(8, Math.round(p.pins)), px = new Float32Array(N), py = new Float32Array(N);
  if (p.frame === 'circle') {
    const r = Math.min(w, h) / 2 - 1;
    for (let i = 0; i < N; i++) { const a = (i / N) * TAU; px[i] = w / 2 + Math.cos(a) * r; py[i] = h / 2 + Math.sin(a) * r; }
  } else {
    const per = 2 * (w + h) - 4;
    for (let i = 0; i < N; i++) {
      let t = (i / N) * per;
      if (t < w - 1) { px[i] = t + 0.5; py[i] = 0.5; continue; } t -= w - 1;
      if (t < h - 1) { px[i] = w - 0.5; py[i] = t + 0.5; continue; } t -= h - 1;
      if (t < w - 1) { px[i] = w - 0.5 - t; py[i] = h - 0.5; continue; } t -= w - 1;
      px[i] = 0.5; py[i] = h - 0.5 - t;
    }
  }
  let cur = 0;
  const path = [px[0], py[0]], skip = Math.max(1, Math.round(p.minSkip));
  for (let i = 0; i < p.lines; i++) {
    let best = -1, bs = -1;
    for (let j = 0; j < N; j++) {
      const gap = Math.abs(j - cur), circ = Math.min(gap, N - gap);
      if (circ < skip) continue;
      const sc = ink.score([px[cur], py[cur], px[j], py[j]], 2);
      if (sc > bs) { bs = sc; best = j; }
    }
    if (best < 0 || bs < p.stop) break;
    ink.mark([px[cur], py[cur], px[best], py[best]]);
    path.push(px[best], py[best]);
    cur = best;
    if ((i & 31) === 0) progress(i / p.lines, `Threading line ${i}`);
  }
  return path.length >= 4 ? [path] : [];
}

// Short brush-like strokes that follow the image contours.
function dashes(field, p, R, progress) {
  const { w, h } = field;
  const sm = blur(field.d, w, h, Math.max(0.5, p.smooth / 2));
  const { gx, gy, mag } = sobel(sm, w, h);
  let maxMag = 1e-9;
  for (let i = 0; i < mag.length; i++) if (mag[i] > maxMag) maxMag = mag[i];
  const noise = makeNoise(p.seed || 1), jitter = (p.jitter * Math.PI) / 180;
  const angleAt = (x, y) => {
    const i = clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1);
    if (mag[i] < maxMag * 0.02) return noise(x * 0.01, y * 0.01) * TAU * 2;
    return Math.atan2(gy[i], gx[i]) + (p.across ? 0 : Math.PI / 2);
  };
  const paths = [];
  let made = 0;
  for (let a = 0; a < p.count * 30 && made < p.count; a++) {
    const x = R() * w, y = R() * h, d = field.sample(x, y);
    if (d < p.minDark || R() > Math.pow(d, p.gamma)) continue;
    const len = p.lenMin + R() * (p.lenMax - p.lenMin), off = (R() * 2 - 1) * jitter, segs = 4;
    const half = [];
    for (const sign of [1, -1]) {
      const pts = [];
      let cx = x, cy = y, prev = null;
      for (let k = 0; k < segs; k++) {
        let ang = angleAt(cx, cy) + off;
        if (prev !== null && Math.cos(ang - prev) < 0) ang += Math.PI;
        cx += Math.cos(ang) * sign * (len / 2 / segs); cy += Math.sin(ang) * sign * (len / 2 / segs);
        if (!field.inside(cx, cy)) break;
        pts.push(cx, cy); prev = ang;
      }
      half.push(pts);
    }
    const path = [];
    for (let k = half[1].length - 2; k >= 0; k -= 2) path.push(half[1][k], half[1][k + 1]);
    path.push(x, y, ...half[0]);
    if (path.length >= 4) { paths.push(path); made++; }
    if ((a & 4095) === 0) progress(made / p.count, 'Dashes');
  }
  return paths;
}

// Greedy placement of small outlined shapes at the darkest spots.
function shapes(field, p, R, progress) {
  const f = new Field(Float32Array.from(field.d), field.w, field.h), { w } = f;
  const ink = new Ink(f, p.brush, p.lighten), paths = [];
  const kinds = { square: 4, triangle: 3, hexagon: 6, circle: 24 };
  const sMin = Math.min(p.sizeMin, p.sizeMax), sMax = Math.max(p.sizeMin, p.sizeMax);
  for (let i = 0; i < p.maxShapes; i++) {
    const [x, y, v] = ink.grid.darkest();
    if (v < p.stop || v <= 0) break;
    let best = null, bs = -1;
    for (let t = 0; t < p.tests; t++) {
      const kind = p.shape === 'mixed' ? Object.keys(kinds)[Math.floor(R() * 4)] : p.shape;
      const n = kinds[kind], r = (sMin + R() * (sMax - sMin)) / 2, rot = p.rotate ? R() * TAU : -Math.PI / 2 + (n === 4 ? Math.PI / 4 : 0);
      const cx = x + 0.5 + (R() * 2 - 1) * r * 0.8, cy = y + 0.5 + (R() * 2 - 1) * r * 0.8;
      const pts = [];
      for (let k = 0; k <= n; k++) { const a = rot + (k / n) * TAU; pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      const sc = ink.score(pts);
      if (sc > bs) { bs = sc; best = pts; }
    }
    if (!best || bs < p.stop) { ink.grid.sub(y * w + x, 1); continue; }
    ink.mark(best);
    paths.push(best);
    if ((i & 255) === 0) progress(i / p.maxShapes, `Shapes ${i}`);
  }
  return paths;
}

// Wire-mesh height surface: a grid whose points are lifted by image darkness and/or noise, seen at a tilt,
// with hidden-line removal (rows processed front to back build a horizon; columns use the horizon of the rows in front).
function meshSurface(field, p, R, progress) {
  const { w, h } = field;
  const sm = new Field(blur(field.d, w, h, Math.max(0.5, p.smooth / 2)), w, h);
  const noise = makeNoise(p.seed || 1), nf = 1 / Math.max(1, p.noiseSize);
  const rough = Math.max(0, Math.min(1, p.roughness ?? 0.15));
  const fbm = (x, y) => noise(x * nf, y * nf) * (1 - rough) + noise(x * nf * 2.7 + 9.1, y * nf * 2.7 + 3.3) * rough;
  const raw = (u, v) => {
    const img = sm.sample(Math.min(w - 0.01, Math.max(0, u)), Math.min(h - 0.01, Math.max(0, v)));
    const nz = fbm(u, v);
    const hgt = p.source === 'noise' ? nz : p.source === 'mix' ? img * 0.6 + nz * 0.4 : img;
    return p.invert ? 1 - hgt : hgt;
  };
  // stretch the height range to 0..1 so the relief always uses the full height setting
  let lo = Infinity, hi = -Infinity;
  for (let gy = 0; gy <= 48; gy++) for (let gx = 0; gx <= 48; gx++) { const v = raw((gx / 48) * w, (gy / 48) * h); lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const span = Math.max(1e-6, hi - lo);
  const heightAt = (u, v) => ((raw(u, v) - lo) / span) * p.amp;
  // Grid spans the area; squashed vertically by the tilt, shifted down so peaks stay inside;
  // "side view" moves high points sideways so the flanks of the relief become visible.
  const sq = Math.max(0.1, Math.min(1, p.squash)), top = p.amp, shear = p.shear || 0;
  const margin = Math.abs(shear) * p.amp;
  const vMax = (h - top) / sq, uScale = (w - margin) / w;
  const rawProject = (u, v) => {
    const z = heightAt(u, v * (h / vMax));
    return [u * uScale + (shear < 0 ? margin : 0) + z * shear, top + v * sq - z];
  };
  // Measure where the surface actually lands and stretch it to fill the drawing area exactly.
  let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
  for (let gy = 0; gy <= 120; gy++) for (let gx = 0; gx <= 120; gx++) {
    const [x, y] = rawProject((gx / 120) * w, (gy / 120) * vMax);
    if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
  }
  const fx = (w - 0.02) / Math.max(1e-6, bx1 - bx0), fy = (h - 0.02) / Math.max(1e-6, by1 - by0);
  const project = (u, v) => { const [x, y] = rawProject(u, v); return [(x - bx0) * fx + 0.01, (y - by0) * fy + 0.01]; };
  const sp = Math.max(1, p.spacing), nRows = Math.floor(vMax / sp), nCols = Math.floor(w / sp);
  const step = 1;
  const nx = Math.ceil(w / step) + 1;
  const bin = (x) => Math.max(0, Math.min(nx - 1, Math.round(x / step)));
  const paths = [];
  const horizon = new Float32Array(nx).fill(Infinity);
  const before = p.hidden ? new Array(nRows + 1) : null;

  const emitRow = (pts, vis) => {
    let cur = null;
    for (let k = 0; k < pts.length; k += 2) {
      if (vis[k / 2]) (cur || (cur = [])).push(pts[k], pts[k + 1]);
      else if (cur) { if (cur.length >= 4) paths.push(cur); cur = null; }
    }
    if (cur && cur.length >= 4) paths.push(cur);
  };

  // rows, front (bottom) to back (top)
  for (let j = nRows; j >= 0; j--) {
    if (p.hidden) before[j] = Float32Array.from(horizon);
    const v = j * sp, pts = [], vis = [];
    for (let u = 0; u <= w; u += step) {
      const [x, y] = project(u, v), b = bin(x);
      pts.push(x, y);
      vis.push(!p.hidden || y <= horizon[b] + 0.3);
    }
    if (p.hidden) for (let k = 0; k < pts.length; k += 2) { const b = bin(pts[k]); if (pts[k + 1] < horizon[b]) horizon[b] = pts[k + 1]; }
    if (p.lines !== 'cols') { if (j % 2) { const r = []; const rv = []; for (let k = pts.length - 2; k >= 0; k -= 2) { r.push(pts[k], pts[k + 1]); rv.push(vis[k / 2]); } emitRow(r, rv); } else emitRow(pts, vis); }
    if ((j & 7) === 0) progress(0.6 * (1 - j / nRows), 'Mesh rows');
  }
  // columns: a point between rows j and j+1 is hidden by the rows in front of row j
  if (p.lines !== 'rows') {
    for (let i = 0; i <= nCols; i++) {
      const u = i * sp, pts = [], vis = [];
      for (let v = 0; v <= nRows * sp; v += step) {
        const [x, y] = project(u, v);
        pts.push(x, y);
        const j = Math.min(nRows, Math.floor(v / sp + 1e-6));
        vis.push(!p.hidden || y <= before[j][bin(x)] + 0.3);
      }
      if (i % 2) { const r = [], rv = []; for (let k = pts.length - 2; k >= 0; k -= 2) { r.push(pts[k], pts[k + 1]); rv.push(vis[k / 2]); } emitRow(r, rv); }
      else emitRow(pts, vis);
      if ((i & 15) === 0) progress(0.6 + 0.4 * (i / nCols), 'Mesh columns');
    }
  }
  return paths;
}

// Text / dedication: one or more lines ("|" or "\n" = new line) in the single-stroke font.
function textStyle(field, p) {
  const { w, h } = field;
  const lines = String(p.text || '').split(/\n|\|/).map((l) => l.trim());
  const H = Math.max(1, p.size), gap = H * p.lineSpacing, a = (p.angle * Math.PI) / 180;
  const cx = (p.x / 100) * w, cy = (p.y / 100) * h, block = H + (lines.length - 1) * gap;
  const paths = [];
  lines.forEach((line, i) => {
    if (!line) return;
    const v = -block / 2 + H / 2 + i * gap;
    const px = cx - Math.sin(a) * v, py = cy + Math.cos(a) * v;
    for (let k = 0; k < Math.max(1, Math.round(p.weight)); k++) {        // bold: offset copies
      const o = k * Math.max(0.5, p.penPx) * 0.7;
      for (const q of textPaths(line, px + o * Math.cos(a), py + o * Math.sin(a), H, { angle: a, align: p.align, spacing: p.letterSpacing }))
        paths.push(q);
    }
  });
  return paths;
}

// Decorative frame around the drawing area.
function frameStyle(field, p) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, paths = [];
  const rect = (ins, r) => {
    const x0 = ins, y0 = ins, x1 = w - ins, y1 = h - ins;
    r = Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2));
    if (r < 0.5) return [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0];
    const out = [], arc = (cx, cy, a0) => { for (let k = 0; k <= 12; k++) { const t = a0 + (k / 12) * (Math.PI / 2); out.push(cx + Math.cos(t) * r, cy + Math.sin(t) * r); } };
    arc(x1 - r, y0 + r, -Math.PI / 2); arc(x1 - r, y1 - r, 0); arc(x0 + r, y1 - r, Math.PI / 2); arc(x0 + r, y0 + r, Math.PI);
    out.push(out[0], out[1]);
    return out;
  };
  const r = p.shape === 'rounded' || p.shape === 'double-rounded' ? p.radius : 0;
  paths.push(rect(p.inset, r));
  if (p.shape.startsWith('double')) paths.push(rect(p.inset + p.gap, Math.max(0, r - p.gap)));
  const inner = p.inset + (p.shape.startsWith('double') ? p.gap : 0) + p.cornerSize * 0.9;
  const cs = p.cornerSize;
  for (const [cx, cy, sx, sy] of [[inner, inner, 1, 1], [w - inner, inner, -1, 1], [w - inner, h - inner, -1, -1], [inner, h - inner, 1, -1]]) {
    if (p.corners === 'hearts') for (const q of textPaths('♥', cx, cy, cs)) paths.push(q);
    else if (p.corners === 'dots') paths.push(circlePath(cx, cy, cs * 0.25), circlePath(cx, cy, cs * 0.12));
    else if (p.corners === 'brackets') paths.push([cx + sx * cs, cy - sy * cs * 0.15, cx - sx * cs * 0.15, cy - sy * cs * 0.15, cx - sx * cs * 0.15, cy + sy * cs]);
  }
  return paths;
}

export const MORE = { scribble, ridgelines, engraving, hilbert, circlePack, stringArt, dashes, shapes, meshSurface, text: textStyle, frame: frameStyle };
