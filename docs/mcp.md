# MCP server (AI agent)

`mcp.js` adalah MCP server bawaan Larvagon: AI agent (Claude Code, Cursor,
dll) bisa mengendalikan Larvagon lewat bahasa biasa. Transport stdio
JSON-RPC, tanpa dependency tambahan.

Syarat: core Larvagon harus menyala (buka aplikasi desktop, atau
`node server.js` dari source). Kalau core mati, tools mengembalikan error
jujur berisi cara menyalakannya. Menjalankan `mcp.js` butuh Node —
pakai Node sistem, atau Node portable Larvagon lewat Quick Add.

## 9 tools

| Tool | Fungsi |
|---|---|
| `larvagon_status` | Status service, port, setup |
| `larvagon_list_projects` | Daftar project di `www/` |
| `larvagon_start_all` | Start All |
| `larvagon_stop_all` | Stop All |
| `larvagon_logs` | Log gabungan (filter service + tail) |
| `larvagon_quick_app` | Buat project dari template (nama/template/server) |
| `larvagon_components` | Daftar komponen + status terpasang |
| `larvagon_component_install` | Pasang komponen (Quick Add) |
| `larvagon_component_remove` | Hapus komponen |

Catatan jujur: `larvagon_logs` membaca buffer log core (baris terakhir),
bukan file log mentah di `logs/`.

## Contoh config

Claude Code (`.mcp.json`) / Cursor (`mcp.json`), sesuaikan path:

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
