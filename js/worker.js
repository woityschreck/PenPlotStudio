// Generation worker: runs each layer job on its pen channels, applies the layer mask, then optimises.
import { Field, rng } from './util.js';
import { run } from './pfm.js';
import { optimize } from './optimize.js';
import { clipToMask, clipToRect } from './mask.js';

self.onmessage = (e) => {
  const { w, h, channels, lum, jobs, opt, pxPerMm } = e.data;
  try {
    jobs.forEach((job, ji) => {
      const results = [], transfer = [];
      const chans = channels.filter((c) => job.pens === null || job.pens.includes(c.penIndex));
      chans.forEach((ch, ci) => {
        const share = 1 / (jobs.length * Math.max(1, chans.length)), base = (ji * Math.max(1, chans.length) + ci) * share;
        const prog = (v, label) => self.postMessage({ type: 'progress', value: base + Math.min(1, v) * share, label: `${job.name} · ${ch.name}: ${label}` });
        const src = job.tone === 'brightness' ? lum : ch.data;
        let data = src;
        if (job.mask) { data = new Float32Array(data.length); for (let i = 0; i < data.length; i++) data[i] = src[i] * job.mask[i]; }
        const R = rng(job.seed * 1013 + ch.penIndex * 7919 + 1);
        const params = { ...job.params, penPx: ch.penPx, penIndex: ch.penIndex, seed: job.seed + ch.penIndex, pxPerMm };
        let paths = run(job.gen, new Field(data, w, h), params, R, (v, l) => prog(v * 0.92, l));
        paths = clipToRect(paths, w, h);
        if (job.clipMask) paths = clipToMask(paths, job.clipMask, w, h);
        prog(0.93, 'Optimising paths');
        paths = optimize(paths, opt, w, h, (v) => prog(0.93 + v * 0.07, 'Optimising paths'));
        const arrs = paths.map((p) => Float32Array.from(p));
        arrs.forEach((a) => transfer.push(a.buffer));
        results.push({ penIndex: ch.penIndex, paths: arrs });
      });
      self.postMessage({ type: 'layer', key: job.key, results }, transfer);
    });
    self.postMessage({ type: 'done' });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err && err.stack) || err) });
  }
};
