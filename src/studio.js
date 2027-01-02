// Peran Studio (khusus desktop): naskah dan adegan, monitor kamera dengan LUT dan skop,
// kontrol kamera jarak jauh, take yang terkirim dari HP, cek sebelum rekam, tampilan, gerak.
import * as C from './core.js';
import { createViewer } from './rtc.js';
import * as S from './store.js';
import { tidyFile } from './remuxload.js';
import { createMonitor, createScopes, BUILTIN, genLut, parseCube, analyzeFrame } from './monitor.js';
import { tr, LOCALE } from './i18n.js';

const pref = (k, d) => localStorage.getItem('prompter:studio:' + k) ?? d;
const setPref = (k, v) => localStorage.setItem('prompter:studio:' + k, v);
const gb = n => n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)} GB` : `${Math.round(n / 1e6)} MB`;
const fmtZ = z => (z < 1 ? z.toFixed(1).replace(/^0/, '') : (Math.abs(z - Math.round(z)) < 0.05 ? String(Math.round(z)) : z.toFixed(1))) + '×';

export function renderStudio(room, ui) {
  const { app, onCleanup, bindControls, devicesHTML, keyboard, icon, mountText, precheck, healthTags, toast } = ui;
  document.body.className = 'is-studio';
  let tab = pref('tab', 'cam');
  let sel = pref('sel', '');
  app.innerHTML = `
  <header class="sbar" id="sbar">
    <div class="sbar-l">
      <button class="chip" id="roomchip" aria-label="${tr('Ruangan {0}', C.esc(room.code))}" title="${tr('Kode, QR, dan perangkat tersambung')}"><span class="chip-ic r-studio">${icon('monitor')}</span><span>${C.esc(room.code)}</span>${icon('chevron-down')}</button>
      <span class="conn" data-conn></span>
      <div class="modeseg seg" data-modeseg><button data-act="mode-rec">${icon('circle-dot')}${tr('Rekam')}</button><button data-act="mode-practice">${icon('graduation-cap')}${tr('Latihan')}</button></div>
    </div>
    <div class="sbar-c">
      <button class="tbtn sm" data-act="para-prev" aria-label="${tr('Paragraf sebelumnya')}" title="[">${icon('skip-back')}</button>
      <button class="tbtn sm" data-act="back" aria-label="${tr('Mundur 5 detik')}" title="←">${icon('rotate-ccw')}</button>
      <button class="bigbtn sm" data-act="main" aria-label="${tr('Rekam atau mulai')}" title="${tr('Spasi')}"></button>
      <button class="tbtn sm" data-act="fwd" aria-label="${tr('Maju 5 detik')}" title="→">${icon('rotate-cw')}</button>
      <button class="tbtn sm" data-act="para-next" aria-label="${tr('Paragraf berikutnya')}" title="]">${icon('skip-forward')}</button>
      <div class="tc"><span class="tc-take" id="tctake">T—</span><span class="mini" data-out="left"></span><span class="tc-st" id="tcst"></span></div>
    </div>
    <div class="sbar-r">
      <button class="pillbtn" data-act="text" aria-label="${tr('Jalankan teks tanpa merekam')}" title="${tr('Jalankan teks tanpa merekam (P)')}"></button>
      <button class="pillbtn flub" data-act="flub" aria-label="${tr('Tandai salah ucap')}" title="M">${icon('flag')}${tr('Salah')}</button>
      <button class="pillbtn" data-act="good" aria-label="${tr('Take bagus')}" title="G">${icon('star')}${tr('Bagus')}</button>
      <button class="tbtn sm" data-act="mirror-quick" aria-label="${tr('Cermin cepat')}" title="${tr('Cermin')}">${icon('flip-horizontal-2')}</button>
      <button class="checkpill" id="checkpill" aria-label="${tr('Cek sebelum rekam')}"></button>
    </div>
    <input class="scrub" type="range" data-in="pos" min="0" max="1000" value="0" aria-label="${tr('Posisi')}">
  </header>
  <main class="studio">
    <aside class="pane left">
      <div class="seg tabs ltabs" role="tablist"><button data-ltab="script" role="tab">${icon('file-text')}${tr('Naskah')}</button><button data-ltab="scenes" role="tab">${icon('list-video')}${tr('Adegan')}</button></div>
      <div class="lpane" id="lp-script">
      <div class="pane-h"><span class="muted small" id="sstat"></span><span class="spacer"></span>
        <button class="ibtn sm" id="imp" title="${tr('Impor .txt')}" aria-label="${tr('Impor file teks')}">${icon('file-up')}</button>
        <button class="ibtn sm" id="lib" title="${tr('Pustaka naskah')}" aria-label="${tr('Pustaka naskah')}">${icon('library')}</button>
        <input type="file" id="file" accept=".txt,text/plain" hidden></div>
      <textarea id="ed" spellcheck="false" placeholder="${tr('@placeholder')}"></textarea>
      <div class="pane-f muted small"><span id="scount"></span><span>${tr('# adegan · // catatan · [JEDA]')}</span></div>
      <div class="sstats" id="sstats"></div>
      </div>
      <div class="lpane" id="lp-scenes"><div class="scenelist" id="scenelist"></div></div>
    </aside>
    <section class="s-center">
      <div class="viewer" id="viewer">
        <div class="vstage" id="vstage">
        <video id="vv" playsinline muted autoplay></video>
        <canvas id="vc" hidden></canvas>
        <div class="vgrid" id="vgrid" hidden></div>
        </div>
        <div class="vempty" id="vempty">${icon('video')}<span>${tr('Belum ada kamera')}</span></div>
        <div class="vlabel" id="vlabel"></div>
        <div class="vtools">
          <select id="lutsel" aria-label="LUT"></select>
          <button class="vt" data-mon="fc" title="False color">${icon('palette')}<span>False color</span></button>
          <button class="vt" data-mon="zebra" title="Zebra">${icon('align-justify')}<span>Zebra</span></button>
          <button class="vt" data-mon="peak" title="Focus peaking">${icon('focus')}<span>Peaking</span></button>
          <button class="vt" data-mon="grid" title="Grid">${icon('grid-3x3')}</button>
          <button class="vt" id="lutimp" title="${tr('Impor LUT .cube')}">${icon('file-up')}<span>LUT</span></button>
          <button class="vt" id="scopet" title="${tr('Tampilkan atau sembunyikan histogram dan waveform')}">${icon('chart-column')}<span>Scope</span></button>
          <input type="file" id="lutfile" accept=".cube" hidden>
        </div>
        <span class="vhint">${icon('crosshair')}${tr('Klik gambar untuk fokus')}</span>
        <div class="vwarn" id="vwarn"></div>
      </div>
      <div class="strip" id="strip"></div>
      <div class="scopes">
        <div class="scope"><span>Histogram</span><canvas id="hist" width="320" height="110"></canvas></div>
        <div class="scope"><span>Waveform</span><canvas id="wave" width="320" height="110"></canvas></div>
        <div class="scope pv"><span>Prompter</span><div class="preview" id="pv"></div></div>
      </div>
    </section>
    <aside class="pane right">
      <div class="seg tabs rtabs" role="tablist">
        <button data-tab="cam" role="tab">${tr('Kamera')}</button>
        <button data-tab="takes" role="tab">${tr('Take')}</button>
        <button data-tab="rec" role="tab">${tr('Rekam')}</button>
        <button data-tab="look" role="tab">${tr('Teks')}</button>
        <button data-tab="motion" role="tab">${tr('Gerak')}</button>
      </div>
      <div class="tabpane" id="pane-cam"></div>
      <div class="tabpane" id="pane-takes"></div>
      <div class="tabpane" id="pane-rec"></div>
      <div class="tabpane" id="pane-look"></div>
      <div class="tabpane" id="pane-motion"></div>

    </aside>
  </main>`;
  ui.bindHeader(app);
  C.keepAwake(true);
  keyboard();
  const $ = s => app.querySelector(s);
  bindControls($('#sbar'));

  $('#roomchip').onclick = () => ui.openRoomSheet();
  // ---------- Panel kiri: Naskah / Adegan ----------
  const showL = t => {
    setPref('ltab', t);
    app.querySelectorAll('[data-ltab]').forEach(b => { b.classList.toggle('on', b.dataset.ltab === t); b.setAttribute('aria-selected', b.dataset.ltab === t); });
    app.querySelectorAll('.lpane').forEach(p => { p.hidden = p.id !== 'lp-' + t; });
  };
  app.querySelectorAll('[data-ltab]').forEach(b => b.onclick = () => showL(b.dataset.ltab));
  showL(pref('ltab', 'script'));
  // ---------- Scope ----------
  const showScopes = on => { setPref('scopes', on ? '1' : '0'); $('.scopes').hidden = !on; $('#scopet').classList.toggle('on', on); requestAnimationFrame(fitStage); };
  $('#scopet').onclick = () => showScopes($('.scopes').hidden);
  // ---------- Monitor mengikuti rasio video ----------
  const fitStage = () => {
    const vw0 = $('#viewer'), st = $('#vstage'), vid = $('#vv');
    if (!vw0 || !st) return;
    const W = vw0.clientWidth, H = vw0.clientHeight, ar = (vid.videoWidth && vid.videoHeight) ? vid.videoWidth / vid.videoHeight : 16 / 9;
    let w = W, h = W / ar;
    if (h > H) { h = H; w = H * ar; }
    st.style.width = Math.floor(w) + 'px'; st.style.height = Math.floor(h) + 'px';
  };
  const ro = new ResizeObserver(fitStage); ro.observe($('#viewer')); onCleanup(() => ro.disconnect());
  $('#vv').addEventListener('loadedmetadata', fitStage); $('#vv').addEventListener('resize', fitStage);
  showScopes(pref('scopes', '1') === '1');
  // ---------- Tab ----------
  const showTab = t => {
    if (t === 'dev') t = 'cam';
    tab = t; setPref('tab', t);
    app.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
    app.querySelectorAll('.tabpane').forEach(p => { p.hidden = p.id !== 'pane-' + t; });
  };
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  showTab(tab);
  // Setelah take selesai, buka daftar Take supaya hasilnya langsung terlihat.
  let wasRec = !!(room.st.rec && room.st.rec.on && !room.st.rec.practice);
  onCleanup(room.sub('state', () => {
    const r = room.st.rec || {}, now = !!(r.on && !r.practice);
    if (wasRec && !now) showTab('takes');
    wasRec = now;
  }));

  // ---------- Pratinjau prompter ----------
  const tv = mountText($('#pv'), room, { scale: 0.3 });
  onCleanup(() => tv.destroy());
  let raf;
  const tick = () => {
    tv.tick(room.pos());
    const r = room.st.rec || {};
    $('#tctake').textContent = r.on ? `${r.scene >= 0 ? C.sceneLabel(r.scene) + ' ' : ''}T${r.n}` : `T${(r.n || 0) + 1}`;
    $('#tctake').classList.toggle('rec', !!r.on);
    $('#viewer').classList.toggle('recording', !!r.on);
    raf = requestAnimationFrame(tick);
  };
  tick(); onCleanup(() => cancelAnimationFrame(raf));

  // ---------- Naskah ----------
  const ed = $('#ed'), sstat = $('#sstat'), scount = $('#scount');
  let typing = null;
  const count = () => {
    const st = C.scriptStats(ed.value, room.st.wpm);
    scount.textContent = tr('{0} kata · {1}', st.words, C.fmtDur(st.dur));
    const box = $('#sstats');
    box.innerHTML = `<div class="statrow"><span><b>${st.sentences}</b>${tr('kalimat')}</span><span><b>${st.avg ? st.avg.toFixed(1) : '0'}</b>${tr('kata/kalimat')}</span><span class="${st.longs.length ? 'warnt' : ''}"><b>${st.longs.length}</b>${tr('terlalu panjang')}</span></div>` +
      (st.longs.length ? `<div class="longs">${st.longs.slice(0, 6).map((l, i) => `<button class="longrow" data-long="${i}" title="${tr('Pilih kalimat ini di naskah')}"><span class="lw">${l.words}</span><span class="lt">${C.esc(l.text.length > 90 ? l.text.slice(0, 90) + '…' : l.text)}</span></button>`).join('')}${st.longs.length > 6 ? `<span class="muted small">${tr('dan {0} lagi', st.longs.length - 6)}</span>` : ''}<p class="muted small">${tr('Lebih dari 22 kata biasanya tidak muat satu napas. Pecah jadi dua kalimat.')}</p></div>` : '');
    box.querySelectorAll('[data-long]').forEach(b => b.onclick = () => {
      const l = st.longs[+b.dataset.long], words = l.text.split(' ').slice(0, 4);
      const re = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'));
      const m = re.exec(ed.value); if (!m) return;
      ed.focus(); ed.setSelectionRange(m.index, Math.min(ed.value.length, m.index + l.text.length + 8));
      const lh = parseFloat(getComputedStyle(ed).lineHeight) || 20; ed.scrollTop = Math.max(0, ed.value.slice(0, m.index).split('\n').length * lh - ed.clientHeight / 3);
    });
  };
  const fromRoom = () => { if (typing || document.activeElement === ed) return; const t = room.script?.text ?? ''; if (t !== ed.value) ed.value = t; count(); };
  fromRoom(); onCleanup(room.sub('script', fromRoom)); onCleanup(room.sub('state', count));
  ed.addEventListener('input', () => {
    sstat.textContent = '…'; count();
    clearTimeout(typing);
    typing = setTimeout(async () => {
      typing = null;
      if (ed.value.length > C.MAX_SCRIPT) { sstat.innerHTML = `<b class="badt">${tr('{0}/{1} karakter, belum tersimpan', ed.value.length.toLocaleString(LOCALE), C.MAX_SCRIPT.toLocaleString(LOCALE))}</b>`; toast(C.tooLongMsg(ed.value.length)); return; }
      try { await room.setText(ed.value); sstat.innerHTML = icon('check'); } catch { sstat.textContent = tr('Belum tersimpan'); }
    }, 600);
  });
  ed.addEventListener('blur', () => setTimeout(fromRoom, 800));
  onCleanup(() => clearTimeout(typing));
  $('#imp').onclick = () => $('#file').click();
  $('#file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const t = await f.text();
    if (t.length > C.MAX_SCRIPT) { toast(C.tooLongMsg(t.length)); e.target.value = ''; return; }
    ed.value = t; await room.setText(t); await room.actions.reset(); count(); e.target.value = '';
  };

  // Adegan
  const drawScenes = () => {
    const sc = room.parsed.scenes, r = room.st.rec || {};
    const cur = typeof r.scene === 'number' ? r.scene : -1;
    const takes = Object.values(room.takes || {}).filter(t => t && !t.del);
    $('#scenelist').innerHTML = sc.length ? `<button class="scrow ${cur < 0 ? 'on' : ''}" data-sc="-1"><b>${tr('Semua')}</b><span class="muted small">${tr('{0} take', takes.length)}</span></button>` + sc.map((x, i) => {
      const tk = takes.filter(t => t.scene === i), good = tk.some(t => t.good);
      return `<button class="scrow ${cur === i ? 'on' : ''}" data-sc="${i}"><span class="scn">${C.sceneLabel(i)}</span><span class="sct"><b>${C.esc(x.title)}</b><span class="muted small">${tr('{0} kata · {1} · {2} take', x.words, C.fmtDur(x.words / room.st.wpm * 60000), tk.length)}</span></span>${good ? icon('star', 'gold') : ''}</button>`;
    }).join('') : `<p class="muted small pad">${tr('Awali baris dengan')} <b>#</b> ${tr('untuk membagi naskah per adegan, lalu rekam ulang satu adegan saja.')}</p>`;
    $('#scenelist').querySelectorAll('[data-sc]').forEach(b => b.onclick = () => ui.pickScene(+b.dataset.sc));
  };
  drawScenes(); ['script', 'state', 'takes'].forEach(k => onCleanup(room.sub(k, drawScenes)));

  // Pustaka naskah (disimpan di ruangan)
  $('#lib').onclick = () => {
    const w = document.createElement('div');
    w.className = 'modal';
    const draw = () => {
      const lib = (room.script && room.script.library) || {};
      const items = Object.entries(lib).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
      w.innerHTML = `<div class="sheet"><div class="sheet-h"><button class="ibtn round" data-x aria-label="${tr('Tutup')}">${icon('x')}</button><b>${tr('Pustaka naskah')}</b><button class="ibtn round primary" data-add title="${tr('Simpan naskah sekarang')}" aria-label="${tr('Simpan naskah sekarang')}">${icon('save')}</button></div>
        <div class="liblist">${items.length ? items.map(([id, it]) => `<div class="libitem"><div><b>${C.esc(it.name)}</b><span class="muted small">${tr('{0} kata · {1}', C.parseScript(it.text).words, new Date(it.at).toLocaleDateString(LOCALE))}</span></div><button class="ibtn sm" data-load="${id}" title="${tr('Pakai')}" aria-label="${tr('Pakai')}">${icon('upload')}</button><button class="ibtn sm" data-del="${id}" title="${tr('Hapus')}" aria-label="${tr('Hapus')}">${icon('trash-2')}</button></div>`).join('') : `<p class="muted small">${tr('Kosong')}</p>`}</div></div>`;
      w.querySelector('[data-x]').onclick = () => w.remove();
      w.querySelector('[data-add]').onclick = async () => {
        const first = (ed.value.trim().split('\n')[0] || tr('Naskah')).replace(/^(\/\/|#)\s*/, '').slice(0, 40);
        const name = prompt(tr('Nama naskah'), first); if (!name) return;
        if (items.length >= 30) { alert(tr('Pustaka penuh (30). Hapus salah satu dulu.')); return; }
        await room.sync.update('script', { ['library/' + Date.now().toString(36)]: { name: name.slice(0, 60), text: ed.value.slice(0, C.MAX_SCRIPT), at: room.sync.now() } });
        draw();
      };
      w.querySelectorAll('[data-load]').forEach(b => b.onclick = async () => { const it = lib[b.dataset.load]; ed.value = it.text; await room.setText(it.text); await room.actions.reset(); count(); w.remove(); });
      w.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm(tr('Hapus naskah ini dari pustaka?'))) return; await room.sync.update('script', { ['library/' + b.dataset.del]: null }); draw(); });
    };
    document.body.appendChild(w);
    w.addEventListener('click', e => { if (e.target === w) w.remove(); });
    draw();
  };

  // ---------- Kamera: pratinjau, pemilihan, monitor ----------
  const streams = {};
  const strip = $('#strip');
  const tiles = {};
  const vv = $('#vv'), vc = $('#vc');
  let monitor = null, scopes = null;
  const mon = { fc: false, zebra: false, peak: false, grid: pref('grid', '0') === '1' };
  let luts = {};
  let lutKey = pref('lut', '');
  // Take dari HP
  const recv = {};
  let dirHandle = null;
  const onTake = async (camId, meta, blob) => {
    // Take sudah dihapus di Studio (hanya untuk ruangan ini).
    if ((!meta.room || meta.room === room.rid) && ((room.takes || {})[meta.n] || {}).del) return;
    // Simpan berkas aslinya dulu supaya HP langsung tahu take sudah sampai. Perapian jalan sesudahnya.
    const item = { id: meta.id, name: meta.name, n: meta.n, scene: meta.scene, dur: meta.dur, at: meta.at, by: meta.by, size: blob.size, type: meta.mime, blob, got: Date.now(), room: meta.room || room.rid };
    let inMem = false;
    try { await S.putInbox(item); } catch { memInbox.unshift(item); inMem = true; }
    toast(tr('Take {0} dari {1} masuk', meta.n, meta.by || tr('kamera')));
    drawTakes();
    (async () => {
      if (!meta.tidy) {
        // Berkas langsung dari perekam browser: rapikan supaya bisa diputar di QuickTime dan Finder.
        const r = await tidyFile(blob, meta.mime);
        if (r.ok) {
          item.blob = r.blob; item.type = r.type; item.size = r.blob.size; item.tidy = true;
          item.name = meta.name.replace(/\.(mp4|webm)$/, r.type.includes('webm') ? '.webm' : '.mp4');
          if (!inMem) { try { await S.putInbox(item); } catch {} }
        }
      }
      if (dirHandle) await writeToFolder(item).catch(() => {});
      drawTakes();
    })();
  };
  const onProgress = (camId, meta, p) => { if (p == null) delete recv[meta.id]; else recv[meta.id] = { ...meta, p, camId }; drawRecv(); };
  const memInbox = [];
  const viewer = window.RTCPeerConnection ? createViewer(room, { onTake, onProgress }) : null;
  onCleanup(() => viewer && viewer.stopAll());

  const camIds = () => { const d = room.devices || {}; return Object.keys(d).filter(id => d[id].role === 'camera'); };
  // Sambungan video ke tiap kamera: coba ulang otomatis sampai 3 kali, lalu tampilkan tombol Coba lagi.
  const conn = {};
  const setTile = (id, st) => {
    const t = tiles[id]; if (!t) return;
    conn[id] = { ...(conn[id] || {}), st };
    t.classList.toggle('connecting', st === 'connecting');
    t.classList.toggle('failed', st === 'failed');
    paintTile(id);
  };
  function watch(id, manual = false) {
    if (!viewer || !tiles[id]) return;
    const c = conn[id] = conn[id] || { tries: 0 };
    if (manual) c.tries = 0;
    c.tries++;
    clearTimeout(c.dog); clearTimeout(c.retry);
    setTile(id, 'connecting');
    const again = () => {
      clearTimeout(c.dog); clearTimeout(c.retry);
      if (!tiles[id]) return;
      if (c.tries < 3) { c.retry = setTimeout(() => watch(id), 1500 * c.tries); setTile(id, 'connecting'); }
      else { viewer.stop(id); setTile(id, 'failed'); }
    };
    // Tidak ada gambar dalam 12 detik: anggap gagal dan coba lagi.
    c.dog = setTimeout(again, 12000);
    viewer.watch(id, s => {
      clearTimeout(c.dog); c.tries = 0;
      streams[id] = s; const v = tiles[id] && tiles[id].querySelector('video'); if (v) v.srcObject = s;
      setTile(id, 'ok'); if (id === sel) showSel();
    }, state => {
      if (state === 'connected') { clearTimeout(c.dog); c.tries = 0; setTile(id, 'ok'); }
      else if (state === 'failed') again();
      else if (state === 'disconnected') { clearTimeout(c.retry); c.retry = setTimeout(() => { if (conn[id] && conn[id].st !== 'ok') again(); }, 5000); setTile(id, 'connecting'); }
    });
  }
  onCleanup(() => Object.values(conn).forEach(c => { clearTimeout(c.dog); clearTimeout(c.retry); }));
  function paintTile(id) {
    const t = tiles[id], x = (room.devices || {})[id]; if (!t) return;
    const c = x && x.cam || {}, gone = ui.isStale(x), st = (conn[id] || {}).st;
    const msg = gone ? tr('Terputus') : !c.ready ? tr('Kamera belum menyala') : st === 'failed' ? tr('Gagal tersambung') : st === 'connecting' || !streams[id] ? tr('Menyambung…') : '';
    const el = t.querySelector('.st-state');
    el.innerHTML = msg ? `${msg}${st === 'failed' && !gone && c.ready ? `<b class="st-retry">${tr('Coba lagi')}</b>` : ''}` : '';
    el.hidden = !msg;
    t.classList.toggle('stale', gone);
    if (id === sel) paintEmpty();
  }
  // Monitor besar tanpa gambar: jelaskan sebabnya dan beri jalan keluar.
  function paintEmpty() {
    const e = $('#vempty');
    if (!sel) { e.hidden = false; e.innerHTML = `${icon('video')}<span>${tr('Belum ada kamera')}</span>`; return; }
    if (streams[sel] && (conn[sel] || {}).st !== 'failed') { e.hidden = true; return; }
    const x = (room.devices || {})[sel], c = (x && x.cam) || {}, gone = ui.isStale(x), st = (conn[sel] || {}).st;
    const msg = gone ? tr('{0} terputus', C.esc((x && x.name) || tr('Kamera'))) : !c.ready ? tr('Kamera belum menyala di HP') : st === 'failed' ? tr('Gambar kamera gagal tersambung') : tr('Menyambung ke kamera…');
    const sub = gone ? tr('HP itu tidak mengirim kabar. Buka lagi Prompter di HP itu, atau hapus dari ruangan.') : !c.ready ? tr('Buka halaman Kamera di HP itu dan izinkan akses kamera.') : st === 'failed' ? tr('Pastikan HP dan Mac memakai Wi-Fi yang sama, lalu coba lagi.') : '';
    e.hidden = false;
    e.innerHTML = `${icon(gone || st === 'failed' ? 'video-off' : 'video')}<span>${msg}</span>${sub ? `<small class="muted">${sub}</small>` : ''}${gone || st === 'failed' ? `<div class="vempty-act">${!gone ? `<button class="pillbtn" data-vretry>${tr('Coba lagi')}</button>` : ''}<button class="pillbtn" data-vrm>${tr('Hapus dari ruangan')}</button></div>` : ''}`;
    const rb = e.querySelector('[data-vretry]'); if (rb) rb.onclick = () => watch(sel, true);
    const xb = e.querySelector('[data-vrm]'); if (xb) xb.onclick = () => ui.removeDeviceFlow(sel);
  }
  function showSel() {
    const ids = camIds();
    if (!ids.includes(sel)) { sel = ids[0] || ''; setPref('sel', sel); }
    Object.entries(tiles).forEach(([id, t]) => t.classList.toggle('sel', id === sel));
    const s = streams[sel];
    paintEmpty();
    if (vv.srcObject !== (s || null)) vv.srcObject = s || null;
    const d = (room.devices || {})[sel];
    $('#vlabel').innerHTML = d ? `${d.cam && d.cam.rec ? '<b class="tag rec">REC</b>' : ''}<b>${C.esc(d.name || tr('Kamera'))}</b><span>${C.esc((d.cam && d.cam.fmt) || '')}${d.cam && d.cam.lens ? ' · ' + C.esc(d.cam.lens) : ''}</span>` : '';
    drawCamPane();
  }
  const syncCams = () => {
    const d = room.devices || {};
    const ids = camIds();
    Object.keys(tiles).forEach(id => { if (!ids.includes(id)) { viewer && viewer.stop(id); tiles[id].remove(); delete tiles[id]; delete streams[id]; if (conn[id]) { clearTimeout(conn[id].dog); clearTimeout(conn[id].retry); delete conn[id]; } } });
    ids.forEach(id => {
      if (!tiles[id]) {
        const el = document.createElement('button');
        el.className = 'stile';
        el.innerHTML = `<video playsinline muted autoplay></video><span class="st-name"></span><span class="st-rec">REC</span><span class="st-state" hidden></span><span class="st-re" title="${tr('Sambung ulang')}" role="button" aria-label="${tr('Sambung ulang')}">${icon('rotate-cw')}</span><span class="st-x" title="${tr('Hapus dari ruangan')}" role="button" aria-label="${tr('Hapus dari ruangan')}">${icon('x')}</span>`;
        el.onclick = e => {
          if (e.target.closest('.st-x')) { ui.removeDeviceFlow(id); return; }
          if (e.target.closest('.st-re') || e.target.closest('.st-retry')) { watch(id, true); return; }
          sel = id; setPref('sel', id); showSel();
        };
        strip.appendChild(el);
        tiles[id] = el;
        setTimeout(() => watch(id), 300);
      }
      const x = d[id], c = x.cam || {};
      const t = tiles[id];
      t.querySelector('.st-name').textContent = x.name || tr('Kamera');
      t.classList.toggle('rec', !!c.rec);
      t.classList.toggle('disarmed', c.armed === false);
      t.classList.toggle('dead', !c.ready);
      // Kamera baru menyala atau kembali online tanpa gambar: sambungkan lagi.
      const cs = conn[id] || {};
      const back = (cs.wasReady === false && c.ready) || (cs.wasGone && !ui.isStale(x));
      cs.wasReady = !!c.ready; cs.wasGone = ui.isStale(x); conn[id] = cs;
      if (back && !streams[id]) watch(id, true);
      paintTile(id);
    });
    strip.hidden = ids.length < 2;
    showSel();
  };

  // Monitor (WebGL) dan skop
  try { monitor = createMonitor(vc, vv); } catch { monitor = null; }
  scopes = createScopes($('#hist'), $('#wave'), vv);
  onCleanup(() => { monitor && monitor.destroy(); scopes && scopes.destroy(); });
  const applyMon = () => {
    const l = lutKey && luts[lutKey] ? luts[lutKey].lut : null;
    if (monitor) monitor.set({ lut: l, fc: mon.fc, zebra: mon.zebra, peak: mon.peak });
    const on = monitor && monitor.active();
    vc.hidden = !on; vv.classList.toggle('under', !!on);
    $('#vgrid').hidden = !mon.grid;
    app.querySelectorAll('[data-mon]').forEach(b => b.classList.toggle('on', !!mon[b.dataset.mon]));
    if (!monitor) app.querySelectorAll('[data-mon="fc"],[data-mon="zebra"],[data-mon="peak"],#lutsel,#lutimp').forEach(b => { b.disabled = true; b.title = tr('Browser ini tidak mendukung WebGL2'); });
  };
  app.querySelectorAll('[data-mon]').forEach(b => b.onclick = () => { const k = b.dataset.mon; mon[k] = !mon[k]; if (k === 'fc' && mon.fc) mon.zebra = false; if (k === 'grid') setPref('grid', mon.grid ? '1' : '0'); applyMon(); });
  async function loadLuts() {
    luts = {};
    Object.entries(BUILTIN).forEach(([k, [name, fn]]) => { luts['b:' + k] = { name, lut: genLut(fn) }; });
    try { (await S.allLuts()).forEach(l => { try { luts['u:' + l.id] = { name: l.name, lut: parseCube(l.text), user: l.id }; } catch {} }); } catch {}
    const sel2 = $('#lutsel');
    sel2.innerHTML = `<option value="">${tr('Tanpa LUT')}</option><optgroup label="${tr('Bawaan')}">${Object.entries(luts).filter(([k]) => k.startsWith('b:')).map(([k, l]) => `<option value="${k}">${C.esc(l.name)}</option>`).join('')}</optgroup>${Object.keys(luts).some(k => k.startsWith('u:')) ? `<optgroup label="${tr('Impor')}">${Object.entries(luts).filter(([k]) => k.startsWith('u:')).map(([k, l]) => `<option value="${k}">${C.esc(l.name)}</option>`).join('')}</optgroup>` : ''}`;
    if (!luts[lutKey]) lutKey = '';
    sel2.value = lutKey;
    applyMon();
  }
  $('#lutsel').onchange = e => { lutKey = e.target.value; setPref('lut', lutKey); applyMon(); };
  $('#lutimp').onclick = () => $('#lutfile').click();
  $('#lutfile').onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const text = await f.text();
      parseCube(text);
      const id = Date.now().toString(36);
      await S.putLut({ id, name: f.name.replace(/\.cube$/i, '').slice(0, 40), text, at: Date.now() });
      lutKey = 'u:' + id; setPref('lut', lutKey);
      await loadLuts();
      toast(tr('LUT dipasang di monitor'));
    } catch (err) { toast(err.message || tr('LUT tidak terbaca')); }
  };
  loadLuts();

  // Klik gambar untuk fokus di kamera terpilih.
  $('#viewer').addEventListener('click', e => {
    if (!sel || e.target.closest('.vtools')) return;
    const r = vv.getBoundingClientRect();
    const vw = vv.videoWidth || 16, vh = vv.videoHeight || 9;
    const scale = Math.min(r.width / vw, r.height / vh), dw = vw * scale, dh = vh * scale;
    const x = (e.clientX - r.left - (r.width - dw) / 2) / dw, y = (e.clientY - r.top - (r.height - dh) / 2) / dh;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    send(sel, { poi: { x: +x.toFixed(3), y: +y.toFixed(3), t: Date.now() } });
    const ring = document.createElement('span'); ring.className = 'vring'; ring.style.left = (e.clientX - $('#viewer').getBoundingClientRect().left) + 'px'; ring.style.top = (e.clientY - $('#viewer').getBoundingClientRect().top) + 'px';
    $('#viewer').appendChild(ring); setTimeout(() => ring.remove(), 900);
  });

  // ---------- Inspector kamera ----------
  const send = (id, patch) => { const dev = (room.devices || {})[id] || {}; return room.sync.update('devices', { [`${id}/ctl`]: { ...(dev.ctl || {}), ...patch, at: room.sync.now() } }); };
  const seg = (items, cur, attr) => `<div class="seg">${items.map(([v, l]) => `<button ${attr}="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const slider = (key, [mn, mx, st], val, fmt, autoOn) => `<div class="ctlrow"><div class="ctlhead"><span>${fmt.label}</span>${autoOn != null ? `<button class="mini-sw ${autoOn ? 'on' : ''}" data-auto="${key}">Auto</button>` : ''}<b data-val="${key}">${autoOn ? 'Auto' : fmt.show(val)}</b></div><input type="range" min="${mn}" max="${mx}" step="${st || (mx - mn) / 100}" value="${val}" data-sl="${key}" ${autoOn ? 'disabled' : ''}></div>`;
  let camPaneBusy = false;
  function drawCamPane() {
    if (camPaneBusy) return;
    const box = $('#pane-cam');
    const d = (room.devices || {})[sel];
    if (!d) { box.innerHTML = `<div class="empty">${icon('video')}<span>${tr('Belum ada kamera')}</span><small class="muted">${tr('Buka peran Kamera di HP dengan kode {0}', C.esc(room.code))}</small></div>`; return; }
    const c = d.cam || {}, cap = c.caps || {}, cur = d.ctl || {}, now = c.cur || {};
    const zoomV = c.zoomNow || 1;
    const lacks = [];
    if (!cap.iso) lacks.push('ISO'); if (!cap.et) lacks.push('shutter'); if (!cap.focus) lacks.push(tr('fokus manual')); if (!cap.wbk) lacks.push(tr('white balance manual'));
    box.innerHTML = `
      <div class="insp-h">${icon('video')}<b>${C.esc(d.name || tr('Kamera'))}</b><span class="spacer"></span><span class="muted small">${C.esc(c.fmt || '')}</span></div>
      <div class="dtags">${healthTags(c)}</div>
      <div class="group">
        <div class="setrow"><span>${icon('circle-dot')}${tr('Ikut merekam')}</span><button class="switch ${c.armed !== false ? 'on' : ''}" data-arm role="switch" aria-checked="${c.armed !== false}"></button></div>
        <div class="setrow"><span>${icon('eye-off')}${tr('Layar gelap saat merekam')}</span><button class="switch ${c.dark !== false ? 'on' : ''}" data-dark role="switch" aria-checked="${c.dark !== false}"></button></div>
        <div class="setrow"><span>${icon('switch-camera')}${tr('Kamera')}</span>${seg([['environment', tr('Belakang')], ['user', tr('Depan')]], c.facing || 'environment', 'data-facing')}</div>
        <div class="setrow"><span>${icon('aperture')}${tr('Resolusi')}</span>${seg([['720', '720p'], ['1080', '1080p'], ['2160', '4K']], c.res || cur.res, 'data-res')}</div>
        <div class="setrow"><span>${icon('gauge')}FPS</span>${seg([[24, '24'], [30, '30'], [60, '60']], c.fps || cur.fps, 'data-fps')}</div>
      </div>
      ${cap.zoom ? `<div class="group"><div class="ctlrow"><div class="ctlhead"><span>${icon('zoom-in')}Zoom</span><b data-val="zoom">${fmtZ(zoomV)}</b></div>
        <div class="zps">${(cap.presets || []).map(z => `<button class="zp ${Math.abs(zoomV - z) < 0.05 ? 'on' : ''}" data-zoom="${z}">${fmtZ(z)}</button>`).join('')}</div>
        <input type="range" min="0" max="1000" value="${Math.round(1000 * Math.log(zoomV / cap.zoom[0]) / Math.log(cap.zoom[1] / cap.zoom[0]))}" data-zsl></div></div>` : ''}
      <div class="group">
        ${cap.ec ? slider('ec', cap.ec, now.ec ?? 0, { label: `${icon('sun')}${tr('Eksposur')}`, show: v => (v > 0 ? '+' : '') + (+v).toFixed(1) }) : ''}
        ${cap.iso ? slider('iso', cap.iso, typeof now.iso === 'number' ? now.iso : Math.round(cap.iso[0] * 2), { label: `${icon('sun-dim')}ISO`, show: v => Math.round(v) }, now.iso == null || now.iso === 'auto') : ''}
        ${cap.et ? slider('et', cap.et, typeof now.et === 'number' ? now.et : cap.et[0] * 10, { label: `${icon('timer')}Shutter`, show: v => `1/${Math.max(1, Math.round(10000 / v))}` }, now.et == null || now.et === 'auto') : ''}
        ${cap.focus ? slider('focus', cap.focus, typeof now.focus === 'number' ? now.focus : cap.focus[0], { label: `${icon('focus')}${tr('Fokus')}`, show: v => (+v).toFixed(2) }, now.focus == null || now.focus === 'auto') : ''}
        ${cap.wbk ? slider('wbk', cap.wbk, now.wbk && now.wbk !== 'auto' ? +now.wbk : 5600, { label: `${icon('thermometer')}White balance`, show: v => Math.round(v) + 'K' }, !now.wbk || now.wbk === 'auto') : ''}
        ${cap.torch ? `<div class="setrow"><span>${icon('flashlight')}${tr('Senter')}</span><button class="switch ${now.torch ? 'on' : ''}" data-torch role="switch"></button></div>` : ''}
        <div class="setrow"><span>${icon('crosshair')}${tr('Fokus titik')}</span><span class="muted small">${tr('Klik gambar di monitor')}</span></div>
      </div>
      <p class="muted small pad">${lacks.length ? `${tr('Browser di HP ini tidak membuka {0}.', lacks.join(', '))} ` : ''}${tr('Bukaan lensa HP tetap dan tidak bisa diatur.')}</p>`;
    box.querySelector('[data-arm]').onclick = () => send(sel, { arm: c.armed === false });
    box.querySelector('[data-dark]').onclick = () => send(sel, { dark: c.dark === false });
    box.querySelectorAll('[data-facing]').forEach(b => b.onclick = () => send(sel, { facing: b.dataset.facing }));
    box.querySelectorAll('[data-res]').forEach(b => b.onclick = () => send(sel, { res: b.dataset.res }));
    box.querySelectorAll('[data-fps]').forEach(b => b.onclick = () => send(sel, { fps: +b.dataset.fps }));
    box.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => send(sel, { zoom: +b.dataset.zoom }));
    const zs = box.querySelector('[data-zsl]');
    if (zs) {
      const zv = () => cap.zoom[0] * Math.pow(cap.zoom[1] / cap.zoom[0], zs.value / 1000);
      zs.oninput = () => { camPaneBusy = true; box.querySelector('[data-val="zoom"]').textContent = fmtZ(zv()); };
      zs.onchange = () => { camPaneBusy = false; send(sel, { zoom: +zv().toFixed(2) }); };
    }
    box.querySelectorAll('[data-sl]').forEach(r => {
      const k = r.dataset.sl;
      r.oninput = () => { camPaneBusy = true; const b = box.querySelector(`[data-val="${k}"]`); if (b) b.textContent = k === 'ec' ? ((r.value > 0 ? '+' : '') + (+r.value).toFixed(1)) : k === 'et' ? `1/${Math.max(1, Math.round(10000 / r.value))}` : k === 'wbk' ? Math.round(r.value) + 'K' : k === 'focus' ? (+r.value).toFixed(2) : Math.round(r.value); };
      r.onchange = () => {
        camPaneBusy = false;
        const patch = { [k]: +r.value };
        if (k === 'iso' || k === 'et') { patch.iso = k === 'iso' ? +r.value : (now.iso ?? 'auto'); patch.et = k === 'et' ? +r.value : (now.et ?? 'auto'); }
        send(sel, patch);
      };
    });
    box.querySelectorAll('[data-auto]').forEach(b => b.onclick = () => {
      const k = b.dataset.auto, isAuto = b.classList.contains('on');
      const inp = box.querySelector(`[data-sl="${k}"]`);
      const val = isAuto ? +inp.value : 'auto';
      const patch = { [k]: val };
      if (k === 'iso' || k === 'et') { patch.iso = k === 'iso' ? val : (now.iso ?? 'auto'); patch.et = k === 'et' ? val : (now.et ?? 'auto'); }
      send(sel, patch);
    });
    const tb = box.querySelector('[data-torch]'); if (tb) tb.onclick = () => send(sel, { torch: !now.torch });
  }
  syncCams(); onCleanup(room.sub('devices', syncCams));
  // ---------- Cek wajah: gelap, terlalu terang, kurang tajam ----------
  room.vision = {};
  const vstate = {};
  async function visionTick() {
    const ids = camIds();
    const out = {};
    for (const id of ids) {
      const d = (room.devices || {})[id] || {};
      if (!d.cam || !d.cam.ready) continue;
      const v = id === sel ? vv : tiles[id] && tiles[id].querySelector('video');
      let r = null;
      try { r = await analyzeFrame(v); } catch {}
      if (!r) continue;
      const st = vstate[id] = vstate[id] || { dark: 0, bright: 0, soft: 0, peak: [] };
      const now = Date.now();
      st.peak = st.peak.filter(p => now - p.t < 120000); st.peak.push({ t: now, v: r.sharp });
      const peak = Math.max(...st.peak.map(p => p.v));
      const isDark = r.mean < 70, isBright = r.clip > 0.2;
      const isSoft = r.contrast > 8 && (r.sharp < 0.004 || (peak > 0.012 && r.sharp < peak * 0.35));
      st.dark = isDark ? st.dark + 1 : 0; st.bright = isBright ? st.bright + 1 : 0; st.soft = isSoft ? st.soft + 1 : 0;
      const w = [];
      if (st.dark >= 3) w.push(['sun-dim', tr('Wajah terlalu gelap')]);
      if (st.bright >= 3) w.push(['sun', tr('Wajah terlalu terang')]);
      if (st.soft >= 3) w.push(['focus', tr('Wajah kurang tajam, coba ketuk untuk fokus')]);
      if (w.length) out[id] = w;
    }
    const before = JSON.stringify(room.vision);
    room.vision = out;
    if (JSON.stringify(out) !== before) room.emit('vision');
    const vw = $('#vwarn');
    if (vw) vw.innerHTML = (out[sel] || []).map(([ic, t]) => `<span class="vw">${icon(ic)}${C.esc(t)}</span>`).join('');
  }
  const visT = setInterval(() => { visionTick().catch(() => {}); }, 1000);
  onCleanup(() => { clearInterval(visT); room.vision = {}; });
  // Gambar ulang inspector saat data kamera berubah (tidak saat slider sedang digeser).
  onCleanup(room.sub('devices', () => { if (!camPaneBusy) drawCamPane(); }));

  // ---------- Take ----------
  async function writeToFolder(item) {
    const fh = await dirHandle.getFileHandle(item.name, { create: true });
    const w = await fh.createWritable(); await w.write(item.blob); await w.close();
    item.saved = true; try { await S.putInbox(item); } catch {}
  }
  const getInbox = async () => { let a = []; try { a = await S.allInbox(); } catch {} return [...memInbox, ...a]; };
  function drawRecv() {
    const box = $('#recv'); if (!box) return;
    const items = Object.values(recv);
    box.innerHTML = items.map(x => `<div class="recvrow">${icon('download')}<span>${C.esc(x.by || tr('Kamera'))} · T${x.n}</span><span class="bar"><i style="width:${Math.round(x.p * 100)}%"></i></span><b>${Math.round(x.p * 100)}%</b></div>`).join('');
  }
  let takesBusy = false;
  async function drawTakes() {
    if (takesBusy) return;
    const box = $('#pane-takes');
    if (box.contains(document.activeElement) && document.activeElement.matches('input')) return;
    let meta = Object.values(room.takes || {}).filter(t => t && !t.del).sort((a, b) => b.n - a.n);
    const inbox = await getInbox();
    // Berkas yang sudah di Mac tapi tidak punya baris di daftar ruangan (take dipulihkan, ruangan lain): tetap tampilkan.
    const known = new Set(meta.map(t => t.n));
    const orphan = [];
    inbox.forEach(f => { if (!known.has(f.n)) { known.add(f.n); orphan.push({ n: f.n, dur: f.dur, at: f.at, scene: f.scene ?? -1, orphan: true }); } });
    meta = [...meta, ...orphan].sort((a, b) => (b.at || 0) - (a.at || 0));
    const s = room.st;
    const live = s.rec && s.rec.on ? `<div class="take live">${icon('circle-dot')}<span>${s.rec.scene >= 0 ? C.sceneLabel(s.rec.scene) + ' · ' : ''}${tr('Take {0} sedang direkam', s.rec.n)}</span></div>` : '';
    const fsOK = 'showDirectoryPicker' in window;
    box.innerHTML = `
      <div class="pane-h"><b>${icon('clapperboard')}${tr('Take')}</b><span class="spacer"></span>
        ${fsOK ? `<button class="pillbtn ${dirHandle ? 'on' : ''}" id="pickdir" title="${tr('Simpan otomatis ke folder')}">${icon('folder-down')}${dirHandle ? C.esc(dirHandle.name).slice(0, 14) : 'Folder'}</button>` : ''}
        <button class="ibtn sm" id="csv" title="${tr('Ekspor CSV')}" aria-label="${tr('Ekspor CSV')}">${icon('file-spreadsheet')}</button></div>
      <div id="recv"></div>
      ${live}
      <div class="takelist">${meta.length ? meta.map(t => {
        const files = inbox.filter(f => f.n === t.n);
        return `<div class="take ${t.good ? 'good' : ''}">
          <button class="star" data-good="${t.n}" aria-label="${tr('Tandai bagus')}">${icon('star')}</button>
          <div class="tk"><b>${t.scene >= 0 ? C.sceneLabel(t.scene) + ' · ' : ''}${tr('Take {0}', t.n)}</b><span class="muted small">${C.fmtDur(t.dur)} · ${new Date(t.at).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })}${t.sent ? (' ' + tr('· terkirim')) : ''}${t.noAudio ? ` · <b class="warnt">${tr('tanpa suara')}</b>` : ''}</span>${marksOf(t).length ? `<span class="marks">${marksOf(t).map(ms => `<span class="mark" title="${tr('Salah ucap')}">${icon('flag')}${C.fmtDur(ms)}</span>`).join('')}</span>` : ''}</div>
          <div class="tkf">${files.map(f => `<span class="fpair"><button class="fbtn" data-play="${C.esc(f.id)}" title="${tr('Putar {0}', C.esc(f.name))}">${icon('play')}${C.esc((f.by || '').slice(0, 10))}</button><button class="ibtn sm" data-dl="${C.esc(f.id)}" title="${tr('Unduh')}">${icon('download')}</button></span>`).join('')}<button class="ibtn sm tkdel" data-del="${t.n}" title="${tr('Hapus take')}" aria-label="${tr('Hapus Take {0}', t.n)}">${icon('trash-2')}</button></div>
          <input class="note" data-note="${t.n}" placeholder="${tr('Catatan')}" value="${C.esc(t.note || '')}"></div>`;
      }).join('') : (live ? '' : `<div class="empty">${icon('clapperboard')}<span>${tr('Belum ada take')}</span></div>`)}</div>
      ${inbox.length ? `<p class="muted small pad">${tr('{0} file di Mac ini · {1}', inbox.length, gb(inbox.reduce((a, f) => a + (f.size || 0), 0)))} <button class="linkbtn" id="clearinbox">${tr('Hapus semua')}</button></p>` : ''}`;
    drawRecv();
    box.querySelectorAll('[data-good]').forEach(b => b.onclick = () => ui.markGood(+b.dataset.good));
    box.querySelectorAll('[data-note]').forEach(i => i.onchange = () => room.sync.update('takes', { [`${i.dataset.note}/note`]: i.value.slice(0, 200) }));
    box.querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => {
      // Baca ulang dari penyimpanan: salinan di daftar bisa sudah basi.
      const fresh = (await getInbox()).find(x => x.id === b.dataset.dl) || inbox.find(x => x.id === b.dataset.dl);
      if (!fresh || !fresh.blob) { toast(tr('Berkas take ini tidak ditemukan di Mac. Biarkan halaman Kamera di HP terbuka supaya dikirim ulang.')); return; }
      try { await fresh.blob.slice(0, 16).arrayBuffer(); } catch { toast(tr('Berkas take ini tidak bisa dibaca di Mac. Biarkan halaman Kamera di HP terbuka supaya dikirim ulang.')); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(fresh.blob); a.download = fresh.name; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 300000);
      toast(tr('{0} diunduh ke folder Unduhan', fresh.name));
    });
    box.querySelectorAll('[data-play]').forEach(b => b.onclick = () => { const f = inbox.find(x => x.id === b.dataset.play); if (f) playFile(f); });
    box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => askDelete(+b.dataset.del, inbox.filter(f => f.n === +b.dataset.del)));
    const pd = box.querySelector('#pickdir');
    if (pd) pd.onclick = async () => {
      try {
        dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        for (const f of inbox.filter(x => !x.saved)) await writeToFolder(f).catch(() => {});
        toast(tr('Take baru tersimpan otomatis ke folder ini')); drawTakes();
      } catch {}
    };
    const ci = box.querySelector('#clearinbox');
    if (ci) ci.onclick = async () => { if (!confirm(tr('Hapus semua file take dari Mac ini? File di HP tetap ada.'))) return; for (const f of inbox) await S.delInbox(f.id).catch(() => {}); memInbox.length = 0; drawTakes(); };
    box.querySelector('#csv').onclick = () => {
      const rows = [[tr('Adegan'), tr('Take'), tr('Durasi'), tr('Bagus'), tr('Salah di'), tr('Catatan'), tr('Waktu')].join(','), ...meta.slice().reverse().map(t => [t.scene >= 0 ? C.sceneLabel(t.scene) : '', t.n, C.fmtDur(t.dur), t.good ? tr('ya') : '', `"${marksOf(t).map(C.fmtDur).join(' ')}"`, `"${(t.note || '').replace(/"/g, '""')}"`, new Date(t.at).toLocaleString(LOCALE)].join(','))].join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows], { type: 'text/csv' })); a.download = `take-${room.code}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
  }
  // Hapus take: di Mac saja, atau sekalian di HP Kamera supaya memori HP tidak penuh.
  function askDelete(n, files) {
    const t = (room.takes || {})[n] || {};
    const label = `${t.scene >= 0 ? C.sceneLabel(t.scene) + ' · ' : ''}${tr('Take {0}', n)}`;
    const w = document.createElement('div');
    w.className = 'modal';
    w.innerHTML = `<div class="sheet alert"><div class="alert-ic danger">${icon('trash-2')}</div><b>${tr('Hapus {0}?', C.esc(label))}</b>
      <p class="muted small">${files.length ? `${tr('{0} file di Mac ini ikut terhapus.', files.length)} ` : ''}${tr('Take ini juga hilang dari daftar ruangan. Tidak bisa dibatalkan.')}</p>
      <div class="alert-act col"><button class="btn danger" data-both>${tr('Hapus di Mac dan HP Kamera')}</button><button class="btn" data-mac>${tr('Hapus di Mac saja')}</button><button class="btn" data-no>${tr('Batal')}</button></div></div>`;
    document.body.appendChild(w);
    const close = () => w.remove();
    w.querySelector('[data-no]').onclick = close;
    w.addEventListener('click', e => { if (e.target === w) close(); });
    const go = async phone => {
      close();
      for (const f of files) { await S.delInbox(f.id).catch(() => {}); const i = memInbox.indexOf(f); if (i >= 0) memInbox.splice(i, 1); }
      await room.sync.update('takes', { [`${n}/del`]: phone ? 2 : 1, [`${n}/delAt`]: room.sync.now() });
      ui.toast(phone ? tr('{0} dihapus di Mac. HP Kamera menghapus salinannya saat tersambung.', label) : tr('{0} dihapus dari Mac', label));
      drawTakes();
    };
    w.querySelector('[data-both]').onclick = () => go(true);
    w.querySelector('[data-mac]').onclick = () => go(false);
  }
  function marksOf(t) { return Object.values((t && t.marks) || {}).filter(x => typeof x === 'number').sort((a, b) => a - b); }
  function playFile(f) {
    const u = URL.createObjectURL(f.blob);
    const w = document.createElement('div');
    w.className = 'modal player';
    w.innerHTML = `<div class="playwrap"><video src="${u}" controls playsinline autoplay></video><button class="ibtn glass round" data-x aria-label="${tr('Tutup')}">${icon('x')}</button></div>`;
    document.body.appendChild(w);
    const close = () => { w.querySelector('video').pause(); w.remove(); URL.revokeObjectURL(u); };
    w.querySelector('[data-x]').onclick = close;
    w.addEventListener('click', e => { if (e.target === w) close(); });
    w.querySelector('video').onerror = () => { close(); toast(tr('Take ini tidak bisa diputar di browser. Unduh berkasnya, lalu buka di QuickTime atau VLC.')); };
  }
  drawTakes(); onCleanup(room.sub('takes', drawTakes)); onCleanup(room.sub('state', () => { const r = room.st.rec || {}; if (r.on !== takesBusy) drawTakes(); }));

  // ---------- Rekam: cek dan opsi ----------
  const tog = (key, on) => `<button class="switch ${on ? 'on' : ''}" data-optt="${key}" role="switch" aria-checked="${on}"></button>`;
  function drawRec() {
    const list = precheck(), o = room.opts;
    const cams = camIds().map(id => room.devices[id]);
    $('#pane-rec').innerHTML = `
      <div class="pane-h"><b>${icon('list-checks')}${tr('Cek sebelum rekam')}</b></div>
      ${cams.length ? `<ul class="checklist ${list.length ? '' : 'ok'}">${list.length ? list.map(([n, ic, t]) => `<li class="warn">${icon(ic)}<span><b>${C.esc(n)}</b>${C.esc(t)}</span></li>`).join('') : `<li>${icon('circle-check')}<span><b>${tr('Semua siap')}</b>${tr('{0} kamera', cams.length)}</span></li>`}</ul>
        ${cams.map(c => `<div class="camhealth"><span class="sq-ic sm r-camera">${icon('video')}</span><b>${C.esc(c.name || tr('Kamera'))}</b><span class="dtags">${healthTags(c.cam)}</span></div>`).join('')}` : `<div class="empty">${icon('video')}<span>${tr('Belum ada kamera')}</span></div>`}
      <div class="group">
        <div class="setrow"><span>${icon('mic')}${tr('Wajib mikrofon eksternal')}</span>${tog('needExtMic', o.needExtMic)}</div>
        <div class="setrow"><span>${icon('audio-lines')}${tr('Bunyi clap di awal take')}</span>${tog('clap', o.clap)}</div>
        <div class="setrow"><span>${icon('send')}${tr('Kirim take ke Mac otomatis')}</span>${tog('autoSend', o.autoSend)}</div>
      </div>
      <p class="muted small pad">${tr('Wajah dicek tiap detik dari gambar pratinjau: terlalu gelap, terlalu terang, atau kurang tajam. Clap berbunyi dari Studio sekitar 1 detik setelah rekam mulai. Sisa baterai hanya terbaca di Chrome Android, iPhone tidak memberikannya ke browser.')}</p>`;
    $('#pane-rec').querySelectorAll('[data-optt]').forEach(b => b.onclick = () => room.setOpt(b.dataset.optt, !room.opts[b.dataset.optt]));
    const offIds = camIds().filter(id => { const c = room.devices[id]; return c && c.cam && c.cam.armed === false; });
    if (offIds.length) {
      const b = document.createElement('button');
      b.className = 'pillbtn armall'; b.innerHTML = `${icon('circle-dot')}${tr('Nyalakan semua ({0} kamera mati)', offIds.length)}`;
      b.onclick = () => ui.armCams(offIds);
      $('#pane-rec').querySelector('.checklist').after(b);
    }
    const cp = $('#checkpill');
    cp.className = 'checkpill ' + (list.length ? 'warn' : 'ok');
    cp.innerHTML = list.length ? `${icon('triangle-alert')}${list.length}` : `${icon('circle-check')}${tr('Siap')}`;
    cp.hidden = !cams.length;
  }
  $('#checkpill').onclick = () => showTab('rec');
  // Status di samping tombol rekam: hitung mundur sampai teks jalan.
  const tcst = $('#tcst');
  const stT = setInterval(() => {
    const s = room.st, r = s.rec || {}, now = room.sync.now();
    const cv = C.cdView(s, now);
    tcst.textContent = cv ? (cv.breath ? tr('Tarik napas, teks segera jalan') : tr('Teks jalan dalam {0}', cv.num))
      : r.on && room.camAlarm && room.camAlarm.length ? tr('{0} tidak merekam', room.camAlarm.join(', '))
      : r.on ? (s.playing ? tr('Merekam, teks jalan') : tr('Merekam, teks dijeda'))
      : r.practice ? tr('Mode Latihan: kamera tidak merekam')
      : (camIds().length ? tr('Tekan rekam, teks ikut jalan') : '');
    tcst.classList.toggle('live', !!r.on);
    tcst.classList.toggle('alarm', !!(r.on && room.camAlarm && room.camAlarm.length));
    if (!r.on) room.camAlarm = [];
  }, 200);
  onCleanup(() => clearInterval(stT));
  drawRec(); ['devices', 'opts', 'vision'].forEach(k => onCleanup(room.sub(k, drawRec)));

  // ---------- Tampilan dan gerak ----------
  const segO = (key, items, cur, kind = 'opt') => `<div class="seg">${items.map(([v, label]) => `<button data-${kind}="${key}" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${label}</button>`).join('')}</div>`;
  const drawLook = () => {
    const o = room.opts, v = room.vw;
    $('#pane-look').innerHTML = `
      <div class="pane-h"><b>${icon('type')}${tr('Tampilan teks')}</b></div>
      <div class="group">
        <div class="setrow"><span>${icon('type')}${tr('Huruf')}</span>${segO('family', Object.entries(C.FAMILIES).map(([k, f]) => [k, f[1]]), o.family)}</div>
        <div class="setrow"><span>${icon('a-arrow-up')}${tr('Ukuran')}</span><input type="range" min="16" max="160" step="2" value="${v.font}" data-view="font"><b>${v.font}</b></div>
        <div class="setrow"><span>${icon('move-vertical')}${tr('Jarak baris')}</span><input type="range" min="1" max="2" step="0.05" value="${o.lh}" data-num="lh"><b>${o.lh}</b></div>
        <div class="setrow"><span>${icon('crop')}Margin</span><input type="range" min="0" max="25" step="1" value="${o.margin}" data-num="margin"><b>${o.margin}%</b></div>
        <div class="setrow"><span>${icon('palette')}${tr('Warna')}</span><div class="swatches">${Object.entries(C.THEMES).map(([k, [fg, bg, n]]) => `<button data-opt="theme" data-v="${k}" class="sw ${o.theme === k ? 'on' : ''}" style="--fg:${fg};--bg:${bg}" title="${n}" aria-label="${n}">A</button>`).join('')}</div></div>
      </div>
      <div class="group">
        <div class="setrow"><span>${icon('flip-horizontal-2')}${tr('Cermin')}</span><button class="switch ${v.mirror ? 'on' : ''}" data-viewt="mirror" role="switch" aria-checked="${v.mirror}"></button></div>
        <div class="setrow"><span>${icon('flip-vertical-2')}${tr('Balik vertikal')}</span>${tog('flipV', o.flipV)}</div>
        <div class="setrow"><span>${icon('ruler')}${tr('Garis baca')}</span><input type="range" min="12" max="70" value="${Math.round(v.line * 100)}" data-view="line"><b>${Math.round(v.line * 100)}%</b></div>
        <div class="setrow"><span>${icon('eye')}${tr('Redupkan di luar garis')}</span>${tog('dim', o.dim)}</div>
      </div>`;
    bindSettings($('#pane-look'));
  };
  const drawMotion = () => {
    const o = room.opts, s = room.st;
    $('#pane-motion').innerHTML = `
      <div class="pane-h"><b>${icon('gauge')}${tr('Gerak')}</b></div>
      <div class="group">
        <div class="setrow"><span>${icon('gauge')}${tr('Kecepatan')}</span><input type="range" min="60" max="260" step="5" value="${s.wpm}" data-wpm><b>${s.wpm}</b></div>
        <div class="setrow"><span>${icon('chevrons-up')}${tr('Mulai halus')}</span>${tog('smooth', o.smooth)}</div>
        <div class="setrow"><span>${icon('circle-stop')}${tr('Berhenti di akhir')}</span>${tog('autoStop', o.autoStop)}</div>
        <div class="setrow"><span>${icon('timer')}${tr('Hitung mundur')}</span>${segO('cd', [[0, tr('Tanpa')], [3, '3'], [5, '5'], [10, '10']], s.cd, 'state')}</div>
        <div class="setrow"><span>${icon('wind')}${tr('Jeda napas saat rekam')}</span>${segO('breath', [[0, tr('Tanpa')], [2, tr('2 dtk')], [3, tr('3 dtk')], [5, tr('5 dtk')]], o.breath == null ? 3 : o.breath)}</div>
        <div class="setrow"><span>${icon('timer')}${tr('Rekam terus setelah baris terakhir')}</span>${segO('tail', [[2, tr('2 dtk')], [4, tr('4 dtk')], [6, tr('6 dtk')]], o.tail == null ? 4 : o.tail)}</div>
        <div class="setrow"><span>${icon('link')}${tr('Tombol utama ikut merekam')}</span><button class="switch ${localStorage.getItem('prompter:linkRec') !== '0' ? 'on' : ''}" data-act="link" role="switch"></button></div>
      </div>
      <p class="muted small pad">${tr('Jeda napas memberi hening sebentar setelah hitung mundur, sebelum teks bergerak, supaya awal take bersih untuk dipotong. Penanda [JEDA] menghentikan teks, rekaman tetap jalan. Saat satu adegan dipilih, teks dan rekaman berhenti di akhir adegan itu.')}</p>
      <div class="pane-h"><b>${icon('keyboard')}${tr('Tombol keyboard')}</b></div>
      <div class="keys"><span><kbd>${tr('Spasi')}</kbd>${tr('Rekam')}</span><span><kbd>P</kbd>${tr('Teks')}</span><span><kbd>↑↓</kbd>${tr('Kecepatan')}</span><span><kbd>←→</kbd>${tr('5 detik')}</span><span><kbd>[ ]</kbd>${tr('Paragraf')}</span><span><kbd>G</kbd>${tr('Take bagus')}</span><span><kbd>L</kbd>${tr('Latihan')}</span><span><kbd>M</kbd>${tr('Salah ucap')}</span></div>`;
    bindSettings($('#pane-motion'));
    const lk = $('#pane-motion').querySelector('[data-act="link"]');
    if (lk) lk.onclick = () => { ui.doAct('link'); drawMotion(); };
  };
  function bindSettings(root) {
    root.querySelectorAll('[data-opt]').forEach(b => b.onclick = () => room.setOpt(b.dataset.opt, b.dataset.v));
    root.querySelectorAll('[data-optt]').forEach(b => b.onclick = () => room.setOpt(b.dataset.optt, !room.opts[b.dataset.optt]));
    root.querySelectorAll('[data-viewt]').forEach(b => b.onclick = () => room.sync.update('view', { [b.dataset.viewt]: !room.vw[b.dataset.viewt] }));
    root.querySelectorAll('[data-state]').forEach(b => b.onclick = () => room.actions.setCountdown(+b.dataset.v));
    root.querySelectorAll('input[type=range]').forEach(r => {
      const out = r.nextElementSibling;
      r.oninput = () => { if (out) out.textContent = r.dataset.view === 'line' ? r.value + '%' : r.dataset.num === 'margin' ? r.value + '%' : r.value; };
      r.onchange = () => {
        if (r.dataset.view === 'font') room.sync.update('view', { font: +r.value });
        else if (r.dataset.view === 'line') room.sync.update('view', { line: +r.value / 100 });
        else if (r.dataset.num) room.setOpt(r.dataset.num, +r.value);
        else if (r.dataset.wpm != null) room.actions.setWpm(+r.value);
      };
    });
  }
  const redrawSettings = () => { if (!document.activeElement || !document.activeElement.matches('input[type=range]')) { drawLook(); drawMotion(); } };
  redrawSettings();
  ['opts', 'view', 'state'].forEach(k => onCleanup(room.sub(k, redrawSettings)));

  // ---------- Perangkat ----------

}
