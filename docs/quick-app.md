# Quick App

Quick App membuat project sekali klik: folder `www/<nama>`, domain
`<nama>.test`, sertifikat HTTPS, dan database MariaDB dibuat otomatis.
Nama project divalidasi (huruf kecil/angka/strip) dan folder yang sudah
ada tidak ditimpa.

## Template yang tersedia

| Template | Hasil | Catatan |
|---|---|---|
| **PHP Kosong** | `index.php` + database siap | Pilih Nginx atau Apache |
| **WordPress** | WordPress terbaru, `wp-config.php` terisi database Larvagon | Selesaikan instalasi di browser |
| **Laravel** | `composer create-project laravel/laravel`, `.env` ke MariaDB Larvagon, migrasi jalan | Butuh internet + Composer, bisa beberapa menit |
| **Node.js** | Server Node kecil di port sendiri (3100+, dicarikan bebas) | Nyala/mati dari halaman Project, ikut Start/Stop All |
| **Next.js** | App Router minimal, `npm install` next+react otomatis | Butuh internet, `node_modules` ±360 MB |

Template lain (Symfony dll) belum ada — yang tampil hanya yang terbukti jalan.

Project manual juga bisa: buat folder baru di `www/`, Larvagon mendaftarkannya
otomatis jadi vhost + sertifikat + database.

## larvagon.json per project

Setiap project punya `larvagon.json` di foldernya:

```json
{ "name": "Toko Online", "domain": "toko.test", "server": "nginx", "stack": "PHP · Nginx", "db": "toko" }
```

- `name` — nama tampil di UI.
- `domain` — domain `.test` project.
- `server` — `"nginx"` atau `"apache"`, dipilih per project.
- `db` — nama database MariaDB project.
- `php` — opsional, kunci versi PHP project, mis. `"php": "8.3"`
  (lihat [Komponen](komponen.md)). Tanpa ini ikut versi aktif global.

Project Node/Next.js juga menyimpan port dev server-nya di file ini.
Ubah lewat UI (halaman Project) lebih aman daripada edit manual;
config vhost digenerate ulang otomatis dari file ini.
