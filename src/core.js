// Logika bersama: posisi teks, aksi kontrol, utilitas.
import { tr, LOCALE } from './i18n.js';
export const DEFAULT_STATE = { playing: false, pos: 0, t: 0, wpm: 130, cd: 3, rec: { on: false, at: 0, n: 0 } };
export const DEFAULT_VIEW = { font: 44, mirror: false, line: 0.32 };

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function countWords(text) {
  return parseScript(text).words;
}
export function countRawWords(text) {
  const m = (text || '').trim().match(/\S+/g);
  return m ? m.length : 0;
}

// Kecepatan dalam pecahan naskah per detik.
export function rate(state, words) {
  return (state.wpm || 130) / 60 / Math.max(words, 1);
}

// Posisi saat ini (0..1) berdasarkan waktu server.
// smooth: teks mulai pelan lalu mencapai kecepatan penuh dalam RAMP detik.
const RAMP = 0.7;
export function posAt(state, now, words, smooth = true) {
  if (!state) return 0;
  const base = state.pos || 0;
  if (!state.playing) return clamp(base, 0, 1);
  let dt = Math.max(0, now - (state.t || 0)) / 1000;
  if (smooth) dt = dt < RAMP ? (dt * dt) / (2 * RAMP) : dt - RAMP / 2;
  return clamp(base + dt * rate(state, words), 0, 1);
}

export const DEFAULT_OPTS = { family: 'sans', lh: 1.3, margin: 6, theme: 'wb', flipV: false, dim: true, smooth: true, autoStop: true, clap: true, autoSend: true, needExtMic: false, breath: 3, tail: 4 };
export const THEMES = { wb: ['#ffffff', '#000000', tr('Putih')], yb: ['#ffd60a', '#000000', tr('Kuning')], gb: ['#7CFC9A', '#000000', tr('Hijau')], bw: ['#000000', '#ffffff', tr('Terang')] };
export const FAMILIES = { sans: ['-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter Tight",system-ui,sans-serif', 'Sans'], serif: ['"New York","Iowan Old Style",Georgia,serif', 'Serif'], mono: ['"SF Mono",ui-monospace,Menlo,monospace', 'Mono'], round: ['"SF Pro Rounded",ui-rounded,"Nunito",system-ui,sans-serif', 'Rounded'] };

// Naskah: baris diawali // adalah catatan (tidak dibaca), [JEDA] atau [PAUSE] menghentikan teks,
// baris diawali # memulai adegan baru.
export function parseScript(text) {
  // Posisi dihitung dalam "unit": tiap kata yang dibaca = 1 unit, judul adegan dan catatan diberi sedikit unit
  // supaya ikut tergulir pelan (tidak melompat). Tiap potongan diberi data-u0 agar layar bisa memetakan unit ke baris.
  const paras = [];
  let words = 0, u = 0;
  const markers = [];
  const starts = [];
  const scenes = [];
  const seg = (cls, inner, w) => { const a = u; u += w; return `<span class="${cls}" data-u0="${a}">${inner}</span>`; };
  const blocks = (text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/);
  for (const b of blocks) {
    const lines = b.split('\n');
    let html = '';
    const startU = u;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (/^#+\s*/.test(line) && !/^#(JEDA|PAUSE)/.test(line)) {
        const title = line.replace(/^#+\s*/, '').slice(0, 60) || tr('Adegan {0}', scenes.length + 1);
        scenes.push({ title, u, w: words });
        html += seg('scene-h', esc(title), 2);
        continue;
      }
      if (line.startsWith('//')) {
        const t = line.slice(2).trim();
        html += seg('note', esc(t), Math.min(4, Math.max(1, Math.ceil((t.match(/\S+/g) || []).length / 4))));
        continue;
      }
      const parts = line.split(/\[\s*(?:jeda|pause)\s*\]/i);
      parts.forEach((part, i) => {
        if (i > 0) { markers.push(u); html += `<span class="pause-mark" aria-label="${tr('Jeda')}" data-u0="${u}"></span>`; }
        const n = (part.match(/\S+/g) || []).length;
        words += n;
        html += n ? seg('tx', esc(part), n) : esc(part);
      });
      html += '<br>';
    }
    html = html.replace(/(<br>)+$/, '');
    if (html) { paras.push(html); starts.push(startU); }
  }
  const total = Math.max(1, u);
  const sc = scenes.map((x, i) => ({ title: x.title, start: x.u / total, end: i + 1 < scenes.length ? scenes[i + 1].u / total : 1, words: (i + 1 < scenes.length ? scenes[i + 1].w : words) - x.w }));
  return { html: paras.map(p => `<p>${p}</p>`).join(''), words: Math.max(1, words), units: total, markers: markers.map(w => w / total), paraStarts: starts.map(w => w / total), scenes: sc };
}
// Adegan pada posisi p (indeks, -1 jika naskah tanpa adegan).
export function sceneAt(scenes, p) {
  let k = -1;
  scenes.forEach((s, i) => { if (p >= s.start - 1e-6) k = i; });
  return k;
}
export const sceneLabel = (i) => i >= 0 ? tr('A{0}', i + 1) : '';

