// Generative styles that need no photo (they may optionally use the image): harmonograph, spirograph/guilloche,
// phyllotaxis, truchet tiles. All sizes in processing pixels; the drawing area is w × h.
import { circlePath } from './helpers.js';
import { makeNoise, clamp } from './util.js';

const TAU = Math.PI * 2;

// Damped double pendulum in x and y – one continuous line.
function harmonograph(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, cx = w / 2, cy = h / 2, A = (Math.min(w, h) / 2) * 0.47 * (p.scale / 100);
  const ph = (x) => (x * Math.PI) / 180;
  const T = p.duration, dt = Math.max(0.002, T / (p.samples || 40000)), out = [];
  for (let t = 0; t <= T; t += dt) {
    const d = Math.exp(-p.damping * t);
    const x = A * d * (Math.sin(p.f1 * t + ph(p.p1)) + Math.sin(p.f2 * t + ph(p.p2)));
    const y = A * d * (Math.sin(p.f3 * t + ph(p.p3)) + Math.sin(p.f4 * t));
    out.push(cx + x, cy + y);
  }
  progress(1, 'Harmonograph');
  return [out];
}

// Hypotrochoid rosettes, several rotated copies (guilloche).
function spirograph(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, cx = w / 2, cy = h / 2, paths = [];
  const Rr = p.bigR, r = p.smallR, d = p.pen;
  const k = (Rr - r) / r;
  const maxExt = Math.abs(Rr - r) + Math.abs(d);
  const S = ((Math.min(w, h) / 2) * 0.95 * (p.scale / 100)) / Math.max(1e-6, maxExt);
  // number of turns until the curve closes: r / gcd(R, r) for integer radii
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const turns = Math.min(40, Math.round(r) / gcd(Math.round(Rr), Math.round(r)) || 1);  // laps until the curve closes (capped)
  for (let c = 0; c < p.copies; c++) {
    const rot = (c / p.copies) * (TAU / Math.max(1, Math.round(Rr / gcd(Math.round(Rr), Math.round(r))))), out = [];
    const steps = Math.ceil(turns * 720);
    const scaleC = 1 - c * p.shrink;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * turns * TAU;
      const x = (Rr - r) * Math.cos(t) + d * Math.cos(k * t), y = (Rr - r) * Math.sin(t) - d * Math.sin(k * t);
      const xr = x * Math.cos(rot) - y * Math.sin(rot), yr = x * Math.sin(rot) + y * Math.cos(rot);
      out.push(cx + xr * S * scaleC, cy + yr * S * scaleC);
    }
    paths.push(out);
    progress((c + 1) / p.copies, 'Spirograph');
  }
  return paths;
}

// Golden-angle spiral of dots; with an image the dot size follows its darkness.
function phyllotaxis(field, p, R, progress) {
  const { w, h } = field, cx = w / 2, cy = h / 2, paths = [];
  const maxR = (Math.min(w, h) / 2) * 0.97 * (p.scale / 100), c = maxR / Math.sqrt(p.count);
  const golden = (p.angle * Math.PI) / 180;
  for (let n = 1; n <= p.count; n++) {
    const r = c * Math.sqrt(n), a = n * golden, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (!field.inside(x, y)) continue;
    const t = p.useImage ? field.sample(x, y) : n / p.count;
    if (p.useImage && t < 0.04) continue;
    const rad = p.rMin + (p.rMax - p.rMin) * Math.min(1, Math.max(0, t));
    if (rad < 0.3) { paths.push([x, y]); continue; }
    paths.push(circlePath(x, y, rad));
    if (p.filled) for (let rr = rad - Math.max(0.5, p.penPx) * 0.9; rr > p.penPx * 0.5; rr -= Math.max(0.5, p.penPx) * 0.9) paths.push(circlePath(x, y, rr));
  }
  progress(1, 'Phyllotaxis');
  return paths;
}

