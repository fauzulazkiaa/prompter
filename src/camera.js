// Peran Kamera: rekam dari browser, zoom mulus, galeri take, level, tally, slate,
// kiriman take ke Studio, dan kontrol jarak jauh dari Studio.
import * as C from './core.js';
import { startCameraShare, sendTake } from './rtc.js';
import * as S from './store.js';
import { tidyFile } from './remuxload.js';
import { tr, LOCALE } from './i18n.js';

const RES = { '720': [1280, 720], '1080': [1920, 1080], '2160': [3840, 2160] };
const RES_LABEL = { '720': '720p', '1080': '1080p', '2160': '4K' };
const BITRATE = { '720': 8e6, '1080': 16e6, '2160': 45e6 };
const pref = (k, d) => localStorage.getItem('prompter:cam:' + k) ?? d;
const setPref = (k, v) => localStorage.setItem('prompter:cam:' + k, v);
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const MULTI = /triple|tiga|dual wide|lebar ganda|ganda lebar|dual|ganda/i;
const WIDEMULTI = /triple|tiga|dual wide|lebar ganda|ganda lebar|ultra/i;
const FRONT = /front|depan|user|facetime/i;
const SAFARI = IOS || (/Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox/.test(navigator.userAgent));

function pickMime() {
  if (!window.MediaRecorder) return null;
  // Safari: biarkan perekam memilih codec sendiri. String codec eksplisit bisa menghasilkan berkas tanpa suara dengan mic USB.
  const opts = SAFARI ? ['video/mp4', 'video/mp4;codecs=avc1,mp4a', 'video/webm'] : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return opts.find(t => MediaRecorder.isTypeSupported(t)) || '';
}
// Mentah, kualitas setinggi yang diizinkan browser: 48 kHz, stereo bila receiver memberi dua kanal.
const RAW_AUDIO = () => ({ echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: { ideal: 48000 }, channelCount: { ideal: 2 } });
const isExtMic = label => !!label && !/(iphone|ipad|built.?in|bawaan|internal|default|^microphone$|^mikrofon$|android)/i.test(label);
// Cek cepat dari awal berkas: apakah ada jalur suara (mp4: handler 'soun', webm: codec audio).
async function hasAudioTrack(blob) {
  try {
    const head = new Uint8Array(await blob.slice(0, Math.min(blob.size, 512 * 1024)).arrayBuffer());
    const txt = String.fromCharCode.apply(null, Array.from(head.subarray(0, 512 * 1024)).map(b => b < 32 || b > 126 ? 46 : b));
    if (/soun/.test(txt) || /A_OPUS|A_AAC|A_VORBIS|mp4a/.test(txt)) return true;
    return false;
  } catch { return true; }
}
const ease = x => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
const fmtZ = z => (z < 1 ? z.toFixed(1).replace(/^0/, '') : (Math.abs(z - Math.round(z)) < 0.05 ? String(Math.round(z)) : z.toFixed(1))) + '×';

