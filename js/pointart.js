// Point-art family (sampler × renderer), mosaics and calibration patterns.
import { Field, blur, sobel, PointGrid, clamp } from './util.js';
import { stipple, delaunay, triangleEdges, voronoiEdges, spanningTree, tspTour } from './points.js';
import { circlePath, dotPaths, clipHalfPlane, clipLineConvex, superformula } from './helpers.js';
import { textPaths } from './font.js';

const TAU = Math.PI * 2;

// ---------------- samplers ----------------

function weights(field, gamma) {
  const { d } = field, W = new Float32Array(d.length);
  let maxW = 0, total = 0;
  for (let i = 0; i < d.length; i++) { const v = d[i] > 0.002 ? Math.pow(d[i], gamma) : 0; W[i] = v; total += v; if (v > maxW) maxW = v; }
  return { W, maxW, total };
}

function adaptive(field, n, gamma, R) {
  const { w, h } = field, { W, maxW } = weights(field, gamma);
  const xs = [], ys = [], dens = [];
  if (maxW <= 0) return { xs, ys, dens, n: 0 };
  for (let t = 0; xs.length < n && t < n * 400; t++) {
    const x = R() * w, y = R() * h;
    if (R() * maxW < W[Math.floor(y) * w + Math.floor(x)]) { xs.push(x); ys.push(y); dens.push(field.at(x, y)); }
  }
  return { xs: Float32Array.from(xs), ys: Float32Array.from(ys), dens: Float32Array.from(dens), n: xs.length };
}

// Weighted Linde–Buzo–Gray stippling: points split or vanish until every cell holds about the same ink.
function lbg(field, nTarget, iters, gamma, hyst, R, progress) {
  const { w, h, d } = field, { W, total } = weights(field, gamma);
  let s = adaptive(field, Math.max(16, Math.round(nTarget / 4)), gamma, R);
  let xs = Array.from(s.xs), ys = Array.from(s.ys), dens = Array.from(s.dens);
  if (!xs.length) return s;
  const target = total / nTarget, lo = target * (1 - hyst / 2), hi = target * (1 + hyst / 2);
  for (let it = 0; it < iters; it++) {
    const n = xs.length, fx = Float32Array.from(xs), fy = Float32Array.from(ys);
    const g = new PointGrid(fx, fy, n, w, h, Math.max(2, Math.sqrt((w * h) / n)));
    const sw = new Float64Array(n), sx = new Float64Array(n), sy = new Float64Array(n), sd = new Float64Array(n), cnt = new Int32Array(n);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = W[y * w + x];
        if (v <= 0) continue;
        const j = g.nearest(x + 0.5, y + 0.5);
        sw[j] += v; sx[j] += v * (x + 0.5); sy[j] += v * (y + 0.5); sd[j] += d[y * w + x]; cnt[j]++;
      }
      if ((y & 63) === 0) progress((it + y / h) / iters, `LBG pass ${it + 1} (${n} points)`);
    }
    const nx = [], ny = [], nd = [];
    let changed = false;
    for (let j = 0; j < n; j++) {
      if (sw[j] < lo) { changed = true; continue; }
      const cx = sx[j] / sw[j], cy = sy[j] / sw[j], dd = sd[j] / cnt[j];
      if (sw[j] > hi) {
        const r = Math.sqrt(cnt[j] / Math.PI) / 2, a = R() * TAU;
        nx.push(cx + Math.cos(a) * r, cx - Math.cos(a) * r); ny.push(cy + Math.sin(a) * r, cy - Math.sin(a) * r); nd.push(dd, dd);
        changed = true;
      } else { nx.push(cx); ny.push(cy); nd.push(dd); }
    }
    xs = nx; ys = ny; dens = nd;
    if (!changed || !xs.length) break;
  }
  return { xs: Float32Array.from(xs), ys: Float32Array.from(ys), dens: Float32Array.from(dens), n: xs.length };
}

function gridPoints(field, p) {
  const { w, h } = field, sp = Math.max(1, p.gridSize);
  const sm = new Field(blur(field.d, w, h, sp / 3), w, h);
  const xs = [], ys = [], dens = [];
  const rowH = p.hex ? sp * Math.sqrt(3) / 2 : sp;
  for (let r = 0, y = rowH / 2; y < h; y += rowH, r++) {
    for (let x = (p.hex && r % 2 ? sp : sp / 2); x < w; x += sp) {
      const v = sm.sample(x, y);
      if (v < p.minDark) continue;
      xs.push(x); ys.push(y); dens.push(v);
    }
  }
  return { xs: Float32Array.from(xs), ys: Float32Array.from(ys), dens: Float32Array.from(dens), n: xs.length };
}

