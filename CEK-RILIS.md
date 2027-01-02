# Cek sebelum rilis

Uji otomatis (Chrome desktop, mode HP dan Mac):

| Uji | Yang dicek |
| --- | --- |
| t16 | Rekam dari Studio, take sampai di Mac, hapus di Mac dan HP |
| t19 | Layar gelap saat merekam, berkas take dirapikan, bisa diputar dan diunduh di Mac |
| t21 | Gabung ruangan lewat izin 6 angka, tutup ruangan |
| t25 | Kamera terputus di Studio: Coba lagi, hapus perangkat |
| t26 | Take besar di iPhone: tidak diunduh di browser, tanda bila halaman sempat dimuat ulang |
| t27 | Layar Kamera penuh di 402x874, 375x812, dan saat diputar |
| t28 | Halaman Selamatkan take, unduh per bagian, gabung di Mac, mode aman, hapus semua take |

Uji halaman depan dan bahasa:

- Email benar, email salah, koneksi putus, dan rules belum dipasang. Di semua keadaan, jalan ke aplikasi tetap ada.
- Link ruangan lama (`#KODE/camera` dan `#KODE-KUNCI/prompter`) di halaman Inggris dan Indonesia.
- Aplikasi dengan browser berbahasa Inggris dan Indonesia: gabung lewat enam angka, rekam satu take, ganti bahasa.

Uji di iPhone asli (Chrome iOS) sebelum dipakai rekam:

1. Buka Kamera dengan kamera depan, lalu belakang, lalu putar HP. Gambar harus memenuhi layar.
2. Rekam 20 detik. Take punya thumbnail dan bisa diputar di HP.
3. Take muncul di tab Take di Studio dengan tombol unduh. Unduh dan putar di Mac.
4. Tes mic: suara terekam.
5. Tutup halaman Kamera di tengah take, buka lagi: take dipulihkan.

Uji otomatis berjalan di mesin Chrome. iPhone memakai mesin WebKit, jadi poin 1 sampai 5 tetap perlu dicoba di iPhone asli.

Uji dari link di DM Instagram pada iPhone asli: apakah ajakan pindah browser tampil, dan apakah kamera menyala kalau ajakan itu diabaikan.