// Truchet tiles: two quarter arcs per tile, orientation random (or driven by image darkness).
function truchet(field, p, R, progress) {
  if (p.penIndex > 0 && !p.useImage) return [];
  const { w, h } = field, s = Math.max(2, p.tile), paths = [];
  const nx = Math.ceil(w / s), ny = Math.ceil(h / s);
  const arc = (cx, cy, a0) => { const o = []; for (let k = 0; k <= 10; k++) { const t = a0 + (k / 10) * (Math.PI / 2); o.push(cx + Math.cos(t) * s / 2, cy + Math.sin(t) * s / 2); } return o; };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = i * s, y = j * s;
    const d = p.useImage ? field.sample(x + s / 2, y + s / 2) : 0.5;
    if (p.useImage && d < 0.05) continue;
    const flip = p.useImage ? d > 0.5 === ((i + j) % 2 === 0) : R() < 0.5;
    if (p.shape === 'lines') { paths.push(flip ? [x, y, x + s, y + s] : [x + s, y, x, y + s]); continue; }
    if (flip) paths.push(arc(x, y, 0), arc(x + s, y + s, Math.PI));
    else paths.push(arc(x + s, y, Math.PI / 2), arc(x, y + s, -Math.PI / 2));
    if (p.double) {                                                    // second, inner arc pair
      const inner = (cx, cy, a0) => { const o = []; for (let k = 0; k <= 10; k++) { const t = a0 + (k / 10) * (Math.PI / 2); o.push(cx + Math.cos(t) * s * 0.3, cy + Math.sin(t) * s * 0.3); } return o; };
      if (flip) paths.push(inner(x, y, 0), inner(x + s, y + s, Math.PI)); else paths.push(inner(x + s, y, Math.PI / 2), inner(x, y + s, -Math.PI / 2));
    }
  }
  progress(1, 'Truchet');
  return paths;
}

// ---------------------------------------------------------------------------------------------

const centreScale = (field, pct) => ({ cx: field.w / 2, cy: field.h / 2, A: (Math.min(field.w, field.h) / 2) * 0.95 * (pct / 100) });

// Rose curves r = cos(n/d · θ); several nested copies.
function roseCurves(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { cx, cy, A } = centreScale(field, p.scale), paths = [];
  const n = Math.round(p.n), d = Math.round(p.d), k = n / d;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a), g = gcd(n, d), nn = n / g, dd = d / g;
  const period = (nn % 2 && dd % 2 ? Math.PI : TAU) * dd;
  for (let c = 0; c < p.copies; c++) {
    const sc = A * (1 - c * p.step), rot = c * ((p.twist * Math.PI) / 180), out = [];
    if (sc <= 0) break;
    const steps = Math.ceil(800 * dd);
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * period, r = Math.cos(k * t) * sc;
      out.push(cx + r * Math.cos(t + rot), cy + r * Math.sin(t + rot));
    }
    paths.push(out);
  }
  progress(1, 'Rose curves');
  return paths;
}

// Two or three sets of concentric circles with offset centres → moiré interference.
function moireCircles(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, paths = [], sp = Math.max(0.5, p.spacing), maxR = Math.hypot(w, h);
  const centres = [[w / 2 - p.offset / 2, h / 2], [w / 2 + p.offset / 2, h / 2]];
  if (+p.sets === 3) centres.push([w / 2, h / 2 - p.offset * 0.866]);
  for (const [cx, cy] of centres) for (let r = sp; r < maxR; r += sp) paths.push(circlePath(cx, cy, r));
  progress(1, 'Moiré');
  return paths;
}

// Long streamlines through a smooth noise field, evenly separated.
function noiseFlow(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, noise = makeNoise(p.seed || 1), nf = 1 / Math.max(1, p.noiseSize);
  const sep = Math.max(0.5, p.separation), cs = sep, gw = Math.ceil(w / cs) + 1, gh = Math.ceil(h / cs) + 1;
  const cells = Array.from({ length: gw * gh }, () => []);
  const angle = (x, y) => noise(x * nf, y * nf) * TAU * p.swirl;
  const free = (x, y, id, idx) => {
    const ix = Math.floor(x / cs), iy = Math.floor(y / cs);
    for (let j = Math.max(0, iy - 1); j <= Math.min(gh - 1, iy + 1); j++) for (let i = Math.max(0, ix - 1); i <= Math.min(gw - 1, ix + 1); i++)
      for (const q of cells[j * gw + i]) { if (q[2] === id && Math.abs(q[3] - idx) < 2 * sep / step + 2) continue; if ((q[0] - x) ** 2 + (q[1] - y) ** 2 < sep * sep * 0.81) return false; }
    return true;
  };
  const add = (x, y, id, idx) => cells[clamp(Math.floor(y / cs), 0, gh - 1) * gw + clamp(Math.floor(x / cs), 0, gw - 1)].push([x, y, id, idx]);
  const paths = [], step = Math.max(0.3, p.step), maxSteps = Math.ceil(p.maxLen / step);
  for (let s = 0; s < p.seeds; s++) {
    const sx = R() * w, sy = R() * h;
    if (!free(sx, sy, -1, 0)) continue;
    const id = s + 1, halves = [];
    for (const sign of [1, -1]) {
      const pts = []; let x = sx, y = sy;
      for (let k = 1; k < maxSteps / 2; k++) {
        const a = angle(x, y), nx = x + Math.cos(a) * step * sign, ny = y + Math.sin(a) * step * sign;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || !free(nx, ny, id, k * sign)) break;
        pts.push(nx, ny); add(nx, ny, id, k * sign); x = nx; y = ny;
      }
      halves.push(pts);
    }
    add(sx, sy, id, 0);
    const line = [];
    for (let k = halves[1].length - 2; k >= 0; k -= 2) line.push(halves[1][k], halves[1][k + 1]);
    line.push(sx, sy, ...halves[0]);
    if ((line.length / 2) * step >= p.minLen && line.length >= 4) paths.push(line);
    if ((s & 1023) === 0) progress(s / p.seeds, `Noise flow (${paths.length})`);
  }
  return paths;
}

