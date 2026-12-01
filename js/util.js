// Shared numeric helpers: seeded RNG, blur, noise, sampling field, spatial grids.

export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[o + clamp(i, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = acc / k;
      acc += src[o + clamp(x + r + 1, 0, w - 1)] - src[o + clamp(x - r, 0, w - 1)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += tmp[clamp(i, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / k;
      acc += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x];
    }
  }
  return out;
}

// Approximate gaussian blur (three box passes), sigma in pixels.
export function blur(src, w, h, sigma) {
  if (!(sigma >= 0.5)) return Float32Array.from(src);
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  return boxBlur(boxBlur(boxBlur(src, w, h, r), w, h, r), w, h, r);
}

export function sobel(src, w, h) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1) * w, y1 = y * w, y2 = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 1), x2 = Math.min(w - 1, x + 1);
      const a = src[y0 + x0], b = src[y0 + x], c = src[y0 + x2];
      const d = src[y1 + x0], f = src[y1 + x2];
      const g = src[y2 + x0], hh = src[y2 + x], k = src[y2 + x2];
      const sx = (c + 2 * f + k) - (a + 2 * d + g);
      const sy = (g + 2 * hh + k) - (a + 2 * b + c);
      const i = y1 + x;
      gx[i] = sx; gy[i] = sy; mag[i] = Math.hypot(sx, sy);
    }
  }
  return { gx, gy, mag };
}

// Smooth value noise with two octaves, roughly in [0,1].
export function makeNoise(seed) {
  const R = rng(seed * 7919 + 13), N = 256, v = new Float32Array(N * N);
  for (let i = 0; i < v.length; i++) v[i] = R();
  const one = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) * N, y1 = ((yi + 1) & 255) * N;
    const a = v[y0 + x0], b = v[y0 + x1], c = v[y1 + x0], d = v[y1 + x1];
    const u = xf * xf * (3 - 2 * xf), t = yf * yf * (3 - 2 * yf);
    return a + (b - a) * u + (c - a) * t + (a - b - c + d) * u * t;
  };
  return (x, y) => (one(x, y) * 0.67 + one(x * 2.03 + 17.1, y * 2.03 + 3.7) * 0.33);
}

