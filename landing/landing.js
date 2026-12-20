(function () {
  // Link lama berkode ruangan (mis. #ABCD/camera): tawarkan masuk ruangan, tanpa dialihkan otomatis.
  var m = /^#([A-Z0-9]{4,8})(\/[a-z]+)?$/.exec(location.hash);
  if (m) {
    document.getElementById('roomcode').textContent = m[1];
    document.getElementById('roomgo').href = 'app/' + location.search + location.hash;
    document.getElementById('roomlink').hidden = false;
  }
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fades = document.querySelectorAll('.fade');
  if (!('IntersectionObserver' in window) || reduce) { fades.forEach(function (e) { e.classList.add('in'); }); }
  else {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }); }, { rootMargin: '0px 0px -6% 0px' });
    fades.forEach(function (e) { io.observe(e); });
  }
  // Satu take: langkah yang berada di tengah layar menentukan gambar.
  var steps = document.querySelectorAll('.step'), shots = document.querySelectorAll('.shot'), cur = -1;
  function pick() {
    var mid = innerHeight / 2, best = 0, bd = 1e9;
    steps.forEach(function (s, i) { var r = s.getBoundingClientRect(), d = Math.abs(r.top + r.height / 2 - mid); if (d < bd) { bd = d; best = i; } });
    if (best === cur) return; cur = best;
    steps.forEach(function (s, i) { s.classList.toggle('on', i === best); });
    shots.forEach(function (s, i) { s.classList.toggle('on', i === best); });
  }
  var t = false;
  addEventListener('scroll', function () { if (!t) { t = true; requestAnimationFrame(function () { t = false; pick(); }); } }, { passive: true });
  addEventListener('resize', pick);
  pick();
})();
