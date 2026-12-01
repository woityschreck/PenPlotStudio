// Path generators. Each returns an array of paths; a path is a flat [x0,y0,x1,y1,...] array in processing pixels.
// A path with a single point is a "pen tap" (dot).
import { Field, blur, sobel, makeNoise, clamp } from './util.js';
import { circlePath, dotPaths, lineFrame, superformula } from './helpers.js';
import { sketch } from './sketch.js';
import { pointArt, mosaic, segments, penCalibration, areaCalibration } from './pointart.js';
import { waves, spiral } from './waves.js';
import { MORE } from './styles2.js';
import { GENERATIVE } from './generative.js';

const TAU = Math.PI * 2;

export function run(id, field, p, R, progress) {
  const fn = GENERATORS[id];
  if (!fn) throw new Error(`Unknown style ${id}`);
  return fn(field, p, R, progress);
}

// ---------- line styles ----------

function hatch(field, p, R, progress) {
  const { w, h } = field, paths = [];
  const spacing = Math.max(0.5, p.spacing), minSeg = p.minSeg;
  for (let l = 0; l < p.levels; l++) {
    const thr = p.minDark + (l * (1 - p.minDark)) / p.levels;
    const F = lineFrame(w, h, p.angle + l * p.angleStep + p.penIndex * p.penAngle);
    let row = 0;
    for (let s = -F.half; s <= F.half; s += spacing, row++) {
      const ox = F.cx + F.nx * s, oy = F.cy + F.ny * s;
      const segs = [];
      let start = null, last = null;
      for (let t = -F.half; t <= F.half; t += 0.5) {
        const x = ox + F.dx * t, y = oy + F.dy * t;
        const on = field.inside(x, y) && field.sample(x, y) > thr;
        if (on) { if (!start) start = [x, y]; last = [x, y]; }
        else if (start) { segs.push([start, last]); start = null; }
      }
      if (start) segs.push([start, last]);
      const rowPaths = [];
      for (const [a, b] of segs) if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= minSeg) rowPaths.push([a[0], a[1], b[0], b[1]]);
      if (p.serpentine && row % 2) { rowPaths.reverse(); for (const q of rowPaths) { [q[0], q[2]] = [q[2], q[0]]; [q[1], q[3]] = [q[3], q[1]]; } }
      paths.push(...rowPaths);
    }
    progress((l + 1) / p.levels, `Hatching level ${l + 1}`);
  }
  return paths;
}

// ---------- field styles ----------

