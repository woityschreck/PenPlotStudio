// Exporters. A drawing is { paperW, paperH, layers:[{ pen:{name,color,width}, penIndex, paths:[Float32Array (mm)] }] }.

const fmt = (v, d) => {
  const s = v.toFixed(d);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function toSVG(drawing, { background = null } = {}) {
  const { paperW: W, paperH: H } = drawing;
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${fmt(W, 3)}mm" height="${fmt(H, 3)}mm" viewBox="0 0 ${fmt(W, 3)} ${fmt(H, 3)}">`,
  ];
  if (background) out.push(`<rect width="${fmt(W, 3)}" height="${fmt(H, 3)}" fill="${background}"/>`);
  drawing.layers.forEach((L, li) => {
    out.push(`<g inkscape:groupmode="layer" id="layer${li + 1}" inkscape:label="${li + 1} - ${esc(L.pen.name)}" fill="none" stroke="${L.pen.color}" stroke-width="${fmt(L.pen.width, 3)}" stroke-linecap="round" stroke-linejoin="round">`);
    for (const p of L.paths) {
      if (p.length === 2) { out.push(`<path d="M${fmt(p[0], 3)} ${fmt(p[1], 3)}h0.001"/>`); continue; }
      let d = `M${fmt(p[0], 3)} ${fmt(p[1], 3)}L`;
      const parts = [];
      for (let k = 2; k < p.length; k += 2) parts.push(`${fmt(p[k], 3)} ${fmt(p[k + 1], 3)}`);
      out.push(`<path d="${d}${parts.join(' ')}"/>`);
    }
    out.push('</g>');
  });
  out.push('</svg>');
  return out.join('\n');
}

// Machine offset of the paper origin: optional centring on the bed plus the manual offset.
export function paperOffset(drawing, g) {
  const cx = g.centerOnBed ? (g.bedW - drawing.paperW) / 2 : 0, cy = g.centerOnBed ? (g.bedH - drawing.paperH) / 2 : 0;
  return { x: cx + (g.offsetX || 0), y: cy + (g.offsetY || 0) };
}

// g: { originBottomLeft, centerOnBed, bedW, bedH, offsetX, offsetY, penUp, penDown, dwellUp, dwellDown, drawFeed, travelFeed, useG0, header, footer, decimals }
export function toGcode(drawing, layers, g) {
  const dec = g.decimals, H = drawing.paperH, off = paperOffset(drawing, g);
  const X = (x) => fmt(x + off.x, dec);
  const Y = (y) => fmt((g.originBottomLeft ? H - y : y) + off.y, dec);
  const lines = ['; PenPlot Studio', `; paper ${fmt(drawing.paperW, 1)} x ${fmt(H, 1)} mm at X${fmt(off.x, 2)} Y${fmt(off.y, 2)}`];
  const push = (block) => { if (block && block.trim()) lines.push(...block.split(/\r?\n/)); };
  push(g.header);
  const up = () => { push(g.penUp); if (g.dwellUp > 0) lines.push(`G4 P${fmt(g.dwellUp, 3)}`); };
  const down = () => { push(g.penDown); if (g.dwellDown > 0) lines.push(`G4 P${fmt(g.dwellDown, 3)}`); };
  // Travel always carries its feed rate: Marlin treats G0 like G1 and would otherwise reuse the slow pen-lift feed.
  const travel = (x, y) => lines.push(`${g.useG0 ? 'G0' : 'G1'} X${X(x)} Y${Y(y)} F${g.travelFeed}`);
  const bare = (l) => (l || '').replace(/;.*$/, '').trim();
  if (bare(lines[lines.length - 1]) !== bare((g.penUp || '').trim().split(/\r?\n/).pop())) up(); // header may already end with pen up
  layers.forEach((L, li) => {
    if (li > 0 || layers.length > 1) {
      lines.push(`; ---- pen ${L.penIndex + 1}: ${L.pen.name} ----`);
      if (li > 0) {
        travel(0, g.originBottomLeft ? H : 0);
        if (g.penChange === 'rezero') {
          // Pens of different length: host pause (M0 would block Z moves), set Z by hand, take it as new paper height.
          lines.push(`; pen change: insert ${L.pen.name}, lower Z until it touches the paper, then resume`);
          lines.push('@pause');
          lines.push('G92 Z0 ; new pen height = paper');
          up();
        } else if (g.penChange === 'touch') {
          // equal pens: wait at paper height and insert the new pen touching the paper
          push(g.penDown);
          lines.push(`M0 ; insert pen touching the paper: ${L.pen.name}`);
          up();
        } else lines.push(`M0 ; insert pen: ${L.pen.name}`);
      }
    }
    for (const p of L.paths) {
      travel(p[0], p[1]);
      down();
      for (let k = 2; k < p.length; k += 2) lines.push(`G1 X${X(p[k])} Y${Y(p[k + 1])} F${g.drawFeed}`);
      up();
    }
  });
  push(g.footer);
  return lines.join('\n') + '\n';
}

