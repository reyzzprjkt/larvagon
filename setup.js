'use strict';
// Larvagon Fase 6 — setup + Quick Add: unduh binary portable ke bin/ per
// komponen (pasang/hapus satu-satu), profil Lite (PHP 8.4+MariaDB+Nginx+
// Apache) vs Full (semua). Flavor installer (lite/full) dibaca dari
// flavor.json bawaan installer / env LARVAGON_FLAVOR.
// Tanpa dependency (Node/Bun bawaan). Idempotent: komponen yang sudah ada
// dilewati, unduhan parsial (.part) dilanjutkan/diunduh ulang dengan aman.
// Linux turunan Debian: paket .deb resmi Debian + sury.org (PHP 8.3),
// diekstrak portable (tanpa install sistem, tanpa sudo).
// Windows (Fase 5): zip portable resmi per komponen — Nginx (nginx.org),
// Apache Lounge VS18, PHP NTS x64 (downloads.php.net), MariaDB winx64
// (archive.mariadb.org), Node/Bun/Composer. URL + struktur arsip diverifikasi
// dengan mengunduhnya beneran di lab 2026-12-20; runtime Windows-nya sendiri
// baru terbukti setelah tes otomatis CI jalan. Apache Lounge butuh
// Microsoft Visual C++ Redistributable (VS2017-2026) di mesin user.
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = process.env.LARVAGON_ROOT ||
  (path.basename(process.execPath).startsWith('larvagon-core')
    ? path.dirname(process.execPath) : __dirname);
const BIN = path.join(ROOT, 'bin');
const STATUS_FILE = path.join(ROOT, 'data/setup-status.json');

const WIN = process.platform === 'win32';
function readFlavor() {
  if (process.env.LARVAGON_FLAVOR) return process.env.LARVAGON_FLAVOR;
  for (const d of [process.env.LARVAGON_RES, ROOT]) {
    if (!d) continue;
    try { return JSON.parse(fs.readFileSync(path.join(d, 'flavor.json'), 'utf8')).flavor || 'lite'; }
    catch {}
  }
  return 'lite';
}
const FLAVOR = readFlavor() === 'full' ? 'full' : 'lite';
// Perkiraan ukuran unduhan per komponen (MB), dari ukuran arsip resmi
// yang diverifikasi di lab; Linux paket .deb berbagi library apt-root.
const SIZES = WIN
  ? { 'php-8.4':33.7, 'php-8.3':32.7, mariadb:92.5, nginx:2.0, apache:14.1, node:39.5, bun:51.9, composer:3.5 }
  : { 'php-8.4':1.9, 'php-8.3':5.6, mariadb:14, nginx:0.6, apache:1.4, node:33, bun:49, composer:3.5 };
const PROFILES = {
  lite: ['php-8.4', 'mariadb', 'nginx', 'apache'],
  full: ['php-8.4', 'php-8.3', 'mariadb', 'nginx', 'apache', 'node', 'bun', 'composer'],
};
const PROFILE_FILE = path.join(ROOT, 'data/setup-profile.json');
function readSelection() {
  try {
    const j = JSON.parse(fs.readFileSync(PROFILE_FILE, 'utf8'));
    if (Array.isArray(j.components) && j.components.length)
      return { profile: j.profile || 'custom', components: j.components.filter(id => PROFILES.full.includes(id)) };
  } catch {}
  return { profile: FLAVOR, components: [...PROFILES[FLAVOR]] };
}
function saveSelection(sel) {
  fs.mkdirSync(path.dirname(PROFILE_FILE), { recursive: true });
  fs.writeFileSync(PROFILE_FILE, JSON.stringify(sel, null, 2) + '\n');
}
const VERSIONS = { node: 'v26.15.1', bun: '1.4.5', composer: '2.11.4',
  nginx: '1.26.3', apache: '2.4.72', mariadb: '11.8.9', php84: '8.4.29', php83: '8.3.38' };
