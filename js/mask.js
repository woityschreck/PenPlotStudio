// Layer masks and path clipping (shared by the main thread, the worker and the self-test).

// Mask values 0..1 at processing resolution, or null for "whole image".
// m: mask settings; lum: mono darkness (Float32Array W*H); paintAlpha: Uint8ClampedArray RGBA of the painted mask at W×H.
export function computeMaskArray(m, W, H, lum, paintAlpha) {
  if (!m || m.type === 'all') return null;
  const out = new Float32Array(W * H);
  if (m.type === 'tone') {
    const s = Math.max(1e-3, m.soft), lo = Math.min(m.toneMin, m.toneMax), hi = Math.max(m.toneMin, m.toneMax);
    // A range reaching 0 or 1 has no soft edge on that side (otherwise pure black/white would count only half).
    const openLo = lo <= 0, openHi = hi >= 1;
    for (let i = 0; i < out.length; i++) {
      const v = lum[i];
      const a = openLo ? 1 : Math.min(1, Math.max(0, (v - lo) / s + 0.5));
      const b = openHi ? 1 : Math.min(1, Math.max(0, (hi - v) / s + 0.5));
      out[i] = Math.min(a, b);
    }
  } else if (m.type === 'rect' || m.type === 'ellipse') {
    const x0 = (m.x / 100) * W, y0 = (m.y / 100) * H, x1 = x0 + (m.w / 100) * W, y1 = y0 + (m.h / 100) * H;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.max(1, (x1 - x0) / 2), ry = Math.max(1, (y1 - y0) / 2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const px = x + 0.5, py = y + 0.5;
      out[y * W + x] = m.type === 'rect' ? (px >= x0 && px < x1 && py >= y0 && py < y1 ? 1 : 0) : (((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1 ? 1 : 0);
    }
  } else if (m.type === 'paint') {
    if (paintAlpha) for (let i = 0; i < out.length; i++) out[i] = paintAlpha[4 * i + 3] / 255;
  }
  if (m.invert) for (let i = 0; i < out.length; i++) out[i] = 1 - out[i];
  return out;
}

// Split paths wherever inside(x, y) is false. Dots are kept only if inside.
function clipBy(paths, inside) {
  const out = [];
  for (const p of paths) {
    if (p.length === 2) { if (inside(p[0], p[1])) out.push(p); continue; }
    let cur = inside(p[0], p[1]) ? [p[0], p[1]] : null;
    for (let k = 2; k < p.length; k += 2) {
      const x0 = p[k - 2], y0 = p[k - 1], x1 = p[k], y1 = p[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
      for (let s = 1; s <= n; s++) {
        const x = x0 + ((x1 - x0) * s) / n, y = y0 + ((y1 - y0) * s) / n;
        if (inside(x, y)) {
          if (!cur) cur = [x, y];
          else if (s === n) cur.push(x, y);
        } else if (cur) {
          if (s > 1) cur.push(x0 + ((x1 - x0) * (s - 1)) / n, y0 + ((y1 - y0) * (s - 1)) / n);
          if (cur.length >= 4) out.push(cur);
          cur = null;
        }
      }
    }
    if (cur && cur.length >= 4) out.push(cur);
  }
  return out;
}

export function clipToMask(paths, mask, w, h) {
  return clipBy(paths, (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    return ix >= 0 && iy >= 0 && ix < w && iy < h && mask[iy * w + ix] >= 0.5;
  });
}

// Fast path: only paths that actually leave the rectangle are split.
export function clipToRect(paths, w, h) {
  const inside = (x, y) => x >= 0 && y >= 0 && x <= w && y <= h;
  const out = [], bad = [];
  for (const p of paths) {
    let ok = true;
    for (let k = 0; k < p.length; k += 2) if (!(p[k] >= 0 && p[k + 1] >= 0 && p[k] <= w && p[k + 1] <= h)) { ok = false; break; }
    (ok ? out : bad).push(p);
  }
  if (bad.length) for (const p of clipBy(bad, inside)) out.push(p);
  return out;
}
