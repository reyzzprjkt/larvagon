# Rencana Core Rust + macOS — Larvagon

Status: rencana lokal, belum dikerjakan. Core sekarang: `server.js` (~1.300 baris)
+ `setup.js` (~500 baris) dikompilasi Bun jadi sidecar ~109 MB; shell Tauri ~7 MB;
installer Windows ~42 MB, Linux .deb ~53 MB.

## Tujuan

Core menyatu ke binary Tauri (Rust), sidecar Bun dibuang. Target installer
**±10–15 MB** (shell 7 MB + ui/logo/config terkompres), RAM core <20 MB.
Komponen (PHP/MariaDB/dll) tetap diunduh saat setup/Quick Add seperti sekarang.

## Arsitektur

- Satu binary Tauri; modul Rust: `services` (spawn/stop nginx/apache/php/mariadb/node-apps),
  `config` (generate vhost/php.ini/hosts/certs via openssl eksternal tetap),
  `setup` (unduh+checksum+ekstrak zip/tar), `quickapp`, `db` (client MariaDB via proses
  `mariadb` eksternal seperti sekarang), `api` (HTTP lokal 127.0.0.1:3790, UI `ui.html`
  tidak berubah), `mcp` (stdio JSON-RPC, ganti `mcp.js`).
- Dependency seminimal mungkin: `tiny_http` atau axum, `serde_json`, `ureq` (unduh),
  `sha2`, `zip`/`tar`+`flate2`. Hindari tokio penuh bila bisa (ukuran+kompleksitas);
  thread per koneksi cukup untuk API lokal.
- Kontrak API/UI/flavor.json/data folder TIDAK berubah → user lama tinggal update.

## Tahapan migrasi

1. **Paritas baca**: Rust melayani `/api/status` + UI statis di port beda, bandingkan
   output JSON dengan core JS (tes snapshot di CI).
2. **Service lifecycle**: start/stop/restart + log + port check; tes CI Windows/Linux
   yang sama harus hijau (install→setup→Start All→curl toko/blog/HTTPS).
3. **Setup/Quick Add + Quick App** (termasuk unduh+checksum+ekstrak per komponen).
4. **Hosts/certs/DB manager/terminal/MCP**; terminal tetap spawn shell sistem.
5. **Cutover**: sidecar Bun dihapus dari bundle, `server.js`/`setup.js`/`mcp.js`
   pensiun ke `legacy/`, rilis mayor (mis. v1.0.0) dengan catatan migrasi.

## Estimasi

- Ukuran: binary Rust strip+LTO ~8–12 MB total dengan shell; installer NSIS
  terkompres **±10–15 MB** (dari 42 MB), .deb serupa. Belum terbukti sampai dibangun.
- Waktu: 4–7 sesi kerja fokus (tahap 2 paling rawan: perilaku proses Windows).

## Risiko

- Perilaku spawn/kill-tree Windows (php-cgi, httpd beranak) beda dari Node —
  mitigasi: tes CI Windows tiap tahap, jangan cutover sebelum hijau penuh.
- Ekstrak arsip + path spasi/drive-letter; checksum harus tetap SHA256.
- Regresi diam-diam di config generate (mutex/proxy fcgi yang sudah susah payah
  dibetulkan) — mitigasi: golden-file test config hasil generate JS vs Rust.
- Scope creep: jangan sekalian redesign UI/API.

## macOS (singkat, sesudah core Rust atau paralel tahap akhir)

- Tauri sudah mendukung macOS; yang belum: binary portable macOS (Nginx/Apache/
  PHP-FPM/MariaDB via Homebrew bottles atau build sendiri — lisensi+notarization),
  hosts `/etc/hosts` (sudo), CA ke Keychain, signing+notarisasi Apple (butuh akun
  developer berbayar), CI macos runner (menit lebih mahal).
- Urutan: core Rust dulu (satu binary, lebih gampang dibawa), lalu macOS
  Apple Silicon, Intel menyusul bila ada permintaan.