// sha256 terpin dari unduhan resmi yang diverifikasi di lab (nginx/apache
// tidak menerbitkan file checksum terpisah); php/mariadb/node/bun/composer
// diverifikasi dari file checksum resmi penerbitnya saat setup jalan.
const WIN_PKGS = [
  { id:'nginx', label:'Nginx ' + VERSIONS.nginx + ' (nginx.org)',
    file:'nginx-1.26.3.zip', url:'https://nginx.org/download/nginx-1.26.3.zip',
    sha:'39ca13277b361910f9e463a7e958e11566f7ede8a6f0df08a21b659ca92f3662',
    strip:'nginx-1.26.3', dest:'bin/win/nginx', check:'bin/win/nginx/nginx.exe' },
  { id:'apache', label:'Apache ' + VERSIONS.apache + ' (Apache Lounge VS18)',
    file:'httpd-2.4.72-261209-Win64-VS18.zip',
    url:'https://www.apachelounge.com/download/VS18/binaries/httpd-2.4.72-261209-Win64-VS18.zip',
    sha:'12940ba85884332b3cbf6c0e3b03dd74819087df6bc42032b4105b7d847c61a2',
    strip:'Apache24', dest:'bin/win/apache', check:'bin/win/apache/bin/httpd.exe' },
  { id:'php84', label:'PHP ' + VERSIONS.php84 + ' NTS x64 (php.net)',
    file:'php-8.4.29-nts-Win32-vs17-x64.zip',
    url:'https://downloads.php.net/~windows/releases/php-8.4.29-nts-Win32-vs17-x64.zip',
    sha:'ed349675f2a8d34dd19867285465ee594e24157c4969c1fe7538366892f0eaa6',
    strip:'', dest:'bin/php/8.4/win', check:'bin/php/8.4/win/php-cgi.exe' },
  { id:'php83', label:'PHP ' + VERSIONS.php83 + ' NTS x64 (php.net)',
    file:'php-8.3.38-nts-Win32-vs16-x64.zip',
    url:'https://downloads.php.net/~windows/releases/php-8.3.38-nts-Win32-vs16-x64.zip',
    sha:'609140c75d5a7af995ab350be3f5a0013940b9c36bfb5d7396ce11c94a50ca03',
    strip:'', dest:'bin/php/8.3/win', check:'bin/php/8.3/win/php-cgi.exe' },
  { id:'mariadb', label:'MariaDB ' + VERSIONS.mariadb + ' winx64 (mariadb.org)',
    file:'mariadb-11.8.9-winx64.zip',
    url:'https://archive.mariadb.org/mariadb-11.8.9/winx64-packages/mariadb-11.8.9-winx64.zip',
    shaUrl:'https://archive.mariadb.org/mariadb-11.8.9/winx64-packages/sha256sums.txt',
    strip:'mariadb-11.8.9-winx64', dest:'bin/win/mariadb', check:'bin/win/mariadb/bin/mariadbd.exe' },
];
const APT_PKGS = ['nginx', 'apache2', 'media-types', 'mariadb-server', 'mariadb-client',
  'php8.4-fpm', 'php8.4-cli', 'php8.4-mysql', 'php8.4-mbstring', 'php8.4-xml',
  'php8.4-curl', 'php8.4-zip', 'php8.4-bcmath', 'php8.4-intl', 'php8.4-gd',
  'php8.4-opcache'];
const PHP83_PKGS = ['php8.3-fpm', 'php8.3-cli', 'php8.3-mysql', 'php8.3-mbstring',
  'php8.3-xml', 'php8.3-curl', 'php8.3-zip', 'php8.3-bcmath', 'php8.3-intl',
  'php8.3-gd', 'php8.3-opcache'];

