# Troubleshooting

Langkah pertama selalu sama: buka halaman **Log** di UI — Larvagon menulis
alasan gagalnya di sana, bukan diam. File log mentah ada di folder `logs/`
(`larvagon.log`, `apache-error.log`, `nginx-error.log`, `mariadb.log`,
`core.log`, dll) di folder data Larvagon.

## Port bentrok

Larvagon mendeteksi port bentrok dan menampilkannya di status service.
Port yang dipakai: UI 3790, Nginx 8081/8443, Apache 8080/8444,
MariaDB 3306, project Node mulai 3100.

Penyebab umum: XAMPP/Laragon/MySQL lain masih jalan (terutama 3306),
atau Larvagon lain belum mati. Matikan aplikasi itu, lalu Start All lagi.
Cek pemakai port: Windows `netstat -ano | findstr :3306`,
Linux `ss -tlnp | grep 3306`.

## Apache gagal start

- **Windows, error DLL hilang** (`VCRUNTIME140.dll` dll): pasang Microsoft
  Visual C++ Redistributable VS2017–2026 (x64), lihat
  [Instalasi](instalasi.md#vc-redistributable).
- **Syntax error di config**: config digenerate ulang otomatis tiap
  project berubah; Stop All lalu Start All biasanya menyembuhkan.
  Detail baris error ada di `logs/apache-error.log`.
- **Komponen belum terpasang**: status "Belum terpasang" di Pengaturan →
  tombol Pasang (Quick Add).

## Nginx gagal start

- Cek `logs/nginx-error.log` untuk baris penyebabnya.
- Sertifikat/CA belum terbentuk: Start All sekali lagi memicu pembuatan
  CA + sertifikat project; lihat [HTTPS & hosts](https-hosts.md).
- Port 8081/8443 dipakai aplikasi lain: lihat Port bentrok di atas.

## Domain .test tidak kebuka

- File hosts belum tertulis karena izin admin: jalankan Larvagon sebagai
  Administrator (Windows) / dengan sudo (Linux) sekali, atau buka project
  dari tombol Buka di UI. Detail: [HTTPS & hosts](https-hosts.md).
- Ingat port-nya: `http://nama.test:8081` (Nginx) atau
  `http://nama.test:8080` (Apache), bukan port 80.
- Peringatan sertifikat di HTTPS: pasang CA Larvagon ke trust store.

## Setup pertama gagal / berhenti di tengah

Setup idempotent dan bisa dilanjutkan: jalankan lagi dari Pengaturan,
yang sudah terunduh tidak diunduh ulang. Penyebab umum: koneksi putus
atau antivirus memblokir unduhan binary. Progress + error tampil di
Pengaturan dan log.

## Database

- Manager bawaan: klik database → tabel → baris (50/halaman), query
  khusus SELECT/SHOW/DESCRIBE/EXPLAIN, backup satu klik ke
  `data/backup/*.sql`.
- Restore dari UI belum ada: impor file `.sql` manual, mis. lewat
  Terminal project atau klien MariaDB pilihanmu ke port 3306.

## Masih mentok?

Sertakan isi halaman Log / `logs/larvagon.log` saat melapor ke
[GitHub Issues](https://github.com/reyzzprjkt/larvagon/issues) —
tanpa itu, penyebabnya cuma bisa ditebak.
