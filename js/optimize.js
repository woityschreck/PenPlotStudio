// Path optimisation: simplify, filter, then greedy nearest-neighbour ordering with endpoint joining.
import { DynGrid } from './util.js';

function rdp(pts, tol) {
  const n = pts.length / 2;
  if (n <= 2 || tol <= 0) return pts;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]], t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[2 * a], ay = pts[2 * a + 1], bx = pts[2 * b], by = pts[2 * b + 1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[2 * i] - ax, py = pts[2 * i + 1] - ay;
      let d2;
      if (L2 === 0) d2 = px * px + py * py;
      else { const c = px * dy - py * dx; d2 = (c * c) / L2; }
      if (d2 > maxD) { maxD = d2; idx = i; }
    }
    if (maxD > t2) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
  return out;
}

function length(p) {
  let L = 0;
  for (let k = 2; k < p.length; k += 2) L += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  return L;
}

function reversed(p) {
  const out = new Array(p.length);
  for (let k = 0; k < p.length; k += 2) { out[p.length - 2 - k] = p[k]; out[p.length - 1 - k] = p[k + 1]; }
  return out;
}

// o: { simplify, minLen, joinTol, sort } in processing pixels.
export function optimize(paths, o, w, h, progress = () => {}) {
  let list = [];
  for (let p of paths) {
    if (!p || p.length < 2) continue;
    if (p.length >= 4) {
      // smooth → resample evenly (curves become regular, never-tiny steps) → thin out straight runs
      // small shapes (dots, tiny circles) keep their points – thinning would turn them into dashes
      const small = o.minSeg > 0 && length(p) < 8 * o.minSeg;
      if (o.smooth > 0 && !small) p = smooth(p, o.smooth);
      if (o.minSeg > 0 && o.smooth > 0 && !small) p = resample(p, o.minSeg);
      p = rdp(p, small ? Math.min(o.simplify, 0.05 * o.minSeg) : o.simplify);
      if (o.minSeg > 0 && !small) p = mergeShort(p, o.minSeg);
      if (o.minLen > 0 && length(p) < o.minLen) continue;
    }
    list.push(p);
  }
  if (!o.sort || list.length < 2) return list;

  const n = list.length, ex = new Float64Array(2 * n), ey = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    const p = list[i];
    ex[2 * i] = p[0]; ey[2 * i] = p[1]; ex[2 * i + 1] = p[p.length - 2]; ey[2 * i + 1] = p[p.length - 1];
  }
  const g = new DynGrid(ex, ey, 2 * n, w, h);
  const out = [], tol2 = o.joinTol * o.joinTol;
  let cx = 0, cy = 0;
  for (let k = 0; k < n; k++) {
    const e = g.nearest(cx, cy);
    if (e < 0) break;
    const i = e >> 1;
    g.remove(2 * i); g.remove(2 * i + 1);
    const p = e & 1 ? reversed(list[i]) : list[i];
    const last = out[out.length - 1];
    if (last && p.length >= 4 && last.length >= 4 && (p[0] - cx) ** 2 + (p[1] - cy) ** 2 <= tol2) {
      for (let q = 2; q < p.length; q++) last.push(p[q]);
    } else out.push(p.length >= 4 ? p.slice() : p);
    cx = p[p.length - 2]; cy = p[p.length - 1];
    if ((k & 4095) === 0) progress(k / n);
  }
  // joined paths can have a tiny step at the joint
  return o.minSeg > 0 ? out.map((p) => (p.length >= 6 ? mergeShort(p, o.minSeg) : p)) : out;
}

// Corner flags: interior points where the path turns by more than `deg` degrees (intentional corners).
function corners(p, deg = 35) {
  const n = p.length / 2, c = new Uint8Array(n), lim = Math.cos((deg * Math.PI) / 180);
  c[0] = c[n - 1] = 1;
  for (let i = 1; i < n - 1; i++) {
    const ax = p[2 * i] - p[2 * i - 2], ay = p[2 * i + 1] - p[2 * i - 1], bx = p[2 * i + 2] - p[2 * i], by = p[2 * i + 3] - p[2 * i + 1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la > 0 && lb > 0 && (ax * bx + ay * by) / (la * lb) < lim) c[i] = 1;
  }
  return c;
}

// Chaikin corner cutting (iterations): removes zig-zag jitter so the machine moves along smooth curves.
// Real corners (> 35° turn, e.g. squares, hatch zig-zags, letters) are kept sharp; end points stay put.
function smooth(p, iters) {
  for (let it = 0; it < iters && p.length >= 6; it++) {
    const n = p.length / 2, c = corners(p), out = [p[0], p[1]];
    for (let k = 0; k < n - 1; k++) {
      const x0 = p[2 * k], y0 = p[2 * k + 1], x1 = p[2 * k + 2], y1 = p[2 * k + 3];
      if (k > 0) { if (c[k]) out.push(x0, y0); else out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1); }
      if (k + 1 < n - 1 && !c[k + 1]) out.push(0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
    }
    out.push(p[p.length - 2], p[p.length - 1]);
    p = out;
  }
  return p;
}

// Points at an even spacing `step` along the polyline, piece by piece between corners (corners are kept).
function resample(p, step) {
  const c = corners(p), n = p.length / 2, out = [];
  let start = 0;
  for (let i = 1; i < n; i++) {
    if (!c[i]) continue;
    const piece = resamplePiece(p.slice(2 * start, 2 * i + 2), step);
    for (let k = out.length ? 2 : 0; k < piece.length; k++) out.push(piece[k]);
    start = i;
  }
  return out;
}

function resamplePiece(p, step) {
  let total = 0;
  for (let k = 2; k < p.length; k += 2) total += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  const n = Math.max(1, Math.round(total / step));
  if (n < 2) return p.length >= 4 ? [p[0], p[1], p[p.length - 2], p[p.length - 1]] : p;
  const want = total / n, out = [p[0], p[1]];
  let acc = 0, next = want;
  for (let k = 2; k < p.length; k += 2) {
    const x0 = p[k - 2], y0 = p[k - 1], x1 = p[k], y1 = p[k + 1], L = Math.hypot(x1 - x0, y1 - y0);
    while (L > 0 && acc + L >= next - 1e-9 && out.length < 2 * n) {
      const t = (next - acc) / L;
      out.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
      next += want;
    }
    acc += L;
  }
  out[out.length - 2] = p[p.length - 2]; out[out.length - 1] = p[p.length - 1];
  return out;
}

// Drop points closer than minSeg to the previous kept point, so no move is shorter than minSeg
// (except a path that is shorter in total). First and last point are always kept.
function mergeShort(p, minSeg) {
  const n = p.length / 2;
  if (n <= 2) return p;
  const m2 = minSeg * minSeg, out = [p[0], p[1]];
  for (let i = 1; i < n - 1; i++) {
    const x = p[2 * i], y = p[2 * i + 1], lx = out[out.length - 2], ly = out[out.length - 1];
    if ((x - lx) ** 2 + (y - ly) ** 2 >= m2) out.push(x, y);
  }
  const ex = p[p.length - 2], ey = p[p.length - 1];
  if (out.length >= 4 && (ex - out[out.length - 2]) ** 2 + (ey - out[out.length - 1]) ** 2 < m2) { out[out.length - 2] = ex; out[out.length - 1] = ey; }
  else out.push(ex, ey);
  return out;
}
