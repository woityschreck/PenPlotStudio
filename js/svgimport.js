// SVG → polylines in paper millimetres, using the browser's SVG geometry (works for path, rect, circle, ellipse, line, polyline, polygon).
import { hexToRgb } from './image.js';

function unitToMm(v) {
  const m = /^([\d.]+)\s*(mm|cm|in|pt|px)?$/.exec(String(v || '').trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  return { mm: n, cm: n * 10, in: n * 25.4, pt: (n * 25.4) / 72, px: (n * 25.4) / 96, undefined: (n * 25.4) / 96 }[m[2]];
}

function parseColour(c) {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(c || '');
  if (!m || m[4] === '0') return null;
  return [m[1] / 255, m[2] / 255, m[3] / 255];
}

// Returns [{ colour:[r,g,b]|null, pts:Float32Array (mm, paper coords) }]
export function svgToPolylines(svgText, area, { fit = 'fit', tolerance = 0.1 } = {}) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const src = doc.documentElement;
  if (!src || src.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('Not a valid SVG file');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;width:10px;height:10px;overflow:hidden;opacity:0;pointer-events:none';
  const svg = document.importNode(src, true);
  // Untrusted input: drop scripts, embedded HTML, event handlers and javascript: links before inserting into the page.
  svg.querySelectorAll('script, foreignObject, iframe, object, embed').forEach((n) => n.remove());
  for (const n of [svg, ...svg.querySelectorAll('*')]) {
    for (const a of [...n.attributes]) {
      if (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name);
    }
  }
  host.append(svg);
  document.body.append(host);
  try {
    const bb = svg.getBBox();
    if (!bb.width && !bb.height) throw new Error('SVG contains no drawable shapes');
    let scale, ox, oy;
    if (fit === 'fit') {
      scale = Math.min(area.w / Math.max(bb.width, 1e-6), area.h / Math.max(bb.height, 1e-6));
      ox = area.x + (area.w - bb.width * scale) / 2 - bb.x * scale;
      oy = area.y + (area.h - bb.height * scale) / 2 - bb.y * scale;
    } else {
      const vb = svg.viewBox?.baseVal, wmm = unitToMm(src.getAttribute('width'));
      scale = vb && vb.width && wmm ? wmm / vb.width : wmm && !vb?.width ? 25.4 / 96 : 25.4 / 96;
      ox = area.x - (vb?.x || 0) * scale; oy = area.y - (vb?.y || 0) * scale;
    }
    const step = Math.max(1e-3, tolerance / scale);
    const rootInv = svg.getScreenCTM()?.inverse();
    const out = [];
    for (const el of svg.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon')) {
      if (typeof el.getTotalLength !== 'function') continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const colour = parseColour(cs.stroke) || parseColour(cs.fill);
      let len = 0;
      try { len = el.getTotalLength(); } catch { continue; }
      if (!(len > 0)) continue;
      const screen = el.getScreenCTM(), m = rootInv && screen ? rootInv.multiply(screen) : new DOMMatrix();
      const n = Math.min(200000, Math.max(2, Math.ceil(len / step)));
      let cur = [], lx = null, ly = null, ldist = 0;
      for (let i = 0; i <= n; i++) {
        const p = el.getPointAtLength((len * i) / n).matrixTransform(m);
        const x = ox + p.x * scale, y = oy + p.y * scale;
        if (lx !== null) {
          const dd = Math.hypot(p.x - ldist.x, p.y - ldist.y);
          if (dd > (len / n) * 1.6 * Math.max(1, Math.hypot(m.a, m.b)) + 1e-6) { if (cur.length >= 4) out.push({ colour, pts: Float32Array.from(cur) }); cur = []; }
        }
        cur.push(x, y); lx = x; ly = y; ldist = p;
      }
      if (cur.length >= 4) out.push({ colour, pts: Float32Array.from(cur) });
    }
    return out;
  } finally {
    host.remove();
  }
}

export function nearestPen(colour, pens) {
  let best = pens[0]?.index ?? 0, bd = Infinity;
  if (!colour) return best;
  for (const p of pens) {
    const c = hexToRgb(p.color), d = (c[0] - colour[0]) ** 2 + (c[1] - colour[1]) ** 2 + (c[2] - colour[2]) ** 2;
    if (d < bd) { bd = d; best = p.index; }
  }
  return best;
}