function flow(field, p, R, progress) {
  const { w, h } = field;
  const sm = blur(field.d, w, h, Math.max(0.5, p.smooth / 2));
  const { gx, gy, mag } = sobel(sm, w, h);
  let maxMag = 1e-9;
  for (let i = 0; i < mag.length; i++) if (mag[i] > maxMag) maxMag = mag[i];
  const noise = makeNoise(p.seed || 1);
  const nf = 1 / Math.max(1, p.noiseSize);
  const sfx = (p.sfCx ?? 50) / 100 * w, sfy = (p.sfCy ?? 50) / 100 * h;
  const sfRot = ((p.sfRot || 0) * Math.PI) / 180;
  const sfLevel = (x, y) => Math.hypot(x - sfx, y - sfy) / superformula(Math.atan2(y - sfy, x - sfx) - sfRot, p.sfM, p.sfN1, p.sfN2, p.sfN3);
  const angleAt = (x, y) => {
    const ix = clamp(Math.floor(x), 0, w - 1), iy = clamp(Math.floor(y), 0, h - 1), i = iy * w + ix;
    if (p.mode === 'superformula') {
      const ex = sfLevel(x + 0.5, y) - sfLevel(x - 0.5, y), ey = sfLevel(x, y + 0.5) - sfLevel(x, y - 0.5);
      return Math.atan2(ey, ex) + Math.PI / 2;
    }
    const na = noise(x * nf, y * nf) * TAU * 2;
    if (p.mode === 'noise') return na;
    const ga = Math.atan2(gy[i], gx[i]) + (p.mode === 'gradient' ? 0 : Math.PI / 2);
    if (p.mode === 'mix') { const t = clamp(mag[i] / (maxMag * 0.15), 0, 1); return t > 0.5 ? ga : na; }
    if (mag[i] < maxMag * 0.01) return na;
    return ga;
  };
  const sepAt = (d) => p.sepMax - clamp(d, 0, 1) * (p.sepMax - p.sepMin);
  const cs = Math.max(1, p.sepMin);
  const gw = Math.ceil(w / cs), gh = Math.ceil(h / cs);
  const cells = Array.from({ length: gw * gh }, () => []);
  const reach = Math.ceil(p.sepMax / cs);
  let lineId = 0;
  const free = (x, y, sep, id, idx) => {
    const cx = Math.floor(x / cs), cy = Math.floor(y / cs), r = Math.min(reach, Math.ceil(sep / cs)), s2 = sep * sep;
    for (let yy = Math.max(0, cy - r); yy <= Math.min(gh - 1, cy + r); yy++)
      for (let xx = Math.max(0, cx - r); xx <= Math.min(gw - 1, cx + r); xx++) {
        const cell = cells[yy * gw + xx];
        for (let k = 0; k < cell.length; k += 4) {
          if (cell[k + 2] === id && Math.abs(cell[k + 3] - idx) < 2 * sep / p.step + 3) continue;
          if ((cell[k] - x) ** 2 + (cell[k + 1] - y) ** 2 < s2) return false;
        }
      }
    return true;
  };
  const add = (x, y, id, idx) => { const c = clamp(Math.floor(y / cs), 0, gh - 1) * gw + clamp(Math.floor(x / cs), 0, gw - 1); cells[c].push(x, y, id, idx); };
  const paths = [];
  const maxSteps = Math.ceil(p.maxLen / p.step);
  for (let sIdx = 0; sIdx < p.seeds; sIdx++) {
    const sx = R() * w, sy = R() * h, sd = field.sample(sx, sy);
    if (sd < p.minDark || R() > sd + 0.15) continue;
    if (!free(sx, sy, sepAt(sd), -1, 0)) continue;
    const id = ++lineId;
    const halves = [];
    let idx = 0;
    for (const sign of [1, -1]) {
      const pts = [];
      let x = sx, y = sy, prevA = null;
      for (let k = 0; k < maxSteps / 2; k++) {
        let a = angleAt(x, y);
        if (prevA !== null && Math.cos(a - prevA) < 0) a += Math.PI; // keep heading consistent
        const mx = x + Math.cos(a) * sign * p.step * 0.5, my = y + Math.sin(a) * sign * p.step * 0.5;
        let a2 = angleAt(mx, my);
        if (Math.cos(a2 - a) < 0) a2 += Math.PI;
        const nx = x + Math.cos(a2) * sign * p.step, ny = y + Math.sin(a2) * sign * p.step;
        if (!field.inside(nx, ny)) break;
        const d = field.sample(nx, ny);
        if (d < p.minDark) break;
        const i2 = sign > 0 ? idx + k + 1 : -(k + 1);
        if (!free(nx, ny, sepAt(d) * 0.9, id, i2)) break;
        pts.push(nx, ny); add(nx, ny, id, i2);
        x = nx; y = ny; prevA = a2;
      }
      halves.push(pts);
    }
    add(sx, sy, id, 0);
    const back = halves[1], path = [];
    for (let k = back.length - 2; k >= 0; k -= 2) path.push(back[k], back[k + 1]);
    path.push(sx, sy, ...halves[0]);
    let len = 0;
    for (let k = 2; k < path.length; k += 2) len += Math.hypot(path[k] - path[k - 2], path[k + 1] - path[k - 1]);
    if (len >= p.minLen && path.length >= 4) paths.push(path);
    if ((sIdx & 1023) === 0) progress(sIdx / p.seeds, `Tracing streamlines (${paths.length})`);
  }
  return paths;
}

// Marching squares: returns segments [x0,y0,x1,y1] at iso level (cell centres at +0.5).
function marching(v, w, h, level, out) {
  const lerp = (a, b, va, vb) => a + ((level - va) / (vb - va)) * (b - a);
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const tl = v[y * w + x], tr = v[y * w + x + 1], br = v[(y + 1) * w + x + 1], bl = v[(y + 1) * w + x];
      const c = (tl > level ? 8 : 0) | (tr > level ? 4 : 0) | (br > level ? 2 : 0) | (bl > level ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const X = x + 0.5, Y = y + 0.5;
      const T = () => [lerp(X, X + 1, tl, tr), Y];
      const Rr = () => [X + 1, lerp(Y, Y + 1, tr, br)];
      const B = () => [lerp(X, X + 1, bl, br), Y + 1];
      const L = () => [X, lerp(Y, Y + 1, tl, bl)];
      const seg = (a, b) => out.push([a[0], a[1], b[0], b[1]]);
      switch (c) {
        case 1: case 14: seg(L(), B()); break;
        case 2: case 13: seg(B(), Rr()); break;
        case 3: case 12: seg(L(), Rr()); break;
        case 4: case 11: seg(T(), Rr()); break;
        case 6: case 9: seg(T(), B()); break;
        case 7: case 8: seg(L(), T()); break;
        case 5: seg(L(), T()); seg(B(), Rr()); break;
        case 10: seg(T(), Rr()); seg(L(), B()); break;
      }
    }
  }
}

