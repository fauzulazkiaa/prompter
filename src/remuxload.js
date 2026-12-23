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
    const out = await R.remux(blob, type);
    return out.blob.size > 1000 ? { ...out, ok: true } : { blob, type, ok: false };
  } catch { return { blob, type, ok: false }; }
}
