(function () {
  // Link lama berkode ruangan (mis. #ABCD/camera): tawarkan masuk ruangan, tanpa dialihkan otomatis.
  var m = /^#([A-Z0-9]{4,8})(-[A-Z0-9]{24})?(\/[a-z]+)?$/.exec(location.hash);
  if (m) {
    document.getElementById('roomcode').textContent = m[1];
    document.getElementById('roomgo').href = 'app/' + location.search + location.hash;
    document.getElementById('roomlink').hidden = false;
  }
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fades = document.querySelectorAll('.fade');
  var ruler = document.getElementById('ruler');
  if (!('IntersectionObserver' in window) || reduce) { fades.forEach(function (e) { e.classList.add('in'); }); }
  else {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -6% 0px' });
    fades.forEach(function (e) { io.observe(e); });
    if (ruler) {
      var ro = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { ruler.classList.add('go'); ro.disconnect(); } }, { threshold: 1 });
      ro.observe(ruler);
    }
  }
  // Timecode di kepala halaman: menghitung sejak halaman dibuka (30 frame per detik).
  var tc = document.getElementById('tc');
  if (tc && !reduce) {
    var t0 = performance.now(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    (function tick() {
      var f = Math.floor((performance.now() - t0) / (1000 / 30)), s = Math.floor(f / 30);
      tc.textContent = p(Math.floor(s / 3600)) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60) + ':' + p(f % 30);
      requestAnimationFrame(tick);
    })();
  }
})();