function contours(field, p, R, progress) {
  const { w, h } = field;
  const sm = blur(field.d, w, h, p.smooth / 2);
  const paths = [];
  for (let l = 0; l < p.levels; l++) {
    const level = p.minDark + ((l + 0.5) * (1 - p.minDark)) / p.levels;
    const segs = [];
    marching(sm, w, h, level, segs);
    // join the per-cell pieces into continuous lines, then smooth them (otherwise they stay jagged)
    for (const line of joinSegments(segs)) {
      let len = 0;
      for (let k = 2; k < line.length; k += 2) len += Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
      if (len >= (p.minLen || 0) && line.length >= 4) paths.push(chaikin(line, 2));
    }
    progress((l + 1) / p.levels, `Contour ${l + 1}/${p.levels}`);
  }
  return paths;
}

// Chain segments [x0,y0,x1,y1] that share end points (marching squares produces identical
// coordinates on shared cell edges) into polylines.
function joinSegments(segs) {
  const key = (x, y) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
  const ends = new Map(), used = new Uint8Array(segs.length);
  segs.forEach((s, i) => {
    for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) {
      const k = key(x, y), l = ends.get(k);
      if (l) l.push(i); else ends.set(k, [i]);
    }
  });
  const nextFrom = (x, y) => {
    const l = ends.get(key(x, y));
    if (!l) return -1;
    for (const j of l) if (!used[j]) return j;
    return -1;
  };
  const lines = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = segs[i], fwd = [s[2], s[3]], back = [];
    for (const [arr, sx, sy] of [[fwd, s[2], s[3]], [back, s[0], s[1]]]) {
      let x = sx, y = sy, j;
      while ((j = nextFrom(x, y)) >= 0) {
        used[j] = 1;
        const t = segs[j], same = key(t[0], t[1]) === key(x, y);
        x = same ? t[2] : t[0]; y = same ? t[3] : t[1];
        arr.push(x, y);
      }
    }
    const line = [];
    for (let k = back.length - 2; k >= 0; k -= 2) line.push(back[k], back[k + 1]);
    line.push(s[0], s[1], ...fwd);
    lines.push(line);
  }
  return lines;
}

// Canny edge detector + 8-connected chain tracing.
function edges(field, p, R, progress) {
  const { w, h } = field;
  const sm = blur(field.d, w, h, Math.max(0.5, p.smooth / 2));
  const { gx, gy, mag } = sobel(sm, w, h);
  let maxMag = 1e-9;
  for (let i = 0; i < mag.length; i++) if (mag[i] > maxMag) maxMag = mag[i];
  const nms = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, m = mag[i] / maxMag;
    if (m < p.low) continue;
    let a = (Math.atan2(gy[i], gx[i]) * 180) / Math.PI;
    if (a < 0) a += 180;
    let n1, n2;
    if (a < 22.5 || a >= 157.5) { n1 = i - 1; n2 = i + 1; }
    else if (a < 67.5) { n1 = i - w - 1; n2 = i + w + 1; }
    else if (a < 112.5) { n1 = i - w; n2 = i + w; }
    else { n1 = i - w + 1; n2 = i + w - 1; }
    if (mag[i] >= mag[n1] && mag[i] >= mag[n2]) nms[i] = m;
  }
  progress(0.4, 'Hysteresis');
  const edge = new Uint8Array(w * h), stack = [];
  for (let i = 0; i < w * h; i++) if (nms[i] >= p.high && !edge[i]) {
    edge[i] = 1; stack.push(i);
    while (stack.length) {
      const j = stack.pop(), x = j % w, y = (j - x) / w;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const xx = x + ox, yy = y + oy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = yy * w + xx;
        if (!edge[k] && nms[k] >= p.low) { edge[k] = 1; stack.push(k); }
      }
    }
  }
  progress(0.7, 'Tracing edges');
  const NB = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const used = new Uint8Array(w * h), paths = [];
  const next = (x, y) => {
    for (const [ox, oy] of NB) {
      const xx = x + ox, yy = y + oy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const k = yy * w + xx;
      if (edge[k] && !used[k]) return k;
    }
    return -1;
  };
  for (let i = 0; i < w * h; i++) {
    if (!edge[i] || used[i]) continue;
    used[i] = 1;
    const chains = [];
    for (let dir = 0; dir < 2; dir++) {
      const pts = [];
      let x = i % w, y = (i - x) / w, k;
      while ((k = next(x, y)) >= 0) { used[k] = 1; x = k % w; y = (k - x) / w; pts.push(x + 0.5, y + 0.5); }
      chains.push(pts);
    }
    const path = [];
    for (let k = chains[1].length - 2; k >= 0; k -= 2) path.push(chains[1][k], chains[1][k + 1]);
    path.push((i % w) + 0.5, Math.floor(i / w) + 0.5, ...chains[0]);
    let len = 0;
    for (let k = 2; k < path.length; k += 2) len += Math.hypot(path[k] - path[k - 2], path[k + 1] - path[k - 1]);
    if (len >= p.minLen && path.length >= 4) paths.push(chaikin(path, 3)); // pixel chains → smooth curves
  }
  return paths;
}

