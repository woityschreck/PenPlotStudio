// Greedy "sketch" engine: from the darkest point, try candidate strokes and keep the darkest one.
// The candidate shape is chosen by p.candidate.
import { Field, blur, sobel, makeNoise, clamp } from './util.js';
import { Ink, superformula } from './helpers.js';

const TAU = Math.PI * 2;

export function sketch(field, p, R, progress) {
  const f = new Field(Float32Array.from(field.d), field.w, field.h), { w, h } = f;
  const ink = new Ink(f, p.brush, p.lighten);
  const type = p.candidate || 'line';
  const curv = p.curvature ?? 0.5;
  const maxTurn = ((p.maxTurn ?? 180) * Math.PI) / 180;
  const minLen = Math.min(p.minLen, p.maxLen), maxLen = Math.max(p.minLen, p.maxLen);

  let gx = null, gy = null, mag = null, maxMag = 1e-9;
  if (type === 'sobel') {
    ({ gx, gy, mag } = sobel(blur(field.d, w, h, 1.5), w, h));
    for (let i = 0; i < mag.length; i++) if (mag[i] > maxMag) maxMag = mag[i];
  }
  const noise = type === 'flow' ? makeNoise(p.seed || 1) : null;
  const nf = 1 / Math.max(1, p.noiseSize || 60);
  const inside = (pts) => { for (let k = 0; k < pts.length; k += 2) if (pts[k] < 0 || pts[k + 1] < 0 || pts[k] >= w || pts[k + 1] >= h) return false; return true; };

  // Returns candidate points (excluding the start point) or null.
  const candidate = (x, y, heading, segs) => {
    let ang;
    if (p.angles === 'ortho') ang = Math.floor(R() * 4) * (Math.PI / 2);
    else if (p.angles === 'diag') ang = Math.floor(R() * 8) * (Math.PI / 4);
    else ang = segs > 0 && maxTurn < Math.PI ? heading + (R() * 2 - 1) * maxTurn : R() * TAU;
    const len = minLen + R() * (maxLen - minLen);
    let c = Math.cos(ang), s = Math.sin(ang);
    const pts = [];
    switch (type) {
      case 'sobel': {
        const i = clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1);
        if (mag[i] > maxMag * 0.03) {
          const a = Math.atan2(gy[i], gx[i]) + Math.PI / 2 + (R() - 0.5) * 0.35 + (R() < 0.5 ? Math.PI : 0);
          c = Math.cos(a); s = Math.sin(a);
        }
        pts.push(x + c * len, y + s * len);
        break;
      }
      case 'quad': {
        const ex = x + c * len, ey = y + s * len, b = (R() * 2 - 1) * len * curv;
        const cx = (x + ex) / 2 - s * b, cy = (y + ey) / 2 + c * b, n = Math.max(3, Math.ceil(len / 2));
        for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; pts.push(u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey); }
        break;
      }
      case 'cubic': {
        const ex = x + c * len, ey = y + s * len, b1 = (R() * 2 - 1) * len * curv, b2 = (R() * 2 - 1) * len * curv;
        const c1x = x + (c * len) / 3 - s * b1, c1y = y + (s * len) / 3 + c * b1;
        const c2x = x + (2 * c * len) / 3 - s * b2, c2y = y + (2 * s * len) / 3 + c * b2;
        const n = Math.max(4, Math.ceil(len / 2));
        for (let k = 1; k <= n; k++) {
          const t = k / n, u = 1 - t, a = u * u * u, bb = 3 * u * u * t, cc = 3 * u * t * t, d = t * t * t;
          pts.push(a * x + bb * c1x + cc * c2x + d * ex, a * y + bb * c1y + cc * c2y + d * ey);
        }
        break;
      }
      case 'catmull': {
        // spline through start, two jittered intermediate points and the end
        const P = [[x - c * len / 3, y - s * len / 3], [x, y]];
        for (let k = 1; k <= 3; k++) {
          const j = (R() * 2 - 1) * len * curv * 0.35;
          P.push([x + (c * len * k) / 3 - s * j, y + (s * len * k) / 3 + c * j]);
        }
        P.push([x + c * len * 4 / 3, y + s * len * 4 / 3]);
        const n = Math.max(2, Math.ceil(len / 6));
        for (let seg = 1; seg < P.length - 2; seg++) {
          const [p0, p1, p2, p3] = [P[seg - 1], P[seg], P[seg + 1], P[seg + 2]];
          for (let k = 1; k <= n; k++) {
            const t = k / n, t2 = t * t, t3 = t2 * t;
            const f0 = -0.5 * t3 + t2 - 0.5 * t, f1 = 1.5 * t3 - 2.5 * t2 + 1, f2 = -1.5 * t3 + 2 * t2 + 0.5 * t, f3 = 0.5 * t3 - 0.5 * t2;
            pts.push(f0 * p0[0] + f1 * p1[0] + f2 * p2[0] + f3 * p3[0], f0 * p0[1] + f1 * p1[1] + f2 * p2[1] + f3 * p3[1]);
          }
        }
        break;
      }
      case 'sweep': {
        const turn = (R() * 2 - 1) * curv * Math.PI, n = Math.max(4, Math.ceil(len / 2));
        let px = x, py = y;
        for (let k = 1; k <= n; k++) { const a = ang + (turn * k) / n; px += (Math.cos(a) * len) / n; py += (Math.sin(a) * len) / n; pts.push(px, py); }
        break;
      }
      case 'wave': {
        const cycles = 1 + Math.floor(R() * 3), amp = len * 0.15 * Math.max(0.1, curv), n = Math.max(6, Math.ceil(len));
        for (let k = 1; k <= n; k++) { const t = k / n, o = Math.sin(t * cycles * TAU) * amp; pts.push(x + c * len * t - s * o, y + s * len * t + c * o); }
        break;
      }
      case 'flow': {
        const n = Math.max(4, Math.ceil(len / 2)), st = len / n, flip = R() < 0.5 ? Math.PI : 0;
        let px = x, py = y;
        for (let k = 0; k < n; k++) { const a = noise(px * nf, py * nf) * TAU * 2 + flip; px += Math.cos(a) * st; py += Math.sin(a) * st; pts.push(px, py); }
        break;
      }
      case 'superformula': {
        const rot = R() * TAU, m = p.sfM, n = 48, rs = [];
        let mx = 1e-9;
        for (let k = 0; k <= n; k++) { const v = superformula((k / n) * TAU, m, p.sfN1, p.sfN2, p.sfN3); rs.push(v); if (v > mx) mx = v; }
        const r = len / 2 / mx;
        const ox = x - Math.cos(rot) * rs[0] * r, oy = y - Math.sin(rot) * rs[0] * r;
        for (let k = 1; k <= n; k++) {
          const phi = (k / n) * TAU;
          pts.push(ox + Math.cos(phi + rot) * rs[k] * r, oy + Math.sin(phi + rot) * rs[k] * r);
        }
        break;
      }
      default: pts.push(x + c * len, y + s * len);
    }
    return inside(pts) ? pts : null;
  };

  const paths = [];
  let cur = null, x = 0, y = 0, segs = 0, heading = 0;
  const finish = () => { if (cur && cur.length >= 4) paths.push(cur); cur = null; };
  for (let i = 0; i < p.maxLines; i++) {
    if (!cur) {
      const [dx, dy, dv] = ink.grid.darkest();
      if (dv < p.stop || dv <= 0) break;
      x = dx + 0.5; y = dy + 0.5; cur = [x, y]; segs = 0; heading = R() * TAU;
    }
    let best = null, bestScore = -1;
    for (let t = 0; t < p.tests; t++) {
      const pts = candidate(x, y, heading, segs);
      if (!pts) continue;
      const sc = ink.score([x, y, ...pts]);
      if (sc > bestScore) { bestScore = sc; best = pts; }
    }
    if (!best || bestScore < p.stop) {
      if (segs === 0) ink.grid.sub(Math.floor(y) * w + Math.floor(x), 1);
      finish();
      continue;
    }
    ink.mark([x, y, ...best]);
    cur.push(...best);
    const L = best.length;
    const px = L > 2 ? best[L - 4] : x, py = L > 2 ? best[L - 3] : y;
    heading = Math.atan2(best[L - 1] - py, best[L - 2] - px);
    x = best[L - 2]; y = best[L - 1]; segs++;
    if (segs >= p.maxSegs || type === 'superformula') finish();
    if ((i & 255) === 0) progress(i / p.maxLines, `Sketching ${i}`);
  }
  finish();
  return paths;
}
