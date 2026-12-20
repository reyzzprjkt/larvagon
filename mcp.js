#!/usr/bin/env node
// Larvagon MCP server — jembatan AI agent (Claude Code, Cursor, dll) ke core Larvagon.
// Transport: stdio JSON-RPC 2.0 (MCP). Tanpa dependency; bicara ke API lokal core.
// Core harus menyala: buka aplikasi Larvagon, atau jalankan `node server.js`.
// Override alamat core: LARVAGON_URL=http://127.0.0.1:3790
'use strict';
const BASE = (process.env.LARVAGON_URL || 'http://127.0.0.1:3790').replace(/\/$/, '');

async function api(path, body) {
  let res;
  try {
    res = await fetch(BASE + path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new Error(`Core Larvagon tidak menjawab di ${BASE}. Nyalakan dulu: buka aplikasi Larvagon, atau jalankan "node server.js" di folder Larvagon. (${e.cause ? e.cause.code || e.cause.message : e.message})`);
  }
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { ok: res.ok, raw: text }; }
}

const TOOLS = [
  { name: 'larvagon_status', description: 'Status Larvagon: service (Apache/Nginx/PHP/MariaDB) jalan atau tidak, versi, port, project, setup.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => { const s = await api('/api/status');
      return { appVersion: s.appVersion, services: s.services, phpVersion: s.phpVersion,
        runtimes: s.runtimes, https: s.https, hosts: s.hosts, ports: s.ports,
        setupComplete: s.setup ? s.setup.complete : null, ramMB: s.ramMB }; } },
  { name: 'larvagon_list_projects', description: 'Daftar project di www/ beserta domain .test, server, dan URL-nya.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => (await api('/api/status')).projects },
  { name: 'larvagon_start_all', description: 'Start All: nyalakan semua service yang komponennya terpasang (yang belum terpasang dilewati dengan pesan).',
    inputSchema: { type: 'object', properties: {} },
    run: () => api('/api/start-all', {}) },
  { name: 'larvagon_stop_all', description: 'Stop All: matikan semua service Larvagon.',
    inputSchema: { type: 'object', properties: {} },
    run: () => api('/api/stop-all', {}) },
  { name: 'larvagon_logs', description: 'Log terakhir Larvagon. Opsional filter per service (mariadb/php/nginx/apache/setup/larvagon) dan jumlah baris.',
    inputSchema: { type: 'object', properties: {
      service: { type: 'string', description: 'Filter nama service, kosongkan untuk semua' },
      tail: { type: 'number', description: 'Jumlah baris terakhir (default 40)' } } },
    run: async (a) => { const s = await api('/api/status');
      let lines = s.logs || [];
      if (a.service) lines = lines.filter(l => l.includes('[' + a.service + ']'));
      return lines.slice(-Math.max(1, Math.min(300, a.tail || 40))).join('\n') || '(log kosong)'; } },
  { name: 'larvagon_quick_app', description: 'Buat project baru dari template (php/wordpress/laravel/node/nextjs) di server nginx atau apache. Domain .test + HTTPS + database dibuat otomatis.',
    inputSchema: { type: 'object', required: ['name', 'template'], properties: {
      name: { type: 'string', description: 'Nama project, huruf kecil/angka/strip' },
      template: { type: 'string', enum: ['php', 'wordpress', 'laravel', 'node', 'nextjs'] },
      server: { type: 'string', enum: ['nginx', 'apache'], description: 'Default nginx' } } },
    run: (a) => api('/api/quickapp', { name: a.name, template: a.template, server: a.server || 'nginx' }) },
  { name: 'larvagon_components', description: 'Daftar komponen Quick Add (PHP 8.4/8.3, MariaDB, Nginx, Apache, Node, Bun, Composer): terpasang atau belum + ukuran unduhan.',
    inputSchema: { type: 'object', properties: {} },
    run: () => api('/api/setup/status') },
  { name: 'larvagon_component_install', description: 'Pasang satu komponen Quick Add (unduh di latar belakang; cek larvagon_components untuk progres). id: php-8.4, php-8.3, mariadb, nginx, apache, node, bun, composer.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    run: (a) => api('/api/components/install', { id: a.id }) },
  { name: 'larvagon_component_remove', description: 'Hapus satu komponen Quick Add (data project/database tidak disentuh). id sama seperti install.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    run: (a) => api('/api/components/remove', { id: a.id }) },
];

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }
async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: {
    protocolVersion: (params && params.protocolVersion) || '2024-11-05',
    capabilities: { tools: {} },
    serverInfo: { name: 'larvagon', version: '0.6.0' } } });
  if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
  if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: {
    tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
  if (method === 'tools/call') {
    const tool = TOOLS.find(t => t.name === (params && params.name));
    if (!tool) return send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Tool tidak dikenal: ' + (params && params.name) } });
    try {
      const out = await tool.run((params && params.arguments) || {});
      const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } });
    } catch (e) {
      return send({ jsonrpc: '2.0', id, result: { isError: true,
        content: [{ type: 'text', text: String(e.message || e) }] } });
    }
  }
  if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method tidak dikenal: ' + method } });
  // notifikasi (tanpa id, mis. notifications/initialized) diabaikan
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let msg; try { msg = JSON.parse(line); } catch { continue; }
    handle(msg).catch(e => process.stderr.write('mcp error: ' + (e.stack || e) + '\n'));
  }
});
