// Lapisan sinkron: Firebase Realtime Database, atau mode uji lokal (antar-tab di satu perangkat).
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getDatabase, ref, onValue, update, set, remove, push, onDisconnect,
  serverTimestamp, query, limitToLast, onChildAdded, child
} from 'firebase/database';
import { tr } from './i18n.js';

const KEYS = ['state', 'view', 'script', 'devices', 'takes'];

export function createSync(code, cfg) {
  return cfg && cfg.databaseURL ? firebaseSync(code, cfg) : localSync(code);
}

let deniedShown = false;
function report(key, e) {
  console.error('sync', key, e);
  if (/permission/i.test((e && (e.code || e.message)) || '') && !deniedShown) {
    deniedShown = true;
    window.dispatchEvent(new CustomEvent('prompter-denied'));
  }
  window.dispatchEvent(new CustomEvent('prompter-error', { detail: `${key}: ${(e && (e.code || e.message)) || e}` }));
}

function firebaseSync(code, cfg) {
  const db = getDatabase(fbApp(cfg));
  const root = `rooms/${code}`;
  let offset = 0;
  const unsubs = [];
  unsubs.push(onValue(ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; }));
  let me = null, meInfo = null, meWatch = null;
  const connCbs = [];
  unsubs.push(onValue(ref(db, '.info/connected'), s => {
    const ok = !!s.val();
    connCbs.forEach(cb => cb(ok));
    if (ok && me) {
      onDisconnect(me).remove();
      set(me, { ...meInfo, seen: serverTimestamp() });
    }
  }));
  let beat = null, connected = false, ever = false;
  connCbs.push(ok => { connected = ok; if (ok) ever = true; });
  // Perintah (mulai, stop, kendali kamera) jangan diantre saat koneksi putus:
  // Firebase akan mengirimnya belakangan, saat sudah tidak berlaku.
  const isCommand = (key, partial) => key === 'state' || (key === 'devices' && Object.keys(partial || {}).some(k => /\/ctl$/.test(k)));
  const offline = () => ever && !connected;
  return {
    mode: 'firebase',
    isOffline: offline,
    now: () => Date.now() + offset,
    on(key, cb) {
      const u = onValue(ref(db, `${root}/${key}`), s => cb(s.val()), e => report(key, e));
      unsubs.push(u);
      return u;
    },
    onConnection(cb) { connCbs.push(cb); },
    update(key, partial) {
      if (isCommand(key, partial) && offline()) {
        window.dispatchEvent(new CustomEvent('prompter-toast', { detail: tr('Koneksi putus. Perintah tidak dikirim, coba lagi setelah tersambung.') }));
        const e = new Error('offline'); e.code = 'offline'; return Promise.resolve(e);
      }
      try { return update(ref(db, `${root}/${key}`), JSON.parse(JSON.stringify(partial))).catch(e => report(key, e)); } catch (e) { report(key, e); return Promise.resolve(); } },
    set(key, val) { return set(ref(db, `${root}/${key}`), val).catch(e => report(key, e)); },
    // Pesan sekali-kirim (untuk pratinjau kamera). Hanya pesan baru yang diteruskan.
    send(channel, msg) {
      return push(ref(db, `${root}/msgs/${channel}`), { ...msg, at: serverTimestamp() });
    },
    listen(channel, cb) {
      const since = Date.now() + offset - 5000;
      const q = query(ref(db, `${root}/msgs/${channel}`), limitToLast(20));
      const u = onChildAdded(q, s => {
        const v = s.val();
        if (v && (v.at || 0) >= since) cb(v);
        // Pesan sinyal berisi alamat jaringan HP: hapus begitu sudah dibaca.
        remove(s.ref).catch(() => {});
      });
      unsubs.push(u);
      return u;
    },
    clear(channel) { return remove(ref(db, `${root}/msgs/${channel}`)); },
    presence(id, info) {
      me = ref(db, `${root}/devices/${id}`);
      meInfo = info;
      onDisconnect(me).remove();
      set(me, { ...info, seen: serverTimestamp() });
      // Dihapus dari ruangan padahal masih terbuka: daftar ulang dengan data lengkap.
      if (meWatch) meWatch();
      meWatch = onValue(me, sn => { if (!sn.exists() && connected && meInfo) set(me, { ...meInfo, seen: serverTimestamp() }).catch(() => {}); });
      clearInterval(beat);
      beat = setInterval(() => update(me, { seen: serverTimestamp() }), 10000);
      return next => { next = JSON.parse(JSON.stringify(next)); meInfo = { ...meInfo, ...next }; update(me, { ...next, seen: serverTimestamp() }); };
    },
    // Tandai ruangan masih dipakai. Ruangan yang 7 hari tidak dipakai ditolak server.
    touch() { return update(ref(db, `${root}/meta`), { t: serverTimestamp() }).catch(e => report('meta', e)); },
    // Tutup ruangan: semua perangkat diberi tahu, lalu seluruh isi ruangan dihapus.
    async destroy() {
      await update(ref(db, `${root}/meta`), { closed: true });
      await new Promise(r => setTimeout(r, 1500));
      if (meWatch) { meWatch(); meWatch = null; }
      meInfo = null; clearInterval(beat);
      await remove(ref(db, root));
    },
    // Singkirkan perangkat lain dari daftar ruangan.
    removeDevice(id) { return remove(ref(db, `${root}/devices/${id}`)).catch(e => report('devices', e)); },
    close() {
      clearInterval(beat);
      if (meWatch) meWatch();
      meInfo = null;
      if (me) remove(me);
      unsubs.forEach(u => u());
    }
  };
}

const fbApp = cfg => (getApps().length ? getApp() : initializeApp(cfg));

