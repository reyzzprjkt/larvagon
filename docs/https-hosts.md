# HTTPS lokal & domain *.test

## Domain *.test otomatis

Semua project di `www/` disinkronkan ke file hosts sistem dalam blok
penanda Larvagon. Folder baru ikut terdaftar otomatis; entri di luar blok
tidak disentuh, dan hosts asli dibackup ke `data/hosts-backup.txt`.
Saklarnya ada di Pengaturan.

Menulis file hosts butuh izin admin:

- **Windows**: jalankan Larvagon sebagai Administrator sekali
  (`C:\Windows\System32\drivers\etc\hosts`). Tanpa itu Larvagon tetap
  jalan, project dibuka dari tombol Buka di UI, dan log menulis alasannya.
- **Linux**: butuh sudo sekali (`/etc/hosts`).

## HTTPS lokal

Larvagon membuat CA lokal sendiri di `data/certs/ca.crt` dan sertifikat
per project otomatis. Nginx HTTPS di 8443, Apache HTTPS di 8444, mis.
`https://toko.test:8443`.

Kunci privat CA (`data/certs/ca.key`, mode 600) **jangan dibagikan** —
siapa pun yang memegangnya bisa membuat sertifikat atas nama CA kamu.

Browser akan memperingatkan sertifikat tidak dikenal sampai CA dipasang
ke trust store. Pemasangan masih manual: tombol **Unduh CA** di Pengaturan,
lalu:

- **Windows**: klik dua kali `larvagon-ca.crt` → Install Certificate →
  Local Machine → Trusted Root Certification Authorities.
- **Debian/Ubuntu**:
  `sudo cp larvagon-ca.crt /usr/local/share/ca-certificates/ && sudo update-ca-certificates`
- **Firefox**: Settings → Privacy & Security → Certificates → Import.

Setelah CA terpasang, HTTPS project bersih tanpa peringatan.
