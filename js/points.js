// Point-based geometry: weighted Voronoi stippling, Delaunay triangulation, TSP tour, spanning tree.
import { PointGrid, DynGrid } from './util.js';

// Weighted Lloyd relaxation (Secord-style stippling). Returns point coords and mean darkness of each cell.
export function stipple(field, n, iters, gamma, R, progress) {
  const { w, h, d } = field;
  const W = new Float32Array(w * h);
  let maxW = 0;
  for (let i = 0; i < W.length; i++) {
    const v = d[i] > 0.002 ? Math.pow(d[i], gamma) : 0;
    W[i] = v; if (v > maxW) maxW = v;
  }
  if (maxW <= 0 || n < 1) return { xs: new Float32Array(0), ys: new Float32Array(0), dens: new Float32Array(0), n: 0 };

  let xs = new Float32Array(n), ys = new Float32Array(n), k = 0, tries = 0;
  while (k < n && tries < n * 400) {
    const x = R() * w, y = R() * h;
    if (R() * maxW < W[Math.floor(y) * w + Math.floor(x)]) { xs[k] = x; ys[k] = y; k++; }
    tries++;
  }
  n = k; xs = xs.subarray(0, n); ys = ys.subarray(0, n);
  const dens = new Float32Array(n);
  for (let j = 0; j < n; j++) dens[j] = field.at(xs[j], ys[j]);

  const sx = new Float64Array(n), sy = new Float64Array(n), sw = new Float64Array(n), sd = new Float64Array(n), cnt = new Int32Array(n);
  for (let it = 0; it < iters; it++) {
    const g = new PointGrid(xs, ys, n, w, h, Math.max(2, Math.sqrt((w * h) / n)));
    sx.fill(0); sy.fill(0); sw.fill(0); sd.fill(0); cnt.fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = W[y * w + x];
        if (v <= 0) continue;
        const j = g.nearest(x + 0.5, y + 0.5);
        sw[j] += v; sx[j] += v * (x + 0.5); sy[j] += v * (y + 0.5); sd[j] += d[y * w + x]; cnt[j]++;
      }
      if ((y & 31) === 0) progress((it + y / h) / iters, `Relaxing points ${it + 1}/${iters}`);
    }
    for (let j = 0; j < n; j++) {
      if (sw[j] > 0) { xs[j] = sx[j] / sw[j]; ys[j] = sy[j] / sw[j]; dens[j] = sd[j] / cnt[j]; }
      else { // dead cell: respawn somewhere dark
        for (let t = 0; t < 50; t++) {
          const x = R() * w, y = R() * h;
          if (R() * maxW < W[Math.floor(y) * w + Math.floor(x)]) { xs[j] = x; ys[j] = y; break; }
        }
      }
    }
  }
  return { xs, ys, dens, n };
}

// Bowyer–Watson with x-sorted insertion (Bourke). Returns flat triangle index triples into xs/ys.
export function delaunay(px, py, n) {
  if (n < 3) return new Int32Array(0);
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => px[a] - px[b]);
  const X = new Float64Array(n + 3), Y = new Float64Array(n + 3);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let k = 0; k < n; k++) {
    X[k] = px[order[k]]; Y[k] = py[order[k]];
    if (X[k] < minX) minX = X[k]; if (X[k] > maxX) maxX = X[k];
    if (Y[k] < minY) minY = Y[k]; if (Y[k] > maxY) maxY = Y[k];
  }
  const dmax = Math.max(maxX - minX, maxY - minY, 1), mx = (minX + maxX) / 2, my = (minY + maxY) / 2;
  X[n] = mx - 1e5 * dmax; Y[n] = my - dmax;
  X[n + 1] = mx; Y[n + 1] = my + 1e5 * dmax;
  X[n + 2] = mx + 1e5 * dmax; Y[n + 2] = my - dmax;

  const tri = (a, b, c) => {
    const ax = X[a], ay = Y[a], bx = X[b], by = Y[b], cx = X[c], cy = Y[c];
    const dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(dd) < 1e-12) return { a, b, c, x: (ax + bx + cx) / 3, y: (ay + by + cy) / 3, r2: Infinity };
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / dd;
    const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / dd;
    return { a, b, c, x: ux, y: uy, r2: (ax - ux) ** 2 + (ay - uy) ** 2 };
  };

  const open = [tri(n, n + 1, n + 2)], closed = [];
  const edgeCount = new Map();
  for (let i = 0; i < n; i++) {
    const x = X[i], y = Y[i];
    edgeCount.clear();
    for (let t = open.length - 1; t >= 0; t--) {
      const T = open[t], dx = x - T.x;
      if (dx > 0 && dx * dx > T.r2) {
        closed.push(T); open[t] = open[open.length - 1]; open.pop(); continue;
      }
      const dy = y - T.y;
      if (dx * dx + dy * dy < T.r2) {
        for (const [p, q] of [[T.a, T.b], [T.b, T.c], [T.c, T.a]]) {
          const key = p < q ? p * 1048576 + q : q * 1048576 + p;
          edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
        }
        open[t] = open[open.length - 1]; open.pop();
      }
    }
    for (const [key, c] of edgeCount) {
      if (c !== 1) continue;
      open.push(tri(Math.floor(key / 1048576), key % 1048576, i));
    }
  }
  const all = closed.concat(open), out = [];
  for (const T of all) {
    if (T.a >= n || T.b >= n || T.c >= n) continue;
    out.push(order[T.a], order[T.b], order[T.c]);
  }
  return Int32Array.from(out);
}

