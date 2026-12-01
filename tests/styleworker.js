// Runs one style in isolation for the self-test and reports statistics.
import { Field, rng } from '../js/util.js';
import { run } from '../js/pfm.js';
import { clipToRect } from '../js/mask.js';
import { optimize } from '../js/optimize.js';

self.onmessage = (e) => {
  const { gen, params, w, h, data, seed } = e.data;
  const t0 = performance.now();
  try {
    let paths = run(gen, new Field(data, w, h), params, rng(seed), () => {});
    const raw = paths.length;
    let rawOut = 0;
    for (const p of paths) for (let k = 0; k < p.length; k += 2) if (p[k] < -0.5 || p[k + 1] < -0.5 || p[k] > w + 0.5 || p[k + 1] > h + 0.5) rawOut++;
    paths = clipToRect(paths, w, h);
    paths = optimize(paths, { simplify: 0.1, minLen: 0, joinTol: 0.3, sort: true }, w, h);
    let pts = 0, nonFinite = 0, outside = 0, hash = 0, short = 0;
    for (const p of paths) {
      if (p.length !== 2 && p.length < 4) short++;
      if (p.length % 2) short++;
      pts += p.length / 2;
      for (let k = 0; k < p.length; k += 2) {
        const x = p[k], y = p[k + 1];
        if (!isFinite(x) || !isFinite(y)) nonFinite++;
        else if (x < -1e-6 || y < -1e-6 || x > w + 1e-6 || y > h + 1e-6) outside++;
        hash = (hash + x * 0.618 + y * 1.414 + k) % 1e9;
      }
    }
    self.postMessage({ ok: true, raw, rawOut, paths: paths.length, pts, nonFinite, outside, short, hash, ms: performance.now() - t0 });
  } catch (err) {
    self.postMessage({ ok: false, error: String((err && err.stack) || err), ms: performance.now() - t0 });
  }
};
