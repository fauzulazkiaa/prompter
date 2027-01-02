// Jendela kecil gambar langsung dari HP Kamera di layar Prompter.
// Hanya pratinjau (tanpa jalur take), redup saat merekam, posisinya bisa digeser ke dekat lensa.
import { createViewer } from './rtc.js';
import { tr } from './i18n.js';

const KEY = 'prompter:pip';
const POS = ['tc', 'tr', 'br', 'bl', 'tl'];

export function mountPip(room, host, toggleBtn, { icon, onCleanup }) {
  if (!window.RTCPeerConnection) { if (toggleBtn) toggleBtn.hidden = true; return; }
  let cfg = { show: true, pos: 'tc', big: false, cam: '' };
  try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
  const landMq = window.matchMedia('(orientation: landscape)');
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch {} };

  const el = document.createElement('div');
  el.className = 'pip';
  el.innerHTML = `
    <div class="pipmir"><video muted playsinline autoplay></video></div>
    <div class="pip-wait">${icon('video')}<span>${tr('Menyambung…')}</span></div>
    <button class="pip-name" data-p="cam" aria-label="${tr('Ganti kamera')}"></button>
    <div class="pip-bar">
      <button data-p="move" aria-label="${tr('Pindahkan')}">${icon('move')}</button>
      <button data-p="size" aria-label="${tr('Ubah ukuran')}">${icon('maximize-2')}</button>
      <button data-p="hide" aria-label="${tr('Sembunyikan')}">${icon('eye-off')}</button>
    </div>`;
  host.appendChild(el);
  const video = el.querySelector('video'), wait = el.querySelector('.pip-wait'), name = el.querySelector('.pip-name');
  ['pointerdown', 'pointerup', 'click', 'wheel'].forEach(t => el.addEventListener(t, e => e.stopPropagation()));

  const viewer = createViewer(room, { preview: true });
  let watching = null, barT, failT;
  const onRot = () => apply();
  landMq.addEventListener ? landMq.addEventListener('change', onRot) : landMq.addListener(onRot);
  onCleanup(() => { viewer.stopAll(); el.remove(); clearTimeout(barT); clearTimeout(failT); host.classList.remove('pr-t', 'pr-b', 'pr-l', 'pr-r', 'pr-big'); landMq.removeEventListener ? landMq.removeEventListener('change', onRot) : landMq.removeListener(onRot); });

  const camList = () => Object.entries(room.devices || {})
    .filter(([, d]) => d && d.role === 'camera' && d.cam && d.cam.ready)
    .sort((a, b) => (b[1].cam.rec ? 1 : 0) - (a[1].cam.rec ? 1 : 0) || (a[1].name || '').localeCompare(b[1].name || ''));
  const pick = () => {
    const list = camList();
    if (!list.length) return null;
    return list.find(([id]) => id === cfg.cam) || list[0];
  };

  // Saat HP miring, jendela pindah ke sisi kiri atau kanan; teks diberi ruang supaya tidak tertutup.
  const side = () => (cfg.pos === 'tl' || cfg.pos === 'bl') ? 'l' : 'r';
  const apply = () => {
    const c = pick();
    const on = cfg.show && !!c;
    const land = landMq.matches;
    el.hidden = !on;
    el.className = `pip pos-${cfg.pos}${land ? ` land side-${side()}` : ''}${cfg.big ? ' big' : ''}${room.st.rec && room.st.rec.on ? ' dim' : ''}${el.classList.contains('bar') ? ' bar' : ''}`;
    host.classList.remove('pr-t', 'pr-b', 'pr-l', 'pr-r', 'pr-big');
    if (on) {
      host.classList.add(land ? `pr-${side()}` : (cfg.pos[0] === 'b' ? 'pr-b' : 'pr-t'));
      if (cfg.big) host.classList.add('pr-big');
    }
    if (toggleBtn) { toggleBtn.hidden = !c; toggleBtn.classList.toggle('on', on); }
    const id = on ? c[0] : null;
    if (id !== watching) {
      if (watching) viewer.stop(watching);
      watching = id;
      video.srcObject = null; wait.hidden = false;
      clearTimeout(failT);
      const msg = wait.querySelector('span'); msg.textContent = tr('Menyambung…');
      const fail = () => { wait.hidden = false; msg.textContent = tr('Gambar belum masuk. Coba sambungkan kedua HP ke Wi‑Fi yang sama.'); };
      if (id) {
        failT = setTimeout(() => { if (!video.srcObject) fail(); }, 12000);
        viewer.watch(id, s => { clearTimeout(failT); video.srcObject = s; video.play().catch(() => {}); wait.hidden = true; }, st => { if (st === 'failed' || st === 'disconnected') fail(); });
      }
    }
    if (c) name.textContent = `${c[1].name || tr('Kamera')}${camList().length > 1 ? ' ›' : ''}`;
  };
  const showBar = () => { el.classList.add('bar'); clearTimeout(barT); barT = setTimeout(() => el.classList.remove('bar'), 2500); };

  el.addEventListener('click', e => {
    const b = e.target.closest('[data-p]');
    if (!b) { showBar(); return; }
    const k = b.dataset.p;
    if (k === 'move') cfg.pos = landMq.matches ? (side() === 'r' ? 'tl' : 'tr') : POS[(POS.indexOf(cfg.pos) + 1) % POS.length];
    else if (k === 'size') cfg.big = !cfg.big;
    else if (k === 'hide') cfg.show = false;
    else if (k === 'cam') {
      const list = camList(); if (list.length < 2) { showBar(); return; }
      const i = list.findIndex(([id]) => id === watching);
      cfg.cam = list[(i + 1) % list.length][0];
    }
    save(); apply(); showBar();
  });
  if (toggleBtn) toggleBtn.onclick = e => { e.stopPropagation(); cfg.show = !cfg.show; save(); apply(); if (cfg.show) showBar(); };

  apply();
  ['devices', 'state'].forEach(k => onCleanup(room.sub(k, apply)));
  return { el };
}