let state = { running: false, step: '', done: [], error: null, totalMB: 0, updatedAt: null };
function saveState() {
  state.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(STATUS_FILE), { recursive: true });
  fs.writeFileSync(STATUS_FILE, JSON.stringify(state, null, 2) + '\n');
}
function log(msg) {
  const line = `${new Date().toTimeString().slice(0, 8)} [setup] ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
    fs.appendFileSync(path.join(ROOT, 'logs/larvagon.log'), line + '\n');
  } catch {}
}
function step(name) { state.step = name; saveState(); log(name); }

const exists = p => fs.existsSync(path.join(ROOT, p));
// Satu daftar komponen untuk dua platform. Windows: folder per komponen.
// Linux: nginx/apache/php-8.4/mariadb berbagi library di bin/apt-root
// (paket .deb Debian), jadi pasang salah satunya memasang paket inti itu;
// hapus membuang binary + file khas komponennya, pasang lagi mengekstrak
// ulang dari cache .deb. PHP 8.3/Node/Bun/Composer folder sendiri.
function components() {
  const winPkg = id => WIN_PKGS.find(x => x.id === id);
  const defs = WIN ? [
    { id:'php-8.4', label:'PHP ' + VERSIONS.php84, check:winPkg('php84').check },
    { id:'php-8.3', label:'PHP ' + VERSIONS.php83, check:winPkg('php83').check },
    { id:'mariadb', label:'MariaDB ' + VERSIONS.mariadb, check:winPkg('mariadb').check },
    { id:'nginx', label:'Nginx ' + VERSIONS.nginx, check:winPkg('nginx').check },
    { id:'apache', label:'Apache ' + VERSIONS.apache, check:winPkg('apache').check },
    { id:'node', label:'Node.js ' + VERSIONS.node, check:'bin/node/node.exe' },
    { id:'bun', label:'Bun ' + VERSIONS.bun, check:'bin/bun/bun.exe' },
    { id:'composer', label:'Composer ' + VERSIONS.composer, check:'bin/composer/composer.phar' },
  ] : [
    { id:'php-8.4', label:'PHP ' + VERSIONS.php84, check:'bin/apt-root/usr/sbin/php-fpm8.4' },
    { id:'php-8.3', label:'PHP ' + VERSIONS.php83 + ' (sury.org)', check:'bin/php/8.3/root/usr/sbin/php-fpm8.3' },
    { id:'mariadb', label:'MariaDB ' + VERSIONS.mariadb, check:'bin/apt-root/usr/sbin/mariadbd' },
    { id:'nginx', label:'Nginx ' + VERSIONS.nginx, check:'bin/apt-root/usr/sbin/nginx' },
    { id:'apache', label:'Apache ' + VERSIONS.apache, check:'bin/apt-root/usr/sbin/apache2' },
    { id:'node', label:'Node.js ' + VERSIONS.node, check:'bin/node/bin/node' },
    { id:'bun', label:'Bun ' + VERSIONS.bun, check:'bin/bun/bun' },
    { id:'composer', label:'Composer ' + VERSIONS.composer, check:'bin/composer/composer.phar' },
  ];
  return defs.map(d => ({ ...d, ok: exists(d.check), sizeMB: SIZES[d.id],
    lite: PROFILES.lite.includes(d.id) }));
}
function setupStatus() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8')); } catch {}
  const comps = components();
  const sel = readSelection();
  const wanted = comps.filter(c => sel.components.includes(c.id));
  return { running: state.running, flavor: FLAVOR,
           profile: sel.profile, selected: sel.components,
           step: state.step || saved.step || '', error: state.error || saved.error || null,
           totalMB: state.totalMB || saved.totalMB || 0,
           components: comps,
           profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, ids]) =>
             [k, { components: ids, sizeMB: Math.round(ids.reduce((a, id) => a + SIZES[id], 0)) }])),
           complete: wanted.length > 0 && wanted.every(c => c.ok),
           allComplete: comps.every(c => c.ok) };
}

function run(cmd, args, opts = {}) {
  return new Promise((res, rej) => {
    const c = spawn(cmd, args, { cwd: ROOT, ...opts });
    let out = '';
    const onData = d => { out += d; if (opts.onLine) String(d).split('\n').filter(Boolean).forEach(opts.onLine); };
    c.stdout.on('data', onData); c.stderr.on('data', onData);
    c.on('error', rej);
    c.on('close', code => code === 0 ? res(out)
      : rej(new Error(cmd + ' gagal (exit ' + code + '): ' + out.slice(-600))));
  });
}

function download(url, dest, label) {
  return new Promise((res, rej) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const part = dest + '.part';
    const req = https.get(url, { headers: { 'User-Agent': 'Larvagon-Setup' } }, r => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location) {
        r.resume(); return download(r.headers.location, dest, label).then(res, rej);
      }
      if (r.statusCode !== 200) { r.resume(); return rej(new Error(label + ': HTTP ' + r.statusCode + ' dari ' + url)); }
      const total = Number(r.headers['content-length'] || 0);
      let got = 0, lastPct = -10;
      const ws = fs.createWriteStream(part);
      r.on('data', d => {
        got += d.length;
        if (total) {
          const pct = Math.floor(got / total * 100);
          if (pct >= lastPct + 10) { lastPct = pct; step(`Mengunduh ${label} ${pct}% (${(got/1048576).toFixed(1)}/${(total/1048576).toFixed(1)} MB)`); }
        }
      });
      r.pipe(ws);
      ws.on('finish', () => { fs.renameSync(part, dest); state.totalMB += got / 1048576; saveState(); res(got); });
      ws.on('error', rej);
    });
    req.on('error', e => rej(new Error(label + ': unduhan gagal (' + e.message + '). Jalankan setup lagi untuk melanjutkan.')));
    req.setTimeout(60000, () => req.destroy(new Error('timeout')));
  });
}
async function fetchText(url) {
  const tmp = path.join(BIN, 'cache', '.fetch-' + Date.now());
  await download(url, tmp, 'checksum');
  const txt = fs.readFileSync(tmp, 'utf8'); fs.rmSync(tmp, { force: true });
  return txt;
}
function sha256(file) {
  return new Promise((res, rej) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej);
  });
}
async function verifySha(file, expected, label) {
  if (!expected) { log(label + ': checksum resmi tidak tersedia, dilewati'); return; }
  const got = await sha256(file);
  if (got !== expected.toLowerCase())
    throw new Error(label + ': checksum SHA256 tidak cocok (unduhan rusak?). Hapus cache lalu jalankan setup lagi.');
  log(label + ': checksum SHA256 cocok');
}

// ---------- paket .deb portable (Debian + sury) ----------
function osCodename() {
  try {
    const m = fs.readFileSync('/etc/os-release', 'utf8').match(/^VERSION_CODENAME=(\S+)/m);
    if (m) return m[1];
  } catch {}
  return 'trixie';
}
async function aptSetup() {
  const aptDir = path.join(ROOT, 'data/apt');
  for (const d of ['lists/partial', 'cache/archives/partial', 'etc/sourceparts', 'etc/preferences.d'])
    fs.mkdirSync(path.join(aptDir, d), { recursive: true });
  const codename = osCodename();
  const suryKey = path.join(aptDir, 'sury.gpg');
  if (!fs.existsSync(suryKey)) {
    step('Mengunduh kunci repo sury.org (PHP 8.3)');
    await download('https://packages.sury.org/php/apt.gpg', suryKey, 'kunci sury.org');
  }
  fs.writeFileSync(path.join(aptDir, 'etc/sources.list'),
`deb http://deb.debian.org/debian ${codename} main
deb http://deb.debian.org/debian ${codename}-updates main
deb http://deb.debian.org/debian-security ${codename}-security main
deb [signed-by=${suryKey}] https://packages.sury.org/php/ ${codename} main
`);
  // Pakai status dpkg sistem (baca saja): library dasar yang sudah ada di
  // Debian user tidak diunduh ulang — unduhan tetap ringan. Konsekuensi jujur:
  // binary portable masih mengandalkan sebagian library sistem (sama seperti
  // Fase 1-3). Tanpa status sistem, apt mengunduh closure penuh (~230 MB).
  const statusFile = path.join(aptDir, 'state/status');
  fs.mkdirSync(path.dirname(statusFile), { recursive: true });
  try { fs.copyFileSync('/var/lib/dpkg/status', statusFile); }
  catch { if (!fs.existsSync(statusFile)) fs.writeFileSync(statusFile, ''); }
  const opts = [
    '-o', 'Dir::State=' + path.join(aptDir, 'state'),
    '-o', 'Dir::State::lists=' + path.join(aptDir, 'lists'),
    '-o', 'Dir::State::status=' + statusFile,
    '-o', 'Dir::Cache=' + path.join(aptDir, 'cache'),
    '-o', 'Dir::Etc::sourcelist=' + path.join(aptDir, 'etc/sources.list'),
    '-o', 'Dir::Etc::sourceparts=' + path.join(aptDir, 'etc/sourceparts'),
    '-o', 'Dir::Etc::preferencesparts=' + path.join(aptDir, 'etc/preferences.d'),
    '-o', 'APT::Architecture=amd64',
    '-o', 'Acquire::Retries=3',
  ];
  step('Memperbarui daftar paket (apt-get update, tanpa sudo)');
  await run('apt-get', [...opts, 'update']);
  return opts;
}
async function aptDownloadExtract(opts, pkgs, archivesDir, extractRoot, label, onlyPrefix) {
  fs.mkdirSync(archivesDir, { recursive: true });
  fs.mkdirSync(path.join(archivesDir, 'partial'), { recursive: true });
  step('Mengunduh paket ' + label);
  const before = new Set(fs.readdirSync(archivesDir));
  await run('apt-get', [...opts, '-o', 'Dir::Cache::archives=' + archivesDir,
    'install', '--download-only', '--no-install-recommends', '-y', ...pkgs]);
  // paket utama yang kebetulan sudah terpasang di sistem dilewati apt di atas;
  // paksa unduh .deb-nya supaya salinan portable selalu lengkap
  await run('apt-get', [...opts, 'download', ...pkgs], { cwd: archivesDir });
  const debs = fs.readdirSync(archivesDir)
    .filter(f => f.endsWith('.deb') && (!onlyPrefix || f.startsWith(onlyPrefix)));
  let bytes = 0;
  for (const d of debs) if (!before.has(d)) bytes += fs.statSync(path.join(archivesDir, d)).size;
  state.totalMB += bytes / 1048576; saveState();
  step(`Mengekstrak ${debs.length} paket ${label} ke ${path.relative(ROOT, extractRoot)}`);
  fs.mkdirSync(extractRoot, { recursive: true });
  for (const d of debs) await run('dpkg-deb', ['-x', path.join(archivesDir, d), extractRoot]);
}

// ---------- paket zip portable Windows ----------
async function extractZip(zipFile, destDir, stripPrefix) {
  const tmp = path.join(BIN, '.extract-tmp');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  // tar.exe bawaan Windows 10+ (bsdtar) bisa membuka zip; PowerShell cadangan.
  try { await run('tar', ['-xf', zipFile, '-C', tmp]); }
  catch {
    await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Expand-Archive -LiteralPath '${zipFile.replace(/'/g, "''")}' -DestinationPath '${tmp.replace(/'/g, "''")}' -Force`]);
  }
  const src = stripPrefix ? path.join(tmp, stripPrefix) : tmp;
  if (!fs.existsSync(src)) throw new Error('struktur arsip tidak sesuai: folder ' + stripPrefix + ' tidak ada');
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  fs.renameSync(src, destDir);
  fs.rmSync(tmp, { recursive: true, force: true });
}
async function setupWinPkg(pkg) {
  const dest = path.join(BIN, 'cache', pkg.file);
  if (!fs.existsSync(dest)) {
    step('Mengunduh ' + pkg.label);
    await download(pkg.url, dest, pkg.label);
  }
  let expected = pkg.sha;
  if (!expected && pkg.shaUrl) {
    const sums = await fetchText(pkg.shaUrl);
    const line = sums.split('\n').find(l => l.includes(pkg.file));
    expected = line && line.trim().split(/\s+/)[0];
  }
  await verifySha(dest, expected, pkg.label);
  step('Mengekstrak ' + pkg.label);
  await extractZip(dest, path.join(ROOT, pkg.dest), pkg.strip);
  if (!exists(pkg.check)) throw new Error(pkg.label + ': hasil ekstrak tidak lengkap (' + pkg.check + ' tidak ada)');
}

