// Animasi halaman: muncul saat digulir, perangkat bergerak, kalimat menyala kata demi kata.
(function () {
  // Link lama berkode ruangan (mis. #ABCD/kamera): tawarkan masuk, jangan dialihkan otomatis.
  var m = /^#([A-Z0-9]{4,8})(\/[a-z]+)?$/.exec(location.hash);
  if (m) { var rl = document.getElementById('roomlink'); document.getElementById('roomcode').textContent = m[1]; document.getElementById('roomgo').href = 'app/' + location.search + location.hash; rl.hidden = false; }
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px' }) : null;
  document.querySelectorAll('.reveal').forEach(function (el) { if (io && !reduce) io.observe(el); else el.classList.add('in'); });

  var w = document.getElementById('words');
  if (w) w.innerHTML = w.textContent.split(/(\s+)/).map(function (t) { return /\s/.test(t) ? t : '<span>' + t + '</span>'; }).join('');
  var spans = w ? w.querySelectorAll('span') : [];
  var stage = document.getElementById('stage'), lap = document.getElementById('laptop');
  var ticking = false;
  function frame() {
    ticking = false;
    var vh = innerHeight;
    if (stage) {
      var r = stage.getBoundingClientRect();
      var p = Math.min(1, Math.max(0, (r.top - vh * .15) / (vh * .7)));
      stage.style.setProperty('--p', reduce ? 0 : p.toFixed(3));
    }
    if (lap) {
      var rl = lap.getBoundingClientRect();
      var q = Math.min(1, Math.max(0, (vh - rl.top) / (vh * .8)));
      lap.style.setProperty('--q', reduce ? 1 : q.toFixed(3));
    }
    if (spans.length) {
      var rw = w.getBoundingClientRect();
      var f = Math.min(1, Math.max(0, (vh * .78 - rw.top) / (rw.height + vh * .25)));
      var n = reduce ? spans.length : Math.round(f * spans.length);
      for (var i = 0; i < spans.length; i++) spans[i].classList.toggle('on', i < n);
    }
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  frame();
  // Kancing zoom berpindah pelan, seperti lensa berganti.
  var zr = document.getElementById('zoomrow');
  if (zr && !reduce) { var zs = zr.querySelectorAll('span'), zi = 1, seq = [1, 2, 3, 4, 3, 2, 1, 0]; var k = 0; setInterval(function () { k = (k + 1) % seq.length; zs.forEach(function (x, j) { x.classList.toggle('on', j === seq[k]); var lab = ['.5', '1', '2', '3', '5'][j]; x.textContent = j === seq[k] ? lab + '×' : lab; }); }, 1400); }
})();
