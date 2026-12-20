# Prompter

Teleprompter web yang menyambungkan beberapa HP dan Mac lewat satu kode ruangan. Jalan di browser, tanpa pasang aplikasi.

Buka: https://fauzulazkiaa.github.io/prompter/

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
esbuild src/main.js --bundle --minify --format=iife --target=es2020,safari15 --define:__APP_VERSION__='"VERSI"' --outfile=app.js
```

Tulis versi yang sama ke `version.json` dan `?v=` di `index.html`. Sinkron memakai Firebase Realtime Database (`config.js`, aturan di `database.rules.json`).

Ikon dari [Lucide](https://lucide.dev), lisensi ISC (`LICENSE-lucide.txt`).