// ---------- Node / Bun / Composer ----------
async function setupNode() {
  const v = VERSIONS.node;
  if (WIN) {
    const file = `node-${v}-win-x64.zip`;
    const dest = path.join(BIN, 'cache', file);
    if (!fs.existsSync(dest)) {
      step('Mengunduh Node.js ' + v);
      await download(`https://nodejs.org/dist/${v}/${file}`, dest, 'Node.js');
      const sums = await fetchText(`https://nodejs.org/dist/${v}/SHASUMS256.txt`);
      const line = sums.split('\n').find(l => l.trim().endsWith(file));
      await verifySha(dest, line && line.trim().split(/\s+/)[0], 'Node.js');
    }
    step('Mengekstrak Node.js');
    await extractZip(dest, path.join(BIN, 'node'), `node-${v}-win-x64`);
    return;
  }
  const file = `node-${v}-linux-x64.tar.xz`;
  const dest = path.join(BIN, 'cache', file);
  if (!fs.existsSync(dest)) {
    step('Mengunduh Node.js ' + v);
    await download(`https://nodejs.org/dist/${v}/${file}`, dest, 'Node.js');
    const sums = await fetchText(`https://nodejs.org/dist/${v}/SHASUMS256.txt`);
    const line = sums.split('\n').find(l => l.trim().endsWith(file));
    await verifySha(dest, line && line.trim().split(/\s+/)[0], 'Node.js');
  }
  step('Mengekstrak Node.js');
  fs.rmSync(path.join(BIN, 'node'), { recursive: true, force: true });
  await run('tar', ['-xJf', dest, '-C', BIN]);
  fs.renameSync(path.join(BIN, `node-${v}-linux-x64`), path.join(BIN, 'node'));
}
async function setupBun() {
  const v = VERSIONS.bun, file = WIN ? 'bun-windows-x64.zip' : 'bun-linux-x64.zip';
  const dest = path.join(BIN, 'cache', `bun-${v}.zip`);
  if (!fs.existsSync(dest)) {
    step('Mengunduh Bun ' + v);
    await download(`https://github.com/oven-sh/bun/releases/download/bun-v${v}/${file}`, dest, 'Bun');
    try {
      const sums = await fetchText(`https://github.com/oven-sh/bun/releases/download/bun-v${v}/SHASUMS256.txt`);
      const line = sums.split('\n').find(l => l.trim().endsWith(file));
      await verifySha(dest, line && line.trim().split(/\s+/)[0], 'Bun');
    } catch (e) { log('Bun: checksum tidak terverifikasi (' + e.message + ')'); }
  }
  step('Mengekstrak Bun');
  const tmp = path.join(BIN, '.bun-tmp');
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  if (WIN) await extractZip(dest, tmp, '');
  else try { await run('unzip', ['-o', '-q', dest, '-d', tmp]); }
  catch { await run('python3', ['-m', 'zipfile', '-e', dest, tmp]); }
  fs.mkdirSync(path.join(BIN, 'bun'), { recursive: true });
  if (WIN) fs.copyFileSync(path.join(tmp, 'bun-windows-x64/bun.exe'), path.join(BIN, 'bun/bun.exe'));
  else { fs.copyFileSync(path.join(tmp, 'bun-linux-x64/bun'), path.join(BIN, 'bun/bun'));
         fs.chmodSync(path.join(BIN, 'bun/bun'), 0o755); }
  fs.rmSync(tmp, { recursive: true, force: true });
}
async function setupComposer() {
  const v = VERSIONS.composer;
  const dest = path.join(BIN, 'composer/composer.phar');
  step('Mengunduh Composer ' + v);
  await download(`https://getcomposer.org/download/${v}/composer.phar`, dest, 'Composer');
  try {
    const sum = await fetchText(`https://getcomposer.org/download/${v}/composer.phar.sha256sum`);
    await verifySha(dest, sum.trim().split(/\s+/)[0], 'Composer');
  } catch (e) { log('Composer: checksum tidak terverifikasi (' + e.message + ')'); }
}

