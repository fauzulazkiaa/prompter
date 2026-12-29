// Penyimpanan lokal (IndexedDB): take di HP Kamera, take yang diterima Studio, dan LUT.
const DB = 'prompter';
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 3);
    r.onupgradeneeded = () => {
      const d = r.result;
      ['takes', 'inbox', 'luts', 'parts'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath: 'id' }); });
    };
    r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); dbp = null; }; res(d); };
    r.onerror = () => { dbp = null; rej(r.error); };
    // Tab lain masih memakai versi lama: jangan menunggu selamanya.
    r.onblocked = () => setTimeout(() => { dbp = null; rej(new Error('blocked')); }, 3000);
  });
  return dbp;
}
const op = async (store, mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
    t.onerror = () => rej(t.error);
  });
};
const all = async store => {
  const d = await db();
  return new Promise((res, rej) => {
    const r = d.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res((r.result || []).sort((a, b) => (b.at || 0) - (a.at || 0)));
    r.onerror = () => rej(r.error);
  });
};
export const putTake = t => op('takes', 'readwrite', s => s.put(t));
export const getTake = id => op('takes', 'readonly', s => s.get(id));
export const delTake = id => op('takes', 'readwrite', s => s.delete(id));
export const allTakes = () => all('takes');
export const putInbox = t => op('inbox', 'readwrite', s => s.put(t));
export const delInbox = id => op('inbox', 'readwrite', s => s.delete(id));
export const allInbox = () => all('inbox');
export const putLut = l => op('luts', 'readwrite', s => s.put(l));
export const delLut = id => op('luts', 'readwrite', s => s.delete(id));
export const allLuts = () => all('luts');
// Potongan rekaman yang ditulis tiap detik selama merekam, supaya take tidak hilang bila halaman tertutup.
export const putPart = p => op('parts', 'readwrite', s => s.put(p));
export const allParts = () => all('parts');
export async function delParts(takeId) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('parts', 'readwrite'), st = t.objectStore('parts');
    const r = st.openCursor();
    r.onsuccess = () => { const c = r.result; if (!c) return; if (c.value.take === takeId) c.delete(); c.continue(); };
    t.oncomplete = () => res(); t.onerror = () => rej(t.error);
  });
}
// Tulis lalu hapus satu catatan kecil: memastikan HP benar-benar bisa menyimpan take.
export async function selfTest() {
  const id = 'selftest:' + Date.now();
  await op('parts', 'readwrite', s => s.put({ id, take: '__test', i: 0, blob: new Blob(['x']), t: Date.now() }));
  await op('parts', 'readwrite', s => s.delete(id));
  return true;
}
export async function persist() { try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {} }
export async function usage() { try { return await navigator.storage.estimate(); } catch { return null; } }