function samplePoints(field, p, R, progress) {
  switch (p.sampler) {
    case 'adaptive': return adaptive(field, p.points, p.gamma, R);
    case 'lbg': return lbg(field, p.points, p.iters, p.gamma, p.hysteresis, R, progress);
    case 'grid': return gridPoints(field, p);
    default: return stipple(field, p.points, p.iters, p.gamma, R, progress);
  }
}

// ---------------- renderers ----------------

function shapePath(kind, x, y, r, rot) {
  if (kind === 'circle') return circlePath(x, y, r);
  if (kind === 'star') {
    const out = [];
    for (let k = 0; k <= 10; k++) { const a = rot + (k / 10) * TAU, rr = k % 2 ? r * 0.45 : r; out.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    return out;
  }
  if (kind === 'superformula') {
    const out = [], rs = [];
    let mx = 1e-9;
    for (let k = 0; k <= 48; k++) { const v = superformula((k / 48) * TAU, 5, 0.6, 1, 1); rs.push(v); if (v > mx) mx = v; }
    for (let k = 0; k <= 48; k++) { const a = rot + (k / 48) * TAU; out.push(x + Math.cos(a) * (rs[k] / mx) * r, y + Math.sin(a) * (rs[k] / mx) * r); }
    return out;
  }
  const n = { square: 4, triangle: 3, hexagon: 6 }[kind] || 4, out = [];
  for (let k = 0; k <= n; k++) { const a = rot + (k / n) * TAU; out.push(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  return out;
}

function angleField(field, smooth) {
  const { w, h } = field;
  const { gx, gy, mag } = sobel(blur(field.d, w, h, Math.max(0.5, smooth)), w, h);
  return (x, y) => {
    const i = clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1);
    return mag[i] > 1e-4 ? Math.atan2(gy[i], gx[i]) + Math.PI / 2 : 0;
  };
}

function render(field, pts, p, R, progress) {
  const { xs, ys, dens, n } = pts, { w, h } = field, paths = [];
  const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
  switch (p.renderer) {
    case 'stippling':
      for (let j = 0; j < n; j++) dotPaths(paths, xs[j], ys[j], p.dot, lerp(p.rMin, p.rMax, dens[j]), p.penPx);
      return paths;
    case 'shapes':
      for (let j = 0; j < n; j++) {
        const kind = p.shape === 'mixed' ? ['circle', 'square', 'triangle', 'hexagon'][Math.floor(R() * 4)] : p.shape;
        const r = lerp(p.sizeMin, p.sizeMax, dens[j]) / 2;
        paths.push(shapePath(kind, xs[j], ys[j], r, p.rotate ? R() * TAU : -Math.PI / 2));
      }
      return paths;
    case 'dashes': {
      const ang = angleField(field, 3);
      for (let j = 0; j < n; j++) {
        const a = ang(xs[j], ys[j]) + (p.across ? Math.PI / 2 : 0), L = lerp(p.lenMin, p.lenMax, dens[j]) / 2;
        paths.push([xs[j] - Math.cos(a) * L, ys[j] - Math.sin(a) * L, xs[j] + Math.cos(a) * L, ys[j] + Math.sin(a) * L]);
      }
      return paths;
    }
    case 'letters': {
      const text = (p.text || 'A').replace(/\s+/g, '') || 'A';
      for (let j = 0; j < n; j++) {
        const ch = p.randomLetters ? text[Math.floor(R() * text.length)] : text[j % text.length];
        paths.push(...textPaths(ch, xs[j], ys[j], lerp(p.sizeMin, p.sizeMax, dens[j]), { angle: p.rotate ? (R() - 0.5) * 1.2 : 0 }));
      }
      return paths;
    }
    case 'circular':
      for (let j = 0; j < n; j++) {
        const r = lerp(p.rMin, p.rMax, dens[j]), loops = Math.max(1, Math.round(p.loops * (0.5 + dens[j]))), out = [];
        let cx = xs[j], cy = ys[j], a0 = R() * TAU;
        const steps = Math.max(12, Math.ceil(r * 2.5)) * loops;
        for (let k = 0; k <= steps; k++) {
          const a = a0 + (k / steps) * loops * TAU, rr = r * (0.7 + 0.3 * Math.sin(a * 0.37 + j));
          cx += (R() - 0.5) * r * 0.06; cy += (R() - 0.5) * r * 0.06;
          out.push(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        }
        paths.push(out);
      }
      return paths;
    case 'triangulation': {
      const tris = delaunay(xs, ys, n), edges = triangleEdges(tris), max2 = p.maxEdge * p.maxEdge;
      for (let i = 0; i < edges.length; i += 2) {
        const a = edges[i], b = edges[i + 1];
        if ((xs[a] - xs[b]) ** 2 + (ys[a] - ys[b]) ** 2 <= max2) paths.push([xs[a], ys[a], xs[b], ys[b]]);
      }
      return paths;
    }
    case 'tree': return spanningTree(xs, ys, n, delaunay(xs, ys, n));
    case 'diagram': {
      const out = voronoiEdges(xs, ys, delaunay(xs, ys, n), w, h);
      if (p.border) out.push([0, 0, w, 0, w, h, 0, h, 0, 0]);
      return out;
    }
    case 'tsp': {
      const tour = tspTour(xs, ys, n, w, h, p.optTime, (v, l) => progress(0.6 + v * 0.4, l));
      const path = [];
      for (const j of tour) path.push(xs[j], ys[j]);
      return path.length >= 4 ? [path] : [];
    }
  }
  return paths;
}

export function pointArt(field, p, R, progress) {
  const pts = samplePoints(field, p, R, (v, l) => progress(v * 0.6, l));
  progress(0.6, `Rendering ${pts.n} points`);
  return render(field, pts, p, R, progress);
}

// ---------------- mosaics ----------------

// Voronoi cells as convex polygons, by clipping the image rectangle with bisectors of Delaunay neighbours.
export function voronoiCells(xs, ys, n, w, h) {
  const tris = delaunay(xs, ys, n), nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b);
  }
  const cells = [];
  for (let i = 0; i < n; i++) {
    let poly = [[0, 0], [w, 0], [w, h], [0, h]];
    for (const j of nb[i]) {
      const ax = xs[j] - xs[i], ay = ys[j] - ys[i];
      const mx = (xs[i] + xs[j]) / 2, my = (ys[i] + ys[j]) / 2;
      poly = clipHalfPlane(poly, ax, ay, ax * mx + ay * my);
      if (poly.length < 3) break;
    }
    if (poly.length >= 3) cells.push(poly);
  }
  return cells;
}

function polyMean(field, poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  let sum = 0, cnt = 0;
  const step = Math.max(1, Math.min(x1 - x0, y1 - y0) / 6);
  for (let y = y0 + step / 2; y < y1; y += step) {
    const span = clipLineConvex(poly, x0 - 1, y, 1, 0);
    if (!span) continue;
    for (let x = x0 - 1 + span[0]; x <= x0 - 1 + span[1]; x += step) { sum += field.sample(x, y); cnt++; }
  }
  return cnt ? sum / cnt : field.sample((x0 + x1) / 2, (y0 + y1) / 2);
}

function fillPolygon(paths, poly, mean, p, R, tileIndex) {
  const pen = Math.max(0.5, p.penPx);
  if (p.outline && mean > 0.02) paths.push([...poly.flat(), poly[0][0], poly[0][1]]);
  if (mean < 0.03 || p.fill === 'none') return;
  let cx = 0, cy = 0;
  for (const q of poly) { cx += q[0]; cy += q[1]; }
  cx /= poly.length; cy /= poly.length;
  let radius = 0;
  for (const q of poly) radius = Math.max(radius, Math.hypot(q[0] - cx, q[1] - cy));
  const spacing = pen / clamp(mean * p.density, 0.02, 1);

  const hatch = (angle, joined) => {
    const dx = Math.cos(angle), dy = Math.sin(angle), nx = -dy, ny = dx, segs = [];
    for (let s = -radius + spacing / 2; s <= radius; s += spacing) {
      const ox = cx + nx * s, oy = cy + ny * s, span = clipLineConvex(poly, ox, oy, dx, dy);
      if (!span || span[1] - span[0] < 0.5) continue;
      segs.push([ox + dx * span[0], oy + dy * span[0], ox + dx * span[1], oy + dy * span[1]]);
    }
    if (!joined) { paths.push(...segs); return; }
    const out = [];
    segs.forEach((sg, i) => (i % 2 ? out.push(sg[2], sg[3], sg[0], sg[1]) : out.push(...sg)));
    if (out.length >= 4) paths.push(out);
  };
  const angle = p.angleMode === 'random' ? R() * Math.PI : p.angleMode === 'tone' ? mean * Math.PI : ((p.angle || 0) * Math.PI) / 180 + (tileIndex % 2) * Math.PI / 2;
  switch (p.fill) {
    case 'hatch': hatch(angle, false); break;
    case 'zigzag': hatch(angle, true); break;
    case 'crosshatch': hatch(angle, true); if (mean > 0.45) hatch(angle + Math.PI / 2, true); break;
    case 'concentric': {
      const count = Math.floor(radius / spacing);
      for (let k = 1; k <= count; k++) {
        const f = 1 - k / (count + 1), ring = poly.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f]);
        paths.push([...ring.flat(), ring[0][0], ring[0][1]]);
      }
      break;
    }
    case 'dots': {
      const sp = Math.max(pen * 1.5, spacing * 1.5);
      for (let y = cy - radius; y <= cy + radius; y += sp) {
        const span = clipLineConvex(poly, cx, y, 1, 0);
        if (!span) continue;
        for (let x = cx + span[0] + sp / 2; x <= cx + span[1]; x += sp) paths.push([x, y]);
      }
      break;
    }
  }
}