// Stacked profile lines, peaks strongest in the middle, hidden-line removal.
function noiseRidges(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, noise = makeNoise(p.seed || 1), nf = 1 / Math.max(1, p.noiseSize), paths = [];
  const sp = Math.max(0.5, p.spacing), top = Math.min(p.amp, h * 0.6), step = 0.5, n = Math.ceil(w / step) + 1;
  const horizon = new Float32Array(n).fill(Infinity), rows = Math.max(1, Math.floor((h - top) / sp));
  for (let r = rows; r >= 0; r--) {
    const by = top + r * sp, cur = [];
    let seg = null;
    for (let i = 0; i < n; i++) {
      const x = Math.min(w - 0.01, i * step), env = Math.exp(-(((x - w / 2) / Math.max(1, (w * p.width) / 2)) ** 2) * 2);
      const v = Math.pow(noise(x * nf, by * nf * 1.7 + 3), p.sharpness);
      const y = by - v * env * p.amp;
      const vis = !p.hidden || y <= horizon[i] + 0.2;
      if (y < horizon[i]) horizon[i] = y;
      if (vis && y >= 0) (seg || (seg = [])).push(x, y);
      else if (seg) { if (seg.length >= 4) cur.push(seg); seg = null; }
    }
    if (seg && seg.length >= 4) cur.push(seg);
    paths.push(...cur);
    if ((r & 15) === 0) progress(1 - r / rows, 'Ridges');
  }
  return paths;
}

// Perfect maze (recursive backtracker) – walls as lines; optional solution path.
function maze(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, s = Math.max(2, p.cell), nx = Math.max(2, Math.floor(w / s)), ny = Math.max(2, Math.floor(h / s));
  const ox = (w - nx * s) / 2, oy = (h - ny * s) / 2;
  const right = new Uint8Array(nx * ny).fill(1), down = new Uint8Array(nx * ny).fill(1), seen = new Uint8Array(nx * ny);
  const parent = new Int32Array(nx * ny).fill(-1), stack = [0];
  seen[0] = 1;
  while (stack.length) {
    const c = stack[stack.length - 1], x = c % nx, y = (c - x) / nx, opts = [];
    if (x > 0 && !seen[c - 1]) opts.push(c - 1);
    if (x < nx - 1 && !seen[c + 1]) opts.push(c + 1);
    if (y > 0 && !seen[c - nx]) opts.push(c - nx);
    if (y < ny - 1 && !seen[c + nx]) opts.push(c + nx);
    if (!opts.length) { stack.pop(); continue; }
    const nb = opts[Math.floor(R() * opts.length)];
    if (nb === c + 1) right[c] = 0; else if (nb === c - 1) right[nb] = 0; else if (nb === c + nx) down[c] = 0; else down[nb] = 0;
    seen[nb] = 1; parent[nb] = c; stack.push(nb);
  }
  const paths = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const c = y * nx + x, X = ox + x * s, Y = oy + y * s;
    if (right[c] && x < nx - 1) paths.push([X + s, Y, X + s, Y + s]);
    if (down[c] && y < ny - 1) paths.push([X, Y + s, X + s, Y + s]);
  }
  // outer wall with the entrance top-left and the exit bottom-right
  paths.push([ox + s, oy, ox + nx * s, oy, ox + nx * s, oy + ny * s], [ox + (nx - 1) * s, oy + ny * s, ox, oy + ny * s, ox, oy]);
  if (p.solution) {
    const sol = [];
    for (let c = nx * ny - 1; c >= 0; c = parent[c]) { const x = c % nx, y = (c - x) / nx; sol.push(ox + (x + 0.5) * s, oy + (y + 0.5) * s); if (c === 0) break; }
    paths.push(sol);
  }
  progress(1, 'Maze');
  return paths;
}

