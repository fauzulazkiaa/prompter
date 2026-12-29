// Memuat app/remux.js sekali, lalu merapikan berkas take. Bila gagal, berkas asli dipakai.
let p = null;
const load = () => p || (p = new Promise((ok, no) => {
  if (window.PrompterRemux) return ok(window.PrompterRemux);
  const s = document.createElement('script');
  s.src = `remux.js?v=${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : ''}`;
  s.onload = () => window.PrompterRemux ? ok(window.PrompterRemux) : no(new Error('remux'));
  s.onerror = () => { p = null; no(new Error('remux')); };
  document.head.appendChild(s);
}));
export async function tidyFile(blob, type) {
  try {
    const R = await load();
    // Berkas rusak bisa membuat perapian tidak pernah selesai. Batasi waktunya, lalu pakai berkas asli.
    const limit = 30000 + (blob.size / 4e6) * 1000;
    const out = await Promise.race([R.remux(blob, type), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), limit))]);
    return out.blob.size > 1000 ? { ...out, ok: true } : { blob, type, ok: false };
  } catch { return { blob, type, ok: false }; }
}