function quadLeaves(field, p) {
  const { w, h, d } = field, W1 = w + 1, S = new Float64Array(W1 * (h + 1)), S2 = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let r1 = 0, r2 = 0;
    for (let x = 0; x < w; x++) {
      const v = d[y * w + x]; r1 += v; r2 += v * v;
      S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + r1; S2[(y + 1) * W1 + x + 1] = S2[y * W1 + x + 1] + r2;
    }
  }
  const stat = (x0, y0, x1, y1) => {
    const n = (x1 - x0) * (y1 - y0);
    const s = S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0];
    const s2 = S2[y1 * W1 + x1] - S2[y0 * W1 + x1] - S2[y1 * W1 + x0] + S2[y0 * W1 + x0];
    return s2 / n - (s / n) ** 2;
  };
  const out = [];
  const rec = (x0, y0, x1, y1) => {
    const size = Math.max(x1 - x0, y1 - y0);
    if (size > p.maxCell || (stat(x0, y0, x1, y1) > p.detail && size / 2 >= p.minCell)) {
      const mx = Math.floor((x0 + x1) / 2), my = Math.floor((y0 + y1) / 2);
      if (mx > x0 && my > y0) { rec(x0, y0, mx, my); rec(mx, y0, x1, my); rec(mx, my, x1, y1); rec(x0, my, mx, y1); return; }
    }
    out.push([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  };
  rec(0, 0, w, h);
  return out;
}

function gridTiles(w, h, p) {
  const s = Math.max(2, p.tile), out = [];
  if (p.tileShape === 'hex') {
    const r = s / 2, dx = Math.sqrt(3) * r, dy = 1.5 * r;
    for (let row = 0, y = 0; y < h + r; y += dy, row++)
      for (let x = row % 2 ? dx / 2 : 0; x < w + dx; x += dx) {
        const poly = [];
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; poly.push([x + Math.cos(a) * r, y + Math.sin(a) * r]); }
        out.push(poly);
      }
  } else if (p.tileShape === 'triangle') {
    const th = (s * Math.sqrt(3)) / 2;
    for (let row = 0, y = 0; y < h; y += th, row++)
      for (let k = -1, x = -s / 2; x < w; x += s / 2, k++) {
        const up = (k + row) % 2 === 0;
        out.push(up ? [[x, y + th], [x + s / 2, y], [x + s, y + th]] : [[x, y], [x + s, y], [x + s / 2, y + th]]);
      }
  } else {
    for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) out.push([[x, y], [x + s, y], [x + s, y + s], [x, y + s]]);
  }
  // clip to image
  return out.map((poly) => {
    let q = poly;
    q = clipHalfPlane(q, -1, 0, 0); q = clipHalfPlane(q, 1, 0, w); q = clipHalfPlane(q, 0, -1, 0); q = clipHalfPlane(q, 0, 1, h);
    return q;
  }).filter((q) => q.length >= 3);
}

