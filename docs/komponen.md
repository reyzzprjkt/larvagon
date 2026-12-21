# Komponen & Quick Add

Komponen dipasang portable di `bin/`, diunduh dari sumber resmi dengan
verifikasi checksum saat dibutuhkan — tidak dibundel di installer.

| Komponen | Versi | Keterangan |
|---|---|---|
| Nginx | 1.26.3 | HTTP 8081, HTTPS 8443 |
| Apache | 2.4.72 | HTTP 8080, HTTPS 8444 |
| PHP | 8.4.29 + 8.3.38 | Dua versi berdampingan |
| MariaDB | 11.8.9 | Port 3306, database per project |
| Node.js | v26.15.1 (npm 11.21.3) | Template Node/Next.js, Terminal |
| Bun | 1.4.5 | Terminal |
| Composer | 2.11.4 | Laravel, Terminal |

## Quick Add

Di **Pengaturan**, tiap komponen bisa **Pasang** / **Hapus** sendiri-sendiri
dengan perkiraan ukuran unduhan. Aturan mainnya:

- Hapus komponen **tidak menyentuh** data project/database.
- Pasang lagi berarti unduh lagi (cache arsip dibuang; kecuali cache `.deb`
  bersama di Linux).
- Service yang komponennya belum terpasang tampil "Belum terpasang" +
  tombol Pasang; Start All melewatinya dengan pesan jelas, bukan error diam.
- Catatan Linux: Nginx/Apache/PHP 8.4/MariaDB berbagi library di
  `bin/apt-root`, jadi memasang salah satunya memasang paket inti `.deb` itu;
  menghapus membuang binary + file khas komponennya.

Profil setup pertama: **Lite** = PHP 8.4 + MariaDB + Nginx + Apache,
**Full** = semua komponen. Checkbox per komponen juga bisa dipilih sendiri.

## PHP per project

- Versi aktif global diganti di halaman **Service**.
- Per project dikunci di halaman **Project**, tersimpan sebagai
  `"php": "8.3"` di `larvagon.json` project.
- Dua PHP bisa jalan barengan: Linux dua PHP-FPM (socket
  `run/php-fpm-8.3.sock` / `php-fpm-8.4.sock`), Windows dua `php-cgi.exe`
  FastCGI di 127.0.0.1:9083/9084 (PHP-FPM tidak ada di Windows).
- Ekstensi terbawa: mysqli, pdo_mysql, mbstring, xml/dom, curl, zip,
  bcmath, intl, gd, exif, fileinfo, opcache, dll.
- Versi PHP selain 8.4/8.3 belum tersedia di Quick Add.

## Terminal & PATH

Halaman **Terminal** di UI menjalankan perintah di folder project terpilih
dengan `php` (mengikuti versi aktif), `composer`, `node`, `npm`, `bun`
siap pakai. Di shell sendiri: `source ./larvagon-env.sh` (Linux) atau
`larvagon-env.bat` (Windows).

Batas keamanan terminal web: hanya dari UI lokal (`127.0.0.1`), folder kerja
dibatasi `www/<project>`, perintah maks 500 karakter, dihentikan setelah
30 detik, output maks 64 KB. Ini shell sungguhan sebagai user kamu —
jangan expose UI Larvagon ke jaringan/internet.