// Chaikin corner cutting: turns pixel staircases into smooth curves (end points are kept).
function chaikin(pts, iters) {
  let p = pts;
  for (let it = 0; it < iters && p.length >= 6; it++) {
    const out = [p[0], p[1]];
    for (let k = 0; k < p.length - 2; k += 2) {
      const x0 = p[k], y0 = p[k + 1], x1 = p[k + 2], y1 = p[k + 3];
      out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    out.push(p[p.length - 2], p[p.length - 1]);
    p = out;
  }
  return p;
}

// ---------- grid styles ----------

function halftone(field, p, R, progress) {
  const { w, h } = field, paths = [];
  const cell = Math.max(1, p.cell);
  const sm = new Field(blur(field.d, w, h, cell / 3), w, h);
  const F = lineFrame(w, h, p.angle + p.penIndex * p.penAngle);
  const n = Math.ceil(F.half / cell) + 1, pen = Math.max(0.5, p.penPx);
  for (let j = -n; j <= n; j++) {
    for (let i0 = -n; i0 <= n; i0++) {
      const i = j % 2 ? -i0 : i0; // serpentine through the grid
      const x = F.cx + F.dx * i * cell + F.nx * j * cell, y = F.cy + F.dy * i * cell + F.ny * j * cell;
      if (!field.inside(x, y)) continue;
      const d = sm.sample(x, y);
      if (d < p.minDark) continue;
      const size = cell * Math.sqrt(d) * p.scale, r = size / 2;
      if (r < pen * 0.3) continue;
      const rot = (u, v) => [x + F.dx * u + F.nx * v, y + F.dy * u + F.ny * v];
      if (p.shape === 'circle') {
        if (!p.fill) paths.push(circlePath(x, y, r));
        else { const out = []; for (let rr = r; rr > pen * 0.4; rr -= pen * 0.9) out.push(...circlePath(x, y, rr)); out.push(x, y); paths.push(out); }
      } else if (p.shape === 'square') {
        const out = [];
        for (let rr = r; rr > pen * 0.4; rr -= pen * 0.9) {
          for (const [u, v] of [[-rr, -rr], [rr, -rr], [rr, rr], [-rr, rr], [-rr, -rr]]) out.push(...rot(u, v));
          if (!p.fill) break;
        }
        paths.push(out);
      } else if (p.shape === 'lines') {
        const count = Math.max(1, Math.round((d * cell * p.scale) / pen));
        const out = [];
        for (let k = 0; k < count; k++) {
          const v = -cell / 2 + ((k + 0.5) * cell) / count, s = k % 2 ? -1 : 1;
          out.push(...rot((-cell / 2) * s * 0.95, v), ...rot((cell / 2) * s * 0.95, v));
        }
        paths.push(out);
      } else { // cross
        const arms = p.fill ? Math.max(1, Math.round((r * 0.5) / pen)) : 1;
        for (let k = 0; k < arms; k++) {
          const o = (k - (arms - 1) / 2) * pen;
          paths.push([...rot(-r, o), ...rot(r, o)], [...rot(o, -r), ...rot(o, r)]);
        }
      }
    }
    if ((j & 7) === 0) progress((j + n) / (2 * n), 'Halftone');
  }
  return paths;
}

function quadtree(field, p, R, progress) {
  const { w, h, d } = field, paths = [];
  const W1 = w + 1, S = new Float64Array(W1 * (h + 1)), S2 = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) {
    let r1 = 0, r2 = 0;
    for (let x = 0; x < w; x++) {
      const v = d[y * w + x]; r1 += v; r2 += v * v;
      S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + r1; S2[(y + 1) * W1 + x + 1] = S2[y * W1 + x + 1] + r2;
    }
  }
  const stat = (x0, y0, x1, y1) => {
    const n = (x1 - x0) * (y1 - y0);
    if (n <= 0) return [0, 0];
    const s = S[y1 * W1 + x1] - S[y0 * W1 + x1] - S[y1 * W1 + x0] + S[y0 * W1 + x0];
    const s2 = S2[y1 * W1 + x1] - S2[y0 * W1 + x1] - S2[y1 * W1 + x0] + S2[y0 * W1 + x0];
    const m = s / n;
    return [m, s2 / n - m * m];
  };
  const pen = Math.max(0.5, p.penPx);
  let leaves = 0;
  const leaf = (x0, y0, x1, y1, mean) => {
    leaves++;
    const cw = x1 - x0, ch = y1 - y0;
    if (p.outline && mean > 0.02) paths.push([x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]);
    if (p.fill === 'none' || mean < 0.03) return;
    if (p.fill === 'hatch') {
      const count = Math.round((mean * p.density * Math.min(cw, ch)) / pen);
      if (count < 1) return;
      const vertical = leaves % 2 === 0, out = [];
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        if (vertical) { const x = x0 + t * cw; out.push(...(k % 2 ? [x, y1, x, y0] : [x, y0, x, y1])); }
        else { const y = y0 + t * ch; out.push(...(k % 2 ? [x1, y, x0, y] : [x0, y, x1, y])); }
      }
      paths.push(out);
    } else {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, maxR = Math.min(cw, ch) / 2;
      const count = Math.round((mean * p.density * maxR) / pen);
      for (let k = 1; k <= count; k++) {
        const r = (maxR * k) / (count + 1);
        paths.push([cx - r, cy - r, cx + r, cy - r, cx + r, cy + r, cx - r, cy + r, cx - r, cy - r]);
      }
    }
  };
  const rec = (x0, y0, x1, y1) => {
    const size = Math.max(x1 - x0, y1 - y0);
    const [mean, v] = stat(x0, y0, x1, y1);
    if (size > p.maxCell || (v > p.detail && size / 2 >= p.minCell)) {
      const mx = Math.floor((x0 + x1) / 2), my = Math.floor((y0 + y1) / 2);
      if (mx > x0 && my > y0) { rec(x0, y0, mx, my); rec(mx, y0, x1, my); rec(mx, my, x1, y1); rec(x0, my, mx, y1); return; }
    }
    leaf(x0, y0, x1, y1, mean);
  };
  rec(0, 0, w, h);
  progress(1, 'Quadtree');
  return paths;
}

