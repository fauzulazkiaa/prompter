# Prompter

Teleprompter web yang menyambungkan beberapa HP dan Mac lewat satu kode ruangan. Jalan di browser, tanpa pasang aplikasi.

Landing page: https://fauzulazkiaa.github.io/prompter/ (Inggris), https://fauzulazkiaa.github.io/prompter/id/ (Indonesia)
Aplikasi: https://fauzulazkiaa.github.io/prompter/app/

## Peran
- **Prompter**: layar teks (Prompter Pro kalau pakai 2 perangkat).
- **Kamera**: merekam, zoom mulus, level, bingkai merah saat rekam, take terkirim otomatis ke Studio.
- **Remote**: kendali rekam, kecepatan, adegan, tandai take bagus atau salah ucap.
- **Studio** (desktop): monitor dengan LUT, false color, zebra, peaking, histogram, waveform, kontrol kamera, cek wajah sebelum rekam, statistik naskah.

## Naskah
Baris kosong memisah paragraf, `# Judul` memulai adegan, `// catatan` tidak dibaca, `[JEDA]` atau `[PAUSE]` menghentikan teks.

## Bahasa
Aplikasi tampil dalam bahasa Indonesia atau Inggris. Urutannya: `?lang=id` atau `?lang=en` di alamat, pilihan yang tersimpan, lalu bahasa browser. Tombol ganti bahasa ada di bawah layar awal.

Teks asli ditulis dalam bahasa Indonesia lewat `tr('...')` di `src/`, dan terjemahannya ada di `src/lang-en.js` dengan teks asli sebagai kunci. Kalau mengubah teks di `src/`, ubah juga kuncinya di kamus. `app/rescue.html` punya terjemahannya sendiri di dalam berkas itu.

## Build
Sumber ada di `src/`. Paket: `firebase`, `qrcode-generator`, `esbuild`.

```
esbuild src/main.js --bundle --minify --format=iife --target=es2020,safari15 --define:__APP_VERSION__='"VERSI"' --outfile=app/app.js
```

Tulis versi yang sama ke `app/version.json`, `version.json`, dan `?v=` di `app/index.html` serta `index.html`.

## Struktur
- `index.html` (Inggris), `id/index.html` (Indonesia), `landing/`: landing page. Kalau satu diubah, ubah juga pasangannya. Link lama berkode ruangan (`/prompter/#KODE`) memunculkan tombol "Masuk ruangan" di atas, tanpa dialihkan otomatis.
- Video demo: simpan di `landing/video/`, lalu isi `data-src` di bagian `id="demo"` pada dua halaman. Selama kosong, bagian itu tidak tampil.
- Email pendaftar disimpan di Realtime Database, node `signups` (email, waktu, bahasa, dan `ref`). Publik hanya bisa menambah. Membacanya lewat Firebase Console > Realtime Database > Data. Pakai `?ref=nama` di link untuk tahu asal pendaftar, misalnya `/prompter/?ref=ig`.
- `app/`: aplikasi (hasil build, `config.js`, manifest). Sinkron memakai Firebase Realtime Database (`app/config.js`, aturan di `database.rules.json`).
- Ruangan: kode pendek yang tampil di layar, ditambah kunci rahasia 24 huruf yang hanya ada di tautan dan QR. Perangkat yang mengetik kode saja harus diizinkan dari perangkat di ruangan (pertukaran kunci ECDH P-256, lalu AES-GCM). Ruangan yang 7 hari tidak dipakai ditolak server, dan Tutup ruangan menghapus isinya.
- Setiap kali `database.rules.json` berubah, tempel isinya di Firebase Console > Realtime Database > Rules, lalu Publish.

Ikon dari [Lucide](https://lucide.dev), lisensi ISC (`LICENSE-lucide.txt`).
Berkas take dirapikan (tanpa encode ulang) dengan [Mediabunny](https://mediabunny.dev), lisensi MPL-2.0, dibundel tanpa diubah di `app/remux.js`.