export function mosaic(field, p, R, progress) {
  const { w, h } = field;
  let tiles;
  if (p.tiles === 'rect') tiles = quadLeaves(field, p);
  else if (p.tiles === 'voronoi') {
    const s = stipple(field, p.cells, 6, p.gamma, R, (v, l) => progress(v * 0.6, l));
    tiles = voronoiCells(s.xs, s.ys, s.n, w, h);
  } else tiles = gridTiles(w, h, p);
  progress(0.7, `Filling ${tiles.length} tiles`);
  const sm = new Field(blur(field.d, w, h, 1.5), w, h), paths = [];
  tiles.forEach((poly, i) => fillPolygon(paths, poly, polyMean(sm, poly), p, R, i));
  return paths;
}

// Posterised tone regions, each hatched in its own direction and density.
export function segments(field, p, R, progress) {
  const { w, h } = field;
  const sm = new Field(blur(field.d, w, h, p.smooth / 2), w, h);
  const L = Math.max(2, Math.round(p.levels)), paths = [];
  const level = (x, y) => Math.min(L - 1, Math.floor(sm.sample(x, y) * L));
  const pen = Math.max(0.5, p.penPx), diag = Math.hypot(w, h) / 2;
  for (let l = 1; l < L; l++) {
    const tone = l / (L - 1), spacing = pen / clamp(tone * p.density, 0.03, 1);
    const a = ((p.angle + l * p.angleStep) * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a), nx = -dy, ny = dx;
    let row = 0;
    for (let s = -diag; s <= diag; s += spacing, row++) {
      const ox = w / 2 + nx * s, oy = h / 2 + ny * s, segs = [];
      let start = null, last = null;
      for (let t = -diag; t <= diag; t += 0.5) {
        const x = ox + dx * t, y = oy + dy * t, on = field.inside(x, y) && level(x, y) === l;
        if (on) { if (!start) start = [x, y]; last = [x, y]; } else if (start) { segs.push([...start, ...last]); start = null; }
      }
      if (start) segs.push([...start, ...last]);
      if (row % 2) segs.reverse().forEach((sg) => paths.push([sg[2], sg[3], sg[0], sg[1]]));
      else paths.push(...segs);
    }
    progress(l / L, `Segment ${l}`);
  }
  return paths;
}

