# Prompter

Teleprompter web yang menyambungkan beberapa HP dan Mac lewat satu kode ruangan. Jalan di browser, tanpa pasang aplikasi.

Landing page: https://fauzulazkiaa.github.io/prompter/
Aplikasi: https://fauzulazkiaa.github.io/prompter/app/

## Peran
- **Prompter**: layar teks (Prompter Pro kalau pakai 2 perangkat).
- **Kamera**: merekam, zoom mulus, level, bingkai merah saat rekam, take terkirim otomatis ke Studio.
- **Remote**: kendali rekam, kecepatan, adegan, tandai take bagus atau salah ucap.
- **Studio** (desktop): monitor dengan LUT, false color, zebra, peaking, histogram, waveform, kontrol kamera, cek wajah sebelum rekam, statistik naskah.

## Naskah
Baris kosong memisah paragraf, `# Judul` memulai adegan, `// catatan` tidak dibaca, `[JEDA]` menghentikan teks.

## Build
Sumber ada di `src/`. Paket: `firebase`, `qrcode-generator`, `esbuild`.

```
esbuild src/main.js --bundle --minify --format=iife --target=es2020,safari15 --define:__APP_VERSION__='"VERSI"' --outfile=app/app.js
```

Tulis versi yang sama ke `app/version.json`, `version.json`, dan `?v=` di `app/index.html` serta `index.html`.

## Struktur
- `index.html`, `landing/`: landing page. Link lama berkode ruangan (`/prompter/#KODE`) memunculkan tombol "Masuk ruangan" di atas, tanpa dialihkan otomatis.
- `app/`: aplikasi (hasil build, `config.js`, manifest). Sinkron memakai Firebase Realtime Database (`app/config.js`, aturan di `database.rules.json`).
- Ruangan: kode pendek yang tampil di layar, ditambah kunci rahasia 24 huruf yang hanya ada di tautan dan QR. Perangkat yang mengetik kode saja harus diizinkan dari perangkat di ruangan (pertukaran kunci ECDH P-256, lalu AES-GCM). Ruangan yang 7 hari tidak dipakai ditolak server, dan Tutup ruangan menghapus isinya.
- Setiap kali `database.rules.json` berubah, tempel isinya di Firebase Console > Realtime Database > Rules, lalu Publish.

Ikon dari [Lucide](https://lucide.dev), lisensi ISC (`LICENSE-lucide.txt`).
Berkas take dirapikan (tanpa encode ulang) dengan [Mediabunny](https://mediabunny.dev), lisensi MPL-2.0, dibundel tanpa diubah di `app/remux.js`.
