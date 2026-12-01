// The app's one browser store (IndexedDB, built into every browser, no size limit like localStorage):
// autosaved session (original image file + full settings incl. masks/SVG text, so F5 brings the project back)
// and the default import/export folders.
const DB = 'penplot', STORE = 'kv';

function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function run(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => res(req?.result);
    tx.onerror = () => rej(tx.error);
  });
}

export const sessionGet = (key) => run('readonly', (s) => s.get(key)).catch(() => undefined);
export const sessionSet = (key, value) => run('readwrite', (s) => s.put(value, key)).catch(() => {});
export const sessionDelete = (key) => run('readwrite', (s) => s.delete(key)).catch(() => {});
