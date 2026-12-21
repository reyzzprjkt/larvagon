# Larvagon — Fase 6

![Logo Larvagon](logo.png)

Aplikasi server lokal open source ala Laragon, target fitur selengkap Laragon tapi lebih ringan.
Windows + Linux turunan Debian dulu, macOS belakangan.

📖 **Dokumentasi:** [docs/](docs/README.md) — instalasi, Quick App, komponen,
HTTPS & hosts, MCP, troubleshooting. Landing: https://larvagon.reyzzprjkt.my.id ·
Unduhan: https://github.com/reyzzprjkt/larvagon/releases

## Status (Linux terbukti di lab; Windows lulus tes otomatis CI run #8, belum Windows fisik user)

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
  - **Next.js**: App Router minimal, `npm install` next+react otomatis (butuh
    internet, node_modules ±360 MB), dev server di port sendiri.
  Nama project divalidasi (huruf kecil/angka/strip), folder yang sudah ada tidak ditimpa.
- UI: Dashboard, Project, Quick App, Service, Terminal, Database, Log, Pengaturan.
- **Setup pertama jalan (Fase 4)**: `setup.js` mengunduh semua binary portable ke `bin/`
  dari sumber resmi (repo Debian + sury.org untuk PHP 8.3, nodejs.org, rilis GitHub Bun,
  getcomposer.org) dengan verifikasi checksum SHA256 (Node/Bun/Composer; paket .deb
  diverifikasi tanda tangan apt), progress terlihat di Pengaturan + log, idempotent
  (jalan lagi tidak mengunduh ulang), dan bisa dilanjutkan setelah gagal.
  Terbukti dari folder bersih: unduhan ±121,5 MB, Start All lalu project contoh menjawab
  PHP + MariaDB. Jalankan manual: `node setup.js` atau tombol **Jalankan Setup** di Pengaturan.
- **Shell desktop Tauri (Fase 4)**: aplikasi desktop Tauri 2 + Rust di `desktop/`
  (jendela UI Larvagon, tray Buka/Start All/Stop All/Keluar, tutup jendela = sembunyi
  ke tray). Core `server.js` dikompilasi Bun jadi satu binary sidecar `larvagon-core`
  (±109 MB sebelum kompresi installer) supaya user tidak perlu Node terpisah;
  data user di `~/.local/share/larvagon` (Linux) / `%APPDATA%\Larvagon` (Windows).
  Installer Linux `.deb` dibangun dan dibuktikan di lab (ukuran di bawah).
- **Auto-update (Fase 4)**: plugin updater Tauri terpasang dengan endpoint GitHub
  Releases + tombol **Cek Update** di Pengaturan yang memeriksa endpoint beneran.
  Repo masih private dan belum ada release, jadi hasil cek saat ini jujur:
  "belum ada release publik". Updater berfungsi penuh setelah release pertama.
- **Landing page (Fase 4)**: `site/index.html` statis (identitas emerald + logo +
  screenshot asli), tombol unduh jujur bertanda "Segera" selama belum ada release.
  Belum di-deploy, menunggu persetujuan.

### Batas keamanan terminal web

Terminal hanya bisa diakses dari UI lokal (`127.0.0.1`), folder kerja dibatasi ke
`www/<project>`, perintah maks 500 karakter, dihentikan setelah 30 detik, output
dibatasi 64 KB. Ini tetap shell sungguhan sebagai user kamu — jangan expose UI
Larvagon ke jaringan/internet.

- **Jalur Windows (Fase 5, lulus tes CI)**: setup mengunduh zip portable
  resmi — Nginx 1.26.3 (nginx.org, ±2,0 MB), Apache 2.4.72 Apache Lounge VS18
  (±14,8 MB, butuh Microsoft Visual C++ Redistributable VS2017-2026 di mesin user),
  PHP 8.4.29 + 8.3.38 NTS x64 (php.net, ±35/34 MB; PHP-FPM tidak ada di Windows,
  jadi `php-cgi.exe` jalan sebagai server FastCGI 127.0.0.1:9084/9083),
  MariaDB 11.8.9 winx64 (±97 MB), Node/Bun/Composer versi sama — total unduhan
  Windows Full ±270 MB (Lite ±141 MB), checksum SHA256 diverifikasi. URL + struktur arsip diverifikasi
  dengan mengunduhnya beneran di lab 2026-12-20. File hosts Windows butuh
  **Jalankan sebagai Administrator**; tanpa itu Larvagon tetap jalan dan project
  dibuka dari tombol Buka di UI (pesan jujur di log). Terminal Windows memakai
  `cmd.exe` + shim `php.cmd`/`composer.cmd` + `larvagon-env.bat`.
  Workflow CI kini punya **tes otomatis Windows**: install NSIS silent di runner,
  jalankan aplikasi, setup, Start All, curl project Nginx + Apache + HTTPS,
  screenshot + log sebagai artifact; tes gagal keras bila tidak menjawab.

Belum / batas jujur:
- **Windows fisik user belum dites**: bukti saat ini tes otomatis CI
  (install silent, setup, Start All, curl Nginx+Apache+HTTPS lulus).
  Di mesin user masih mungkin perlu VC++ Redistributable dan izin admin
  untuk file hosts.