// Pasang komponen terpilih saja. Tanpa argumen: profil flavor installer
// (lite = inti saja, full = semua). {profile} atau {components:[id...]}.
async function runSetup(opts = {}) {
  if (state.running) return { ok: false, msg: 'setup sedang berjalan' };
  if (process.platform !== 'linux' && !WIN)
    return { ok: false, msg: 'Setup binary otomatis saat ini untuk Windows + Linux turunan Debian. macOS menyusul.' };
  let ids, profile;
  if (Array.isArray(opts.components) && opts.components.length) {
    ids = opts.components.filter(id => PROFILES.full.includes(id));
    profile = opts.profile || 'custom';
  } else {
    profile = opts.profile === 'full' || opts.profile === 'lite' ? opts.profile : FLAVOR;
    ids = [...PROFILES[profile]];
  }
  if (!ids.length) return { ok: false, msg: 'tidak ada komponen dipilih' };
  state = { running: true, step: 'Memulai setup', done: [], error: null, totalMB: 0, updatedAt: null };
  saveState();
  const t0 = Date.now();
  try {
    for (const d of ['bin/cache', 'data', 'logs', 'www', 'config', 'run'])
      fs.mkdirSync(path.join(ROOT, d), { recursive: true });
    const need = id => ids.includes(id) && !components().find(c => c.id === id).ok;
    if (WIN) {
      const idMap = { 'php-8.4':'php84', 'php-8.3':'php83' };
      for (const pkg of WIN_PKGS)
        if (need(Object.keys(idMap).find(k => idMap[k] === pkg.id) || pkg.id)) await setupWinPkg(pkg);
    } else {
      const coreIds = ['php-8.4', 'mariadb', 'nginx', 'apache'];
      if (coreIds.some(need) || need('php-8.3')) {
        const apt = await aptSetup();
        if (coreIds.some(need))
          await aptDownloadExtract(apt, APT_PKGS, path.join(BIN, 'debs'),
            path.join(BIN, 'apt-root'), 'Nginx+Apache+PHP 8.4+MariaDB');
        if (need('php-8.3'))
          await aptDownloadExtract(apt, PHP83_PKGS, path.join(BIN, 'php/8.3/debs'),
            path.join(BIN, 'php/8.3/root'), 'PHP 8.3', 'php8.3-');
      }
    }
    if (need('node')) await setupNode();
    if (need('bun')) await setupBun();
    if (need('composer')) await setupComposer();
    const after = components();
    state.done = after.filter(c => c.ok).map(c => c.id);
    const missing = after.filter(c => ids.includes(c.id) && !c.ok);
    if (missing.length) throw new Error('komponen belum lengkap: ' + missing.map(c => c.label).join(', '));
    // pilihan tersimpan: profil = persis ids; pasang satuan menambah pilihan
    if (profile === 'custom') {
      const sel = readSelection();
      saveSelection({ profile: sel.profile,
        components: [...new Set([...sel.components, ...ids])] });
    } else saveSelection({ profile, components: ids });
    state.step = 'Setup selesai';
    log(`Setup (${profile}: ${ids.join(', ')}) selesai dalam ${Math.round((Date.now()-t0)/1000)} detik, total unduhan ±${state.totalMB.toFixed(1)} MB`);
    return { ok: true, msg: 'Setup selesai', profile, components: ids,
             totalMB: Math.round(state.totalMB * 10) / 10,
             seconds: Math.round((Date.now()-t0)/1000) };
  } catch (e) {
    state.error = e.message || String(e);
    log('Setup gagal: ' + state.error);
    return { ok: false, msg: state.error };
  } finally {
    state.running = false; saveState();
  }
}