function dither(field, p, R, progress) {
  const { w, h } = field, cell = Math.max(1, p.cell);
  const gw = Math.max(1, Math.floor(w / cell)), gh = Math.max(1, Math.floor(h / cell));
  const sm = new Field(blur(field.d, w, h, cell / 3), w, h);
  const g = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) g[y * gw + x] = sm.sample((x + 0.5) * cell, (y + 0.5) * cell);
  const on = new Uint8Array(gw * gh);
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < gh; y++) {
    const dir = y % 2 ? -1 : 1;
    for (let k = 0; k < gw; k++) {
      const x = dir > 0 ? k : gw - 1 - k, i = y * gw + x, v = g[i];
      if (p.algo === 'bayer') { on[i] = v > (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 ? 1 : 0; continue; }
      const o = v > 0.5 ? 1 : 0, err = v - o;
      on[i] = o;
      const put = (dx, dy, f) => {
        const xx = x + dx * dir, yy = y + dy;
        if (xx >= 0 && xx < gw && yy < gh) g[yy * gw + xx] += err * f;
      };
      if (p.algo === 'atkinson') { const f = 1 / 8; put(1, 0, f); put(2, 0, f); put(-1, 1, f); put(0, 1, f); put(1, 1, f); put(0, 2, f); }
      else { put(1, 0, 7 / 16); put(-1, 1, 3 / 16); put(0, 1, 5 / 16); put(1, 1, 1 / 16); }
    }
  }
  const paths = [];
  for (let y = 0; y < gh; y++) for (let k = 0; k < gw; k++) {
    const x = y % 2 ? gw - 1 - k : k;
    if (on[y * gw + x]) dotPaths(paths, (x + 0.5) * cell, (y + 0.5) * cell, p.dot, p.r, p.penPx);
  }
  progress(1, 'Dither');
  return paths;
}

const GENERATORS = {
  sketch, hatch, waves, spiral,
  flow, contours, edges,
  halftone, quadtree, dither,
  pointArt, mosaic, segments, penCalibration, areaCalibration,
  ...MORE,
  ...GENERATIVE,
};
