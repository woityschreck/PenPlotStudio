// Modulated line styles: waves / hatch variants and spirals. Amplitude follows darkness.
import { clamp } from './util.js';
import { lineFrame } from './helpers.js';

const TAU = Math.PI * 2;

// Offset of the wave at phase ph as [along, across] in units of the amplitude.
function waveOffset(shape, ph) {
  switch (shape) {
    case 'square': return [0, Math.sin(ph) >= 0 ? 1 : -1];
    case 'triangle': { const t = (((ph / TAU) % 1) + 1) % 1; return [0, t < 0.5 ? 4 * t - 1 : 3 - 4 * t]; }
    case 'sawtooth': { const t = (((ph / TAU) % 1) + 1) % 1; return [0, 2 * t - 1]; }
    case 'circular': return [Math.cos(ph), Math.sin(ph)];
    default: return [0, Math.sin(ph)];
  }
}

export function waves(field, p, R, progress) {
  const { w, h } = field, paths = [];
  const spacing = Math.max(0.5, p.spacing), step = p.shape === 'circular' ? 0.25 : 0.4;
  const passes = Math.max(1, Math.round(p.passes || 1));
  for (let pass = 0; pass < passes; pass++) {
    const thr = Math.max(p.skip, passes > 1 ? pass / passes * 0.9 : 0);
    const F = lineFrame(w, h, p.angle + pass * (p.angleStep ?? 90) + p.penIndex * p.penAngle);
    let row = 0;
    for (let s = -F.half; s <= F.half; s += spacing, row++) {
      const ox = F.cx + F.nx * s, oy = F.cy + F.ny * s, dir = row % 2 ? -1 : 1;
      let cur = null, phase = 0;
      const flush = () => { if (cur && cur.length >= 4) paths.push(cur); cur = null; };
      for (let tt = -F.half; tt <= F.half; tt += step) {
        const t = tt * dir, bx = ox + F.dx * t, by = oy + F.dy * t;
        if (!field.inside(bx, by)) { flush(); continue; }
        const d = field.sample(bx, by);
        phase += (TAU * step) / Math.max(0.2, p.wlLight + (p.wlDark - p.wlLight) * d);
        if (d < thr || (passes > 1 && d <= thr)) { flush(); continue; }
        const [u, v] = waveOffset(p.shape, phase), a = p.amp * d;
        (cur || (cur = [])).push(clamp(bx + F.dx * u * a * dir + F.nx * v * a, 0, w - 0.001), clamp(by + F.dy * u * a * dir + F.ny * v * a, 0, h - 0.001));
      }
      flush();
      if ((row & 15) === 0) progress((pass + (s + F.half) / (2 * F.half)) / passes, 'Waves');
    }
  }
  return paths;
}

export function spiral(field, p, R, progress) {
  const { w, h } = field, paths = [];
  const cx = (p.cx / 100) * w, cy = (p.cy / 100) * h;
  const maxR = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
  const spacing = Math.max(0.5, p.spacing), shape = p.shape || 'sine';
  let cur = null, phase = 0;
  const flush = () => { if (cur && cur.length >= 4) paths.push(cur); cur = null; };
  const ds = shape === 'circular' ? 0.25 : 0.5;
  const emit = (r, ang) => {
    const bx = cx + Math.cos(ang) * r, by = cy + Math.sin(ang) * r;
    if (!field.inside(bx, by)) { flush(); return; }
    const d = field.sample(bx, by);
    phase += (TAU * ds) / Math.max(0.2, p.wlLight + (p.wlDark - p.wlLight) * d);
    if (d < p.skip) { flush(); return; }
    const [u, v] = waveOffset(shape, phase), a = p.amp * d;
    // radial = across, tangent = along
    const x = bx + Math.cos(ang) * v * a - Math.sin(ang) * u * a, y = by + Math.sin(ang) * v * a + Math.cos(ang) * u * a;
    (cur || (cur = [])).push(clamp(x, 0, w - 0.001), clamp(y, 0, h - 0.001));
  };
  if (p.mode === 'rings') {
    for (let r = spacing; r < maxR; r += spacing) {
      const dA = ds / r;
      for (let a = 0; a <= TAU + dA / 2; a += dA) emit(r, a);
      flush();
      progress(r / maxR, 'Rings');
    }
  } else {
    let theta = 0.5, r = 0, k = 0;
    while (r < maxR) {
      r = (spacing * theta) / TAU;
      emit(r, theta);
      theta += Math.min(0.2, ds / Math.max(r, 0.5));
      if ((++k & 16383) === 0) progress(r / maxR, 'Spiral');
    }
    flush();
  }
  return paths;
}