// Ruang tunggu: perangkat yang hanya tahu kode meminta izin masuk.
export function createLobby(code, cfg) {
  if (!(cfg && cfg.databaseURL)) return localLobby(code);
  const db = getDatabase(fbApp(cfg));
  const base = `lobby/${code}`;
  let offset = 0;
  const u0 = onValue(ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  return {
    now: () => Date.now() + offset,
    request(data, onAnswer) {
      const r = push(ref(db, base));
      onDisconnect(r).remove();
      const ready = set(r, { ...data, t: serverTimestamp() }).catch(e => { report('lobby', e); throw e; });
      const u = onValue(child(r, 'ok'), s => { if (s.val()) onAnswer(s.val()); }, e => report('lobby', e));
      return { id: r.key, ready, cancel() { u(); return remove(r).catch(() => {}); } };
    },
    watch(cb) { return onValue(ref(db, base), s => cb(s.val() || {}), e => report('lobby', e)); },
    answer(id, ok) { return set(ref(db, `${base}/${id}/ok`), ok); },
    remove(id) { return remove(ref(db, `${base}/${id}`)).catch(() => {}); },
    close() { u0(); }
  };
}

function localLobby(code) {
  const key = 'prompter:lobby:' + code;
  const ch = new BroadcastChannel(key);
  const read = () => { try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; } };
  const subs = [];
  const emit = () => { const v = read(); subs.forEach(cb => cb(v)); };
  const write = v => { localStorage.setItem(key, JSON.stringify(v)); ch.postMessage(1); emit(); };
  ch.onmessage = emit;
  return {
    now: () => Date.now(),
    request(data, onAnswer) {
      const id = 'r' + Math.random().toString(36).slice(2, 10);
      write({ ...read(), [id]: { ...data, t: Date.now() } });
      let done = false;
      const cb = v => { if (!done && v[id] && v[id].ok) { done = true; onAnswer(v[id].ok); } };
      subs.push(cb);
      return { id, ready: Promise.resolve(), cancel() { const v = read(); delete v[id]; write(v); } };
    },
    watch(cb) { subs.push(cb); setTimeout(() => cb(read()), 0); return () => { const i = subs.indexOf(cb); if (i >= 0) subs.splice(i, 1); }; },
    answer(id, ok) { const v = read(); if (v[id]) { v[id] = { ...v[id], ok }; write(v); } return Promise.resolve(); },
    remove(id) { const v = read(); delete v[id]; write(v); return Promise.resolve(); },
    close() { ch.close(); }
  };
}

function localSync(code) {
  const ch = new BroadcastChannel('prompter:' + code);
  const k = key => `prompter:${code}:${key}`;
  const read = key => { try { return JSON.parse(localStorage.getItem(k(key))); } catch { return null; } };
  const subs = {};
  const msgSubs = {};
  const emit = key => (subs[key] || []).forEach(cb => cb(read(key)));
  ch.onmessage = e => {
    const d = e.data || {};
    if (d.type === 'key') emit(d.key);
    if (d.type === 'msg') (msgSubs[d.channel] || []).forEach(cb => cb(d.msg));
  };
  const write = (key, val) => {
    localStorage.setItem(k(key), JSON.stringify(val));
    ch.postMessage({ type: 'key', key });
    emit(key);
  };
  let beat = null, meId = null, meInfo = null;
  const beatFn = () => {
    const d = read('devices') || {};
    const now = Date.now();
    for (const id in d) if (now - (d[id].seen || 0) > 8000) delete d[id];
    if (meId) d[meId] = { ...meInfo, seen: now };
    write('devices', d);
  };
  return {
    mode: 'local',
    now: () => Date.now(),
    on(key, cb) {
      (subs[key] = subs[key] || []).push(cb);
      setTimeout(() => cb(read(key)), 0);
      return () => { subs[key] = subs[key].filter(x => x !== cb); };
    },
    onConnection(cb) { setTimeout(() => cb(true), 0); },
    update(key, partial) {
      const obj = { ...(read(key) || {}) };
      for (const [path, val] of Object.entries(partial)) {
        const parts = path.split('/');
        let o = obj;
        for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] = { ...(o[parts[i]] || {}) }; o = o[parts[i]]; }
        o[parts[parts.length - 1]] = val;
      }
      write(key, obj);
      return Promise.resolve();
    },
    set(key, val) { write(key, val); return Promise.resolve(); },
    send(channel, msg) { ch.postMessage({ type: 'msg', channel, msg: { ...msg, at: Date.now() } }); return Promise.resolve(); },
    listen(channel, cb) { (msgSubs[channel] = msgSubs[channel] || []).push(cb); },
    clear() { return Promise.resolve(); },
    touch() { const m = read('meta') || {}; write('meta', { ...m, t: Date.now() }); return Promise.resolve(); },
    removeDevice(id) { const d = read('devices') || {}; delete d[id]; write('devices', d); return Promise.resolve(); },
    async destroy() {
      write('meta', { ...(read('meta') || {}), closed: true });
      await new Promise(r => setTimeout(r, 1500));
      ['state', 'view', 'script', 'devices', 'takes', 'meta'].forEach(k2 => localStorage.removeItem(k(k2)));
    },
    presence(id, info) {
      meId = id; meInfo = info;
      clearInterval(beat);
      beatFn();
      beat = setInterval(beatFn, 2500);
      return next => { meInfo = { ...meInfo, ...next }; beatFn(); };
    },
    close() {
      clearInterval(beat);
      if (meId) { const d = read('devices') || {}; delete d[meId]; write('devices', d); }
      ch.close();
    }
  };
}

export { KEYS };