// Hapus satu komponen (Quick Add). Data user (data/mysql, www) TIDAK disentuh.
// Cache arsip komponen ikut dibuang supaya ruang benar-benar bebas; pasang
// lagi berarti unduh lagi (Linux: cache .deb bersama dipertahankan).
const REMOVE_PATHS = WIN ? {
  'php-8.4': ['bin/php/8.4'], 'php-8.3': ['bin/php/8.3'],
  mariadb: ['bin/win/mariadb'], nginx: ['bin/win/nginx'], apache: ['bin/win/apache'],
  node: ['bin/node'], bun: ['bin/bun'], composer: ['bin/composer'],
} : {
  'php-8.4': ['bin/apt-root/usr/sbin/php-fpm8.4', 'bin/apt-root/usr/bin/php8.4',
              'bin/apt-root/usr/lib/php/20240924', 'bin/apt-root/etc/php/8.4'],
  'php-8.3': ['bin/php/8.3/root'],
  mariadb: ['bin/apt-root/usr/sbin/mariadbd', 'bin/apt-root/usr/bin/mariadb',
            'bin/apt-root/usr/bin/mariadb-dump', 'bin/apt-root/usr/bin/mariadb-install-db'],
  nginx: ['bin/apt-root/usr/sbin/nginx', 'bin/apt-root/etc/nginx'],
  apache: ['bin/apt-root/usr/sbin/apache2', 'bin/apt-root/usr/lib/apache2',
           'bin/apt-root/etc/apache2'],
  node: ['bin/node'], bun: ['bin/bun'], composer: ['bin/composer'],
};
const REMOVE_CACHE = WIN ? {
  'php-8.4':'php-8.4.29-nts-Win32-vs17-x64.zip', 'php-8.3':'php-8.3.38-nts-Win32-vs16-x64.zip',
  mariadb:'mariadb-11.8.9-winx64.zip', nginx:'nginx-1.26.3.zip',
  apache:'httpd-2.4.72-261209-Win64-VS18.zip',
  node:'node-' + VERSIONS.node + '-win-x64.zip', bun:'bun-' + VERSIONS.bun + '.zip',
} : { node:'node-' + VERSIONS.node + '-linux-x64.tar.xz', bun:'bun-' + VERSIONS.bun + '.zip' };
function removeComponent(id) {
  if (state.running) return { ok: false, msg: 'setup sedang berjalan, tunggu selesai' };
  if (!PROFILES.full.includes(id)) return { ok: false, msg: 'komponen tidak dikenal: ' + id };
  const comp = components().find(c => c.id === id);
  if (!comp.ok) return { ok: true, msg: comp.label + ' memang belum terpasang' };
  for (const rel of REMOVE_PATHS[id] || [])
    fs.rmSync(path.join(ROOT, rel), { recursive: true, force: true });
  if (REMOVE_CACHE[id]) fs.rmSync(path.join(BIN, 'cache', REMOVE_CACHE[id]), { force: true });
  const sel = readSelection();
  saveSelection({ profile: sel.profile, components: sel.components.filter(x => x !== id) });
  log('Komponen dihapus: ' + comp.label + ' (data project/database tidak disentuh)');
  return { ok: true, msg: comp.label + ' dihapus. Pasang lagi kapan saja lewat Quick Add.' };
}

if (require.main === module) {
  const prof = (process.argv.find(a => a.startsWith('--profile=')) || '').split('=')[1];
  const comps = (process.argv.find(a => a.startsWith('--components=')) || '').split('=')[1];
  runSetup(comps ? { components: comps.split(',') } : { profile: prof })
    .then(r => { console.log(JSON.stringify(r)); process.exit(r.ok ? 0 : 1); });
}
module.exports = { runSetup, setupStatus, components, removeComponent, PROFILES, FLAVOR };
