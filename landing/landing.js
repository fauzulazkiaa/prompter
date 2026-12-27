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
  // Di HP: gulir ke bawah menggeser langkah ke samping.
  var story = document.querySelector('.story'), track = document.querySelector('.steps'), dots = document.querySelectorAll('.dots i');
  var mq = window.matchMedia('(max-width: 820px)');
  if (story) story.style.setProperty('--n', steps.length);
  function slide() {
    var r = story.getBoundingClientRect(), span = r.height - (innerHeight - 52);
    var p = Math.min(1, Math.max(0, -r.top / Math.max(1, span)));
    // Berhenti sebentar di tiap langkah: progres dibagi rata, lalu dihaluskan di sekitar tiap titik.
    var f = p * (steps.length - 1), i = Math.floor(f), d = f - i;
    var e = d < .25 ? 0 : d > .75 ? 1 : (d - .25) / .5; e = e * e * (3 - 2 * e);
    var x = Math.min(steps.length - 1, i + e);
    track.style.setProperty('--x', x.toFixed(4));
    var on = Math.round(x);
    steps.forEach(function (s, k) { s.classList.toggle('on', k === on); });
    dots.forEach(function (s, k) { s.classList.toggle('on', k === on); });
  }
  function update() { if (mq.matches) slide(); else { track.style.removeProperty('--x'); cur = -1; pick(); } }
  var t = false;
  addEventListener('scroll', function () { if (!t) { t = true; requestAnimationFrame(function () { t = false; update(); }); } }, { passive: true });
  addEventListener('resize', update);
  update();
})();
