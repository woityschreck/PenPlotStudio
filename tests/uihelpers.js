// Helpers for driving the app UI in manual/automated browser tests: `await import('/tests/uihelpers.js')` in the app page.
const T = {
  log: [], errors: [], downloads: [], promptAnswer: null,
  sleep: (t) => new Promise((r) => setTimeout(r, t)),
  $: (s) => document.querySelector(s),
  $$: (s) => [...document.querySelectorAll(s)],
  stats: () => document.getElementById('stats').textContent,
  msg: () => document.getElementById('msg').textContent,
  settings: () => JSON.parse(localStorage.getItem('penplot.settings.v1') || '{}'),
  sec(title) {
    const d = document.querySelector(`details[data-title="${title}"]`), pane = d.closest('.pane');
    if (pane?.hidden) document.getElementById(pane.getAttribute('aria-labelledby')).click();
    if (!d.open) d.open = true;
    return d;
  },
  btn: (text, root = document) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text),
  ctl: (root, label) => [...root.querySelectorAll('.ctl')].find((c) => c.textContent.trim().startsWith(label)),
  async idle(max = 30000) {
    const t = performance.now();
    await T.sleep(400);
    while (!document.getElementById('progress').hidden && performance.now() - t < max) await T.sleep(150);
    await T.sleep(450);
  },
  check(name, cond, detail = '') { T.log.push(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' – ' + detail : ''}`); return cond; },
  setSelect(sel, v) { sel.value = v; sel.dispatchEvent(new Event('change')); },
  setRange(ctl, v) { const r = ctl.querySelector('input[type=range]'); r.value = v; r.dispatchEvent(new Event('input')); },
  setCheck(ctl, v) { const c = ctl.querySelector('input[type=checkbox]'); if (c.checked !== v) c.click(); },
  report() { const out = T.log.join('\n') + `\nJS-Fehler: ${T.errors.length}${T.errors.length ? ' – ' + T.errors.join(' | ') : ''}`; T.log = []; return out; },
};
window.T = T;
window.addEventListener('error', (e) => T.errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => T.errors.push(String(e.reason)));
const createURL = URL.createObjectURL;
URL.createObjectURL = (b) => { T._last = b; return createURL(b); };
HTMLAnchorElement.prototype.click = function () { T.downloads.push({ name: this.download, blob: T._last }); };
window.prompt = (q, d) => T.promptAnswer ?? d;
export default T;
