// Bahasa tampilan: Indonesia atau Inggris.
// Teks asli bahasa Indonesia dipakai sebagai kunci, terjemahannya ada di lang-en.js. Kunci yang belum ada tampil apa adanya.
// Urutan: ?lang= di alamat, pilihan yang tersimpan, lalu bahasa browser.
import EN from './lang-en.js';

const KEY = 'prompter:lang';
const ID = {
  '@contoh': 'Halo, ini naskah contoh.\n\n// Baris yang diawali dua garis miring adalah catatan arahan.\nTekan tombol rekam untuk mulai. [JEDA] Teks berhenti di penanda jeda.\n\nLanjutkan dengan tombol putar.',
  '@placeholder': 'Tulis naskah…&#10;&#10;# Pembuka&#10;Halo semua…&#10;&#10;# Isi&#10;// catatan arahan&#10;Kalimat berikutnya. [JEDA]'
};
const ok = l => l === 'en' || l === 'id';

function pick() {
  const q = new URLSearchParams(location.search), asked = q.get('lang');
  if (ok(asked)) {
    try { localStorage.setItem(KEY, asked); } catch {}
    // Buang dari alamat supaya tombol ganti bahasa tidak kalah oleh ?lang=.
    q.delete('lang');
    const s = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (s ? '?' + s : '') + location.hash); } catch {}
    return asked;
  }
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  if (ok(saved)) return saved;
  const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  return /^(id|in|ms)\b/i.test(nav) ? 'id' : 'en';
}

export const LANG = pick();
export const LOCALE = LANG === 'id' ? 'id-ID' : 'en-US';
document.documentElement.lang = LANG;

export function tr(key, ...args) {
  const dict = LANG === 'en' ? EN : ID;
  const s = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  return s.replace(/\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g, (m, i, one, many) => one === undefined ? String(args[i]) : (+args[i] === 1 ? one : many));
}

export function setLang(l) {
  if (!ok(l) || l === LANG) return;
  try { localStorage.setItem(KEY, l); } catch {}
  location.reload();
}
