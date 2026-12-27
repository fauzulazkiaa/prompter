// Izin bergabung: perangkat baru yang hanya tahu kode ruangan meminta izin.
// Perangkat di ruangan mengizinkan, lalu mengirim kunci ruangan yang dienkripsi
// khusus untuk perangkat peminta (ECDH P-256 + AES-GCM). Orang lain yang membaca
// permintaan di server hanya melihat data acak.
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const pairSupported = () => !!(window.crypto && crypto.subtle && window.isSecureContext !== false);

export async function newPair() {
  const kp = await crypto.subtle.generateKey(CURVE, false, ['deriveKey']);
  const pub = b64(await crypto.subtle.exportKey('raw', kp.publicKey));
  return { kp, pub };
}

// Enam angka yang tampil di kedua perangkat, untuk memastikan permintaannya benar.
export async function checkDigits(pub) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', unb64(pub)));
  const n = ((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3];
  const s = String(n % 1000000).padStart(6, '0');
  return `${s.slice(0, 3)} ${s.slice(3)}`;
}

async function shared(priv, pubB64) {
  const pk = await crypto.subtle.importKey('raw', unb64(pubB64), CURVE, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: pk }, priv, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(reqPub, text) {
  const me = await newPair();
  const k = await shared(me.kp.privateKey, reqPub);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text));
  return { pub: me.pub, iv: b64(iv), ct: b64(ct) };
}

export async function unseal(kp, box) {
  const k = await shared(kp.privateKey, box.pub);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, k, unb64(box.ct));
  return new TextDecoder().decode(pt);
}
