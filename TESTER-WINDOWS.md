# Tester Larvagon di Windows Asli

Terima kasih sudah mau ngetes. Larvagon sudah lulus tes otomatis di CI
Windows, tapi belum pernah dipasang di Windows beneran punya orang.
Tugasmu membuktikan (atau mematahkan) itu. Waktu ±15 menit.

## Yang dibutuhkan

- Windows 10/11 64-bit, internet (±150 MB unduhan pertama)
- File `Larvagon-Lite_0.6.0_x64-setup.exe`
- Hak admin (sekali, untuk domain `*.test` di file hosts)

## Langkah + checklist

Centang yang berhasil, catat yang gagal persis seperti tertulis di layar.

- [ ] 1. Jalankan installer. Kalau SmartScreen muncul ("Windows protected
      your PC"), klik **More info → Run anyway** — itu wajar, installer
      belum ditandatangani sertifikat berbayar. Catat kalau ada peringatan lain.
- [ ] 2. Buka Larvagon dari Start Menu. Jendela aplikasi muncul.
- [ ] 3. Setup pertama: profil **Lite** terpilih (PHP 8.4 + MariaDB +
      Nginx + Apache, ±141 MB). Klik pasang, tunggu sampai selesai.
      Catat lama unduhan dan kecepatan internetmu.
- [ ] 4. Klik **Start All**. Keempat service (MariaDB, PHP, Nginx,
      Apache) berstatus jalan. Kalau Windows Firewall bertanya, izinkan.
- [ ] 5. Buka browser: `http://toko.test:8081` — halaman contoh toko
      muncul dan menyebut MariaDB. (Port 8081 = Nginx)
- [ ] 6. Buka `http://blog.test:8080` — halaman contoh blog muncul.
      (Port 8080 = Apache)
- [ ] 7. Buka `https://toko.test:8443` — peringatan sertifikat wajar
      (CA lokal belum dipercaya Windows); lanjutkan, halaman muncul.
- [ ] 8. Ikon Larvagon ada di system tray (pojok kanan bawah, mungkin
      di balik panah ^). Klik kanan: menu Buka / Start All / Stop All /
      Keluar muncul. Coba **Stop All** dari tray.
- [ ] 9. Service berhenti semua; `toko.test` tidak bisa dibuka lagi.
- [ ] 10. Tutup jendela aplikasi (X) — aplikasi sembunyi ke tray,
      bukan keluar. Buka lagi dari tray, lalu **Keluar** dari menu tray.

## Kalau ada yang gagal

1. Screenshot layar + pesan errornya.
2. Jalankan skrip diagnostik: klik kanan `diagnostik-larvagon.ps1` →
   **Run with PowerShell**. Kalau diblokir, buka PowerShell lalu:
   `powershell -ExecutionPolicy Bypass -File .\diagnostik-larvagon.ps1`
   Hasilnya satu file `larvagon-diagnostik-<tanggal>.zip` di Desktop.
   Isinya hanya versi Windows, status service, dan log Larvagon —
   tidak ada file pribadimu.
3. Kirim zip + screenshot + checklist ini (mana yang centang, mana
   yang gagal di langkah berapa).

## Info yang membantu

- Versi Windows (Win+R → `winver`), antivirus yang dipakai
- Apakah VC++ Redistributable terpasang (Settings → Apps, cari
  "Microsoft Visual C++") — Apache/PHP membutuhkannya; kalau Larvagon
  gagal jalan dan ini belum ada, itu tersangka pertama, catat ya
- Lama setup + kecepatan internet
