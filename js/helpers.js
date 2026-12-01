// Drawing helpers shared by the style generators.
const TAU = Math.PI * 2;

// Gielis superformula radius (a = b = 1), normalised so typical shapes stay near radius 1.
export function superformula(phi, m, n1, n2, n3) {
  const t = (m * phi) / 4;
  const r = Math.pow(Math.pow(Math.abs(Math.cos(t)), n2) + Math.pow(Math.abs(Math.sin(t)), n3), -1 / Math.max(0.05, n1));
  return isFinite(r) ? Math.min(r, 4) : 1;
}

// Sutherland–Hodgman clip of a polygon [[x,y],...] against the half-plane a*x + b*y <= c.
export function clipHalfPlane(poly, a, b, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i], Q = poly[(i + 1) % poly.length];
    const fp = a * P[0] + b * P[1] - c, fq = a * Q[0] + b * Q[1] - c;
    if (fp <= 0) out.push(P);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) { const t = fp / (fp - fq); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
  }
  return out;
}

// Clip the infinite line o + t*d against a convex polygon; returns [t0, t1] or null.
export function clipLineConvex(poly, ox, oy, dx, dy) {
  let cx = 0, cy = 0;
  for (const q of poly) { cx += q[0]; cy += q[1]; }
  cx /= poly.length; cy /= poly.length;
  let t0 = -Infinity, t1 = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const A = poly[i], B = poly[(i + 1) % poly.length];
    let nx = -(B[1] - A[1]), ny = B[0] - A[0];
    if (nx * (cx - A[0]) + ny * (cy - A[1]) < 0) { nx = -nx; ny = -ny; }
    const num = nx * (ox - A[0]) + ny * (oy - A[1]), den = nx * dx + ny * dy;
    if (Math.abs(den) < 1e-12) { if (num < 0) return null; continue; }
    const t = -num / den;
    if (den > 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
    if (t0 > t1) return null;
  }
  return isFinite(t0) && isFinite(t1) ? [t0, t1] : null;
}

export function circlePath(cx, cy, r) {
  const n = Math.max(8, Math.ceil(r * 2.5));
  const out = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * TAU; out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  return out;
}

export function dotPaths(paths, x, y, mode, r, penPx) {
  if (mode === 'point' || r < penPx * 0.5) { paths.push([x, y]); return; }
  if (mode === 'circle') { paths.push(circlePath(x, y, r)); return; }
  // filled: concentric rings joined into one stroke
  const out = [];
  for (let rr = r; rr > penPx * 0.4; rr -= penPx * 0.9) out.push(...circlePath(x, y, rr));
  out.push(x, y);
  paths.push(out);
}

// Frame for straight lines across the image at an angle.
export function lineFrame(w, h, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  return { cx: w / 2, cy: h / 2, dx: Math.cos(a), dy: Math.sin(a), nx: -Math.sin(a), ny: Math.cos(a), half: Math.hypot(w, h) / 2 };
}

// Block sums for fast "darkest pixel" search while the field is being lightened.
export class DarkGrid {
  constructor(field, bs) {
    const { w, h, d } = field;
    this.f = field; this.bs = bs; this.gw = Math.ceil(w / bs); this.gh = Math.ceil(h / bs);
    this.sum = new Float64Array(this.gw * this.gh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.sum[Math.floor(y / bs) * this.gw + Math.floor(x / bs)] += d[y * w + x];
  }
  sub(i, amount) {
    const { d, w } = this.f, old = d[i];
    if (old <= 0) return;
    const nv = old > amount ? old - amount : 0;
    d[i] = nv;
    const x = i % w, y = (i - x) / w;
    this.sum[Math.floor(y / this.bs) * this.gw + Math.floor(x / this.bs)] -= old - nv;
  }
  darkest() {
    let bi = 0, bv = -1;
    for (let i = 0; i < this.sum.length; i++) if (this.sum[i] > bv) { bv = this.sum[i]; bi = i; }
    const { w, h, d } = this.f, bs = this.bs;
    const x0 = (bi % this.gw) * bs, y0 = Math.floor(bi / this.gw) * bs;
    let px = x0, py = y0, pv = -1;
    for (let y = y0; y < Math.min(h, y0 + bs); y++)
      for (let x = x0; x < Math.min(w, x0 + bs); x++) if (d[y * w + x] > pv) { pv = d[y * w + x]; px = x; py = y; }
    return [px, py, pv];
  }
}

// Residual "ink" field: score polylines by mean darkness and lighten along drawn ones.
export class Ink {
  constructor(field, brushPx, lighten) {
    this.f = field; this.w = field.w; this.h = field.h;
    this.grid = new DarkGrid(field, 8);
    this.stamp = new Int32Array(field.w * field.h); this.gen = 1;
    this.r = Math.max(0, Math.round((brushPx - 1) / 2)); this.lighten = lighten;
  }
  // Walk a polyline (flat array, starting at its first point) in ~1px steps.
  walk(pts, fn, step = 1) {
    for (let k = 2; k < pts.length; k += 2) {
      const px = pts[k - 2], py = pts[k - 1], qx = pts[k], qy = pts[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(qx - px, qy - py) / step));
      for (let s = k === 2 ? 0 : 1; s <= n; s++) fn(Math.floor(px + ((qx - px) * s) / n), Math.floor(py + ((qy - py) * s) / n));
    }
  }
  score(pts, step = 1) {
    let sum = 0, cnt = 0;
    const { w, h } = this, d = this.f.d;
    this.walk(pts, (x, y) => { cnt++; if (x >= 0 && y >= 0 && x < w && y < h) sum += d[y * w + x]; }, step);
    return cnt ? sum / cnt : 0;
  }
  mark(pts) {
    const { w, h, r } = this, gen = ++this.gen;
    this.walk(pts, (x, y) => {
      for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
        const ix = x + ox, iy = y + oy;
        if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
        const i = iy * w + ix;
        if (this.stamp[i] === gen) continue;
        this.stamp[i] = gen; this.grid.sub(i, this.lighten);
      }
    });
  }
}