// Random rectangle subdivision; each tile hatched in its own direction and density.
function subdivision(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, paths = [], pen = Math.max(0.5, p.penPx), min = Math.max(2, p.minSize);
  const hatch = (x0, y0, x1, y1) => {
    paths.push([x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]);
    const density = p.useImage ? field.sample((x0 + x1) / 2, (y0 + y1) / 2) : R() < p.empty ? 0 : 0.15 + R() * 0.85;
    if (density < 0.05) return;
    const sp = pen / clamp(density * p.density, 0.05, 1), dir = Math.floor(R() * 4), out = [];
    if (dir < 2) {                                                  // horizontal / vertical
      const horiz = dir === 0, a0 = horiz ? y0 : x0, a1 = horiz ? y1 : x1;
      let k = 0;
      for (let a = a0 + sp / 2; a < a1; a += sp, k++) out.push(...(horiz ? (k % 2 ? [x1, a, x0, a] : [x0, a, x1, a]) : (k % 2 ? [a, y1, a, y0] : [a, y0, a, y1])));
    } else {                                                        // diagonal, clipped to the tile
      const W = x1 - x0, H = y1 - y0, step = sp * Math.SQRT2;
      let k = 0;
      for (let t = step / 2; t < W + H; t += step, k++) {
        let ax = x0 + Math.min(t, W), ay = y0 + Math.max(0, t - W), bx = x0 + Math.max(0, t - H), by = y0 + Math.min(t, H);
        if (dir === 3) { ax = x1 - (ax - x0); bx = x1 - (bx - x0); }
        out.push(...(k % 2 ? [bx, by, ax, ay] : [ax, ay, bx, by]));
      }
    }
    if (out.length >= 4) paths.push(out);
  };
  const rec = (x0, y0, x1, y1, depth) => {
    const W = x1 - x0, H = y1 - y0;
    if (depth >= p.depth || (W < 2 * min && H < 2 * min) || (depth > 1 && R() < p.stopChance)) { hatch(x0, y0, x1, y1); return; }
    const vertical = W > H ? R() < 0.75 : R() < 0.25;
    if (vertical && W >= 2 * min) { const m = x0 + min + R() * (W - 2 * min); rec(x0, y0, m, y1, depth + 1); rec(m, y0, x1, y1, depth + 1); }
    else if (H >= 2 * min) { const m = y0 + min + R() * (H - 2 * min); rec(x0, y0, x1, m, depth + 1); rec(x0, m, x1, y1, depth + 1); }
    else if (W >= 2 * min) { const m = x0 + min + R() * (W - 2 * min); rec(x0, y0, m, y1, depth + 1); rec(m, y0, x1, y1, depth + 1); }
    else hatch(x0, y0, x1, y1);
  };
  rec(0.01, 0.01, w - 0.01, h - 0.01, 0);
  progress(1, 'Subdivision');
  return paths;
}

