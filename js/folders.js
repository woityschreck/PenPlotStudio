// Default import/export folders via the File System Access API (Chrome/Edge). Folder handles are kept in IndexedDB
// (the app's store, see session.js), so they survive reloads; the browser asks for permission again at most once per session.
import { sessionGet, sessionSet, sessionDelete } from './session.js';

export const foldersSupported = () => typeof window.showDirectoryPicker === 'function';

const handles = { export: null, import: null };
export async function loadFolders() {
  if (!foldersSupported()) return handles;
  try {
    handles.export = (await sessionGet('folder.export')) || null;
    handles.import = (await sessionGet('folder.import')) || null;
  } catch { /* private mode etc. – folders just stay unset */ }
  return handles;
}
export const folderName = (kind) => handles[kind]?.name || '';

export async function chooseFolder(kind) {
  const h = await window.showDirectoryPicker({ id: `penplot-${kind}`, mode: kind === 'export' ? 'readwrite' : 'read', startIn: handles[kind] || 'documents' });
  handles[kind] = h;
  await sessionSet(`folder.${kind}`, h);
  return h;
}
export async function clearFolder(kind) {
  handles[kind] = null;
  await sessionDelete(`folder.${kind}`);
}

// One permission request at a time (several per-pen files are saved right after each other).
let asking = null;
async function permitted(h, mode) {
  const o = { mode };
  if ((await h.queryPermission(o)) === 'granted') return true;
  asking ||= h.requestPermission(o).finally(() => { setTimeout(() => { asking = null; }, 0); });  // needs the click that started the export
  return (await asking) === 'granted';
}

// Write a file into the export folder. Returns the file name written, or null (caller falls back to a download).
export async function saveToFolder(name, blob, overwrite) {
  const dir = handles.export;
  if (!dir || !(await permitted(dir, 'readwrite'))) return null;
  let file = name;
  if (!overwrite) {
    const dot = name.lastIndexOf('.'), base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 2; ; i++) {
      try { await dir.getFileHandle(file); file = `${base}-${i}${ext}`; } catch { break; }   // not found → free name
    }
  }
  const fh = await dir.getFileHandle(file, { create: true });
  const w = await fh.createWritable();
  await w.write(blob); await w.close();
  return file;
}

// Open-file dialog starting in the import folder (or the folder used last time). Returns a File or null.
export async function pickFile(types) {
  const opts = { id: 'penplot-import', types, excludeAcceptAllOption: false, multiple: false };
  const start = handles.import || handles.export;
  if (start) opts.startIn = start;
  try {
    const [fh] = await window.showOpenFilePicker(opts);
    return await fh.getFile();
  } catch (e) {
    if (e.name === 'AbortError') return null;
    throw e;
  }
}