// Darkness field (0 = paper white, 1 = full ink). Pixel i covers [i, i+1).
export class Field {
  constructor(d, w, h) { this.d = d; this.w = w; this.h = h; }
  inside(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  at(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.d[y * this.w + x];
  }
  sample(x, y) {
    const { w, h, d } = this;
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    const fx = clamp(x - 0.5, 0, w - 1), fy = clamp(y - 0.5, 0, h - 1);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    const a = d[y0 * w + x0], b = d[y0 * w + x1], c = d[y1 * w + x0], e = d[y1 * w + x1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (e - c) * tx) * ty;
  }
}

// Static grid for nearest-point queries.
export class PointGrid {
  constructor(xs, ys, n, w, h, cs) {
    this.xs = xs; this.ys = ys; this.cs = cs;
    const gw = (this.gw = Math.max(1, Math.ceil(w / cs))), gh = (this.gh = Math.max(1, Math.ceil(h / cs)));
    const start = (this.start = new Int32Array(gw * gh + 1)), cellOf = new Int32Array(n);
    for (let j = 0; j < n; j++) {
      const c = clamp(Math.floor(ys[j] / cs), 0, gh - 1) * gw + clamp(Math.floor(xs[j] / cs), 0, gw - 1);
      cellOf[j] = c; start[c + 1]++;
    }
    for (let c = 0; c < gw * gh; c++) start[c + 1] += start[c];
    const fill = start.slice(0, gw * gh), items = (this.items = new Int32Array(n));
    for (let j = 0; j < n; j++) items[fill[cellOf[j]]++] = j;
  }
  nearest(x, y) {
    const { cs, gw, gh, start, items, xs, ys } = this;
    const cx = clamp(Math.floor(x / cs), 0, gw - 1), cy = clamp(Math.floor(y / cs), 0, gh - 1);
    let best = -1, bd = Infinity;
    const maxR = Math.max(gw, gh);
    for (let r = 0; r <= maxR; r++) {
      if (best >= 0 && r > 0) { const lim = (r - 1) * cs; if (lim * lim > bd) break; }
      for (let yy = cy - r; yy <= cy + r; yy++) {
        if (yy < 0 || yy >= gh) continue;
        const edgeRow = yy === cy - r || yy === cy + r, stepX = edgeRow ? 1 : Math.max(1, 2 * r);
        for (let xx = cx - r; xx <= cx + r; xx += stepX) {
          if (xx < 0 || xx >= gw) continue;
          const c = yy * gw + xx;
          for (let k = start[c]; k < start[c + 1]; k++) {
            const j = items[k], dx = xs[j] - x, dy = ys[j] - y, dd = dx * dx + dy * dy;
            if (dd < bd) { bd = dd; best = j; }
          }
        }
      }
    }
    return best;
  }
  // Candidates in the 3x3 cell neighbourhood (used for k-nearest neighbour lists).
  around(x, y, out) {
    const { cs, gw, gh, start, items } = this;
    const cx = clamp(Math.floor(x / cs), 0, gw - 1), cy = clamp(Math.floor(y / cs), 0, gh - 1);
    out.length = 0;
    for (let yy = Math.max(0, cy - 1); yy <= Math.min(gh - 1, cy + 1); yy++)
      for (let xx = Math.max(0, cx - 1); xx <= Math.min(gw - 1, cx + 1); xx++) {
        const c = yy * gw + xx;
        for (let k = start[c]; k < start[c + 1]; k++) out.push(items[k]);
      }
    return out;
  }
}

// Grid supporting removal, for greedy nearest-neighbour ordering.
export class DynGrid {
  constructor(xs, ys, n, w, h) {
    this.xs = xs; this.ys = ys;
    const cs = (this.cs = Math.max(1, Math.sqrt((Math.max(w, 1) * Math.max(h, 1)) / Math.max(n, 1)) * 1.5));
    this.gw = Math.max(1, Math.ceil(w / cs) + 1); this.gh = Math.max(1, Math.ceil(h / cs) + 1);
    this.cells = Array.from({ length: this.gw * this.gh }, () => []);
    this.cellOf = new Int32Array(n); this.slot = new Int32Array(n); this.count = n;
    for (let j = 0; j < n; j++) {
      const c = this.cellIndex(xs[j], ys[j]);
      this.cellOf[j] = c; this.slot[j] = this.cells[c].length; this.cells[c].push(j);
    }
  }
  cellIndex(x, y) {
    return clamp(Math.floor(y / this.cs), 0, this.gh - 1) * this.gw + clamp(Math.floor(x / this.cs), 0, this.gw - 1);
  }
  remove(j) {
    const cell = this.cells[this.cellOf[j]], s = this.slot[j], last = cell.pop();
    if (last !== j) { cell[s] = last; this.slot[last] = s; }
    this.count--;
  }
  nearest(x, y) {
    if (this.count <= 0) return -1;
    const { cs, gw, gh, cells, xs, ys } = this;
    const cx = clamp(Math.floor(x / cs), 0, gw - 1), cy = clamp(Math.floor(y / cs), 0, gh - 1);
    let best = -1, bd = Infinity;
    const maxR = Math.max(gw, gh);
    for (let r = 0; r <= maxR; r++) {
      if (best >= 0 && r > 0) { const lim = (r - 1) * cs; if (lim * lim > bd) break; }
      for (let yy = cy - r; yy <= cy + r; yy++) {
        if (yy < 0 || yy >= gh) continue;
        const edgeRow = yy === cy - r || yy === cy + r, stepX = edgeRow ? 1 : Math.max(1, 2 * r);
        for (let xx = cx - r; xx <= cx + r; xx += stepX) {
          if (xx < 0 || xx >= gw) continue;
          const cell = cells[yy * gw + xx];
          for (let k = 0; k < cell.length; k++) {
            const j = cell[k], dx = xs[j] - x, dy = ys[j] - y, dd = dx * dx + dy * dy;
            if (dd < bd) { bd = dd; best = j; }
          }
        }
      }
    }
    return best;
  }
}
