// Image → per-pen darkness channels (main thread).
import { blur, clamp } from './util.js';

export const PAPERS = {
  A5: [148, 210], A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841],
  Letter: [215.9, 279.4], Tabloid: [279.4, 431.8], Square200: [200, 200],
};

export function paperSize(paper) {
  let [w, h] = paper.preset === 'Custom' ? [paper.w, paper.h] : PAPERS[paper.preset] || [210, 297];
  if (paper.orientation === 'landscape' ? h > w : w > h) [w, h] = [h, w];
  return { w, h };
}

export function drawingArea(paper) {
  const { w, h } = paperSize(paper);
  const m = Math.max(0, Math.min(paper.margin, w / 2 - 1, h / 2 - 1));
  return { x: m, y: m, w: w - 2 * m, h: h - 2 * m, paperW: w, paperH: h };
}

export function hexToRgb(hex) {
  const v = parseInt(hex.replace('#', ''), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const MAX_PIXELS = 2_500_000;

// Returns { W, H, res, area, channels:[{penIndex,name,data,penPx}], colorCanvas, processedCanvas }
export function processImage(img, S) {
  const area = drawingArea(S.paper);
  let res = S.image.resolution;
  if (area.w * area.h * res * res > MAX_PIXELS) res = Math.sqrt(MAX_PIXELS / (area.w * area.h));
  const W = Math.max(8, Math.round(area.w * res)), H = Math.max(8, Math.round(area.h * res));
  res = W / area.w;

  const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  const im = S.image;
  ctx.filter = `brightness(${1 + im.brightness / 100}) contrast(${1 + im.contrast / 100}) saturate(${im.saturation / 100})` +
    (im.blur > 0 ? ` blur(${im.blur * res}px)` : '');
  const rot = ((im.rotate % 360) + 360) % 360;
  const iw = img.width, ih = img.height;
  const sw = rot % 180 ? ih : iw, sh = rot % 180 ? iw : ih;
  let sc = S.paper.fit === 'fill' ? Math.max(W / sw, H / sh) : S.paper.fit === 'stretch' ? 1 : Math.min(W / sw, H / sh);
  sc *= im.scale / 100;
  ctx.translate(W / 2 + (im.offsetX / 100) * W, H / 2 + (im.offsetY / 100) * H);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.scale(im.flipH ? -1 : 1, im.flipV ? -1 : 1);
  if (S.paper.fit === 'stretch') {
    const fx = rot % 180 ? H / iw : W / iw, fy = rot % 180 ? W / ih : H / ih;
    ctx.drawImage(img, (-iw * fx * im.scale) / 200, (-ih * fy * im.scale) / 200, (iw * fx * im.scale) / 100, (ih * fy * im.scale) / 100);
  } else ctx.drawImage(img, (-iw * sc) / 2, (-ih * sc) / 2, iw * sc, ih * sc);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = 'none';

  const px = ctx.getImageData(0, 0, W, H).data, N = W * H;
  const r = new Float32Array(N), g = new Float32Array(N), b = new Float32Array(N);
  const lo = im.blackPoint, hi = Math.max(lo + 0.01, im.whitePoint), gam = 1 / im.gamma;
  const lv = (v) => Math.pow(clamp((v - lo) / (hi - lo), 0, 1), gam);
  for (let i = 0; i < N; i++) {
    let R = lv(px[4 * i] / 255), G = lv(px[4 * i + 1] / 255), B = lv(px[4 * i + 2] / 255);
    if (im.invert) { R = 1 - R; G = 1 - G; B = 1 - B; }
    r[i] = R; g[i] = G; b[i] = B;
  }

  const lum = new Float32Array(N); // mono darkness, used for tone masks
  for (let i = 0; i < N; i++) lum[i] = 1 - (0.2126 * r[i] + 0.7152 * g[i] + 0.0722 * b[i]);
  // the photo with all adjustments applied (preview while adjusting)
  const adj = new ImageData(W, H);
  for (let i = 0; i < N; i++) { adj.data[4 * i] = r[i] * 255; adj.data[4 * i + 1] = g[i] * 255; adj.data[4 * i + 2] = b[i] * 255; adj.data[4 * i + 3] = 255; }
  const adjustedCanvas = new OffscreenCanvas(W, H);
  adjustedCanvas.getContext('2d').putImageData(adj, 0, 0);
  const pens = S.pens.map((p, i) => ({ ...p, index: i })).filter((p) => p.enabled);
  const channels = [];
  const add = (pen, data) => channels.push({ penIndex: pen.index, name: pen.name, data, penPx: Math.max(0.5, pen.width * res) });
  const mode = S.color.mode;

  if (!pens.length) return { W, H, res, area, lum, channels, adjustedCanvas, colorCanvas: cv, processedCanvas: null };

  if (mode === 'cmyk') {
    const C = new Float32Array(N), M = new Float32Array(N), Y = new Float32Array(N), K = new Float32Array(N);
    const gcr = S.color.gcr;
    for (let i = 0; i < N; i++) {
      const c = 1 - r[i], m = 1 - g[i], y = 1 - b[i], k = Math.min(c, m, y) * gcr;
      const den = 1 - k || 1;
      C[i] = (c - k) / den; M[i] = (m - k) / den; Y[i] = (y - k) / den; K[i] = k;
    }
    [C, M, Y, K].forEach((d, i) => { if (pens[i]) add(pens[i], d); });
  } else if (mode === 'tone') {
    const n = pens.length, d = new Float32Array(N);
    for (let i = 0; i < N; i++) d[i] = 1 - (0.2126 * r[i] + 0.7152 * g[i] + 0.0722 * b[i]);
    pens.forEach((pen, k) => {
      const out = new Float32Array(N);
      for (let i = 0; i < N; i++) out[i] = clamp(d[i] * n - k, 0, 1);
      add(pen, out);
    });
  } else if (mode === 'palette') {
    // Floyd–Steinberg against pen colours + paper; coverage masks blurred into density.
    const pal = pens.map((p) => hexToRgb(p.color));
    pal.push([1, 1, 1]);
    const er = Float32Array.from(r), eg = Float32Array.from(g), eb = Float32Array.from(b);
    const masks = pens.map(() => new Float32Array(N));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, cr = er[i], cg = eg[i], cb = eb[i];
      let best = 0, bd = Infinity;
      for (let k = 0; k < pal.length; k++) {
        const dr = cr - pal[k][0], dg = cg - pal[k][1], db = cb - pal[k][2];
        const dd = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
        if (dd < bd) { bd = dd; best = k; }
      }
      if (best < pens.length) masks[best][i] = 1;
      const qr = cr - pal[best][0], qg = cg - pal[best][1], qb = cb - pal[best][2];
      const spread = (xx, yy, f) => {
        if (xx < 0 || xx >= W || yy >= H) return;
        const j = yy * W + xx; er[j] += qr * f; eg[j] += qg * f; eb[j] += qb * f;
      };
      spread(x + 1, y, 7 / 16); spread(x - 1, y + 1, 3 / 16); spread(x, y + 1, 5 / 16); spread(x + 1, y + 1, 1 / 16);
    }
    const sig = Math.max(1, S.color.paletteBlur * res);
    pens.forEach((pen, k) => add(pen, blur(masks[k], W, H, sig)));
  } else {
    const d = new Float32Array(N);
    for (let i = 0; i < N; i++) d[i] = 1 - (0.2126 * r[i] + 0.7152 * g[i] + 0.0722 * b[i]);
    add(pens[0], d);
  }

  if (im.sharpen > 0) {
    for (const ch of channels) {
      const bl = blur(ch.data, W, H, 2 * res);
      for (let i = 0; i < N; i++) ch.data[i] = clamp(ch.data[i] + im.sharpen * (ch.data[i] - bl[i]), 0, 1);
    }
  }

  // Preview: multiply each pen colour by its density.
  const out = new ImageData(W, H), od = out.data;
  const cols = channels.map((c) => hexToRgb(S.pens[c.penIndex].color));
  for (let i = 0; i < N; i++) {
    let R = 1, G = 1, B = 1;
    for (let k = 0; k < channels.length; k++) {
      const v = channels[k].data[i], c = cols[k];
      R *= 1 - v * (1 - c[0]); G *= 1 - v * (1 - c[1]); B *= 1 - v * (1 - c[2]);
    }
    od[4 * i] = R * 255; od[4 * i + 1] = G * 255; od[4 * i + 2] = B * 255; od[4 * i + 3] = 255;
  }
  const pc = new OffscreenCanvas(W, H);
  pc.getContext('2d').putImageData(out, 0, 0);
  return { W, H, res, area, lum, channels, adjustedCanvas, colorCanvas: cv, processedCanvas: pc };
}

// Procedural sample image so the app can be tried without a photo.
export function sampleImage() {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 1200;
  const x = c.getContext('2d');
  const bg = x.createLinearGradient(0, 0, 0, 1200);
  bg.addColorStop(0, '#f4efe6'); bg.addColorStop(1, '#c9d6e3');
  x.fillStyle = bg; x.fillRect(0, 0, 900, 1200);
  const sun = x.createRadialGradient(330, 380, 30, 450, 480, 330);
  sun.addColorStop(0, '#fff6d8'); sun.addColorStop(0.45, '#f0a24a'); sun.addColorStop(1, '#5a1f2e');
  x.fillStyle = sun; x.beginPath(); x.arc(450, 480, 300, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#1f3b57';
  x.beginPath(); x.moveTo(0, 1200); x.lineTo(0, 900);
  for (let i = 0; i <= 18; i++) x.lineTo(i * 50, 880 - Math.sin(i * 0.9) * 90 - (i % 3) * 30);
  x.lineTo(900, 1200); x.fill();
  x.fillStyle = '#2f7a5b';
  x.beginPath(); x.moveTo(0, 1200);
  for (let i = 0; i <= 18; i++) x.lineTo(i * 50, 1030 - Math.cos(i * 0.7) * 50);
  x.lineTo(900, 1200); x.fill();
  for (let i = 0; i < 10; i++) {
    x.fillStyle = `hsl(${i * 36},70%,${30 + i * 5}%)`;
    x.fillRect(60 + i * 78, 70, 60, 120);
  }
  x.fillStyle = '#111'; x.font = 'bold 140px Georgia, serif'; x.fillText('Aa', 600, 1150);
  return c;
}
