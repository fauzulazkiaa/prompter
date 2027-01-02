(function () {
  var APP = document.body.getAttribute('data-app') || 'app/';
  var LANG = document.documentElement.lang;
  var TX = JSON.parse(document.getElementById('teks').textContent);
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var all = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  // Link lama berkode ruangan (mis. #ABCD/camera): tawarkan masuk ruangan, tanpa dialihkan otomatis.
  var m = /^#([A-Z0-9]{4,8})(-[A-Z0-9]{24})?(\/[a-z]+)?$/.exec(location.hash);
  if (m) {
    $('#roomcode').textContent = m[1];
    $('#roomgo').href = APP + location.search + location.hash;
    $('#roomlink').hidden = false;
  }
  // Ganti bahasa tanpa kehilangan kode ruangan atau ?ref=.
  var ll = $('#langlink');
  ll.href = ll.getAttribute('href') + location.search + (m ? location.hash : '');

  // ---------- Salin link ----------
  // Link aplikasi untuk HP kedua ikut bahasa halaman kalau halamannya bahasa Indonesia.
  function linkFor(kind) {
    if (kind === 'page') return location.origin + location.pathname + location.search + (m ? location.hash : '');
    return new URL(APP + (LANG === 'id' ? '?lang=id' : ''), location.href).href;
  }
  function copyText(t) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).catch(function () { return oldCopy(t); });
    return oldCopy(t);
  }
  function oldCopy(t) {
    return new Promise(function (ok, no) {
      var a = document.createElement('textarea'); a.value = t; a.readOnly = true; a.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(a); a.select(); a.setSelectionRange(0, t.length);
      var y = false; try { y = document.execCommand('copy'); } catch (e) {}
      a.remove(); y ? ok() : no(new Error('copy'));
    });
  }
  all('[data-copy]').forEach(function (b) {
    var label = b.textContent, back = null;
    b.addEventListener('click', function () {
      var t = linkFor(b.getAttribute('data-copy'));
      copyText(t).then(function () {
        b.textContent = TX.copied; clearTimeout(back); back = setTimeout(function () { b.textContent = label; }, 2500);
      }, function () { window.prompt(TX.copyfail, t); });
    });
  });

  // ---------- Browser bawaan Instagram, Facebook, TikTok ----------
  var ua = navigator.userAgent || '';
  var inapp = /Instagram/i.test(ua) ? 'Instagram' : /FBAN|FBAV|FB_IAB/i.test(ua) ? 'Facebook' : /musical_ly|Bytedance|TikTok|trill/i.test(ua) ? 'TikTok' : '';
  if (inapp) {
    $('#inapp span').textContent = TX.inapp.replace('{app}', inapp);
    $('#inapp').hidden = false;
  }

  // ---------- Email ----------
  // Disimpan ke Firebase (signups) lewat REST. Aturannya hanya mengizinkan menambah data, lihat database.rules.json.
  var DB = (window.PROMPTER_FIREBASE || {}).databaseURL;
  var EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/;
  var ref = (new URLSearchParams(location.search).get('ref') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  function save(email) {
    if (!DB) return Promise.reject(new Error('no-db'));
    var row = { email: email, t: { '.sv': 'timestamp' }, lang: LANG };
    if (ref) row.ref = ref;
    var ctl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 10000);
    return fetch(DB + '/signups.json', { method: 'POST', body: JSON.stringify(row), signal: ctl ? ctl.signal : undefined })
      .then(function (r) { clearTimeout(t); if (!r.ok) throw new Error('http-' + r.status); }, function (e) { clearTimeout(t); throw e; });
  }
  all('[data-get]').forEach(function (box) {
    var form = $('form', box), input = $('input[type=email]', box), err = $('.get-err', box), btn = $('button[type=submit]', box);
    var done = $('.get-done', box), h = $('[data-h]', box), p = $('[data-p]', box), again = $('[data-again]', box);
    var okH = h.textContent, okP = p.textContent, label = btn.textContent, busy = false;
    function show(good) {
      h.textContent = good ? okH : TX.fail; p.textContent = good ? okP : TX.failp; again.hidden = good;
      form.hidden = true; done.hidden = false; done.focus();
    }
    input.addEventListener('input', function () { err.textContent = ''; input.removeAttribute('aria-invalid'); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var v = input.value.trim();
      if (!EMAIL.test(v) || v.length > 254) { err.textContent = TX.bad; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
      // Kolom jebakan: hanya bot yang mengisinya.
      if (form.elements.website.value) return show(true);
      busy = true; btn.disabled = true; btn.textContent = TX.sending;
      save(v).then(function () { show(true); }, function () { show(false); })
        .then(function () { busy = false; btn.disabled = false; btn.textContent = label; });
    });
    again.addEventListener('click', function () { done.hidden = true; form.hidden = false; input.focus(); });
  });

  // ---------- Video demo: tampil kalau berkasnya sudah diisi ----------
  var vid = $('#demo video');
  if (vid && vid.getAttribute('data-src')) {
    if (vid.getAttribute('data-poster')) vid.poster = vid.getAttribute('data-poster');
    vid.src = vid.getAttribute('data-src'); $('#demo').hidden = false;
  }

  // ---------- Muncul pelan ----------
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fades = document.querySelectorAll('.fade');
  if (!('IntersectionObserver' in window) || reduce) { fades.forEach(function (e) { e.classList.add('in'); }); }
  else {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -6% 0px' });
    fades.forEach(function (e) { io.observe(e); });
  }
  // Timecode di kepala halaman: menghitung sejak halaman dibuka (30 frame per detik).
  var tc = document.getElementById('tc');
  if (tc && !reduce) {
    var t0 = performance.now(), pad = function (n) { return (n < 10 ? '0' : '') + n; };
    (function tick() {
      var f = Math.floor((performance.now() - t0) / (1000 / 30)), s = Math.floor(f / 30);
      tc.textContent = pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60) + ':' + pad(f % 30);
      requestAnimationFrame(tick);
    })();
  }
})();