// L-system fractals, scaled to fit the drawing area.
const LSYS = {
  koch: { axiom: 'F--F--F', rules: { F: 'F+F--F+F' }, angle: 60, max: 6 },
  dragon: { axiom: 'FX', rules: { X: 'X+YF+', Y: '-FX-Y' }, angle: 90, max: 15 },
  sierpinski: { axiom: 'A', rules: { A: 'B-A-B', B: 'A+B+A' }, angle: 60, max: 9, draw: 'AB' },
  gosper: { axiom: 'A', rules: { A: 'A-B--B+A++AA+B-', B: '+A-BB--B-A++A+B' }, angle: 60, max: 5, draw: 'AB' },
  plant: { axiom: 'X', rules: { X: 'F+[[X]-X]-F[-FX]+X', F: 'FF' }, angle: 25, max: 7, start: -90 },
};
function lsystem(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const sys = LSYS[p.system] || LSYS.koch, iters = Math.min(Math.round(p.iterations), sys.max);
  let str = sys.axiom;
  for (let i = 0; i < iters && str.length < 2e6; i++) { let next = ''; for (const ch of str) next += sys.rules[ch] ?? ch; str = next; }
  const drawCh = sys.draw || 'F', da = (sys.angle * Math.PI) / 180, raw = [], st = [];
  let x = 0, y = 0, a = ((sys.start || 0) * Math.PI) / 180, cur = [0, 0];
  for (const ch of str) {
    if (drawCh.includes(ch)) { x += Math.cos(a); y += Math.sin(a); cur.push(x, y); }
    else if (ch === '+') a += da;
    else if (ch === '-') a -= da;
    else if (ch === '[') st.push([x, y, a]);
    else if (ch === ']') { if (cur.length >= 4) raw.push(cur); [x, y, a] = st.pop(); cur = [x, y]; }
  }
  if (cur.length >= 4) raw.push(cur);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const q of raw) for (let k = 0; k < q.length; k += 2) { x0 = Math.min(x0, q[k]); x1 = Math.max(x1, q[k]); y0 = Math.min(y0, q[k + 1]); y1 = Math.max(y1, q[k + 1]); }
  const { w, h } = field, sc = Math.min(w / Math.max(1e-6, x1 - x0), h / Math.max(1e-6, y1 - y0)) * 0.95 * (p.scale / 100);
  const ox = (w - (x1 - x0) * sc) / 2 - x0 * sc, oy = (h - (y1 - y0) * sc) / 2 - y0 * sc;
  progress(1, 'L-system');
  return raw.map((q) => q.map((v, k) => (k % 2 ? oy + v * sc : ox + v * sc)));
}

// Nested polygons, each one's corners slid along the previous one's edges → spiral tunnel.
function polygonTunnel(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { cx, cy, A } = centreScale(field, p.scale), paths = [], n = Math.max(3, Math.round(p.sides)), t = clamp(p.twist, 0.01, 0.49);
  let pts = [];
  for (let k = 0; k < n; k++) { const a = -Math.PI / 2 + (k / n) * TAU; pts.push([cx + Math.cos(a) * A, cy + Math.sin(a) * A]); }
  for (let i = 0; i < p.count; i++) {
    paths.push([...pts.flat(), pts[0][0], pts[0][1]]);
    pts = pts.map((q, k) => { const r = pts[(k + 1) % n]; return [q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]; });
    if (Math.hypot(pts[0][0] - cx, pts[0][1] - cy) < Math.max(0.5, p.penPx)) break;
  }
  progress(1, 'Polygon tunnel');
  return paths;
}

// Random circle packing without an image.
function bubbles(field, p, R, progress) {
  if (p.penIndex > 0) return [];
  const { w, h } = field, paths = [];
  const rMin = Math.max(0.5, Math.min(p.rMin, p.rMax)), rMax = Math.max(rMin, p.rMax), cs = 2 * rMax + p.gap;
  const gw = Math.ceil(w / cs) + 1, gh = Math.ceil(h / cs) + 1, grid = Array.from({ length: gw * gh }, () => []);
  let placed = 0;
  for (let a = 0; a < p.attempts && placed < 20000; a++) {
    const x = R() * w, y = R() * h, r = rMin + (rMax - rMin) * Math.pow(R(), p.sizeBias);
    const gx = Math.floor(x / cs), gy = Math.floor(y / cs);
    let ok = x - r > 0 && y - r > 0 && x + r < w && y + r < h;
    for (let j = Math.max(0, gy - 1); ok && j <= Math.min(gh - 1, gy + 1); j++) for (let i = Math.max(0, gx - 1); ok && i <= Math.min(gw - 1, gx + 1); i++)
      for (const c of grid[j * gw + i]) if (Math.hypot(c[0] - x, c[1] - y) < c[2] + r + p.gap) { ok = false; break; }
    if (!ok) continue;
    grid[gy * gw + gx].push([x, y, r]); placed++;
    paths.push(circlePath(x, y, r));
    if (p.rings) for (let rr = r * 0.62; rr > Math.max(0.6, p.penPx) * 1.2; rr *= 0.62) paths.push(circlePath(x, y, rr));
    if ((a & 4095) === 0) progress(a / p.attempts, `Bubbles (${placed})`);
  }
  return paths;
}

export const GENERATIVE = {
  harmonograph, spirograph, phyllotaxis, truchet,
  roseCurves, moireCircles, noiseFlow, noiseRidges, maze, subdivision, lsystem, polygonTunnel, bubbles,
};
