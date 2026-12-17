# Larvagon

<p align="center"><img src="logo.png" alt="Logo Larvagon" width="160"></p>

Aplikasi server lokal open source ala Laragon, target fitur selengkap Laragon tapi lebih ringan.
Apache + Nginx dua-duanya, PHP, MariaDB — Windows + Linux turunan Debian dulu, macOS belakangan.

## Status Fase 2 (proof di lab Debian 13)

Yang sudah jalan nyata:
- **Fase 1**: Start All / Stop All + nyala/mati per service (Apache, Nginx, PHP-FPM, MariaDB),
  status nyata dari proses + port, deteksi port bentrok, daftar project dari folder `www/`,
  config vhost digenerate otomatis, web server dipilih per project, log gabungan.
- **Virtual host `*.test` otomatis**: Larvagon menyinkronkan blok penanda Larvagon di file
  hosts (`127.0.0.1 namaproject.test`) untuk semua project di `www/`. Folder project baru
  yang ditambahkan ikut terdaftar otomatis (dicek berkala). Entri hosts di luar blok
  Larvagon tidak disentuh; hosts asli dibackup ke `data/hosts-backup.txt` sebelum diubah.
  Saklarnya di halaman Pengaturan. Di komputer user ini butuh **izin admin sekali**
  (Windows: Run as Administrator / prompt UAC; Debian: sudo). Di lab sudo tanpa password.
- **HTTPS lokal**: CA lokal Larvagon dibuat sekali di `data/certs/ca.crt`
  (kunci privat `data/certs/ca.key`, mode 600, jangan dibagikan). Sertifikat per project
  (SAN `namaproject.test`) diterbitkan otomatis. Nginx HTTPS port 8443, Apache HTTPS 8444.
  Saklar HTTPS di Pengaturan. Tombol **Unduh CA** di Pengaturan buat dipasang ke trust store:
  - Windows: klik dua kali `larvagon-ca.crt` → Install Certificate → Local Machine →
    Trusted Root Certification Authorities.
  - Debian/Ubuntu: `sudo cp larvagon-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates`
  - Firefox punya trust store sendiri: Settings → Privacy & Security → Certificates → Import.
  Tanpa CA terpasang, browser akan memperingatkan sertifikat tidak dikenal — itu normal.
- **Database manager ringan**: halaman Database menampilkan database nyata dari MariaDB
  (nama, jumlah tabel, ukuran), klik database → daftar tabel, klik tabel → isi baris
  (50 per halaman), kolom query SQL khusus SELECT/SHOW/DESCRIBE/EXPLAIN
  (query ubah/hapus data ditolak demi keamanan), backup satu klik ke `data/backup/*.sql`.
- UI: Dashboard, Project, Service, Database, Log, Pengaturan.

Belum (fase berikutnya):
- Fase 3: ganti versi PHP, Node/Bun, quick-create (Laravel/WordPress/dll)
- Fase 4: installer Windows/Linux (.exe/.deb), auto-update, landing page,
  aplikasi desktop Tauri+Rust (core sekarang Node tanpa dependency sebagai proof)
- Windows belum dites; pemasangan CA ke trust store masih manual (tombol unduh disediakan)
- Restore backup database dari UI belum ada (file .sql bisa diimpor manual)

## Struktur portable

```
larvagon/
  www/     project kamu (satu folder = satu project, ada larvagon.json di dalamnya)
  bin/     binary service portable (diunduh saat setup, tidak dibundel)
  data/    data MariaDB, backup/, certs/ (CA + sertifikat project)
  logs/    log semua service
  config/  config hasil generate + settings.json (saklar hosts/HTTPS)
  run/     pid + socket
```

## Cara menjalankan (Linux turunan Debian)

```bash
cd larvagon
./start.sh --start-all
# UI: http://127.0.0.1:3790
# Project: http://toko.test:8081  https://toko.test:8443
#          http://blog.test:8080  https://blog.test:8444
```

Port bawaan di `larvagon.json`: UI 3790, Nginx 8081/8443, Apache 8080/8444, MariaDB 3306.
(Nginx 8081 bukan 80 karena di lab port 80 sudah dipakai sistem; di komputer user
nanti targetnya 80/443 seperti Laragon.)

Contoh project bawaan: `toko` (Nginx), `blog` (Apache), `warung` (Nginx) —
masing-masing membuktikan PHP dieksekusi dan bisa query MariaDB.

## Binary

Diunduh dari repo Debian resmi saat setup (`apt-get install --download-only`),
diekstrak portable ke `bin/apt-root` — tanpa install sistem.
Total unduhan ±28 MB untuk Nginx + Apache + PHP-FPM + MariaDB + dependensinya.
Catatan: binary masih mengandalkan sebagian library dasar template Debian lab;
rilis beneran perlu closure dependensi penuh. Script setup pengunduh binary
otomatis belum masuk repo ini — binary di lab disiapkan manual saat Fase 1,
otomatisasinya menyusul.
