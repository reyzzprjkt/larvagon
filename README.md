# Larvagon — Fase 3

![Logo Larvagon](logo.png)

Aplikasi server lokal open source ala Laragon, target fitur selengkap Laragon tapi lebih ringan.
Windows + Linux turunan Debian dulu, macOS belakangan.

## Status Fase 3 (proof di lab Debian 13)

Yang sudah jalan nyata:
- **Fase 1**: Start All / Stop All + nyala/mati per service (Apache, Nginx, PHP-FPM, MariaDB),
  status nyata dari proses + port, deteksi port bentrok, daftar project dari folder `www/`,
  config vhost digenerate otomatis, web server dipilih per project, log gabungan.
- **Virtual host `*.test` otomatis**: blok penanda Larvagon di file hosts disinkronkan untuk
  semua project di `www/` (folder baru ikut terdaftar otomatis). Entri di luar blok tidak
  disentuh; hosts asli dibackup ke `data/hosts-backup.txt`. Saklar di Pengaturan.
  Di komputer user butuh **izin admin sekali** (Windows: UAC; Debian: sudo). Di lab sudo tanpa password.
- **HTTPS lokal**: CA lokal di `data/certs/ca.crt` (kunci privat `ca.key` mode 600, jangan
  dibagikan), sertifikat per project otomatis. Nginx HTTPS 8443, Apache HTTPS 8444.
  Tombol **Unduh CA** di Pengaturan buat dipasang ke trust store:
  - Windows: klik dua kali `larvagon-ca.crt` → Install Certificate → Local Machine →
    Trusted Root Certification Authorities.
  - Debian/Ubuntu: `sudo cp larvagon-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates`
  - Firefox: Settings → Privacy & Security → Certificates → Import.
- **Database manager ringan**: database nyata MariaDB, klik database → tabel → isi baris
  (50/halaman), query khusus SELECT/SHOW/DESCRIBE/EXPLAIN, backup satu klik ke `data/backup/*.sql`.
- **Multi-versi PHP (Fase 3)**: PHP 8.4.29 + PHP 8.3.38 terpasang berdampingan portable.
  Ganti versi aktif global di halaman Service; kunci versi per project di halaman Project
  (tersimpan sebagai `"php": "8.3"` di `larvagon.json` project). Dua PHP-FPM bisa jalan
  barengan (socket `run/php-fpm-8.3.sock` / `php-fpm-8.4.sock`), jadi project beda versi
  bersamaan bisa. Ekstensi: mysqli, pdo_mysql, mbstring, xml/dom, curl, zip, bcmath,
  intl, gd, exif, fileinfo, opcache, dll.
- **Node + Bun + Composer portable (Fase 3)**: Node v26.15.1 (npm 11.21.3), Bun 1.4.5,
  Composer 2.11.4 di `bin/`. PATH siap pakai dua cara:
  - Halaman **Terminal** di UI: perintah jalan di folder project terpilih dengan
    `php` (mengikuti versi aktif), `composer`, `node`, `npm`, `bun` siap.
  - Di shell sendiri: `source ./larvagon-env.sh` lalu perintah yang sama siap.
- **Quick App (Fase 3)**: buat project dari template — folder `www/`, domain `.test`,
  sertifikat, dan database dibuat otomatis:
  - **PHP Kosong**: `index.php` + database siap (Nginx/Apache dipilih).
  - **WordPress**: WordPress terbaru, `wp-config.php` terisi database Larvagon,
    tinggal selesaikan instalasi di browser.
  - **Laravel**: `composer create-project laravel/laravel` (butuh internet, bisa
    beberapa menit), `.env` diarahkan ke MariaDB Larvagon, migrasi dijalankan.
  - **Node.js**: server Node kecil di port sendiri (3100+, dicarikan yang bebas),
    nyala/mati dari halaman Project, ikut Start All / Stop All.
  Nama project divalidasi (huruf kecil/angka/strip), folder yang sudah ada tidak ditimpa.
- UI: Dashboard, Project, Quick App, Service, Terminal, Database, Log, Pengaturan.

### Batas keamanan terminal web

Terminal hanya bisa diakses dari UI lokal (`127.0.0.1`), folder kerja dibatasi ke
`www/<project>`, perintah maks 500 karakter, dihentikan setelah 30 detik, output
dibatasi 64 KB. Ini tetap shell sungguhan sebagai user kamu — jangan expose UI
Larvagon ke jaringan/internet.

Belum (fase berikutnya):
- Fase 4: installer Windows/Linux (.exe/.deb), auto-update, landing page,
  aplikasi desktop Tauri+Rust (core sekarang Node tanpa dependency sebagai proof)
- Windows belum dites; pemasangan CA ke trust store masih manual (tombol unduh disediakan)
- Restore backup database dari UI belum ada (file .sql bisa diimpor manual)
- Template Quick App lain (Symfony, Next.js, dll) belum ada; yang tampil hanya yang terbukti jalan
- Quick Add versi PHP lain dari UI belum ada (versi baru dipasang manual ke `bin/php/<versi>/`)

## Struktur portable

```
larvagon/
  www/     project kamu (satu folder = satu project, ada larvagon.json di dalamnya)
  bin/     binary portable: apt-root/ (Nginx/Apache/PHP 8.4/MariaDB),
           php/8.3/ (PHP kedua), node/, bun/, composer/, shims/, cache/
  data/    data MariaDB, backup/, certs/ (CA + sertifikat), composer-home/
  logs/    log semua service
  config/  config hasil generate + settings.json (hosts/HTTPS/versi PHP aktif)
  run/     pid + socket per versi PHP
  larvagon-env.sh  PATH siap pakai buat shell sendiri
```

## Cara menjalankan (Linux turunan Debian)

```bash
cd larvagon
./start.sh --start-all
# UI: http://127.0.0.1:3790
# Project: http://toko.test:8081  https://toko.test:8443
#          http://blog.test:8080  https://blog.test:8444
```

Port bawaan di `larvagon.json`: UI 3790, Nginx 8081/8443, Apache 8080/8444, MariaDB 3306,
project Node mulai 3100. (Nginx 8081 bukan 80 karena di lab port 80 sudah dipakai sistem;
di komputer user nanti targetnya 80/443 seperti Laragon.)

Contoh project: `toko` (Nginx), `blog` (Apache), `warung` (Nginx), plus hasil Quick App
`qphp`, `qwp` (WordPress), `qlaravel`, `qnode` (Node).

## Binary & ukuran unduhan (terukur di lab)

Diunduh saat dibutuhkan, tidak dibundel di installer:
- Nginx + Apache + PHP 8.4 + MariaDB (repo Debian): ±28 MB
- PHP 8.3.38 (paket sury.org untuk Debian 13 + ekstensi): ±5,6 MB, terpasang ±24 MB
- Node v26.15.1 LTS (nodejs.org): ±33 MB, terpasang ±217 MB
- Bun 1.4.5 (rilis GitHub oven-sh/bun): ±49 MB, terpasang ±102 MB
- Composer 2.11.4 (getcomposer.org): ±3,7 MB
- WordPress terbaru (wordpress.org, cache template): ±40 MB

Catatan jujur: Node/Bun terpasang besar karena binary resmi memang segitu;
binary PHP/web server masih mengandalkan sebagian library dasar template Debian lab,
rilis beneran perlu closure dependensi penuh.