// ---------------- calibration ----------------

export function penCalibration(field, p) {
  const mm = p.pxPerMm, pen = Math.max(0.5, p.penPx), paths = [];
  const sw = p.swatch * mm, gap = 3 * mm, labelH = 3 * mm, rowH = sw + labelH + gap * 2;
  const y0 = p.penIndex * rowH + gap;
  if (y0 + rowH > field.h) return paths;
  paths.push(...textPaths(`PEN ${p.penIndex + 1}`, 0, y0, labelH, { centre: false }));
  const steps = Math.max(2, Math.round(p.steps));
  for (let k = 1; k <= steps; k++) {
    const x0 = (k - 1) * (sw + gap), ys = y0 + labelH + gap;
    if (x0 + sw > field.w) break;
    const density = k / steps, spacing = pen / density, out = [];
    let i = 0;
    for (let y = ys + spacing / 2; y < ys + sw; y += spacing, i++) out.push(...(i % 2 ? [x0 + sw, y, x0, y] : [x0, y, x0 + sw, y]));
    if (out.length >= 4) paths.push(out);
    paths.push([x0, ys, x0 + sw, ys, x0 + sw, ys + sw, x0, ys + sw, x0, ys]);
    paths.push(...textPaths(`${Math.round(density * 100)}%`, x0 + sw / 2, ys + sw + labelH * 0.7, labelH * 0.6));
  }
  return paths;
}

export function areaCalibration(field, p) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, mm = p.pxPerMm, e = 0.01, paths = [];
  paths.push([e, e, w - e, e, w - e, h - e, e, h - e, e, e]);
  const cx = w / 2, cy = h / 2, c = 10 * mm;
  paths.push([cx - c, cy, cx + c, cy], [cx, cy - c, cx, cy + c], circlePath(cx, cy, c / 2));
  if (p.diagonals) paths.push([e, e, w - e, h - e], [w - e, e, e, h - e]);
  // Rulers start at the machine-origin corner: front-left = bottom-left of the drawing area
  // (that corner sits at "Paper corner X/Y" + margin on the machine). Ticks every 5 mm, numbers every 50 mm.
  const be = h - e, tick = (i) => (i % 10 === 0 ? 6 : i % 2 ? 2 : 4) * mm;
  for (let x = 0, i = 0; x <= w + 1e-6; x += 5 * mm, i++) {
    paths.push([x, be, x, be - tick(i)]);
    if (i % 10 === 0 && i > 0) paths.push(...textPaths(String(i * 5), x, be - 8.5 * mm, 2.5 * mm));
  }
  for (let y = 0, i = 0; y <= h + 1e-6; y += 5 * mm, i++) {
    paths.push([e, be - y, tick(i), be - y]);
    if (i % 10 === 0 && i > 0) paths.push(...textPaths(String(i * 5), 10 * mm, be - y, 2.5 * mm));
  }
  // origin marker: small double corner bracket + "0"
  for (const o of [1.2, 2.2]) paths.push([o * mm, be - 9 * mm, o * mm, be - o * mm, 9 * mm, be - o * mm]);
  paths.push(...textPaths('0', 4.5 * mm, be - 4.5 * mm, 2.5 * mm));
  const label = `${Math.round(w / mm)} X ${Math.round(h / mm)} MM`;
  paths.push(...textPaths(label, cx, cy + c * 1.6, 4 * mm));
  return paths;
}