- macOS belakangan. Pemasangan CA ke trust store masih manual (tombol unduh disediakan).
- Kunci privat signing updater ada di lab Rizqi (mode 600, TIDAK di repo) — wajib
  dibackup; hilang = update tidak bisa ditandatangani lagi (seperti keystore IDDM).
- Restore backup database dari UI belum ada (file .sql bisa diimpor manual)
- Template Quick App lain (Symfony dll) belum ada; yang tampil hanya yang terbukti jalan
- Quick Add versi PHP selain 8.4/8.3 belum ada

## Instalasi

Belum ada release publik; bagian ini berlaku setelah rilis pertama.

**Windows:** unduh `Larvagon-Lite_...-setup.exe` (ringan, pilih komponen)
atau `Larvagon-Full_...-setup.exe` (lengkap) dari GitHub Releases, jalankan,
buka Larvagon, selesaikan setup pertama (unduhan komponen terverifikasi
checksum), lalu Start All. Mungkin perlu Microsoft Visual C++
Redistributable dan izin Administrator sekali untuk domain `*.test`.

**Linux turunan Debian:** unduh `.deb` Lite/Full dari GitHub Releases,
`sudo apt install ./Larvagon-*.deb`, buka Larvagon, setup pertama, Start All.
AppImage juga disediakan.

**Tema:** UI terang/gelap/ikut sistem, toggle di aplikasi, pilihan tersimpan.

**Lisensi:** MIT, lihat `LICENSE`.

## Struktur portable

```
larvagon/
  www/     project kamu (satu folder = satu project, ada larvagon.json di dalamnya)
  bin/     binary portable: apt-root/ (Linux: Nginx/Apache/PHP 8.4/MariaDB),
           win/ (Windows: nginx/apache/mariadb), php/<versi>/ (PHP kedua/win),
           node/, bun/, composer/, shims/, cache/
  data/    data MariaDB, backup/, certs/ (CA + sertifikat), composer-home/
  logs/    log semua service
  config/  config hasil generate + settings.json (hosts/HTTPS/versi PHP aktif)
  run/     pid + socket per versi PHP
  larvagon-env.sh  PATH siap pakai buat shell sendiri
```

## Cara menjalankan (Linux turunan Debian)

Dari source (butuh Node/Bun di mesin):

```bash
cd larvagon
node setup.js --profile=lite   # atau --profile=full / --components=node,bun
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

## Fase 6 — Quick Add + dua flavor (Lite & Full)

- **Quick Add komponen** (Pengaturan): pasang/hapus per komponen
  (PHP 8.4, PHP 8.3, MariaDB, Nginx, Apache, Node, Bun, Composer) dengan
  perkiraan ukuran unduhan per komponen. Hapus tidak menyentuh data
  project/database; pasang lagi berarti unduh lagi (cache arsip dibuang,
  kecuali cache .deb bersama di Linux).
- **Profil setup pertama**: **Lite** = PHP 8.4 + MariaDB + Nginx + Apache
  saja (Windows ±141 MB, Linux ±18 MB karena paket .deb berbagi library);
  **Full** = semua komponen (Windows ±270 MB, Linux ±109 MB). Checkbox
  per komponen juga bisa dipilih sendiri.
- **Dua installer**: CI membangun **Larvagon-Lite** dan **Larvagon-Full**
  untuk Windows + Linux. Flavor ditulis ke `flavor.json` (resource Tauri):
  Lite membuka pilihan profil di Pengaturan, Full langsung memasang semua
  komponen saat pertama jalan.
- Service yang komponennya belum terpasang tampil "Belum terpasang" +
  tombol Pasang; Start All melewatinya dengan pesan jelas.
- Catatan Linux: Nginx/Apache/PHP 8.4/MariaDB berbagi library di
  `bin/apt-root`, jadi pasang salah satunya memasang paket inti .deb itu;
  hapus membuang binary + file khas komponennya.
- Catatan rilis: saat tag `v*`, draft release dibuat dari job Lite saja
  supaya nama aset dua flavor tidak tabrakan; aset Full diambil dari
  artifact run dan diunggah manual ke release yang sama.

## MCP server (AI agent)

`mcp.js` adalah MCP server bawaan: AI agent (Claude Code, Cursor, dll) bisa
mengendalikan Larvagon lewat tools `larvagon_status`, `larvagon_list_projects`,
`larvagon_start_all`, `larvagon_stop_all`, `larvagon_logs`,
`larvagon_quick_app`, `larvagon_components`,
`larvagon_component_install`/`remove`. Transport stdio JSON-RPC, tanpa
dependency; core Larvagon harus menyala (buka aplikasi, atau `node server.js`).

Contoh config (Claude Code `.mcp.json` / Cursor `mcp.json`), sesuaikan path:

```json
{
  "mcpServers": {
    "larvagon": {
      "command": "node",
      "args": ["/path/ke/larvagon/mcp.js"]
    }
  }
}
```

Di instalasi desktop, `mcp.js` ikut terbawa di folder resource aplikasi;
arahkan `args` ke file itu. Alamat core bisa dioverride lewat env
`LARVAGON_URL` (default `http://127.0.0.1:3790`).