export function renderCamera(room, ui) {
  const { app, onCleanup, mainAction, bindHeader, icon } = ui;
  const joinedAt = room.sync.now();
  let facing = pref('facing', 'environment');
  let res = pref('res', '1080');
  let fps = +pref('fps', '30');
  let micId = pref('mic', '');
  // Suara selalu mentah: tanpa peredam gema, peredam bising, atau penguat otomatis. Tidak ada mode cadangan berkualitas rendah.
  try { localStorage.removeItem('prompter:cam:audio'); localStorage.removeItem('prompter:cam:audioMig'); } catch {}
  let darkRec = pref('darkRec', '1') === '1';
  let meterTrack = null, lastNoAudio = false, beginning = false;
  let rearDev = pref('rearDev', '');
  let grid = pref('grid', '1') === '1';
  let showText = pref('text', '0') === '1';
  let frame = pref('frame', 'off');
  let levelOn = false;
  const FRAMES = ['off', '1:1', '4:5', '16:9'];
  let stream = null, rec = null, chunks = [], recStart = 0, recN = 0, recScene = -1, torchOn = false;
  let caps = {}, audioCtx = null, analyser = null, meterSrc = null;
  let zoom = { ok: false, base: 1, min: 1, max: 1, cur: 1 };
  let armed = pref('armed', '1') !== '0';
  const mime = pickMime();

  app.innerHTML = `
  <div class="cam">
    <div class="vmir" id="vmir"><video id="v" playsinline muted autoplay></video></div>
    <canvas class="freeze" id="frz" hidden></canvas>
    <div class="cam-grid" id="grid"></div>
    <div class="frame-guide" id="fguide" hidden></div>
    <div class="level" id="level" hidden><i class="lv-l"></i><i class="lv-c"></i><i class="lv-r"></i></div>
    <div class="focus-ring" id="ring" hidden></div>
    <div class="cam-text" id="ctext" hidden><div class="cam-text-in" id="ctextin"></div></div>
    <div class="cd small" id="cd" hidden></div>
    <div class="cam-shade-t"></div><div class="cam-shade-b"></div>
    <div class="tally"></div>
    <div class="slate" id="slate" hidden></div>
    <div class="cam-msg" id="msg" hidden></div>
    <div class="cam-dark" id="dark" hidden><i></i><small id="dhint">${tr('Merekam. Ketuk untuk melihat layar.')}</small></div>
    <div class="cam-top">
      <button class="chip hide-rec" data-nav="pilih" aria-label="${tr('Ganti peran')}">${icon('video')}<span>${C.esc(room.code)}</span></button>
      <span class="conn hide-rec" data-conn></span>
      <span class="rec-time" id="rtime">00:00</span>
      <span class="spacer"></span>
      <span class="badge-sm" id="disarm" title="${tr('Tidak ikut merekam')}" hidden>${icon('video-off')}</span>
      <button class="ibtn glass round" id="darkb" aria-label="${tr('Layar gelap saat merekam')}">${icon('eye-off')}</button>
      <span class="meter" title="${tr('Level suara')}">${icon('mic')}<span class="mbar"><i id="lvl"></i></span></span>
      <button class="ibtn glass round hide-rec" id="set" aria-label="${tr('Pengaturan kamera')}">${icon('settings-2')}</button>
    </div>
    <div class="cam-tools hide-rec">
      <button class="tool fmt" id="fmt" aria-label="Format"></button>
      <button class="tool" id="gridb" aria-label="Grid">${icon('grid-3x3')}</button>
      <button class="tool" id="frameb" aria-label="${tr('Bingkai')}">${icon('crop')}<small id="frlab"></small></button>
      <button class="tool" id="levelb" aria-label="Level">${icon('ruler')}</button>
      <button class="tool" id="textb" aria-label="${tr('Teks di layar')}">${icon('scroll-text')}</button>
      <button class="tool" id="torch" hidden aria-label="${tr('Lampu')}">${icon('flashlight')}</button>
      <button class="tool" id="darkt" aria-label="${tr('Layar gelap saat merekam')}">${icon('eye-off')}</button>
    </div>
    <div class="zoom-pop" id="zpop" hidden></div>
    <div class="exp" id="exp" hidden>${icon('sun')}<input type="range" id="expr" aria-label="${tr('Eksposur')}"></div>
    <div class="cam-bottom">
      <div class="zoombar" id="zbar" hidden>
        <div class="lenses" id="lenses"></div>
        <div class="zdial" id="zdial" hidden><input type="range" id="zr" min="0" max="1000" aria-label="Zoom"></div>
      </div>
      <div class="shutter-row">
        <button class="thumb hide-rec" id="gal" aria-label="${tr('Galeri take')}"><img id="gimg" alt="">${icon('images')}<span id="gcount"></span><i class="sendring" id="sring" hidden></i></button>
        <button class="recbtn" id="rec" aria-label="${tr('Rekam')}"><i></i></button>
        <button class="roundbtn hide-rec" id="flip" aria-label="${tr('Ganti kamera')}">${icon('switch-camera')}</button>
      </div>
    </div>
  </div>`;
  document.body.className = 'is-camera';
  C.keepAwake(true);
  bindHeader(app);
  S.persist();
  let storeOk = null;
  S.selfTest().then(() => { storeOk = true; }, () => {
    storeOk = false; presence();
    note(tr('HP ini tidak bisa menyimpan take (mode Privat atau memori penuh). Take hanya ada di memori: jangan tutup halaman sampai take terkirim ke Mac.'));
  });
  const $ = s => app.querySelector(s);
  const v = $('#v'), msg = $('#msg'), camEl = $('.cam');
  function fitVideo() {
    const r = camEl.getBoundingClientRect(), vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh || !r.width || !r.height) return;
    const k = Math.max(r.width / vw, r.height / vh), w = Math.ceil(vw * k), h = Math.ceil(vh * k);
    const st = { width: w + 'px', height: h + 'px', left: Math.round((r.width - w) / 2) + 'px', top: Math.round((r.height - h) / 2) + 'px', right: 'auto', bottom: 'auto' };
    if (v.style.width !== st.width || v.style.height !== st.height || v.style.left !== st.left || v.style.top !== st.top) Object.assign(v.style, st);
  }
  // Ukuran asli stream di iOS baru benar setelah beberapa bingkai: cek beberapa kali di awal.
  let fitT = null;
  function fitBurst() { clearInterval(fitT); let n = 0; fitT = setInterval(() => { fitVideo(); if (++n > 24) clearInterval(fitT); }, 250); }
  const onFit = () => { fitVideo(); fitBurst(); };
  window.addEventListener('resize', onFit); window.addEventListener('orientationchange', onFit);
  if (window.visualViewport) visualViewport.addEventListener('resize', onFit);
  onCleanup(() => { clearInterval(fitT); window.removeEventListener('resize', onFit); window.removeEventListener('orientationchange', onFit); if (window.visualViewport) visualViewport.removeEventListener('resize', onFit); });
  const note = t => window.dispatchEvent(new CustomEvent('prompter-toast', { detail: t }));

  // Cegah Safari memperbesar atau memperkecil halaman saat layar dicubit.
  const stopGesture = e => e.preventDefault();
  document.addEventListener('gesturestart', stopGesture);
  document.addEventListener('gesturechange', stopGesture);
  onCleanup(() => { document.removeEventListener('gesturestart', stopGesture); document.removeEventListener('gesturechange', stopGesture); });

  const showMsg = (t, btn, fn) => {
    msg.hidden = !t;
    msg.innerHTML = t ? `<p>${t}</p>${btn ? `<button class="btn primary" id="retry">${btn}</button>` : ''}` : '';
    const r = msg.querySelector('#retry'); if (r) r.onclick = fn || (() => start());
  };
  const updChips = () => {
    $('#fmt').innerHTML = `<b>${RES_LABEL[res]}</b><small>${fps}</small>`;
    $('#gridb').classList.toggle('on', grid); $('#grid').hidden = !grid;
    $('#textb').classList.toggle('on', showText); $('#ctext').hidden = !showText;
    $('#torch').classList.toggle('on', torchOn);
    $('#frlab').textContent = frame === 'off' ? '' : frame;
    $('#frameb').classList.toggle('on', frame !== 'off');
    const fg = $('#fguide'); fg.hidden = frame === 'off';
    if (frame !== 'off') { const [a, b] = frame.split(':').map(Number); fg.style.setProperty('--ar', `${a}/${b}`); fg.style.setProperty('--arn', a / b); }
    $('#levelb').classList.toggle('on', levelOn); $('#level').hidden = !levelOn;
    $('#disarm').hidden = armed;
  };
  updChips();

  // ---------- Status untuk Studio ----------
  let health = {};
  let curVals = {};
  const capsInfo = () => {
    const c = caps || {}, o = {};
    const rng = x => x && typeof x.min === 'number' && x.max > x.min ? [x.min, x.max, x.step || 0] : null;
    if (zoom.ok) o.zoom = [+(zoom.min / zoom.base).toFixed(2), +(zoom.max / zoom.base).toFixed(2)];
    o.presets = presets();
    if (rng(c.exposureCompensation)) o.ec = rng(c.exposureCompensation);
    if (rng(c.iso)) o.iso = rng(c.iso);
    if (rng(c.exposureTime)) o.et = rng(c.exposureTime);
    if (rng(c.colorTemperature)) o.wbk = rng(c.colorTemperature);
    if (rng(c.focusDistance)) o.focus = rng(c.focusDistance);
    if (c.torch) o.torch = true;
    return o;
  };
  const presence = () => room.setPresence({ cam: {
    ready: !!stream, rec: !!rec, dark: darkRec, store: storeOk !== false, fmt: `${RES_LABEL[res]}·${fps}`, res, fps, n: recN || 0, facing, armed,
    lenses: presets().map(fmtZ), lens: zoom.ok ? fmtZ(zoom.cur / zoom.base) : '',
    zoomNow: +(zoom.cur / zoom.base).toFixed(2), caps: capsInfo(), cur: { ...curVals, torch: torchOn }, health
  } });

  async function readHealth() {
    const h = {};
    try { const e = await navigator.storage.estimate(); if (e && e.quota) h.free = Math.max(0, e.quota - (e.usage || 0)); } catch {}
    try { if (navigator.getBattery) { const b = await navigator.getBattery(); h.batt = Math.round(b.level * 100); h.chg = !!b.charging; } } catch {}
    const at = stream && stream.getAudioTracks()[0];
    h.mic = at ? (at.label || tr('Mikrofon')) : '';
    h.ext = isExtMic(h.mic);
    if (lastNoAudio) h.noAudio = true;
    health = h; presence();
  }
  const hT = setInterval(readHealth, 20000);
  onCleanup(() => clearInterval(hT));

  // ---------- Kamera ----------
  const frz = $('#frz');
  function freeze() {
    try {
      if (!v.videoWidth) return;
      frz.width = 320; frz.height = Math.round(320 * v.videoHeight / v.videoWidth);
      frz.getContext('2d').drawImage(v, 0, 0, frz.width, frz.height);
      frz.classList.toggle('selfie', v.classList.contains('selfie'));
      frz.hidden = false; frz.classList.remove('out');
    } catch {}
  }
  function unfreeze() {
    if (frz.hidden || frz.classList.contains('out')) return;
    frz.classList.add('out');
    setTimeout(() => { frz.hidden = true; frz.classList.remove('out'); }, 350);
  }
  async function pickRearDevice() {
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.label && !FRONT.test(d.label));
      const best = devs.find(d => /triple|tiga/i.test(d.label)) || devs.find(d => /dual wide|lebar ganda|ganda lebar/i.test(d.label)) || devs.find(d => MULTI.test(d.label));
      return best ? best.deviceId : '';
    } catch { return ''; }
  }
  async function micExists(id) {
    try { const d = await navigator.mediaDevices.enumerateDevices(); const a = d.filter(x => x.kind === 'audioinput'); return !a.some(x => x.deviceId) || a.some(x => x.deviceId === id); } catch { return true; }
  }
  // Mic dicolok atau dicabut: sambung ulang selagi tidak merekam supaya track suara tidak mati diam-diam.
  let devT = null, restartAfterRec = false;
  const onDev = () => { clearTimeout(devT); devT = setTimeout(() => { if (rec) restartAfterRec = true; else if (!starting) start({ noPick: true }); }, 900); };
  try { navigator.mediaDevices.addEventListener('devicechange', onDev); onCleanup(() => navigator.mediaDevices.removeEventListener('devicechange', onDev)); } catch {}
  function watchAudio() {
    const at = stream && stream.getAudioTracks()[0];
    if (!at) return;
    const lost = () => { if (stream && stream.getAudioTracks()[0] !== at) return; if (rec) { restartAfterRec = true; note(tr('Suara mic terputus. Cek receiver mic.')); } else onDev(); };
    at.addEventListener('ended', lost);
  }
  async function freshAudio() {
    // Pastikan perekam dapat track suara yang hidup; ganti bila mati.
    const at = stream && stream.getAudioTracks()[0];
    if (at && at.readyState === 'live' && !at.muted) return;
    try {
      const a = RAW_AUDIO();
      if (micId) a.deviceId = { ideal: micId };
      const s2 = await navigator.mediaDevices.getUserMedia({ audio: a });
      const nt = s2.getAudioTracks()[0];
      if (at) { stream.removeTrack(at); at.stop(); }
      if (nt) stream.addTrack(nt);
      watchAudio(); setupMeter();
    } catch {}
  }
  let starting = false;
  async function start(opts = {}) {
    if (rec || starting) return;
    starting = true;
    if (stream) { freeze(); stream.getTracks().forEach(t => t.stop()); }
    stream = null;
    const [w, h] = RES[res];
    const video = { width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: fps } };
    if (facing === 'environment' && rearDev) video.deviceId = { exact: rearDev }; else video.facingMode = facing;
    const audio = RAW_AUDIO();
    if (micId && !(await micExists(micId))) { micId = ''; setPref('mic', ''); }
    if (micId) audio.deviceId = { exact: micId };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video, audio });
    } catch (err) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: true });
        if (facing === 'environment') { rearDev = ''; setPref('rearDev', ''); }
      } catch {
        starting = false; unfreeze();
        showMsg(tr('Izinkan akses kamera dan mikrofon'), tr('Coba lagi'));
        presence(); return;
      }
    }
    // Kamera belakang: pakai kamera gabungan iPhone agar perpindahan lensa mulus.
    if (facing === 'environment' && !rearDev && !opts.noPick) {
      const best = await pickRearDevice();
      const curId = stream.getVideoTracks()[0].getSettings().deviceId;
      if (best && best !== curId) { rearDev = best; setPref('rearDev', best); starting = false; return start({ noPick: true }); }
      if (best) { rearDev = best; setPref('rearDev', best); }
    }
    v.srcObject = null; v.srcObject = stream;
    v.play && v.play().catch(() => {});
    // Cermin kamera depan dipasang di pembungkus, bukan di video: iOS salah menggambar
    // video kamera depan yang diberi transform (kotak mengecil di tengah).
    v.classList.toggle('selfie', facing === 'user');
    $('#vmir').classList.toggle('selfie', facing === 'user');
    showMsg('');
    // Ukuran video dihitung dalam piksel dari layar, bukan persen: iOS kadang tetap menggambar
    // ukuran lama (kotak mengecil) setelah ukuran stream berubah.
    v.onresize = fitVideo; v.onloadedmetadata = fitVideo; v.onplaying = () => { fitVideo(); setTimeout(unfreeze, 120); };
    fitBurst();
    setTimeout(unfreeze, 1500);
    room.camStream = stream; room.emit('camstream');
    if (window.visualViewport && visualViewport.scale < 0.98) window.dispatchEvent(new Event('prompter-rescale'));
    const vt = stream.getVideoTracks()[0];
    caps = (vt && vt.getCapabilities) ? vt.getCapabilities() : {};
    $('#torch').hidden = !caps.torch;
    torchOn = false;
    setupZoom(vt);
    setupExposure();
    applyWB();
    setupMeter();
    watchAudio();
    starting = false;
    updChips(); readHealth(); presence();
  }

  // ---------- Zoom ----------
  function setupZoom(vt) {
    const z = caps.zoom;
    const label = (vt && vt.label) || '';
    if (z && z.max > z.min) {
      const base = facing === 'environment' && IOS && z.min >= 1 && WIDEMULTI.test(label) ? 2 : 1;
      const set = vt.getSettings ? vt.getSettings() : {};
      zoom = { ok: true, base, min: z.min, max: z.max, cur: set.zoom || z.min };
      // Mulai di 1× seperti app Kamera.
      if (base === 2 && Math.abs(zoom.cur - 2) > 0.01) { applyZoom(2); zoom.cur = 2; }
    } else zoom = { ok: false, base: 1, min: 1, max: 1, cur: 1 };
    drawLenses();
  }
  function presets() {
    if (!zoom.ok) return [];
    const lo = zoom.min / zoom.base, hi = zoom.max / zoom.base;
    const list = [0.5, 1, 2, 3, 5].filter(x => x >= lo - 0.01 && x <= hi + 0.01);
    if (!list.length || list[0] > lo + 0.05) list.unshift(+lo.toFixed(1));
    return list;
  }
  let zBusy = false, zWant = null;
  async function applyZoom(z) {
    if (!stream) return;
    zWant = C.clamp(z, zoom.min, zoom.max);
    if (zBusy) return;
    zBusy = true;
    while (zWant != null) {
      const t = zWant; zWant = null;
      try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: t }] }); } catch {}
    }
    zBusy = false;
  }
  let ramp = null;
  function zoomTo(disp, animate = true) {
    if (!zoom.ok) return;
    const target = C.clamp(disp * zoom.base, zoom.min, zoom.max);
    cancelAnimationFrame(ramp);
    if (!animate) { applyZoom(target); zoom.cur = target; markLens(); return; }
    const from = zoom.cur, t0 = performance.now(), dur = 420;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur);
      // Dirambat secara logaritmik supaya perubahan terasa rata.
      const z = from * Math.pow(target / from, ease(k));
      zoom.cur = z; applyZoom(z); markLens();
      if (k < 1) ramp = requestAnimationFrame(step); else presence();
    };
    ramp = requestAnimationFrame(step);
  }
  function drawLenses() {
    const box = $('#lenses');
    const ps = presets();
    $('#zbar').hidden = !zoom.ok;
    if (!zoom.ok) { box.innerHTML = ''; return; }
    box.innerHTML = ps.map((p, i) => `<button class="lens" data-i="${i}">${fmtZ(p)}</button>`).join('');
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => {
      const p = ps[+b.dataset.i];
      if (Math.abs(zoom.cur / zoom.base - p) < 0.05 || ps.length === 1) { toggleDial(); return; }
      zoomTo(p);
    });
    markLens();
  }
  function markLens() {
    const ps = presets(); if (!ps.length) return;
    const d = zoom.cur / zoom.base;
    let k = 0; ps.forEach((p, i) => { if (d >= p - 0.05) k = i; });
    $('#lenses').querySelectorAll('.lens').forEach((b, i) => {
      b.classList.toggle('on', i === k);
      b.textContent = i === k ? fmtZ(Math.abs(d - ps[i]) < 0.05 ? ps[i] : d) : fmtZ(ps[i]).replace('×', '');
    });
    const zr = $('#zr');
    if (zoom.ok && document.activeElement !== zr) zr.value = Math.round(1000 * Math.log(zoom.cur / zoom.min) / Math.log(zoom.max / zoom.min));
  }
  function toggleDial(force) {
    const dl = $('#zdial');
    dl.hidden = force != null ? !force : !dl.hidden;
    $('#lenses').classList.toggle('dim', !dl.hidden);
    clearTimeout(dl._t);
    if (!dl.hidden) dl._t = setTimeout(() => toggleDial(false), 4000);
  }
  $('#zr').addEventListener('input', e => {
    const k = +e.target.value / 1000;
    const z = zoom.min * Math.pow(zoom.max / zoom.min, k);
    cancelAnimationFrame(ramp); zoom.cur = z; applyZoom(z); markLens(); showZoomPop();
    toggleDial(true);
  });
  $('#zr').addEventListener('change', () => presence());
  const zpop = $('#zpop');
  function showZoomPop() {
    zpop.hidden = false; zpop.textContent = fmtZ(zoom.cur / zoom.base);
    clearTimeout(zpop._t); zpop._t = setTimeout(() => { zpop.hidden = true; }, 900);
  }
  // Cubit untuk zoom.
  const pts = new Map();
  let pinch = null, pinchEnd = 0;
  camEl.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, e);
    if (pts.size === 2 && zoom.ok) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, z: zoom.cur }; cancelAnimationFrame(ramp); }
  });
  camEl.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, e);
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const z = C.clamp(pinch.z * Math.pow(d / pinch.d, 1.2), zoom.min, zoom.max);
      zoom.cur = z; applyZoom(z); markLens(); showZoomPop();
    }
  });
  const ptrEnd = e => { pts.delete(e.pointerId); if (pts.size < 2 && pinch) { pinch = null; pinchEnd = Date.now(); presence(); } };
  camEl.addEventListener('pointerup', ptrEnd); camEl.addEventListener('pointercancel', ptrEnd);

  // ---------- Eksposur, white balance, fokus ----------
  const applyAdv = adv => { const vt = stream && stream.getVideoTracks()[0]; if (vt) return vt.applyConstraints({ advanced: [adv] }).catch(() => {}); };
  function applyWB() {
    if (!stream || !caps.whiteBalanceMode) return;
    const val = pref('wb', 'auto');
    applyAdv(val === 'auto' ? { whiteBalanceMode: 'continuous' } : { whiteBalanceMode: 'manual', colorTemperature: +val });
    curVals.wbk = val;
  }
  const keepExp = () => { const ex = $('#exp'); clearTimeout(ex._t); ex._t = setTimeout(() => { ex.hidden = true; }, 4000); };
  function setupExposure() {
    const e = caps.exposureCompensation;
    const r = $('#expr');
    if (!e || e.max <= e.min) { $('#exp').hidden = true; return; }
    r.min = e.min; r.max = e.max; r.step = e.step || 0.1; r.value = curVals.ec || 0;
    r.oninput = () => { applyAdv({ exposureCompensation: +r.value }); curVals.ec = +r.value; keepExp(); };
    r.onchange = () => presence();
  }

  function setupMeter() {
    try {
      const at = stream.getAudioTracks()[0];
      if (!at) return;
      if (!audioCtx) {
        // Samakan sample rate dengan mic supaya tidak ada resampling yang bikin suara kresek.
        const sr = (at.getSettings && at.getSettings().sampleRate) || undefined;
        const AC = window.AudioContext || window.webkitAudioContext;
        try { audioCtx = sr ? new AC({ sampleRate: sr }) : new AC(); } catch { audioCtx = new AC(); }
      }
      if (meterSrc) try { meterSrc.disconnect(); } catch {}
      // Meter memakai salinan track supaya Web Audio tidak mengganggu suara yang direkam.
      if (meterTrack) try { meterTrack.stop(); } catch {}
      meterTrack = at.clone();
      meterSrc = audioCtx.createMediaStreamSource(new MediaStream([meterTrack]));
      analyser = audioCtx.createAnalyser(); analyser.fftSize = 512;
      meterSrc.connect(analyser);
    } catch {}
  }
  const resumeAudio = () => { if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); };
  camEl.addEventListener('pointerdown', resumeAudio);

  function focusAt(x, y, cx, cy) {
    const ring = $('#ring');
    const r = camEl.getBoundingClientRect();
    ring.style.left = (cx - r.left) + 'px'; ring.style.top = (cy - r.top) + 'px'; ring.hidden = false;
    ring.style.animation = 'none'; void ring.offsetWidth; ring.style.animation = '';
    clearTimeout(ring._t); ring._t = setTimeout(() => { ring.hidden = true; }, 1200);
    if (caps.exposureCompensation) { $('#exp').hidden = false; keepExp(); }
    const adv = { pointsOfInterest: [{ x, y }] };
    if (caps.focusMode && caps.focusMode.includes('single-shot')) adv.focusMode = 'single-shot';
    applyAdv(adv);
  }
  v.addEventListener('click', e => {
    if (pinch || Date.now() - pinchEnd < 400) return;
    const r = v.getBoundingClientRect();
    focusAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, e.clientX, e.clientY);
  });

  start();

  // ---------- Tombol ----------
  $('#flip').onclick = () => { if (rec) return; facing = facing === 'user' ? 'environment' : 'user'; setPref('facing', facing); start(); };
  $('#gridb').onclick = () => { grid = !grid; setPref('grid', grid ? '1' : '0'); updChips(); };
  $('#textb').onclick = () => { showText = !showText; setPref('text', showText ? '1' : '0'); updChips(); layoutText(); };
  $('#torch').onclick = async () => { torchOn = !torchOn; try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: torchOn }] }); } catch { torchOn = false; } updChips(); presence(); };
  $('#fmt').onclick = () => openSettings();
  $('#set').onclick = () => openSettings();
  $('#frameb').onclick = () => { frame = FRAMES[(FRAMES.indexOf(frame) + 1) % FRAMES.length]; setPref('frame', frame); updChips(); };

  // ---------- Level (pakai gravitasi, dihaluskan) ----------
  let g = null, motionH = null, gotMotion = false;
  const lvEl = $('#level');
  const onMotion = e => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    gotMotion = true;
    let x = a.x, y = a.y, z = a.z || 0;
    if (IOS) { x = -x; y = -y; z = -z; }
    if (!g) g = { x, y, z };
    const k = 0.12;
    g.x += (x - g.x) * k; g.y += (y - g.y) * k; g.z += (z - g.z) * k;
  };
  let lvRaf;
  const lvTick = () => {
    if (g) {
      lvEl.classList.toggle('flatphone', Math.abs(g.z) > 8.6);
      const ang = (screen.orientation && screen.orientation.angle) ?? (window.orientation || 0);
      let deg = Math.atan2(g.x, g.y) * 180 / Math.PI - ang;
      deg = ((deg + 540) % 360) - 180;
      if (deg > 90) deg -= 180; else if (deg < -90) deg += 180;
      lvEl.querySelector('.lv-c').style.transform = `rotate(${deg.toFixed(2)}deg)`;
      lvEl.classList.toggle('flat', Math.abs(deg) < 1);
    }
    lvRaf = requestAnimationFrame(lvTick);
  };
  $('#levelb').onclick = async () => {
    if (levelOn) { levelOn = false; window.removeEventListener('devicemotion', motionH); cancelAnimationFrame(lvRaf); updChips(); return; }
    let ok = true;
    try { if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) ok = (await DeviceMotionEvent.requestPermission()) === 'granted'; } catch { ok = false; }
    if (!ok) { note(tr('Izinkan akses gerak dan orientasi untuk level')); return; }
    levelOn = true; g = null; gotMotion = false;
    motionH = onMotion;
    window.addEventListener('devicemotion', motionH);
    lvTick();
    setTimeout(() => { if (levelOn && !gotMotion) note(tr('Sensor kemiringan tidak terbaca di perangkat ini')); }, 2500);
    updChips();
  };
  onCleanup(() => { if (motionH) window.removeEventListener('devicemotion', motionH); cancelAnimationFrame(lvRaf); });
  $('#rec').onclick = () => { resumeAudio(); mainAction(true); };
  $('#gal').onclick = () => openGallery();

  // ---------- Tes mic: rekam 3 detik suara saja, lalu ukur yang benar-benar tersimpan ----------
  async function testMic() {
    const at = stream && stream.getAudioTracks()[0];
    if (!at) return { saved: 0, live: 0, err: tr('Kamera belum mendapat mic. Izinkan akses mikrofon lalu coba lagi.') };
    const label = at.label;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
    } catch {}
    const types = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', ''];
    const t = types.find(x => !x || (window.MediaRecorder && MediaRecorder.isTypeSupported(x)));
    let live = 0;
    const buf = new Float32Array(1024);
    const tick = setInterval(() => { try { if (analyser) { analyser.getFloatTimeDomainData(buf); for (const x of buf) live = Math.max(live, Math.abs(x)); } } catch {} }, 60);
    try {
      const ch = [];
      const mr = new MediaRecorder(new MediaStream([at]), t ? { mimeType: t } : undefined);
      mr.ondataavailable = e => e.data && e.data.size && ch.push(e.data);
      const done = new Promise(r => { mr.onstop = r; });
      mr.start(500);
      await new Promise(r => setTimeout(r, 3000));
      mr.stop(); await done;
      clearInterval(tick);
      const ab = await new Blob(ch, { type: mr.mimeType || t }).arrayBuffer();
      const dec = await new Promise((ok, no) => { const p = audioCtx.decodeAudioData(ab, ok, no); if (p && p.catch) p.catch(no); });
      let saved = 0;
      for (let c = 0; c < dec.numberOfChannels; c++) { const d = dec.getChannelData(c); for (let i = 0; i < d.length; i += 4) saved = Math.max(saved, Math.abs(d[i])); }
      const set = at.getSettings ? at.getSettings() : {};
      return { saved, live, label, sr: set.sampleRate || dec.sampleRate, ch: set.channelCount || dec.numberOfChannels };
    } catch {
      clearInterval(tick);
      return { saved: 0, live, label, err: live >= 0.01 ? tr('Mic {0} terdengar, tapi browser gagal menyimpan suaranya. Cabut lalu pasang lagi receiver-nya, kemudian tes ulang.', label || '') : tr('Tes mic gagal dijalankan di browser ini.') };
    }
  }

  // ---------- Pengaturan ----------
  async function openSettings() {
    if (rec) return;
    let mics = [];
    try { mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); } catch {}
    const set = stream && stream.getVideoTracks()[0] ? stream.getVideoTracks()[0].getSettings() : {};
    const w = document.createElement('div');
    w.className = 'modal dark';
    w.innerHTML = `<div class="sheet">
      <div class="grabber"></div>
      <div class="sheet-h"><span></span><b>${tr('Kamera')}</b><button class="ibtn round" data-x aria-label="${tr('Selesai')}">${icon('check')}</button></div>
      <p class="muted small center">${set.width || '?'}×${set.height || '?'} · ${Math.round(set.frameRate || 0)} fps${health.free ? ` ${tr('· sisa {0} GB', (health.free / 1e9).toFixed(1))}` : ''}</p>
      <div class="group">
        <div class="setrow"><span>${icon('aperture')}${tr('Resolusi')}</span><div class="seg">${['720', '1080', '2160'].map(r => `<button data-res="${r}" class="${r === res ? 'on' : ''}">${RES_LABEL[r]}</button>`).join('')}</div></div>
        <div class="setrow"><span>${icon('gauge')}FPS</span><div class="seg">${[24, 30, 60].map(f => `<button data-fps="${f}" class="${f === fps ? 'on' : ''}">${f}</button>`).join('')}</div></div>
        ${caps.whiteBalanceMode && caps.whiteBalanceMode.includes('manual') && caps.colorTemperature ? `<label class="setrow"><span>${icon('thermometer')}White balance</span><select id="wb"><option value="auto">${tr('Otomatis')}</option>${[3200, 4000, 5000, 5600, 6500].filter(k => k >= caps.colorTemperature.min && k <= caps.colorTemperature.max).map(k => `<option value="${k}" ${String(k) === pref('wb', 'auto') ? 'selected' : ''}>${k}K</option>`).join('')}</select></label>` : ''}
        <label class="setrow"><span>${icon('mic')}${tr('Mikrofon')}</span><select id="mic"><option value="">${tr('Bawaan sistem')}</option>${mics.map(m => `<option value="${C.esc(m.deviceId)}" ${m.deviceId === micId ? 'selected' : ''}>${C.esc(m.label || tr('Mikrofon'))}</option>`).join('')}</select></label>
        <div class="setrow"><span>${icon('mic')}${tr('Tes mic')}</span><button class="pillbtn" id="mictest">${tr('Rekam 3 detik')}</button></div>
        <div class="setrow"><span>${icon('eye-off')}${tr('Layar gelap saat merekam')}</span><button class="switch ${darkRec ? 'on' : ''}" id="darkrec" role="switch" aria-checked="${darkRec}"></button></div>
        <p class="muted small" id="mictres">${tr('Cek apakah suara mic benar-benar ikut tersimpan.')}</p>
      </div>
    </div>`;
    document.body.appendChild(w);
    let changed = false;
    w.querySelectorAll('[data-res]').forEach(b => b.onclick = () => { res = b.dataset.res; setPref('res', res); changed = true; w.querySelectorAll('[data-res]').forEach(x => x.classList.toggle('on', x === b)); });
    w.querySelectorAll('[data-fps]').forEach(b => b.onclick = () => { fps = +b.dataset.fps; setPref('fps', fps); changed = true; w.querySelectorAll('[data-fps]').forEach(x => x.classList.toggle('on', x === b)); });
    w.querySelector('#mic').onchange = e => { micId = e.target.value; setPref('mic', micId); changed = true; };
    w.querySelector('#darkrec').onclick = e => { setDarkRec(!darkRec); e.currentTarget.classList.toggle('on', darkRec); e.currentTarget.setAttribute('aria-checked', darkRec); };
    w.querySelector('#mictest').onclick = async e => {
      const btn = e.currentTarget, out = w.querySelector('#mictres');
      btn.disabled = true;
      if (changed) { changed = false; await start({ noPick: true }); }
      out.textContent = tr('Bicara sekarang…');
      const r = await testMic();
      const name = r.label || 'mic';
      out.textContent = r.err ? r.err
        : r.saved >= 0.01 ? `${tr('Suara masuk dan tersimpan dari {0} tanpa pemrosesan (puncak {1}%{2}{3}).', name, Math.min(100, Math.round(r.saved * 100)), r.sr ? `, ${Math.round(r.sr / 1000)} kHz` : '', r.ch ? `, ${r.ch === 1 ? 'mono' : 'stereo'}` : '')}`
        : r.live >= 0.01 ? tr('Mic {0} terdengar, tapi suaranya tidak ikut tersimpan. Cabut lalu pasang lagi receiver-nya, kemudian tes ulang.', name)
        : tr('Tidak ada suara dari {0}. Cek receiver menyala dan terhubung ke transmitter, lalu tes ulang.', name);
      lastNoAudio = r.saved < 0.01; readHealth();
      btn.disabled = false;
    };
    const wb = w.querySelector('#wb');
    if (wb) wb.onchange = () => { setPref('wb', wb.value); applyWB(); presence(); };
    const close = () => { w.classList.add('closing'); setTimeout(() => w.remove(), 200); if (changed) start(); };
    w.querySelector('[data-x]').onclick = close;
    w.addEventListener('click', e => { if (e.target === w) close(); });
  }

  // ---------- Rekaman ----------
  async function begin(n, scene) {
    if (mime === null) { showMsg(tr('Browser ini tidak bisa merekam video')); return; }
    if (!stream) { showMsg(tr('Kamera belum terbuka. Take tidak terekam.'), tr('Buka kamera')); return; }
    if (beginning) return;
    beginning = true;
    try { await freshAudio(); } finally { beginning = false; }
    if (rec) return;
    { const at = stream.getAudioTracks()[0]; if (!at || at.readyState !== 'live') { note(tr('Mic tidak terbaca. Take ini akan tanpa suara. Cek receiver mic.')); lastNoAudio = true; readHealth(); } }
    chunks = []; partIdx = 0; pendingPuts = []; partsFailed = false;
    curTake = { id: `${Date.now()}-${n}-${room.id}`, n, scene: scene == null ? -1 : scene, room: room.rid, at: room.sync.now(), type: mime || '' };
    const ropt = { mimeType: mime || undefined, videoBitsPerSecond: BITRATE[res] * (fps >= 50 ? 1.5 : 1) };
    if (!SAFARI) ropt.audioBitsPerSecond = 192000;
    try { rec = new MediaRecorder(stream, ropt); }
    catch { try { rec = new MediaRecorder(stream); } catch { showMsg(tr('Perekam tidak bisa dimulai.')); return; } }
    recN = n; recScene = scene == null ? -1 : scene; recStart = room.sync.now();
    // Tiap potongan langsung ditulis ke penyimpanan HP. Di memori hanya bila penyimpanan menolak.
    rec.ondataavailable = e => {
      if (!e.data || !e.data.size) return;
      const i = partIdx++, data = e.data, meta = { ...curTake, type: (rec && rec.mimeType) || curTake.type };
      chunks[i] = data;
      pendingPuts.push(S.putPart({ id: `${meta.id}:${String(i).padStart(6, '0')}`, take: meta.id, i, blob: data, meta, t: Date.now() })
        .then(() => true, () => { if (!partsFailed) { partsFailed = true; note(tr('Penyimpanan HP menolak cadangan rekaman. Take ini tetap direkam, tapi jangan tutup halaman sebelum selesai.')); } return false; }));
    };
    rec.onstop = finish;
    rec.onerror = () => { note(tr('Perekam berhenti karena kesalahan. Bagian yang sudah terekam disimpan.')); try { if (rec && rec.state !== 'inactive') rec.stop(); } catch {} };
    recOri = landNow();
    oriWarned = false;
    const vt = stream.getVideoTracks()[0];
    if (vt) vt.addEventListener('ended', () => { if (rec && rec.state !== 'inactive') { note(tr('Kamera terputus di tengah take. Bagian yang sudah terekam disimpan.')); rec.stop(); } }, { once: true });
    rec.start(1000);
    if (room.rtcLoad) room.rtcLoad(true);
    camEl.classList.add('recording');
    if (IOS && audioCtx && audioCtx.state === 'running') audioCtx.suspend().catch(() => {});
    if (darkRec) setDark(true);
    toggleDial(false);
    showSlate();
    presence();
  }
  // Layar gelap saat merekam: hitam penuh, rekaman tetap jalan. Ketuk untuk melihat 5 detik.
  const darkEl = $('#dark');
  let darkT = null;
  function setDark(on) {
    clearTimeout(darkT);
    darkEl.hidden = !on;
    darkEl.classList.remove('peek');
  }
  function setDarkRec(on) {
    darkRec = !!on; setPref('darkRec', darkRec ? '1' : '0');
    if (!darkRec) setDark(false); else if (rec) setDark(true);
    ['#darkb', '#darkt'].forEach(q => { const b = $(q); b.classList.toggle('on', darkRec); b.innerHTML = icon(darkRec ? 'eye-off' : 'eye'); b.setAttribute('aria-label', darkRec ? tr('Layar gelap saat merekam: nyala') : tr('Layar gelap saat merekam: mati')); });
    presence();
  }
  ['#darkb', '#darkt'].forEach(q => { const b = $(q); b.classList.toggle('on', darkRec); b.innerHTML = icon(darkRec ? 'eye-off' : 'eye');
    b.onclick = e => { e.stopPropagation(); setDarkRec(!darkRec); note(darkRec ? tr('Layar gelap saat merekam: nyala') : tr('Layar gelap saat merekam: mati')); }; });
  darkEl.addEventListener('pointerdown', e => {
    e.stopPropagation(); e.preventDefault();
    darkEl.hidden = true;
    clearTimeout(darkT);
    darkT = setTimeout(() => { if (rec && darkRec) darkEl.hidden = false; }, 5000);
  });
  function showSlate() {
    const s = $('#slate');
    const sc = recScene >= 0 && room.parsed.scenes[recScene] ? room.parsed.scenes[recScene].title : '';
    s.innerHTML = `<div class="slate-in">${icon('clapperboard')}<div class="slate-n">${recScene >= 0 ? `<b>${C.sceneLabel(recScene)}</b>` : ''}<b>T${recN}</b></div>${sc ? `<div class="slate-s">${C.esc(sc)}</div>` : ''}<div class="slate-d">${C.esc(room.name)} · ${new Date().toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div></div>`;
    s.hidden = false; s.classList.remove('out');
    clearTimeout(s._t); s._t = setTimeout(() => { s.classList.add('out'); setTimeout(() => { s.hidden = true; }, 400); }, 1600);
  }
  async function finish() {
    const type = (rec && rec.mimeType) || mime || 'video/mp4';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const dur = room.sync.now() - recStart;
    const tk = curTake, nParts = partIdx, mem = chunks;
    rec = null; chunks = [];
    if (room.rtcLoad) room.rtcLoad(false);
    // Rakit dari potongan di memori. Cadangan di penyimpanan HP hanya dipakai untuk potongan yang tidak ada di memori.
    const list = []; let missing = 0;
    for (let i = 0; i < nParts; i++) { if (mem[i]) list.push(mem[i]); else { list.push(null); missing++; } }
    if (missing) {
      await Promise.race([Promise.all(pendingPuts), new Promise(r => setTimeout(r, 8000))]);
      let parts = [];
      try { parts = (await S.allParts()).filter(p => p.take === tk.id); } catch {}
      const byI = {}; parts.forEach(p => { byI[p.i] = p.blob; });
      for (let i = 0; i < nParts; i++) if (!list[i] && byI[i]) list[i] = byI[i];
    }
    const blob = new Blob(list.filter(Boolean), { type });
    camEl.classList.remove('recording');
    setDark(false);
    resumeAudio();
    presence();
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    const sc = recScene >= 0 ? `${C.sceneLabel(recScene)}-` : '';
    const who = (room.name || tr('kamera')).replace(/[^a-z0-9]+/gi, '').slice(0, 12);
    const name = `${sc}T${p(recN)}-${who}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
    const thumb = await makeThumb(blob).catch(() => '');
    const audioOk = await hasAudioTrack(blob);
    lastNoAudio = !audioOk;
    if (!audioOk) note(tr('Take ini tersimpan tanpa suara. Buka Pengaturan kamera lalu tekan Tes mic.'));
    if (restartAfterRec) { restartAfterRec = false; setTimeout(() => start({ noPick: true }), 300); }
    const take = { id: tk.id, n: recN, scene: recScene, room: room.rid, at: recStart, dur, type, name, size: blob.size, blob, thumb, saved: false, sent: false };
    let stored = true;
    try {
      await S.putTake(take);
      // Pastikan salinan di penyimpanan HP benar-benar bisa dibaca, dari awal sampai akhir berkas.
      const back = await S.getTake(take.id);
      if (!back || !back.blob || back.blob.size !== blob.size) throw new Error('size');
      await back.blob.slice(0, 4096).arrayBuffer(); await back.blob.slice(Math.max(0, blob.size - 4096)).arrayBuffer();
      S.delParts(tk.id).catch(() => {});
      sessionTakes.unshift(take);
    } catch {
      memTakes.unshift(take); stored = false;
      note(tr('Take belum tersimpan di HP. Biarkan halaman ini terbuka sampai take terkirim ke Studio.'));
    }
    // Rapikan berkas (durasi lengkap, bisa dibuka Foto dan QuickTime) sebelum dikirim ke Mac.
    if (blob.size < TIDY_MAX && !rec) {
      tidying = true; busyMark('tidy', take.id);
      const t2 = await tidyFile(blob, type);
      tidying = false; busyClear();
      if (t2.ok) {
        take.blob = t2.blob; take.type = t2.type; take.size = t2.blob.size; take.tidy = true;
        take.name = take.name.replace(/\.(mp4|webm)$/, t2.type.includes('webm') ? '.webm' : '.mp4');
        if (stored) { try { await S.putTake(take); } catch {} }
      }
    }
    room.sync.update('takes', { [`${recN}/noAudio`]: !audioOk, [`${recN}/n`]: recN, [`${recN}/dur`]: dur, [`${recN}/at`]: recStart, [`${recN}/by`]: room.name, [`${recN}/size`]: blob.size, [`${recN}/scene`]: recScene });
    refreshThumb();
    readHealth();
    setTimeout(pump, 800);
  }
  // Merapikan butuh memori seukuran berkas. Batasi di HP; Mac merapikan sisanya saat menerima take.
  const TIDY_MAX = Math.min(900e6, ((navigator.deviceMemory || 4) * 1e9) / 10, IOS ? 160e6 : 600e6);
  // Unduh lewat browser HP membaca seluruh berkas ke memori. Di atas batas ini iPhone bisa memuat ulang halaman.
  const DL_MAX = IOS ? 160e6 : Infinity;
  // Tanda kerja berat yang sedang jalan. Bila halaman dimuat ulang di tengahnya, take itu tidak dicoba lagi dengan cara yang sama.
  const BUSY = 'prompter:busy';
  const busyMark = (op, id) => { try { localStorage.setItem(BUSY, JSON.stringify({ op, id, at: Date.now() })); } catch {} };
  const busyClear = () => { try { localStorage.removeItem(BUSY); } catch {} };
  const memTakes = [];
  // Mode aman: halaman Kamera tertutup sendiri tepat setelah dibuka. Take lama tidak dibaca dulu.
  const BOOT = 'prompter:boot';
  let safeBoot = false;
  try { const b = JSON.parse(localStorage.getItem(BOOT) || 'null'); const n = b && Date.now() - (b.at || 0) < 90000 ? (b.n || 0) + 1 : 1; safeBoot = n >= 3; localStorage.setItem(BOOT, JSON.stringify({ n, at: Date.now() })); } catch {}
  const bootOk = setTimeout(() => { try { localStorage.removeItem(BOOT); } catch {} }, 15000);
  onCleanup(() => clearTimeout(bootOk));
  const sessionTakes = [];
  const getTakes = async () => {
    if (safeBoot) return [...memTakes, ...sessionTakes];
    let a = []; try { a = await S.allTakes(); } catch {} return [...memTakes, ...a];
  };
  if (safeBoot) setTimeout(() => note(tr('Halaman Kamera sempat tertutup sendiri. Take lama tidak dibuka dulu supaya kamu bisa merekam. Take lama tetap tersimpan di HP.')), 2500);

  function makeThumb(blob) {
    return new Promise((res2, rej) => {
      const vv = document.createElement('video');
      vv.muted = true; vv.playsInline = true; vv.preload = 'auto';
      const url = URL.createObjectURL(blob);
      vv.src = url;
      const done = () => {
        try {
          const c = document.createElement('canvas');
          const w = 240, h = Math.round(240 * (vv.videoHeight || 16) / (vv.videoWidth || 9));
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(vv, 0, 0, w, h);
          res2(c.toDataURL('image/jpeg', 0.7));
        } catch (e) { rej(e); }
        URL.revokeObjectURL(url);
      };
      vv.onloadeddata = () => { vv.currentTime = Math.min(0.5, (vv.duration || 1) / 2); };
      vv.onseeked = done;
      vv.onerror = () => { URL.revokeObjectURL(url); rej(new Error('thumb')); };
      setTimeout(() => rej(new Error('timeout')), 6000);
    });
  }
  async function refreshThumb() {
    const t = await getTakes();
    const img = $('#gimg');
    if (!img) return;
    img.src = t[0] && t[0].thumb ? t[0].thumb : '';
    img.hidden = !(t[0] && t[0].thumb);
    $('#gcount').textContent = t.length ? t.length : '';
    $('#gal').classList.toggle('empty', !t.length);
    room.unsaved = t.filter(x => !x.saved && !x.sent).length;
  }
  refreshThumb();

  // ---------- Kirim take ke Studio ----------
  let sending = false;
  const sring = $('#sring');
  let tidying = false;
  let curTake = null, partIdx = 0, pendingPuts = [], partsFailed = false;
  // Pulihkan take yang terputus (halaman tertutup atau crash saat merekam).
  async function recoverParts() {
    let parts = [];
    try { parts = await S.allParts(); } catch { return; }
    const groups = {};
    parts.forEach(p => { if (!curTake || p.take !== curTake.id) (groups[p.take] = groups[p.take] || []).push(p); });
    for (const [id, ps] of Object.entries(groups)) {
      ps.sort((a, b) => a.i - b.i);
      const m = ps[0].meta || {};
      const type = m.type || 'video/mp4';
      const blob = new Blob(ps.map(p => p.blob), { type });
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const pz = x => String(x).padStart(2, '0');
      const take = { id, n: m.n || 0, scene: m.scene ?? -1, room: m.room || room.rid, at: m.at || ps[0].t, dur: Math.max(1000, ps[ps.length - 1].t - (m.at || ps[0].t)), type, name: `T${pz(m.n || 0)}-${tr('dipulihkan')}-${(room.name || tr('kamera')).replace(/[^a-z0-9]+/gi, '').slice(0, 12)}.${ext}`, size: blob.size, blob, thumb: '', saved: false, sent: false, recovered: true };
      try { await S.putTake(take); await S.delParts(id); } catch { continue; }
      if (take.room === room.rid) room.sync.update('takes', { [`${take.n}/n`]: take.n, [`${take.n}/dur`]: take.dur, [`${take.n}/at`]: take.at, [`${take.n}/by`]: room.name, [`${take.n}/size`]: blob.size, [`${take.n}/scene`]: take.scene, [`${take.n}/recovered`]: true });
      note(tr('Take {0} yang terputus berhasil dipulihkan.', take.n));
      refreshThumb();
    }
  }
  if (!safeBoot) setTimeout(recoverParts, 2500);
  // Halaman sempat dimuat ulang saat merapikan atau mengunduh take: tandai take itu supaya tidak mengulang.
  (async () => {
    let b = null; try { b = JSON.parse(localStorage.getItem(BUSY) || 'null'); } catch {}
    busyClear();
    if (!b || !b.id || Date.now() - (b.at || 0) > 30 * 60e3) return;
    const t = (await getTakes()).find(x => x.id === b.id);
    if (!t) return;
    if (b.op === 'tidy') t.tidyFail = true; else t.dlFail = true;
    try { await S.putTake(t); } catch {}
    setTimeout(() => note(b.op === 'tidy'
      ? tr('Halaman sempat dimuat ulang saat merapikan Take {0}. Take-nya masih ada di HP. Berkasnya terlalu besar untuk dirapikan di HP ini, jadi Studio di Mac yang merapikannya.', t.n)
      : tr('Halaman sempat dimuat ulang saat mengunduh Take {0}. Take-nya masih ada di HP. Ketuk Simpan untuk menyimpannya ke Foto, atau unduh dari tab Take di Studio.', t.n)), 3000);
  })();
  // Rotasi dan layar ditinggalkan saat merekam.
  let recOri = false, oriWarned = false;
  const landNow = () => window.matchMedia('(orientation: landscape)').matches;
  const onOri = () => { if (rec && !oriWarned && landNow() !== recOri) { oriWarned = true; note(tr('Jangan putar HP saat merekam. Arah video bisa berubah di tengah take.')); } };
  window.addEventListener('resize', onOri); onCleanup(() => window.removeEventListener('resize', onOri));
  const onVis = () => {
    if (document.visibilityState !== 'visible') return;
    const vt = stream && stream.getVideoTracks()[0];
    const dead = !vt || vt.readyState === 'ended' || vt.muted;
    if (rec && dead && rec.state !== 'inactive') { note(tr('Rekaman terhenti karena halaman Kamera ditinggalkan. Bagian yang sudah terekam disimpan.')); rec.stop(); }
    else if (!rec && dead && !starting) start({ noPick: true });
  };
  document.addEventListener('visibilitychange', onVis); onCleanup(() => document.removeEventListener('visibilitychange', onVis));
  async function pump() {
    if (sending || rec || tidying || !room.opts.autoSend) return;
    const dc = Object.values(room.takeChannels || {}).find(d => d.readyState === 'open');
    if (!dc) return;
    const gone = n => (((room.takes || {})[n] || {}).del);
    const t = (await getTakes()).slice().reverse().find(x => !x.sent && x.blob && !((x.sendFail || 0) >= 3) && !(x.room === room.rid && gone(x.n)));
    if (!t) return;
    // Pastikan berkasnya bisa dibaca sebelum dikirim. Bila tidak, jangan kirim ulang terus-menerus.
    try {
      const a = await t.blob.slice(0, 4096).arrayBuffer(), b = await t.blob.slice(Math.max(0, t.blob.size - 4096)).arrayBuffer();
      if (!a.byteLength || !b.byteLength) throw new Error('read');
    } catch {
      t.sendFail = (t.sendFail || 0) + 1; try { await S.putTake(t); } catch {}
      if (t.sendFail >= 3) note(tr('Take {0} tidak bisa dibaca di HP ini, jadi tidak bisa dikirim ke Studio.', t.n));
      setTimeout(pump, 2000 * t.sendFail); return;
    }
    sending = true; sring.hidden = false; sring.style.setProperty('--p', 0);
    try {
      await sendTake(dc, t, { name: t.name, mime: t.type, n: t.n, scene: t.scene, dur: t.dur, at: t.at, by: room.name, tidy: !!t.tidy, room: t.room }, p => sring.style.setProperty('--p', p.toFixed(3)), () => !!rec || beginning);
      t.sent = true;
      try { await S.putTake(t); } catch {}
      room.sync.update('takes', { [`${t.n}/sent`]: true });
    } catch {}
    sending = false; sring.hidden = true;
    refreshThumb();
    setTimeout(pump, 500);
  }
  // Studio minta hapus salinan di HP ini (take bertanda del=2 di ruangan ini).
  let pruning = false;
  async function prune() {
    if (pruning) return; pruning = true;
    try {
      const del = room.takes || {};
      let n = 0;
      for (const t of await getTakes()) {
        if (t.room !== room.rid || !del[t.n] || del[t.n].del !== 2) continue;
        if (rec && t.n === recN) continue;
        try { await S.delTake(t.id); } catch {}
        const i = memTakes.indexOf(t); if (i >= 0) memTakes.splice(i, 1);
        n++;
      }
      if (n) { refreshThumb(); readHealth(); }
    } finally { pruning = false; }
  }
  onCleanup(room.sub('takes', prune)); if (!safeBoot) setTimeout(prune, 1500);
  onCleanup(room.sub('takechan', () => setTimeout(pump, 500)));
  onCleanup(room.sub('opts', () => setTimeout(pump, 500)));

  // Rapikan take lama yang belum rapi. Tidak bisa sekaligus berbagi: iOS hanya membuka lembar Bagikan langsung dari ketukan.
  async function tidyTake(t) {
    if (t.tidy || !t.blob) return t;
    if (t.blob.size >= TIDY_MAX) { t.tidyFail = true; return t; }
    if (rec) return t;
    busyMark('tidy', t.id);
    const r = await tidyFile(t.blob, t.type);
    busyClear();
    if (r.ok) { t.blob = r.blob; t.type = r.type; t.size = r.blob.size; t.tidy = true; t.name = t.name.replace(/\.(mp4|webm)$/, r.type.includes('webm') ? '.webm' : '.mp4'); try { await S.putTake(t); } catch {} }
    else t.tidyFail = true;
    return t;
  }
  const CRIOS = /CriOS/.test(navigator.userAgent);
  function downloadTake(t) {
    if (t.dlFail || (t.size || t.blob.size) > DL_MAX) {
      note(tr('Take {0} terlalu besar untuk diunduh di browser HP ini. Ketuk Simpan untuk menyimpannya ke Foto, atau unduh dari tab Take di Studio.', t.n));
      return false;
    }
    busyMark('dl', t.id); setTimeout(busyClear, 20000);
    const u = URL.createObjectURL(t.blob);
    const a = document.createElement('a'); a.href = u; a.download = t.name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    // Berkas besar butuh waktu dibaca; jangan cabut alamatnya terlalu cepat.
    setTimeout(() => URL.revokeObjectURL(u), 180000);
    note(CRIOS ? tr('Berkas diunduh. Buka menu Chrome > Unduhan, ketuk berkasnya, lalu Bagikan > Simpan Video.') : tr('Berkas diunduh. Buka app File > Unduhan, ketuk berkasnya, lalu Bagikan > Simpan Video.'));
    return true;
  }
  // Simpan ke Foto lewat lembar Bagikan (pilih Simpan Video). Bila browser menolak, sarankan Unduh.
  async function saveTake(t, how = 'share') {
    const type = (t.type || 'video/mp4').split(';')[0];
    if (how === 'dl') { if (!downloadTake(t)) return false; t.saved = true; try { await S.putTake(t); } catch {} return true; }
    const file = new File([t.blob], t.name, { type });
    let can = false;
    try { can = !!navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] })); } catch {}
    if (!can) { note(tr('Browser ini tidak bisa membuka lembar Bagikan untuk video. Ketuk Unduh.')); return false; }
    try {
      await navigator.share({ files: [file] });
      t.saved = true; try { await S.putTake(t); } catch {}
      return true;
    } catch (e) {
      if (!e || e.name !== 'AbortError') note(`${tr('Lembar Bagikan gagal{0}. Ketuk Unduh untuk menyimpan berkasnya.', e && e.name ? ` (${e.name})` : '')}`);
      return false;
    }
  }

  async function openGallery() {
    if (rec) return;
    const w = document.createElement('div');
    w.className = 'modal dark';
    w.innerHTML = `<div class="sheet gallery"><div class="grabber"></div><div class="sheet-h"><span></span><b>${tr('Take')}</b><button class="ibtn round" data-x aria-label="${tr('Tutup')}">${icon('x')}</button></div><div id="glist"></div>${safeBoot ? `<p class="center"><button class="btn sm" id="gold">${tr('Tampilkan take lama')}</button></p><p class="muted small center">${tr('Take lama disembunyikan karena halaman sempat tertutup sendiri.')}</p>` : ''}<p class="muted small center" id="gusage"></p></div>`;
    document.body.appendChild(w);
    const close = () => { w.classList.add('closing'); setTimeout(() => w.remove(), 200); refreshThumb(); };
    w.querySelector('[data-x]').onclick = close;
    w.addEventListener('click', e => { if (e.target === w) close(); });
    const list = w.querySelector('#glist');
    const gold = w.querySelector('#gold');
    if (gold) gold.onclick = () => { safeBoot = false; gold.parentElement.nextElementSibling.remove(); gold.parentElement.remove(); render(); refreshThumb(); };
    const render = async () => {
      const takes = await getTakes();
      list.innerHTML = takes.length ? takes.map((t, i) => `<div class="gitem">
        <button class="gthumb" data-play="${i}" aria-label="${tr('Putar')}">${t.thumb ? `<img src="${t.thumb}" alt="">` : ''}<span>${icon('play')}</span></button>
        <div class="ginfo"><b>${t.scene >= 0 ? C.sceneLabel(t.scene) + ' · ' : ''}${tr('Take {0}', t.n)}</b><span class="muted small">${C.fmtDur(t.dur)} · ${(t.size / 1e6).toFixed(t.size < 1e7 ? 1 : 0)} MB · ${new Date(t.at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })}</span>
        <span class="gflags">${t.sent ? `<span class="flag ok">${icon('monitor-check')}Studio</span>` : ''}${t.saved ? `<span class="flag ok">${icon('check')}${tr('Foto')}</span>` : ''}</span>
        <div class="gact"><button class="ibtn ${t.saved ? 'on' : 'primary'}" data-save="${i}" aria-label="${tr('Simpan ke Foto')}" title="${tr('Simpan ke Foto')}">${icon(t.saved ? 'check' : 'share')}</button><button class="ibtn" data-dl="${i}" aria-label="${tr('Unduh berkas')}" title="${tr('Unduh berkas')}">${icon('download')}</button><button class="ibtn" data-del="${i}" aria-label="${tr('Hapus')}" title="${tr('Hapus')}">${icon('trash-2')}</button></div></div></div>`).join('')
        : `<div class="empty">${icon('images')}<span>${tr('Belum ada take')}</span></div>`;
      list.querySelectorAll('[data-play]').forEach(b => b.onclick = () => play(takes[+b.dataset.play]));
      list.querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
        const t = takes[+b.dataset.save];
        if (!t.tidy && !t.tidyFail) {
          b.disabled = true; b.innerHTML = '<i class="spin"></i>';
          await tidyTake(t);
          b.disabled = false; b.classList.add('ready'); b.innerHTML = `${icon('download')}<span>${tr('Simpan')}</span>`;
          note(tr('Take siap. Ketuk Simpan sekali lagi.'));
          b.onclick = async () => { b.disabled = true; await saveTake(t); render(); };
          return;
        }
        b.disabled = true; await saveTake(t); render();
      });
      list.querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => {
        const t = takes[+b.dataset.dl];
        if (!t.tidy && !t.tidyFail && !t.dlFail && (t.size || 0) <= DL_MAX) {
          b.disabled = true; b.innerHTML = '<i class="spin"></i>';
          await tidyTake(t);
          b.disabled = false; b.classList.add('ready'); b.innerHTML = `${icon('download')}<span>${tr('Unduh')}</span>`;
          note(tr('Berkas siap. Ketuk Unduh sekali lagi.'));
          b.onclick = async () => { await saveTake(t, 'dl'); render(); };
          return;
        }
        await saveTake(t, 'dl'); render();
      });
      list.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
        const t = takes[+b.dataset.del];
        if (!confirm(`${tr('Hapus take {0} dari HP ini?', t.n)}${t.saved || t.sent ? '' : (' ' + tr('Take ini belum disimpan ke Foto atau Studio.'))}`)) return;
        const mi = memTakes.indexOf(t); if (mi >= 0) memTakes.splice(mi, 1); else await S.delTake(t.id).catch(() => {});
        render();
      });
      const u = await S.usage();
      if (u && u.quota) w.querySelector('#gusage').textContent = `${(u.usage / 1e9).toFixed(1)} / ${(u.quota / 1e9).toFixed(0)} GB`;
    };
    render();
  }
  function play(t) {
    const u = URL.createObjectURL(t.blob);
    const w = document.createElement('div');
    w.className = 'modal player';
    w.innerHTML = `<div class="playwrap"><video src="${u}" controls playsinline autoplay></video><button class="ibtn glass round" data-x aria-label="${tr('Tutup')}">${icon('x')}</button></div>`;
    document.body.appendChild(w);
    const close = () => { w.querySelector('video').pause(); w.remove(); URL.revokeObjectURL(u); };
    w.querySelector('[data-x]').onclick = close;
    w.querySelector('video').onerror = () => { close(); note(tr('Take {0} tidak bisa diputar di HP ini. Coba kirim ke Studio di Mac.', t.n)); };
  }

  // ---------- Teks kecil di layar kamera ----------
  const ctext = $('#ctext'), ctin = $('#ctextin');
  let tmax = 1;
  const layoutText = () => {
    ctin.innerHTML = room.parsed.html;
    const H = ctext.clientHeight;
    ctin.style.paddingTop = (H * 0.35) + 'px'; ctin.style.paddingBottom = (H * 0.65) + 'px';
    tmax = Math.max(1, ctin.offsetHeight - H);
  };
  layoutText(); onCleanup(room.sub('script', layoutText));

  // ---------- Kontrol dari Studio ----------
  const me = () => (room.devices || {})[room.id] || {};
  let lastCtl = (me().ctl && me().ctl.at) || 0;
  const applied = {};
  const onCtl = async () => {
    const ctl = me().ctl;
    if (!ctl || !ctl.at || ctl.at <= lastCtl) return;
    lastCtl = ctl.at;
    if (ctl.at < room.sync.now() - 20000) return;
    const ch = k => ctl[k] !== undefined && JSON.stringify(ctl[k]) !== JSON.stringify(applied[k]);
    const mark = k => { applied[k] = ctl[k]; };
    if (ch('arm')) { armed = ctl.arm !== false; setPref('armed', armed ? '1' : '0'); mark('arm'); updChips(); }
    if (ch('dark')) { setDarkRec(ctl.dark !== false); mark('dark'); }
    if (!rec) {
      let restart = false;
      if (ch('res') && RES[ctl.res]) { res = ctl.res; setPref('res', res); restart = true; mark('res'); }
      if (ch('fps') && [24, 30, 60].includes(+ctl.fps)) { fps = +ctl.fps; setPref('fps', fps); restart = true; mark('fps'); }
      if (ch('facing') && ['user', 'environment'].includes(ctl.facing)) { facing = ctl.facing; setPref('facing', facing); restart = true; mark('facing'); }
      if (restart) await start();
    }
    if (ch('zoom') && zoom.ok) { zoomTo(+ctl.zoom); mark('zoom'); }
    if (ch('ec') && caps.exposureCompensation) { applyAdv({ exposureCompensation: +ctl.ec }); curVals.ec = +ctl.ec; $('#expr').value = +ctl.ec; mark('ec'); }
    if ((ch('iso') || ch('et')) && (caps.iso || caps.exposureTime)) {
      const autoIso = ctl.iso == null || ctl.iso === 'auto', autoEt = ctl.et == null || ctl.et === 'auto';
      if (autoIso && autoEt) applyAdv({ exposureMode: 'continuous' });
      else { const a = { exposureMode: 'manual' }; if (caps.iso && !autoIso) a.iso = +ctl.iso; if (caps.exposureTime && !autoEt) a.exposureTime = +ctl.et; applyAdv(a); }
      curVals.iso = ctl.iso; curVals.et = ctl.et; mark('iso'); mark('et');
    }
    if (ch('wbk')) { setPref('wb', ctl.wbk === 'auto' ? 'auto' : String(ctl.wbk)); applyWB(); mark('wbk'); }
    if (ch('focus') && caps.focusDistance) { if (ctl.focus === 'auto') applyAdv({ focusMode: 'continuous' }); else applyAdv({ focusMode: 'manual', focusDistance: +ctl.focus }); curVals.focus = ctl.focus; mark('focus'); }
    if (ch('poi') && ctl.poi) { const r = camEl.getBoundingClientRect(); focusAt(ctl.poi.x, ctl.poi.y, r.left + ctl.poi.x * r.width, r.top + ctl.poi.y * r.height); mark('poi'); }
    if (ch('torch') && caps.torch) { torchOn = !!ctl.torch; applyAdv({ torch: torchOn }); mark('torch'); updChips(); }
    presence();
  };
  onCleanup(room.sub('devices', onCtl));

  const onState = () => {
    const s = room.st, r = s.rec || {};
    if (r.on && !rec && armed && !r.practice && (r.at || 0) >= joinedAt - 2000 && (r.at || 0) >= room.sync.now() - 15000 && r.n !== recN) begin(r.n, r.scene);
    if (!r.on && rec && rec.state !== 'inactive') rec.stop();
  };
  onCleanup(room.sub('state', onState));

  let raf;
  const buf = new Uint8Array(256);
  const tick = () => {
    const now = room.sync.now();
    $('#rtime').textContent = rec ? C.fmtDur(now - recStart).padStart(5, '0') : '00:00';
    if (analyser) {
      analyser.getByteTimeDomainData(buf);
      let peak = 0; for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
      const lv = Math.min(1, peak / 100);
      const el = $('#lvl'); el.style.width = (lv * 100).toFixed(0) + '%'; el.classList.toggle('hot', lv > 0.9);
    }
    const s = room.st;
    const cv = C.cdView(s, now), cd = $('#cd'); cd.hidden = !cv; if (cv) { cd.classList.toggle('breath', cv.breath); cd.innerHTML = cv.breath ? `<span class="br" style="--f:${cv.frac.toFixed(3)}"></span>` : cv.num; }
    if (showText) ctin.style.transform = `translate3d(0,${(-room.pos(now) * tmax).toFixed(1)}px,0)`;
    raf = requestAnimationFrame(tick);
  };
  tick();
  onCleanup(startCameraShare(room));
  onCleanup(() => {
    cancelAnimationFrame(raf); cancelAnimationFrame(ramp);
    if (rec && rec.state !== 'inactive') rec.stop();
    if (stream) stream.getTracks().forEach(t => t.stop());
    room.camStream = null;
    try { audioCtx && audioCtx.close(); } catch {}
    room.setPresence({ cam: null });
  });
  window.onbeforeunload = () => rec ? tr('Sedang merekam.') : undefined;
  onCleanup(() => { window.onbeforeunload = null; });
}