// HPGL with 40 plotter units per mm, origin bottom-left.
export function toHPGL(drawing, layers) {
  const H = drawing.paperH, u = (v) => Math.round(v * 40);
  const out = ['IN;'];
  for (const L of layers) {
    out.push(`SP${(L.penIndex % 8) + 1};`);
    for (const p of L.paths) {
      out.push(`PU${u(p[0])},${u(H - p[1])};`);
      if (p.length === 2) { out.push(`PD${u(p[0])},${u(H - p[1])};`); continue; }
      const pts = [];
      for (let k = 2; k < p.length; k += 2) pts.push(`${u(p[k])},${u(H - p[k + 1])}`);
      out.push(`PD${pts.join(',')};`);
    }
    out.push('PU;');
  }
  out.push('SP0;');
  return out.join('\n') + '\n';
}

// Vector PDF (one page, one optional-content layer per pen, Flate-compressed).
export async function toPDF(drawing, { background = null } = {}) {
  const k = 72 / 25.4, W = drawing.paperW, H = drawing.paperH;
  const f2 = (v) => fmt(v, 2);
  const lines = [`${f2(k)} 0 0 ${f2(-k)} 0 ${f2(H * k)} cm`, '1 J 1 j'];
  if (background) {
    const [r, g, b] = hex(background);
    lines.push(`${r} ${g} ${b} rg 0 0 ${f2(W)} ${f2(H)} re f`);
  }
  drawing.layers.forEach((L, i) => {
    const [r, g, b] = hex(L.pen.color);
    lines.push(`/OC /oc${i} BDC`, `${r} ${g} ${b} RG ${f2(L.pen.width)} w`);
    for (const p of L.paths) {
      let s = `${f2(p[0])} ${f2(p[1])} m`;
      if (p.length === 2) s += ` ${f2(p[0])} ${f2(p[1])} l`;
      for (let q = 2; q < p.length; q += 2) s += ` ${f2(p[q])} ${f2(p[q + 1])} l`;
      lines.push(s + ' S');
    }
    lines.push('EMC');
  });
  const raw = new TextEncoder().encode(lines.join('\n'));
  const content = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

  const nL = drawing.layers.length, ocgStart = 5;
  const ocgRefs = drawing.layers.map((_, i) => `${ocgStart + i} 0 R`).join(' ');
  const objs = [
    `<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [${ocgRefs}] /D << /Order [${ocgRefs}] /ON [${ocgRefs}] >> >> >>`,
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f2(W * k)} ${f2(H * k)}] /Contents 4 0 R /Resources << /Properties << ${drawing.layers.map((_, i) => `/oc${i} ${ocgStart + i} 0 R`).join(' ')} >> >> >>`,
    null, // content stream
    ...drawing.layers.map((L, i) => `<< /Type /OCG /Name (${pdfStr(`${i + 1} - ${L.pen.name}`)}) >>`),
  ];
  const enc = new TextEncoder(), parts = [], offsets = [];
  let pos = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); pos += b.length; };
  put('%PDF-1.5\n%\xE2\xE3\xCF\xD3\n');
  objs.forEach((o, i) => {
    offsets.push(pos);
    if (o === null) { put(`${i + 1} 0 obj\n<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`); put(content); put('\nendstream\nendobj\n'); }
    else put(`${i + 1} 0 obj\n${o}\nendobj\n`);
  });
  const xref = pos, n = objs.length + 1;
  put(`xref\n0 ${n}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  void nL;
  return new Blob(parts, { type: 'application/pdf' });
}
const hex = (c) => { const v = parseInt(c.replace('#', ''), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => fmt(x / 255, 3)); };
const pdfStr = (s) => String(s).replace(/[^\x20-\x7e]/g, '?').replace(/([()\\])/g, '\\$1');

// Optional hook that saves into a chosen folder instead; resolves to true when it handled the file.
let saveHook = null;
export const setSaveHook = (fn) => { saveHook = fn; };

export function download(name, data, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  if (saveHook) {
    saveHook(name, blob).then((done) => { if (!done) browserDownload(name, blob); }, () => browserDownload(name, blob));
    return;
  }
  browserDownload(name, blob);
}

function browserDownload(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
