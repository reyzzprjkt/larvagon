'use strict';
// Larvagon Fase 2 — core pengelola service lokal (proof di lab, menuju Tauri+Rust).
// Fase 2: sinkronisasi hosts *.test, HTTPS lokal (CA Larvagon), database manager ringan.
// Tanpa dependency: Node bawaan saja. Semua binary portable di bin/apt-root.
const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');

const ROOT = __dirname;
const APT = path.join(ROOT, 'bin/apt-root');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'larvagon.json'), 'utf8'));
const P = CFG.ports;
const ENV = { ...process.env,
  LD_LIBRARY_PATH: [path.join(APT,'usr/lib/x86_64-linux-gnu'), path.join(APT,'lib/x86_64-linux-gnu')].join(':'),
  PATH: [path.join(APT,'usr/sbin'), path.join(APT,'usr/bin'), process.env.PATH].join(':') };

for (const d of ['www','bin','data','logs','config','run']) fs.mkdirSync(path.join(ROOT,d), {recursive:true});

const logBuf = [];
function log(svc, msg) {
  const line = `${new Date().toTimeString().slice(0,8)} [${svc}] ${String(msg).trim()}`;
  if (!String(msg).trim()) return;
  logBuf.push(line); if (logBuf.length > 300) logBuf.shift();
  fs.appendFileSync(path.join(ROOT,'logs/larvagon.log'), line + '\n');
  console.log(line);
}

// ---------- pengaturan Fase 2 (hosts + HTTPS) ----------
const SETTINGS_FILE = path.join(ROOT,'config/settings.json');
let SETTINGS = { hostsSync:true, https:true };
try { SETTINGS = { ...SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE,'utf8')) }; } catch {}
function saveSettings() { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(SETTINGS,null,2)+'\n'); }
const HOSTS_BEGIN = '# >>> Larvagon (jangan edit manual) >>>';
const HOSTS_END = '# <<< Larvagon <<<';
const CERT_DIR = path.join(ROOT,'data/certs');