export function triangleEdges(tris) {
  const seen = new Set(), edges = [];
  for (let t = 0; t < tris.length; t += 3) {
    for (const [p, q] of [[tris[t], tris[t + 1]], [tris[t + 1], tris[t + 2]], [tris[t + 2], tris[t]]]) {
      const a = Math.min(p, q), b = Math.max(p, q), key = a * 1048576 + b;
      if (!seen.has(key)) { seen.add(key); edges.push(a, b); }
    }
  }
  return edges;
}

export function circumcenter(xs, ys, a, b, c) {
  const ax = xs[a], ay = ys[a], bx = xs[b], by = ys[b], cx = xs[c], cy = ys[c];
  const dd = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(dd) < 1e-12) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  return [(a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / dd, (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / dd];
}

// Liang–Barsky segment clip to [0,w]x[0,h].
export function clipSegment(x0, y0, x1, y1, w, h) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const p = [-dx, dx, -dy, dy], q = [x0, w - x0, y0, h - y0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return null; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
    else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

export function voronoiEdges(xs, ys, tris, w, h) {
  const edgeTris = new Map();
  const nt = tris.length / 3;
  const cc = [];
  for (let t = 0; t < nt; t++) {
    cc.push(circumcenter(xs, ys, tris[3 * t], tris[3 * t + 1], tris[3 * t + 2]));
    for (let e = 0; e < 3; e++) {
      const p = tris[3 * t + e], q = tris[3 * t + ((e + 1) % 3)];
      const key = Math.min(p, q) * 1048576 + Math.max(p, q);
      const list = edgeTris.get(key);
      if (list) list.push(t); else edgeTris.set(key, [t]);
    }
  }
  const paths = [];
  for (const list of edgeTris.values()) {
    if (list.length !== 2) continue;
    const A = cc[list[0]], B = cc[list[1]];
    if (!A || !B) continue;
    const s = clipSegment(A[0], A[1], B[0], B[1], w, h);
    if (s) paths.push(s);
  }
  return paths;
}

export function spanningTree(xs, ys, n, tris) {
  const edges = triangleEdges(tris), m = edges.length / 2;
  const idx = Array.from({ length: m }, (_, i) => i);
  const len = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const a = edges[2 * i], b = edges[2 * i + 1];
    len[i] = (xs[a] - xs[b]) ** 2 + (ys[a] - ys[b]) ** 2;
  }
  idx.sort((p, q) => len[p] - len[q]);
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (v) => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };
  const paths = [];
  for (const i of idx) {
    const a = edges[2 * i], b = edges[2 * i + 1], ra = find(a), rb = find(b);
    if (ra === rb) continue;
    parent[ra] = rb;
    paths.push([xs[a], ys[a], xs[b], ys[b]]);
  }
  return paths;
}

// Greedy nearest-neighbour tour, then 2-opt with neighbour lists under a time budget.
export function tspTour(xs, ys, n, w, h, seconds, progress) {
  if (n === 0) return new Int32Array(0);
  const g = new DynGrid(xs, ys, n, w, h);
  const tour = new Int32Array(n);
  let cur = g.nearest(0, 0);
  for (let k = 0; k < n; k++) {
    tour[k] = cur; g.remove(cur);
    if (k < n - 1) cur = g.nearest(xs[cur], ys[cur]);
  }
  if (seconds <= 0 || n < 5) return tour;

  const K = 8, neigh = new Int32Array(n * K).fill(-1);
  const pg = new PointGrid(xs, ys, n, w, h, Math.max(1, Math.sqrt((w * h) / n) * 1.5));
  const cand = [];
  for (let i = 0; i < n; i++) {
    pg.around(xs[i], ys[i], cand);
    const ds = cand.filter((j) => j !== i).map((j) => [j, (xs[j] - xs[i]) ** 2 + (ys[j] - ys[i]) ** 2]);
    ds.sort((a, b) => a[1] - b[1]);
    for (let k = 0; k < Math.min(K, ds.length); k++) neigh[i * K + k] = ds[k][0];
  }
  const pos = new Int32Array(n);
  for (let k = 0; k < n; k++) pos[tour[k]] = k;
  const dist = (a, b) => Math.hypot(xs[a] - xs[b], ys[a] - ys[b]);
  const reverse = (i, j) => {
    while (i < j) {
      const t = tour[i]; tour[i] = tour[j]; tour[j] = t;
      pos[tour[i]] = i; pos[tour[j]] = j; i++; j--;
    }
  };
  const t0 = performance.now(), limit = seconds * 1000;
  let improved = true, pass = 0;
  while (improved && performance.now() - t0 < limit) {
    improved = false; pass++;
    for (let i = 0; i < n - 1; i++) {
      const a = tour[i], b = tour[i + 1];
      const dab = dist(a, b);
      for (let k = 0; k < K; k++) {
        const c = neigh[a * K + k];
        if (c < 0) break;
        const dac = dist(a, c);
        if (dac >= dab) break;
        const j = pos[c];
        if (j >= n - 1 || j === i || j === i + 1) continue;
        const d = tour[j + 1];
        const delta = dac + dist(b, d) - dab - dist(c, d);
        if (delta < -1e-7) {
          if (i < j) reverse(i + 1, j); else reverse(j + 1, i);
          improved = true;
          break;
        }
      }
      if ((i & 1023) === 0) {
        progress(Math.min(0.99, (performance.now() - t0) / limit), `Optimising tour (pass ${pass})`);
        if (performance.now() - t0 > limit) break;
      }
    }
  }
  return tour;
}