// Hitung mundur dan jeda napas. Jeda napas (rec.breath ms) ada di akhir hitung mundur saat merekam.
export function cdView(state, now) {
  const left = countdownLeft(state, now);
  if (left <= 0) return null;
  const br = state.rec && state.rec.on ? (state.rec.breath || 0) : 0;
  if (br > 0 && left <= br) return { breath: true, frac: left / br, left };
  return { breath: false, num: Math.ceil((left - br) / 1000), left };
}
// Statistik naskah: kata, durasi, kalimat, kalimat terlalu panjang untuk satu napas.
export function scriptStats(text, wpm = 130, longWords = 22) {
  const body = (text || '').split('\n').filter(l => !/^\s*(\/\/|#)/.test(l)).join('\n').replace(/\[\s*(?:jeda|pause)\s*\]/gi, '.');
  const sentences = body.split(/(?<=[.!?…])\s+|\n\s*\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => /\S/.test(x));
  const lens = sentences.map(x => (x.match(/\S+/g) || []).length).filter(n => n > 0);
  const words = lens.reduce((a, b) => a + b, 0);
  const longs = sentences.filter(x => (x.match(/\S+/g) || []).length > longWords).map(x => ({ text: x, words: (x.match(/\S+/g) || []).length }));
  return { words, dur: words / (wpm || 130) * 60000, sentences: lens.length, avg: lens.length ? words / lens.length : 0, longs };
}
export function countdownLeft(state, now) {
  if (!state || !state.playing) return 0;
  return Math.max(0, (state.t || 0) - now);
}

export function makeActions(sync, getState, getWords) {
  const cur = () => ({ ...DEFAULT_STATE, ...(getState() || {}) });
  const now = () => sync.now();
  const live = s => posAt(s, now(), getWords());
  return {
    play(withCountdown = true) {
      const s = cur();
      if (s.playing) return;
      let pos = live(s);
      if (pos >= 0.999) pos = 0;
      const wait = withCountdown ? (s.cd || 0) * 1000 : 0;
      return sync.update('state', { playing: true, pos, t: now() + wait });
    },
    pause() {
      const s = cur();
      return sync.update('state', { playing: false, pos: live(s), t: now() });
    },
    toggle() { return cur().playing ? this.pause() : this.play(); },
    setWpm(w) {
      const s = cur();
      const n = now();
      const wpm = clamp(Math.round(w), 40, 320);
      if (s.playing && (s.t || 0) > n) return sync.update('state', { wpm });
      return sync.update('state', { wpm, pos: live(s), t: n });
    },
    nudgeWpm(d) { return this.setWpm(cur().wpm + d); },
    seek(p) {
      const s = cur();
      const n = now();
      const pos = clamp(p, 0, 1);
      if (s.playing && (s.t || 0) > n) return sync.update('state', { pos });
      return sync.update('state', { pos, t: n });
    },
    back(sec) {
      const s = cur();
      return this.seek(live(s) - sec * rate(s, getWords()));
    },
    reset() { return sync.update('state', { playing: false, pos: 0, t: now() }); },
    setCountdown(sec) { return sync.update('state', { cd: sec }); },
    record(on) {
      const s = cur();
      const rec = s.rec || {};
      if (on && !rec.on) return sync.update('state', { rec: { on: true, at: now(), n: (rec.n || 0) + 1 } });
      if (!on && rec.on) return sync.update('state', { rec: { ...rec, on: false, end: now() } });
    }
  };
}

export function uid() {
  // Per tab, supaya dua tab di satu laptop tetap terhitung dua perangkat.
  const dev = new URLSearchParams(location.search).get('dev');
  if (dev && /^[a-z0-9]{1,8}$/.test(dev)) return 'd' + dev;
  let id = sessionStorage.getItem('prompter:id');
  if (!id) { id = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('prompter:id', id); }
  return id;
}

export function deviceName() {
  const saved = localStorage.getItem('prompter:name');
  if (saved) return saved;
  const ua = navigator.userAgent;
  let n = tr('Perangkat');
  if (/iPhone/.test(ua)) n = 'iPhone';
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) n = 'iPad';
  else if (/Android/.test(ua)) n = /Mobile/.test(ua) ? 'Android' : tr('Tablet Android');
  else if (/Macintosh/.test(ua)) n = 'Mac';
  else if (/Windows/.test(ua)) n = 'Windows';
  const short = uid().slice(0, 3).toUpperCase();
  return `${n} ${short}`;
}

const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newCode() {
  let s = '';
  const a = new Uint32Array(5);
  crypto.getRandomValues(a);
  for (const x of a) s += ALPH[x % ALPH.length];
  return s;
}
// Kunci ruangan: rahasia, tidak pernah tampil di layar. Tanpa kunci, perangkat harus minta izin masuk.
export function newKey() {
  let s = '';
  const a = new Uint32Array(24);
  crypto.getRandomValues(a);
  for (const x of a) s += ALPH[x % ALPH.length];
  return s;
}
export const validRid = r => /^[A-Z0-9]{4,8}-[A-Z0-9]{24}$/.test(r || '');
export const ridCode = r => String(r || '').split('-')[0];
export const MAX_SCRIPT = 60000;
export const tooLongMsg = n => tr('Naskah terlalu panjang: {0} dari batas {1} karakter. Pecah jadi dua naskah, lalu simpan satu per satu di Pustaka.', n.toLocaleString(LOCALE), MAX_SCRIPT.toLocaleString(LOCALE));
export const validCode = c => /^[A-Z0-9]{4,8}$/.test(c || '');

export function fmtDur(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Menjaga layar tetap menyala selama dipakai.
// Hasilnya diumumkan lewat event 'prompter-awake' (detail: true/false) supaya pengguna diberi tahu bila gagal.
let lock = null, wantLock = false, chain = Promise.resolve();
const tellAwake = ok => window.dispatchEvent(new CustomEvent('prompter-awake', { detail: ok }));
export function keepAwake(on) {
  wantLock = on;
  // Diurutkan: permintaan baru menunggu pelepasan sebelumnya, jadi ganti peran tidak membuat kunci layar hilang.
  chain = chain.then(async () => {
    if (wantLock && !lock) {
      if (!('wakeLock' in navigator)) { tellAwake(false); return; }
      if (document.visibilityState !== 'visible') return;
      try {
        const l = await navigator.wakeLock.request('screen');
        lock = l;
        l.addEventListener('release', () => { if (lock === l) lock = null; });
        tellAwake(true);
      } catch { tellAwake(false); }
    } else if (!wantLock && lock) {
      const l = lock; lock = null;
      try { await l.release(); } catch {}
    }
  }).catch(() => {});
  return chain;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantLock) keepAwake(true);
});