function hostsBlockDomains() {
  try {
    const txt = fs.readFileSync('/etc/hosts','utf8');
    const m = txt.match(new RegExp(HOSTS_BEGIN.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'([\\s\\S]*?)'+HOSTS_END.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
    if (!m) return null;
    return [...m[1].matchAll(/^127\.0\.0\.1\s+(\S+)/gm)].map(x=>x[1]);
  } catch { return null; }
}

function projects() {
  return fs.readdirSync(path.join(ROOT,'www'), {withFileTypes:true})
    .filter(e => e.isDirectory())
    .map(e => {
      let meta = {};
      try { meta = JSON.parse(fs.readFileSync(path.join(ROOT,'www',e.name,'larvagon.json'),'utf8')); } catch {}
      const domain = meta.domain || e.name + '.test';
      const server = meta.server || 'nginx';
      const httpPort = server === 'apache' ? P.apache : P.nginx;
      const httpsPort = server === 'apache' ? P.apacheHttps : P.nginxHttps;
      return { name: meta.name || e.name, folder: e.name, domain,
               server, stack: meta.stack || 'PHP', db: meta.db || null,
               httpUrl: `http://${domain}:${httpPort}`,
               httpsUrl: SETTINGS.https ? `https://${domain}:${httpsPort}` : null,
               https: !!SETTINGS.https };
    });
}

// ---------- generate config ----------
function genConfigs() {
  const projs = projects();
  const extDir = path.join(APT,'usr/lib/php/20240924');
  fs.writeFileSync(path.join(ROOT,'config/php.ini'),
`extension_dir=${extDir}
extension=mysqlnd.so
extension=mysqli.so
extension=pdo.so
extension=pdo_mysql.so
date.timezone=Asia/Jakarta
display_errors=On
`);
  fs.writeFileSync(path.join(ROOT,'config/php-fpm.conf'),
`[global]
pid = ${ROOT}/run/php-fpm.pid
error_log = ${ROOT}/logs/php-fpm.log
daemonize = no
[www]
listen = ${ROOT}/run/php-fpm.sock
listen.mode = 0666
pm = dynamic
pm.max_children = 5
pm.start_servers = 2
pm.min_spare_servers = 1
pm.max_spare_servers = 3
clear_env = no
php_admin_value[error_log] = ${ROOT}/logs/php-error.log
`);
  const nv = projs.filter(p=>p.server==='nginx').map(p =>
`server {
  listen 127.0.0.1:${P.nginx};
${SETTINGS.https ? `  listen 127.0.0.1:${P.nginxHttps} ssl;
  ssl_certificate ${CERT_DIR}/${p.domain}.crt;
  ssl_certificate_key ${CERT_DIR}/${p.domain}.key;` : ''}
  server_name ${p.domain};
  root ${ROOT}/www/${p.folder};
  index index.php index.html;
  access_log ${ROOT}/logs/nginx-access.log;
  location / { try_files $uri $uri/ /index.php?$query_string; }
  location ~ \\.php$ {
    fastcgi_pass unix:${ROOT}/run/php-fpm.sock;
    include ${APT}/etc/nginx/fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
  }
}`).join('\n');
  fs.writeFileSync(path.join(ROOT,'config/vhosts-nginx.conf'), nv + '\n');
  fs.writeFileSync(path.join(ROOT,'config/nginx.conf'),
`worker_processes 1;
pid ${ROOT}/run/nginx.pid;
error_log ${ROOT}/logs/nginx-error.log;
events { worker_connections 256; }
http {
  include ${APT}/etc/nginx/mime.types;
  access_log ${ROOT}/logs/nginx-access.log;
  client_body_temp_path ${ROOT}/run/nginx-client;
  fastcgi_temp_path ${ROOT}/run/nginx-fastcgi;
  proxy_temp_path ${ROOT}/run/nginx-proxy;
  uwsgi_temp_path ${ROOT}/run/nginx-uwsgi;
  scgi_temp_path ${ROOT}/run/nginx-scgi;
  server { listen 127.0.0.1:${P.nginx} default_server; server_name _;
    location / { return 404 "Larvagon: project tidak ditemukan. Cek domain .test kamu.\\n"; } }
  include ${ROOT}/config/vhosts-nginx.conf;
}
`);
  const mods = ['mpm_event','authz_core','authz_host','dir','mime','proxy','proxy_fcgi','rewrite','setenvif','env','headers', ...(SETTINGS.https?['socache_shmcb','ssl']:[])];
  const av = projs.filter(p=>p.server==='apache').map(p => {
    const body = `  ServerName ${p.domain}
  DocumentRoot ${ROOT}/www/${p.folder}
  <Directory ${ROOT}/www/${p.folder}>
    Require all granted
    AllowOverride All
  </Directory>
  <FilesMatch "\\.php$">
    SetHandler "proxy:unix:${ROOT}/run/php-fpm.sock|fcgi://localhost"
  </FilesMatch>`;
    return `<VirtualHost 127.0.0.1:${P.apache}>\n${body}\n</VirtualHost>` +
      (SETTINGS.https ? `\n<VirtualHost 127.0.0.1:${P.apacheHttps}>\n${body}
  SSLEngine on
  SSLCertificateFile ${CERT_DIR}/${p.domain}.crt
  SSLCertificateKeyFile ${CERT_DIR}/${p.domain}.key
</VirtualHost>` : '');
  }).join('\n');
  fs.writeFileSync(path.join(ROOT,'config/apache.conf'),
`ServerRoot ${ROOT}
ServerName localhost
PidFile ${ROOT}/run/apache.pid
ErrorLog ${ROOT}/logs/apache-error.log
Listen 127.0.0.1:${P.apache}
${SETTINGS.https ? `Listen 127.0.0.1:${P.apacheHttps}
SSLSessionCache shmcb:${ROOT}/run/ssl_scache(512000)
SSLSessionCacheTimeout 300` : ''}
Mutex file:${ROOT}/run
DefaultRuntimeDir ${ROOT}/run
TypesConfig ${APT}/etc/mime.types
${mods.map(m=>`LoadModule ${m}_module ${APT}/usr/lib/apache2/modules/mod_${m}.so`).join('\n')}
DirectoryIndex index.php index.html
<Directory />
  Require all denied
</Directory>
<VirtualHost 127.0.0.1:${P.apache}>
  ServerName _default_
  DocumentRoot ${ROOT}/www
  <Location />
    Require all denied
    ErrorDocument 403 "Larvagon: project tidak ditemukan. Cek domain .test kamu."
  </Location>
</VirtualHost>
${av}
`);
  log('larvagon', `config digenerate untuk ${projs.length} project`);
}

// ---------- service ----------
const SERVICES = {
  mariadb: { label:'MariaDB', version:CFG.versions.mariadb, port:P.mariadb, size:CFG.sizes.mariadb,
    cmd: () => [path.join(APT,'usr/sbin/mariadbd'),
      `--basedir=${APT}/usr`, `--datadir=${ROOT}/data/mysql`,
      `--socket=${ROOT}/run/mariadb.sock`, `--pid-file=${ROOT}/run/mariadb.pid`,
      `--port=${P.mariadb}`, '--bind-address=127.0.0.1',
      `--log-error=${ROOT}/logs/mariadb-error.log`, '--user=user'] },
  php: { label:'PHP-FPM', version:CFG.versions.php, port:null, size:CFG.sizes.php,
    cmd: () => [path.join(APT,'usr/sbin/php-fpm8.4'),
      '--fpm-config', path.join(ROOT,'config/php-fpm.conf'),
      '-c', path.join(ROOT,'config/php.ini'), '--nodaemonize'] },
  nginx: { label:'Nginx', version:CFG.versions.nginx, port:P.nginx, size:CFG.sizes.nginx,
    cmd: () => [path.join(APT,'usr/sbin/nginx'), '-c', path.join(ROOT,'config/nginx.conf'),
      '-p', ROOT, '-g', 'daemon off;'] },
  apache: { label:'Apache', version:CFG.versions.apache, port:P.apache, size:CFG.sizes.apache,
    cmd: () => [path.join(APT,'usr/sbin/apache2'), '-f', path.join(ROOT,'config/apache.conf'),
      '-DFOREGROUND'] },
};
const ORDER = ['mariadb','php','nginx','apache'];
const children = {};   // name -> ChildProcess
const errors = {};     // name -> pesan error terakhir

function portOpen(port) {
  return new Promise(res => {
    const s = net.connect(port, '127.0.0.1');
    s.setTimeout(600);
    s.on('connect', () => { s.destroy(); res(true); });
    s.on('timeout', () => { s.destroy(); res(false); });
    s.on('error', () => res(false));
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitPort(port, want, timeoutMs=20000) {
  const t0 = Date.now();
  while (Date.now()-t0 < timeoutMs) { if (await portOpen(port) === want) return true; await sleep(300); }
  return false;
}
function run(cmd, args) {
  return new Promise((res, rej) => {
    const c = spawn(cmd, args, { env: ENV });
    let out = '';
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('error', rej); c.on('close', code => code === 0 ? res(out) : rej(new Error(out.slice(-500))));
  });
}

async function ensureMariaDb() {
  if (fs.existsSync(path.join(ROOT,'data/mysql/mysql'))) return;
  log('mariadb', 'inisialisasi data directory pertama kali...');
  await run(path.join(APT,'usr/bin/mariadb-install-db'),
    [`--basedir=${APT}/usr`, `--datadir=${ROOT}/data/mysql`,
     '--auth-root-authentication-method=normal', '--skip-test-db', '--user=user']);
  log('mariadb', 'data directory siap');
}
async function seedDatabases() {
  const sql = projects().filter(p=>p.db).map(p =>
    `CREATE DATABASE IF NOT EXISTS \`${p.db}\`;
     CREATE TABLE IF NOT EXISTS \`${p.db}\`.pesan (id INT PRIMARY KEY, isi VARCHAR(255));
     INSERT IGNORE INTO \`${p.db}\`.pesan VALUES (1, 'Halo dari MariaDB Larvagon untuk project ${p.folder}!');`
  ).join('\n');
  if (!sql) return;
  await run(path.join(APT,'usr/bin/mariadb'),
    [`--socket=${ROOT}/run/mariadb.sock`, '-u', 'root', '-e', sql]);
  log('mariadb', 'database contoh siap');
}

function runInput(cmd, args, input) {
  return new Promise((res, rej) => {
    const c = spawn(cmd, args, { env: ENV });
    let out = '';
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('error', rej); c.on('close', code => code === 0 ? res(out) : rej(new Error(out.slice(-500)||('exit '+code))));
    c.stdin.end(input);
  });
}

// ---------- Fase 2: sertifikat CA + per project ----------
async function ensureCerts() {
  fs.mkdirSync(CERT_DIR, {recursive:true});
  const caKey = path.join(CERT_DIR,'ca.key'), caCrt = path.join(CERT_DIR,'ca.crt');
  if (!fs.existsSync(caKey) || !fs.existsSync(caCrt)) {
    await run('openssl', ['req','-x509','-newkey','rsa:2048','-nodes',
      '-keyout',caKey,'-out',caCrt,'-days','3650','-sha256',
      '-subj','/CN=Larvagon Local CA/O=Larvagon',
      '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign']);
    fs.chmodSync(caKey, 0o600);
    log('https','CA lokal Larvagon dibuat di data/certs/ca.crt');
  }
  for (const p of projects()) {
    const key = path.join(CERT_DIR, p.domain+'.key'), crt = path.join(CERT_DIR, p.domain+'.crt');
    if (fs.existsSync(key) && fs.existsSync(crt)) continue;
    const csr = path.join(CERT_DIR, p.domain+'.csr'), ext = path.join(CERT_DIR, p.domain+'.ext');
    await run('openssl', ['req','-newkey','rsa:2048','-nodes','-keyout',key,'-out',csr,
      '-subj','/CN='+p.domain]);
    fs.writeFileSync(ext, `subjectAltName=DNS:${p.domain}\nextendedKeyUsage=serverAuth\n`);
    await run('openssl', ['x509','-req','-in',csr,'-CA',caCrt,'-CAkey',caKey,'-CAcreateserial',
      '-out',crt,'-days','825','-sha256','-extfile',ext]);
    fs.chmodSync(key, 0o600);
    fs.rmSync(csr,{force:true}); fs.rmSync(ext,{force:true});
    log('https', `sertifikat ${p.domain} diterbitkan`);
  }
}

// ---------- Fase 2: sinkronisasi /etc/hosts ----------
async function syncHosts() {
  let current = '';
  try { current = fs.readFileSync('/etc/hosts','utf8'); } catch {}
  const backup = path.join(ROOT,'data/hosts-backup.txt');
  if (!fs.existsSync(backup) && current) fs.writeFileSync(backup, current);
  const stripped = current.replace(new RegExp('\\n?'+HOSTS_BEGIN.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[\\s\\S]*?'+HOSTS_END.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\n?'), '\n');
  let next = stripped.replace(/\n{3,}/g,'\n\n');
  if (!next.endsWith('\n')) next += '\n';
  if (SETTINGS.hostsSync) {
    const domains = projects().map(p=>p.domain);
    next += `${HOSTS_BEGIN}\n` + domains.map(d=>`127.0.0.1 ${d}`).join('\n') + `\n${HOSTS_END}\n`;
  }
  if (next === current) return { ok:true, msg:'hosts sudah sinkron' };
  // butuh izin admin: di lab sudo tanpa password; di komputer user nanti izin admin sekali
  await runInput('sudo', ['-n','tee','/etc/hosts'], next);
  log('hosts', SETTINGS.hostsSync
    ? 'domain .test terdaftar di /etc/hosts: ' + projects().map(p=>p.domain).join(', ')
    : 'blok Larvagon dihapus dari /etc/hosts');
  return { ok:true, msg: SETTINGS.hostsSync ? 'hosts tersinkron' : 'hosts dibersihkan' };
}

async function restartWebIfRunning() {
  for (const n of ['nginx','apache']) if (children[n]) { await stopService(n); await startService(n); }
}

// folder project baru/hilang -> cert + hosts + config otomatis
let lastProjSig = '';
async function watchProjects() {
  const sig = projects().map(p=>p.folder+':'+p.domain+':'+p.server).join('|');
  if (!lastProjSig) { lastProjSig = sig; return; }
  if (sig === lastProjSig) return;
  lastProjSig = sig;
  log('larvagon','perubahan folder www/ terdeteksi, sinkronisasi ulang...');
  try {
    await ensureCerts();
    if (SETTINGS.hostsSync) await syncHosts();
    genConfigs();
    if (children.mariadb) { try { await seedDatabases(); } catch {} }
    await restartWebIfRunning();
  } catch (e) { log('larvagon','sinkronisasi project gagal: '+(e.message||e)); }
}

// ---------- Fase 2: database manager ----------
const IDENT = /^[A-Za-z0-9_]+$/;
async function sqlQuery(sql) {
  const out = await run(path.join(APT,'usr/bin/mariadb'),
    [`--socket=${ROOT}/run/mariadb.sock`,'-u','root','--batch','--skip-column-names','-e',sql]);
  return out.replace(/\n$/,'').split('\n').filter(l=>l.length).map(l=>l.split('\t').map(v=>v==='NULL'?null:v));
}
async function dbDatabases() {
  const rows = await sqlQuery(
    `SELECT s.SCHEMA_NAME, COUNT(t.TABLE_NAME), COALESCE(ROUND(SUM(t.DATA_LENGTH+t.INDEX_LENGTH)/1048576,2),0)
     FROM information_schema.SCHEMATA s
     LEFT JOIN information_schema.TABLES t ON t.TABLE_SCHEMA=s.SCHEMA_NAME
     GROUP BY s.SCHEMA_NAME ORDER BY s.SCHEMA_NAME`);
  const system = new Set(['information_schema','mysql','performance_schema','sys']);
  return rows.map(r=>({ name:r[0], tables:Number(r[1]), sizeMB:Number(r[2]), system:system.has(r[0]) }));
}
async function dbTables(db) {
  if (!IDENT.test(db)) throw new Error('nama database tidak valid');
  const rows = await sqlQuery(
    `SELECT TABLE_NAME, COALESCE(TABLE_ROWS,0), ROUND((DATA_LENGTH+INDEX_LENGTH)/1024,1)
     FROM information_schema.TABLES WHERE TABLE_SCHEMA='${db}' ORDER BY TABLE_NAME`);
  return rows.map(r=>({ name:r[0], rows:Number(r[1]), sizeKB:Number(r[2]) }));
}
async function dbRows(db, table, page=0) {
  if (!IDENT.test(db) || !IDENT.test(table)) throw new Error('nama database/tabel tidak valid');
  const cols = (await sqlQuery(`SHOW COLUMNS FROM \`${db}\`.\`${table}\``)).map(r=>r[0]);
  const total = Number((await sqlQuery(`SELECT COUNT(*) FROM \`${db}\`.\`${table}\``))[0][0]);
  const rows = await sqlQuery(`SELECT * FROM \`${db}\`.\`${table}\` LIMIT 50 OFFSET ${page*50}`);
  return { columns:cols, rows, total, page, pageSize:50 };
}
async function dbUserQuery(sql) {
  const clean = String(sql||'').trim().replace(/;+\s*$/,'');
  if (!clean) throw new Error('query kosong');
  if (clean.includes(';')) throw new Error('hanya satu query sekali jalan');
  if (!/^(select|show|describe|desc|explain)\b/i.test(clean))
    throw new Error('hanya SELECT/SHOW/DESCRIBE/EXPLAIN yang diizinkan di sini — query ubah/hapus data ditolak demi keamanan');
  const finalSql = /^select\b/i.test(clean) && !/\blimit\b/i.test(clean) ? clean+' LIMIT 100' : clean;
  const out = await run(path.join(APT,'usr/bin/mariadb'),
    [`--socket=${ROOT}/run/mariadb.sock`,'-u','root','--batch','-e',finalSql]);
  const lines = out.replace(/\n$/,'').split('\n').filter(l=>l.length);
  if (!lines.length) return { columns:[], rows:[] };
  return { columns:lines[0].split('\t'), rows:lines.slice(1).map(l=>l.split('\t').map(v=>v==='NULL'?null:v)) };
}
async function dbBackup(db) {
  if (!IDENT.test(db)) throw new Error('nama database tidak valid');
  const dir = path.join(ROOT,'data/backup'); fs.mkdirSync(dir,{recursive:true});
  const stamp = new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
  const file = path.join(dir, `${db}-${stamp}.sql`);
  const dump = await run(path.join(APT,'usr/bin/mariadb-dump'),
    [`--socket=${ROOT}/run/mariadb.sock`,'-u','root','--single-transaction',db]);
  fs.writeFileSync(file, dump);
  log('database', `backup ${db} -> data/backup/${path.basename(file)} (${dump.length} byte)`);
  return { ok:true, file:'data/backup/'+path.basename(file), bytes:dump.length };
}

async function startService(name) {
  const svc = SERVICES[name];
  if (children[name] && !children[name].killed) return { ok:true, msg:'sudah berjalan' };
  delete errors[name];
  genConfigs();
  if (svc.port && await portOpen(svc.port)) {
    errors[name] = `Port ${svc.port} sudah dipakai proses lain. Matikan aplikasi itu atau ganti port di larvagon.json.`;
    log(name, errors[name]);
    return { ok:false, msg:errors[name] };
  }
  if (name === 'mariadb') { try { await ensureMariaDb(); } catch(e) { errors[name]=String(e.message||e); return {ok:false,msg:errors[name]}; } }
  if ((name==='nginx'||name==='apache') && SETTINGS.https) {
    try { await ensureCerts(); genConfigs(); } catch(e) { errors[name]='sertifikat gagal: '+(e.message||e); return {ok:false,msg:errors[name]}; }
  }
  const [cmd, ...args] = svc.cmd();
  const child = spawn(cmd, args, { env: ENV, cwd: ROOT });
  children[name] = child;
  const lf = fs.createWriteStream(path.join(ROOT,'logs',name+'.log'), {flags:'a'});
  child.stdout.pipe(lf); child.stderr.pipe(lf);
  child.stderr.on('data', d => String(d).split('\n').forEach(l => l.trim() && log(name, l.slice(0,200))));
  child.on('exit', (code, sig) => {
    log(name, `proses berhenti (code=${code} signal=${sig||'-'})`);
    if (children[name] === child) delete children[name];
  });
  log(name, `menyalakan ${svc.label} ${svc.version}...`);
  let up;
  if (svc.port) { const t0=Date.now(); up=false;
    while (Date.now()-t0 < (name==='mariadb'?30000:15000)) {
      if (await portOpen(svc.port)) { up=true; break; }
      if (!children[name]) break;
      await sleep(300);
    } }
  else { await sleep(1200); up = fs.existsSync(path.join(ROOT,'run/php-fpm.sock')) && !!children[name]; }
  if (!up) {
    errors[name] = `${svc.label} gagal menyala. Cek logs/${name}.log`;
    log(name, errors[name]);
    try { child.kill('SIGKILL'); } catch {}
    return { ok:false, msg:errors[name] };
  }
  log(name, svc.port ? `berjalan di port ${svc.port}` : 'berjalan (socket php-fpm)');
  if (name === 'mariadb') { try { await seedDatabases(); } catch(e) { log('mariadb','seed gagal: '+(e.message||e)); } }
  return { ok:true, msg:'berjalan' };
}

async function stopService(name) {
  const child = children[name];
  if (!child) return { ok:true, msg:'sudah mati' };
  log(name, 'mematikan...');
  child.kill('SIGTERM');
  const t0 = Date.now();
  while (children[name] && Date.now()-t0 < 8000) await sleep(200);
  if (children[name]) { try { child.kill('SIGKILL'); } catch {} await sleep(500); }
  return { ok:true, msg:'mati' };
}

async function status() {
  const svcs = {};
  for (const name of ORDER) {
    const svc = SERVICES[name];
    const alive = !!children[name];
    const answering = svc.port ? await portOpen(svc.port)
      : fs.existsSync(path.join(ROOT,'run/php-fpm.sock')) && alive;
    svcs[name] = { label:svc.label, version:svc.version, port:svc.port, size:svc.size,
      running: alive && answering, alive, answering, error: errors[name] || null,
      pid: alive ? children[name].pid : null };
  }
  const registered = hostsBlockDomains();
  return { services: svcs, projects: projects(), logs: logBuf.slice(-40),
    settings: SETTINGS,
    hosts: { enabled: !!SETTINGS.hostsSync, registered: registered || [], blockPresent: registered !== null },
    https: { enabled: !!SETTINGS.https, caExists: fs.existsSync(path.join(CERT_DIR,'ca.crt')),
             nginxPort: P.nginxHttps, apachePort: P.apacheHttps },
    ports: P, ramMB: Math.round(process.memoryUsage().rss/1048576),
    binaryMB: CFG.binaryMB, downloadMB: CFG.downloadMB };
}

// ---------- HTTP UI + API ----------
function readBody(req) {
  return new Promise(res => { let d=''; req.on('data',c=>d+=c);
    req.on('end',()=>{ try { res(JSON.parse(d||'{}')); } catch { res({}); } }); });
}
const UI = fs.readFileSync(path.join(ROOT,'ui.html'), 'utf8');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (o, code=200) => { res.writeHead(code, {'Content-Type':'application/json'}); res.end(JSON.stringify(o)); };
  try {
    if (url.pathname === '/') { res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}); return res.end(UI); }
    if (url.pathname === '/logo.png') { res.writeHead(200, {'Content-Type':'image/png'}); return res.end(fs.readFileSync(path.join(ROOT,'logo.png'))); }
    if (url.pathname === '/api/status') return json(await status());
    if (url.pathname === '/api/ca.crt') {
      const ca = path.join(CERT_DIR,'ca.crt');
      if (!fs.existsSync(ca)) { res.writeHead(404); return res.end('CA belum dibuat'); }
      res.writeHead(200, {'Content-Type':'application/x-x509-ca-cert',
        'Content-Disposition':'attachment; filename="larvagon-ca.crt"'});
      return res.end(fs.readFileSync(ca));
    }
    if (url.pathname === '/api/db/databases') return json({ databases: await dbDatabases() });
    if (url.pathname === '/api/db/tables') return json({ tables: await dbTables(url.searchParams.get('db')||'') });
    if (url.pathname === '/api/db/rows') return json(await dbRows(
      url.searchParams.get('db')||'', url.searchParams.get('table')||'',
      Math.max(0, parseInt(url.searchParams.get('page')||'0',10)||0)));
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const [, , action, name] = url.pathname.split('/');
      if (action === 'start' && SERVICES[name]) return json(await startService(name));
      if (action === 'stop' && SERVICES[name]) return json(await stopService(name));
      if (action === 'start-all') { const r={}; for (const n of ORDER) r[n]=await startService(n); return json(r); }
      if (action === 'stop-all') { const r={}; for (const n of [...ORDER].reverse()) r[n]=await stopService(n); return json(r); }
      if (action === 'settings' && (name==='hosts' || name==='https')) {
        const body = await readBody(req);
        const on = !!body.on;
        if (name === 'hosts') {
          SETTINGS.hostsSync = on; saveSettings();
          try { const r = await syncHosts(); return json({ ok:true, ...r, settings:SETTINGS }); }
          catch(e) { return json({ ok:false, msg:'sinkronisasi hosts gagal (butuh izin admin/sudo): '+(e.message||e), settings:SETTINGS }); }
        }
        SETTINGS.https = on; saveSettings();
        try { if (on) await ensureCerts(); genConfigs(); await restartWebIfRunning();
          return json({ ok:true, msg: on?'HTTPS lokal aktif':'HTTPS lokal mati', settings:SETTINGS }); }
        catch(e) { return json({ ok:false, msg:String(e.message||e), settings:SETTINGS }); }
      }
      if (action === 'sync-hosts') {
        try { return json(await syncHosts()); }
        catch(e) { return json({ ok:false, msg:'sinkronisasi hosts gagal (butuh izin admin/sudo): '+(e.message||e) }); }
      }
      if (action === 'db' && name === 'query') {
        const body = await readBody(req);
        try { return json({ ok:true, ...(await dbUserQuery(body.sql)) }); }
        catch(e) { return json({ ok:false, msg:String(e.message||e) }); }
      }
      if (action === 'db' && name === 'backup') {
        const body = await readBody(req);
        try { return json(await dbBackup(body.db||'')); }
        catch(e) { return json({ ok:false, msg:String(e.message||e) }); }
      }
    }
    if (url.pathname.startsWith('/preview/')) {
      const folder = url.pathname.split('/')[2];
      const p = projects().find(x => x.folder === folder);
      if (!p) { res.writeHead(404); return res.end('project tidak ditemukan'); }
      const port = p.server === 'apache' ? P.apache : P.nginx;
      const proxy = http.request({ host:'127.0.0.1', port, path:'/', headers:{ Host:p.domain } }, pr => {
        res.writeHead(pr.statusCode, {'Content-Type': pr.headers['content-type']||'text/html; charset=utf-8'});
        pr.pipe(res);
      });
      proxy.on('error', e => { res.writeHead(502); res.end('Service '+p.server+' belum menyala: '+e.message); });
      return proxy.end();
    }
    res.writeHead(404); res.end('tidak ditemukan');
  } catch (e) { json({ ok:false, msg:String(e.message||e) }, 500); }
});
server.listen(P.ui, '127.0.0.1', async () => {
  log('larvagon', `UI berjalan di http://127.0.0.1:${P.ui}`);
  try { await ensureCerts(); } catch(e) { log('https','gagal membuat sertifikat: '+(e.message||e)); }
  genConfigs();
  if (SETTINGS.hostsSync) {
    try { await syncHosts(); } catch(e) { log('hosts','sinkronisasi hosts gagal (butuh izin admin/sudo): '+(e.message||e)); }
  }
  lastProjSig = projects().map(p=>p.folder+':'+p.domain+':'+p.server).join('|');
  setInterval(watchProjects, 3000);
  if (process.argv.includes('--start-all')) {
    for (const n of ORDER) await startService(n);
    log('larvagon', 'Start All selesai');
  }
});
process.on('SIGTERM', async () => { for (const n of [...ORDER].reverse()) await stopService(n); process.exit(0); });
process.on('SIGINT', async () => { for (const n of [...ORDER].reverse()) await stopService(n); process.exit(0); });
