# Dokumentasi Larvagon

Larvagon adalah server lokal open source ala Laragon untuk **Windows** dan
**Linux turunan Debian** (Ubuntu, Mint, dll). Apache + Nginx dua-duanya,
PHP multi-versi, MariaDB, domain `*.test` otomatis, HTTPS lokal, Quick App,
dan MCP server buat AI agent. Binary komponen diunduh saat pertama jalan —
installer tetap kecil, semua portable dalam satu folder (`www/ bin/ data/ logs/`).

- Landing: https://larvagon.reyzzprjkt.my.id
- Unduhan: https://github.com/reyzzprjkt/larvagon/releases
- Repo: https://github.com/reyzzprjkt/larvagon

## Panduan

| Topik | Isi |
|---|---|
| [Instalasi](instalasi.md) | Lite vs Full, Windows, Linux, SmartScreen, VC++ Redistributable |
| [Quick App](quick-app.md) | Template project + `larvagon.json` |
| [Komponen](komponen.md) | Quick Add pasang/hapus, PHP per project |
| [HTTPS & hosts](https-hosts.md) | CA lokal, domain `*.test`, izin admin |
| [MCP](mcp.md) | 9 tools buat AI agent + contoh config |
| [Troubleshooting](troubleshooting.md) | Port bentrok, Apache/Nginx gagal, log |

## Port bawaan

| Layanan | Port |
|---|---|
| UI Larvagon | 3790 |
| Nginx HTTP / HTTPS | 8081 / 8443 |
| Apache HTTP / HTTPS | 8080 / 8444 |
| MariaDB | 3306 |
| Project Node/Next.js | mulai 3100, dicarikan yang bebas |

Jadi project Nginx dibuka di `http://nama.test:8081`, Apache di
`http://nama.test:8080`. Port 80/443 belum dipakai di v0.6.0.

## Status jujur v0.6.0

- Windows lulus tes otomatis CI (install, setup, Start All, Nginx + Apache +
  PHP + MariaDB + HTTPS + Quick Add). **Windows fisik user belum dites** —
  di mesin nyata mungkin perlu VC++ Redistributable dan izin admin buat hosts.
- macOS belum ada.
- Restore backup database dari UI belum ada (file `.sql` diimpor manual).
- Template Symfony dan PHP selain 8.4/8.3 belum ada.

Lisensi MIT, lihat `LICENSE` di root repo.
