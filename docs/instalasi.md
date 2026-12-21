# Instalasi

Unduh dari [GitHub Releases](https://github.com/reyzzprjkt/larvagon/releases)
atau [landing](https://larvagon.reyzzprjkt.my.id).

## Lite vs Full

Bedanya cuma titik awal — komponen bisa dipasang/dihapus kapan saja lewat
Quick Add (lihat [Komponen](komponen.md)), jadi dua edisi bisa jadi sama.
Tidak ada fitur terkunci.

| Edisi | Isi awal | Unduhan setup pertama |
|---|---|---|
| **Lite** | PHP 8.4 + MariaDB + Nginx + Apache | Windows ±141 MB, Linux ±18 MB |
| **Full** | Semua: + PHP 8.3, Node, Bun, Composer | Windows ±270 MB, Linux ±109 MB |

Installer-nya sendiri ±62 MB (`.exe`) / ±81 MB (`.deb`) karena core aplikasi
dibundel; binary komponen diunduh saat setup pertama dari sumber resmi
dengan verifikasi checksum SHA256. Setup idempotent: jalan lagi tidak
mengunduh ulang, dan bisa dilanjutkan setelah gagal.

## Windows

1. Unduh `Larvagon-Lite_0.6.0_x64-setup.exe` atau
   `Larvagon-Full_0.6.0_x64-setup.exe` (ada juga `.msi`).
2. Jalankan installer, buka Larvagon.
3. Selesaikan setup pertama di Pengaturan (Lite: pilih profil/komponen;
   Full: langsung memasang semua).
4. Klik **Start All**, buka project contoh dari UI.

### SmartScreen

Installer belum ditandatangani sertifikat code-signing, jadi Windows
SmartScreen bisa menampilkan "Windows protected your PC". Klik
**More info → Run anyway** kalau kamu mengunduhnya dari release resmi di atas.

### VC++ Redistributable

Apache (Apache Lounge) butuh **Microsoft Visual C++ Redistributable
VS2017–2026 (x64)**. Kalau Apache gagal start dengan error DLL hilang
(`VCRUNTIME140.dll` dll), pasang redistributable itu dari situs Microsoft,
lalu Start All lagi. Mesin CI sudah memilikinya; mesin user belum tentu.

### Izin admin

Domain `*.test` ditulis ke file hosts Windows, itu butuh
**Jalankan sebagai Administrator** sekali. Tanpa itu Larvagon tetap jalan
dan project dibuka dari tombol Buka di UI; pesannya jujur di log.
Detail: [HTTPS & hosts](https-hosts.md).

Data user Windows ada di `%APPDATA%\Larvagon`.

## Linux turunan Debian

```bash
sudo apt install ./Larvagon-Lite_0.6.0_amd64.deb   # atau Full
```

Lalu buka Larvagon, setup pertama, Start All. AppImage juga disediakan
(`Larvagon-Lite_0.6.0_amd64.AppImage` / Full) — beri izin eksekusi lalu jalankan.
Data user Linux ada di `~/.local/share/larvagon`.

Catatan jujur: binary portable Linux masih mengandalkan sebagian library
dasar Debian; di distro non-Debian belum terbukti.

## Dari source

Butuh Node/Bun di mesin:

```bash
node setup.js --profile=lite   # atau --profile=full / --components=node,bun
./start.sh --start-all
# UI: http://127.0.0.1:3790
```
