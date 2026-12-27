// Tampilan teks bergulir yang dipakai Prompter, Remote, Studio, dan Kamera.
import * as C from './core.js';

export function mountText(box, room, { scale = 1, applyMirror = true, readline = true } = {}) {
  box.classList.add('tv');
  box.innerHTML = `<div class="tv-stage"><div class="tv-text"></div></div>${readline ? '<div class="tv-line"><i></i><i></i></div>' : ''}`;
  const stage = box.querySelector('.tv-stage'), txt = box.querySelector('.tv-text'), rl = box.querySelector('.tv-line');
  let max = 1, pts = [], total = 1;
  const layout = () => {
    const v = room.vw, o = room.opts;
    const H = stage.clientHeight || 1;
    const font = Math.max(10, v.font * scale);
    const lineY = Math.round(v.line * H);
    const [fg, bg] = C.THEMES[o.theme] || C.THEMES.wb;
    box.style.setProperty('--tv-fg', fg); box.style.setProperty('--tv-bg', bg);
    txt.style.fontFamily = (C.FAMILIES[o.family] || C.FAMILIES.sans)[0];
    txt.style.fontSize = font + 'px';
    txt.style.lineHeight = o.lh;
    const sx = applyMirror && v.mirror ? -1 : 1, sy = applyMirror && o.flipV ? -1 : 1;
    // Jarak aman dari notch per sisi. Saat dicermin, padding kiri tampil di kanan.
    const saL = 'var(--sa-l, env(safe-area-inset-left))', saR = 'var(--sa-r, env(safe-area-inset-right))';
    txt.style.paddingLeft = `max(${o.margin}%, calc(${sx < 0 ? saR : saL} + 16px))`;
    txt.style.paddingRight = `max(${o.margin}%, calc(${sx < 0 ? saL : saR} + 16px))`;
    txt.style.paddingTop = Math.max(0, lineY - font * o.lh * 0.5) + 'px';
    txt.style.paddingBottom = (H - lineY) + 'px';
    stage.style.transform = `scale(${sx},${sy})`;
    box.classList.toggle('dim', !!o.dim);
    box.style.setProperty('--line-y', (o.flipV && applyMirror ? H - lineY : lineY) + 'px');
    if (rl) rl.style.top = (o.flipV && applyMirror ? H - lineY : lineY) + 'px';
    max = Math.max(1, txt.offsetHeight - H);
    measure(sy);
  };
  // Peta unit naskah ke tinggi layar: tiap potongan teks punya titik di tengah baris pertamanya.
  // Dengan peta ini [JEDA], adegan, dan kecepatan cocok dengan yang terlihat, walau ada catatan dan judul.
  function measure(sy) {
    total = Math.max(1, room.parsed.units || room.parsed.words || 1);
    const els = txt.querySelectorAll('[data-u0]');
    const base = txt.getBoundingClientRect();
    const rel = r => sy < 0 ? base.bottom - (r.top + r.bottom) / 2 : (r.top + r.bottom) / 2 - base.top;
    const out = [];
    for (const el of els) {
      const rs = el.getClientRects(); if (!rs.length) continue;
      const scale = base.height ? txt.offsetHeight / base.height : 1;
      const uu = +el.dataset.u0;
      // Satu titik per unit: penanda [JEDA] didahulukan dari teks sesudahnya.
      if (!out.length || out[out.length - 1][0] !== uu) out.push([uu, rel(rs[0]) * scale]);
      if (el === els[els.length - 1]) out.push([total, rel(rs[rs.length - 1]) * scale]);
    }
    if (out.length < 2) { pts = []; return; }
    const y0 = out[0][1];
    pts = out.map(([uu, y]) => [uu / total, Math.max(0, y - y0)]);
  }
  const yAt = p => {
    if (!pts.length) return p * max;
    if (p <= pts[0][0]) return pts[0][1];
    let lo = 0, hi = pts.length - 1;
    if (p >= pts[hi][0]) return pts[hi][1];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][0] <= p) lo = m; else hi = m; }
    const [p0, a] = pts[lo], [p1, b] = pts[hi];
    return p1 > p0 ? a + (b - a) * (p - p0) / (p1 - p0) : b;
  };
  const render = () => { txt.innerHTML = room.parsed.html; layout(); };
  render();
  const unsubs = [room.sub('script', render), room.sub('view', layout), room.sub('opts', layout)];
  const ro = new ResizeObserver(layout); ro.observe(stage); ro.observe(txt);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout).catch(() => {});
  return {
    stage, txt,
    get max() { return max; },
    tick(p) { txt.style.transform = `translate3d(0,${(-yAt(p)).toFixed(1)}px,0)`; },
    yAt,
    layout,
    destroy() { unsubs.forEach(u => u()); ro.disconnect(); }
  };
}
