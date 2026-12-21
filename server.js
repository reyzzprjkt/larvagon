'use strict';
// Larvagon Fase 5 — core pengelola service lokal (shell desktop Tauri + core ini).
// Fase 2: hosts *.test, HTTPS lokal, database manager. Fase 3: multi-versi PHP
// (global + per project), Node/Bun/Composer portable, terminal web, Quick App.
// Fase 4: setup pertama jalan (setup.js), cek update, dibungkus Tauri.
// Fase 6: Quick Add per komponen + profil Lite/Full + dua flavor installer.
// Fase 5: jalur Windows (win32) — binary zip portable di bin/win + bin/php/<v>/win,
// PHP lewat php-cgi FastCGI (PHP-FPM tidak ada di Windows). Runtime Windows
// baru terbukti setelah tes otomatis CI jalan; jangan klaim sebelum itu.
// Tanpa dependency: Node/Bun bawaan saja. Linux: binary portable di bin/apt-root.
const http = require('http');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const crypto = require('crypto');

const APP_VERSION = '0.6.0';
const WIN = process.platform === 'win32';
// Path untuk config Nginx/Apache: keduanya menerima slash maju di Windows,
// dan itu menghindari masalah escape backslash + spasi bila dikutip.
const fwd = p => String(p).split(path.sep).join('/');
const HOSTS_FILE = WIN ? 'C:\\Windows\\System32\\drivers\\etc\\hosts' : '/etc/hosts';
const ROOT = process.env.LARVAGON_ROOT ||
  (path.basename(process.execPath).startsWith('larvagon-core')
    ? path.dirname(process.execPath) : __dirname);
const RES = process.env.LARVAGON_RES || ROOT; // ui.html/logo/larvagon.json bawaan installer
const APT = path.join(ROOT, 'bin/apt-root');
function readCfg() {
  for (const f of [path.join(ROOT,'larvagon.json'), path.join(RES,'larvagon.json')])
    try { return JSON.parse(fs.readFileSync(f,'utf8')); } catch {}
  return { ports:{ui:3790,nginx:8081,apache:8080,mariadb:3306,nginxHttps:8443,apacheHttps:8444},
           versions:{}, sizes:{}, downloadMB:130, binaryMB:668 };
}
const CFG = readCfg();
let setupMod = null;
try { setupMod = require('./setup.js'); } catch {}
const DB_USER = (() => { try { return require('os').userInfo().username; } catch { return 'user'; } })();
const P = CFG.ports;
const WINBIN = path.join(ROOT, 'bin/win');
const NGINX_DIR = WIN ? path.join(WINBIN,'nginx') : APT;
const APACHE_DIR = WIN ? path.join(WINBIN,'apache') : APT;
const MARIA_DIR = WIN ? path.join(WINBIN,'mariadb') : APT;
const ENV = WIN
  ? { ...process.env, PATH: [path.join(WINBIN,'nginx'), path.join(WINBIN,'apache/bin'),
        path.join(WINBIN,'mariadb/bin'), process.env.PATH].join(';') }
  : { ...process.env,
      LD_LIBRARY_PATH: [path.join(APT,'usr/lib/x86_64-linux-gnu'), path.join(APT,'lib/x86_64-linux-gnu')].join(':'),
      PATH: [path.join(APT,'usr/sbin'), path.join(APT,'usr/bin'), process.env.PATH].join(':') };

for (const d of ['www','bin','data','logs','config','run']) fs.mkdirSync(path.join(ROOT,d), {recursive:true});

// Jejak boot + crash ke file: di Windows core jalan tanpa konsol terlihat,
// kegagalan startup tidak boleh diam (tes CI Windows pertama: UI tidak
// menjawab 120 dtk dan tidak ada satu pun log yang terkumpul).
function bootLog(msg) {
  try { fs.appendFileSync(path.join(ROOT,'logs/core-boot.log'),
    `${new Date().toISOString()} ${msg}\n`); } catch {}
  console.log('[boot] ' + msg);
}
bootLog(`core mulai platform=${process.platform} exec=${process.execPath} ROOT=${ROOT} RES=${RES} port=${P.ui}`);
process.on('uncaughtException', e => { bootLog('UNCAUGHT: ' + (e && e.stack || e)); process.exit(1); });
process.on('unhandledRejection', e => { bootLog('UNHANDLED REJECTION: ' + (e && e.stack || e)); });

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
let SETTINGS = { hostsSync:true, https:true, phpVersion:'8.4' };
try { SETTINGS = { ...SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE,'utf8')) }; } catch {}
function writeAtomic(file, data) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, data);
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; }
    catch (e) {
      if (i >= 5) { fs.copyFileSync(tmp, file); fs.unlinkSync(tmp); return; }
      const until = Date.now() + 100; while (Date.now() < until) {}
    }
  }
}
function saveSettings() { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(SETTINGS,null,2)+'\n'); }
const HOSTS_BEGIN = '# >>> Larvagon (jangan edit manual) >>>';
const HOSTS_END = '# <<< Larvagon <<<';
const CERT_DIR = path.join(ROOT,'data/certs');

function hostsBlockDomains() {
  try {
    const txt = fs.readFileSync(HOSTS_FILE,'utf8');
    const m = txt.match(new RegExp(HOSTS_BEGIN.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'([\\s\\S]*?)'+HOSTS_END.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
    if (!m) return null;
    return [...m[1].matchAll(/^127\.0\.0\.1\s+(\S+)/gm)].map(x=>x[1]);
  } catch { return null; }
}


// ---------- Fase 3: multi-versi PHP ----------
const PHP_VERSIONS = WIN ? {
  // Windows: tidak ada PHP-FPM; php-cgi.exe jalan sebagai server FastCGI
  // di 127.0.0.1:<port> per versi (satu proses per versi + PHP_FCGI_CHILDREN).
  '8.4': { version:'8.4.29', port:9084, cgi:path.join(ROOT,'bin/php/8.4/win/php-cgi.exe'),
           cli:path.join(ROOT,'bin/php/8.4/win/php.exe'), extDir:path.join(ROOT,'bin/php/8.4/win/ext') },
  '8.3': { version:'8.3.38', port:9083, cgi:path.join(ROOT,'bin/php/8.3/win/php-cgi.exe'),
           cli:path.join(ROOT,'bin/php/8.3/win/php.exe'), extDir:path.join(ROOT,'bin/php/8.3/win/ext') },
} : {
  '8.4': { version:'8.4.29', root:APT, fpm:path.join(APT,'usr/sbin/php-fpm8.4'),
           cli:path.join(APT,'usr/bin/php8.4'), extDir:path.join(APT,'usr/lib/php/20240924') },
  '8.3': { version:'8.3.38', root:path.join(ROOT,'bin/php/8.3/root'),
           fpm:path.join(ROOT,'bin/php/8.3/root/usr/sbin/php-fpm8.3'),
           cli:path.join(ROOT,'bin/php/8.3/root/usr/bin/php8.3'),
           extDir:path.join(ROOT,'bin/php/8.3/root/usr/lib/php/20230831') },
};
const phpInstalled = v => fs.existsSync(WIN ? PHP_VERSIONS[v].cgi : PHP_VERSIONS[v].fpm);
const NODE_EXE = WIN ? path.join(ROOT,'bin/node/node.exe') : path.join(ROOT,'bin/node/bin/node');
const OPENSSL = WIN ? path.join(WINBIN,'apache/bin/openssl.exe') : 'openssl';
// argumen koneksi client MariaDB: socket di Linux, TCP di Windows (tanpa socket)
const dbConnArgs = () => WIN ? ['-h','127.0.0.1','-P',String(P.mariadb),'-u','root']
                             : [`--socket=${ROOT}/run/mariadb.sock`,'-u','root'];
const dbBin = name => WIN ? path.join(WINBIN,'mariadb/bin',name+'.exe')
                           : path.join(APT,'usr/bin',name);
// matikan proses beserta anaknya (nginx/apache/php-cgi beranak di Windows)
function killTree(child) {
  if (!child || child.killed) return;
  if (WIN && child.pid) {
    try { spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide:true }); return; }
    catch {}
  }
  try { child.kill('SIGTERM'); } catch {}
}
const activePhp = () => phpInstalled(SETTINGS.phpVersion) ? SETTINGS.phpVersion
  : (phpInstalled('8.4') ? '8.4' : phpInstalled('8.3') ? '8.3' : SETTINGS.phpVersion);
const phpOf = proj => (proj.php && phpInstalled(proj.php)) ? proj.php : activePhp();
const fpmChildren = {};   // versi -> ChildProcess PHP-FPM
const nodeApps = {};      // folder -> ChildProcess aplikasi Node
function larvagonEnv() {
  const sep = WIN ? ';' : ':';
  return { ...ENV,
    PATH: [path.join(ROOT,'bin/shims'),
           WIN ? path.join(ROOT,'bin/node') : path.join(ROOT,'bin/node/bin'),
           path.join(ROOT,'bin/bun'), ENV.PATH].join(sep),
    HOME: process.env.HOME || ROOT,
    COMPOSER_HOME: path.join(ROOT,'data/composer-home'),
    PHPRC: path.join(ROOT,'config/php.ini'),
    COMPOSER_ALLOW_SUPERUSER: '1' };
}
function writeShims() {
  const dir = path.join(ROOT,'bin/shims'); fs.mkdirSync(dir,{recursive:true});
  if (WIN) {
    // php.cmd mengikuti versi aktif (dibaca dari config/settings.json via PowerShell-free:
    // findstr sederhana; gagal baca = 8.4)
    fs.writeFileSync(path.join(dir,'php.cmd'),
`@echo off\r
set "ROOT=%~dp0..\\.."\r
set "V=8.4"\r
for /f "tokens=2 delims=:," %%a in ('findstr /c:"phpVersion" "%ROOT%\\config\\settings.json" 2^>nul') do set "V=%%~a"\r
set "V=%V: =%"\r
set V=%V:"=%\r
if "%V%"=="8.3" ("%ROOT%\\bin\\php\\8.3\\win\\php.exe" -c "%ROOT%\\config\\php-8.3.ini" %*) else ("%ROOT%\\bin\\php\\8.4\\win\\php.exe" -c "%ROOT%\\config\\php-8.4.ini" %*)\r
`);
    fs.writeFileSync(path.join(dir,'composer.cmd'),
`@echo off\r
set "ROOT=%~dp0..\\.."\r
set "COMPOSER_HOME=%ROOT%\\data\\composer-home"\r
set "COMPOSER_ALLOW_SUPERUSER=1"\r
call "%~dp0php.cmd" "%ROOT%\\bin\\composer\\composer.phar" %*\r
`);
    fs.writeFileSync(path.join(ROOT,'larvagon-env.bat'),
`@echo off\r
rem Larvagon: PATH siap pakai (php versi aktif, composer, node, npm, bun)\r
rem Pakai: larvagon-env.bat\r
set "PATH=%~dp0bin\\shims;%~dp0bin\\node;%~dp0bin\\bun;%PATH%"\r
set "COMPOSER_HOME=%~dp0data\\composer-home"\r
`);
    return;
  }
  fs.writeFileSync(path.join(dir,'php'),
`#!/bin/bash
# php mengikuti versi aktif Larvagon (config/settings.json)
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
V=$(sed -n 's/.*"phpVersion"[[:space:]]*:[[:space:]]*"\\([0-9.]*\\)".*/\\1/p' "$ROOT/config/settings.json" 2>/dev/null)
export LD_LIBRARY_PATH="$ROOT/bin/apt-root/usr/lib/x86_64-linux-gnu:$ROOT/bin/apt-root/lib/x86_64-linux-gnu"
if [ "$V" = "8.3" ]; then exec "$ROOT/bin/php/8.3/root/usr/bin/php8.3" -c "$ROOT/config/php-8.3.ini" "$@"; fi
exec "$ROOT/bin/apt-root/usr/bin/php8.4" -c "$ROOT/config/php-8.4.ini" "$@"
`, {mode:0o755});
  fs.writeFileSync(path.join(dir,'composer'),
`#!/bin/bash
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export COMPOSER_HOME="$ROOT/data/composer-home" COMPOSER_ALLOW_SUPERUSER=1 PHPRC="$ROOT/config/php.ini"
exec "$ROOT/bin/shims/php" "$ROOT/bin/composer/composer.phar" "$@"
`, {mode:0o755});
  fs.writeFileSync(path.join(ROOT,'larvagon-env.sh'),
`# Larvagon: PATH siap pakai (php versi aktif, composer, node, npm, bun)
# Pakai: source ./larvagon-env.sh
_LARVAGON_ROOT="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
export PATH="$_LARVAGON_ROOT/bin/shims:$_LARVAGON_ROOT/bin/node/bin:$_LARVAGON_ROOT/bin/bun:$PATH"
export COMPOSER_HOME="$_LARVAGON_ROOT/data/composer-home"
`, {mode:0o755});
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
      const type = meta.type || 'php';
      const port = meta.port || null;
      return { name: meta.name || e.name, folder: e.name, domain,
               server, stack: meta.stack || 'PHP', db: meta.db || null,
               type, port, docroot: meta.docroot || '',
               php: meta.php || null,
               nodeRunning: type==='node' ? !!(nodeApps[e.name] && !nodeApps[e.name].killed) : null,
               httpUrl: type==='node' ? `http://127.0.0.1:${port}` : `http://${domain}:${httpPort}`,
               httpsUrl: type!=='node' && SETTINGS.https ? `https://${domain}:${httpsPort}` : null,
               https: type!=='node' && !!SETTINGS.https };
    });
}

// ---------- generate config ----------
function genConfigs() {
  const projs = projects();
  const EXT = ['mysqlnd','mysqli','pdo','pdo_mysql','mbstring','dom','simplexml','xml',
    'xmlreader','xmlwriter','curl','zip','bcmath','intl','gd','exif','fileinfo','ctype',
    'tokenizer','iconv','calendar','sockets','posix','phar'];
  const R = fwd(ROOT), CERTF = fwd(CERT_DIR);
  const WIN_EXT = ['openssl','mysqli','pdo_mysql','mbstring','curl','zip','gd','intl',
    'exif','fileinfo','sockets','sodium','sqlite3','pdo_sqlite','xsl','soap','bz2',
    'ftp','gettext','gmp','ldap','enchant','ffi','shmop','snmp','tidy'];
  for (const [v, pv] of Object.entries(PHP_VERSIONS)) {
    if (!phpInstalled(v)) continue;
    const extLines = WIN
      ? WIN_EXT.filter(e=>fs.existsSync(path.join(pv.extDir,'php_'+e+'.dll')))
          .map(e=>'extension=php_'+e+'.dll').join('\n')
      : EXT.filter(e=>fs.existsSync(path.join(pv.extDir,e+'.so')))
          .map(e=>'extension='+e+'.so').join('\n');
    const opcache = WIN
      ? (fs.existsSync(path.join(pv.extDir,'php_opcache.dll'))
          ? 'zend_extension=php_opcache.dll\nopcache.enable_cli=0\n' : '')
      : (fs.existsSync(path.join(pv.extDir,'opcache.so'))
          ? 'zend_extension=opcache.so\nopcache.enable_cli=0\n' : '');
    writeAtomic(path.join(ROOT,`config/php-${v}.ini`),
`extension_dir=${fwd(pv.extDir)}
${extLines}
${opcache}date.timezone=Asia/Jakarta
display_errors=On
memory_limit=512M
upload_max_filesize=64M
post_max_size=64M
${WIN ? 'cgi.fix_pathinfo=1\n' : ''}`);
    if (WIN) continue; // Windows: php-cgi FastCGI, tidak ada config FPM
    writeAtomic(path.join(ROOT,`config/php-fpm-${v}.conf`),
`[global]
pid = ${ROOT}/run/php-fpm-${v}.pid
error_log = ${ROOT}/logs/php-fpm-${v}.log
daemonize = no
[www]
listen = ${ROOT}/run/php-fpm-${v}.sock
listen.mode = 0666
pm = dynamic
pm.max_children = 5
pm.start_servers = 2
pm.min_spare_servers = 1
pm.max_spare_servers = 3
clear_env = no
php_admin_value[error_log] = ${ROOT}/logs/php-error.log
`);
  }
  // kompatibilitas nama lama; sebelum setup pertama php-<v>.ini belum ada
  // (php belum terinstall) — jangan throw ENOENT (dulu jadi UNHANDLED
  // REJECTION di core-boot.log saat core pertama nyala), buat placeholder
  // minimal supaya path PHPRC tetap ada, ditimpa setelah setup selesai.
  const activeIni = path.join(ROOT,`config/php-${activePhp()}.ini`);
  const compatIni = path.join(ROOT,'config/php.ini');
  if (fs.existsSync(activeIni)) fs.copyFileSync(activeIni, compatIni);
  else if (!fs.existsSync(compatIni))
    fs.writeFileSync(compatIni, '; Larvagon: placeholder sebelum setup pertama selesai\n');
  const fastcgiParams = WIN ? fwd(path.join(NGINX_DIR,'conf/fastcgi_params'))
                            : fwd(path.join(APT,'etc/nginx/fastcgi_params'));
  const nv = projs.filter(p=>p.type!=='node' && p.server==='nginx').map(p =>
`server {
  listen 127.0.0.1:${P.nginx};
${SETTINGS.https ? `  listen 127.0.0.1:${P.nginxHttps} ssl;
  ssl_certificate "${CERTF}/${p.domain}.crt";
  ssl_certificate_key "${CERTF}/${p.domain}.key";` : ''}
  server_name ${p.domain};
  root "${R}/www/${p.folder}${p.docroot?'/'+p.docroot:''}";
  index index.php index.html;
  access_log "${R}/logs/nginx-access.log";
  location / { try_files $uri $uri/ /index.php?$query_string; }
  location ~ \\.php$ {
    fastcgi_pass ${WIN ? '127.0.0.1:'+PHP_VERSIONS[phpOf(p)].port : 'unix:'+R+'/run/php-fpm-'+phpOf(p)+'.sock'};
    include "${fastcgiParams}";
    fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
  }
}`).join('\n');
  writeAtomic(path.join(ROOT,'config/vhosts-nginx.conf'), nv + '\n');
  const mimeTypes = WIN ? fwd(path.join(NGINX_DIR,'conf/mime.types'))
                        : fwd(path.join(APT,'etc/nginx/mime.types'));
  writeAtomic(path.join(ROOT,'config/nginx.conf'),
`worker_processes 1;
pid "${R}/run/nginx.pid";
error_log "${R}/logs/nginx-error.log";
events { worker_connections 256; }
http {
  include "${mimeTypes}";
  access_log "${R}/logs/nginx-access.log";
  client_body_temp_path "${R}/run/nginx-client";
  fastcgi_temp_path "${R}/run/nginx-fastcgi";
  proxy_temp_path "${R}/run/nginx-proxy";
  uwsgi_temp_path "${R}/run/nginx-uwsgi";
  scgi_temp_path "${R}/run/nginx-scgi";
  server { listen 127.0.0.1:${P.nginx} default_server; server_name _;
    location / { return 404 "Larvagon: project tidak ditemukan. Cek domain .test kamu.\\n"; } }
  include "${R}/config/vhosts-nginx.conf";
}
`);
  // Windows: MPM winnt bawaan binary Apache Lounge (bukan modul terpisah);
  // log_config/authn_core/authz_user dimuat eksplisit karena config ini mandiri.
  // Mutex file: hanya Unix — binary Windows Apache Lounge hanya menerima
  // mekanisme 'none'/'default' (terbukti dari strings libhttpd.dll; tes CI
  // Windows ketiga Apache gagal menyala karena "Mutex file:..." ini).
  const mods = WIN
    ? ['authn_core','authz_core','authz_host','authz_user','dir','mime','proxy','proxy_fcgi',
       'rewrite','setenvif','env','headers','log_config','alias',
       ...(SETTINGS.https?['socache_shmcb','ssl']:[])]
    : ['mpm_event','authz_core','authz_host','dir','mime','proxy','proxy_fcgi','rewrite','setenvif','env','headers', ...(SETTINGS.https?['socache_shmcb','ssl']:[])];
  const modDir = WIN ? fwd(path.join(APACHE_DIR,'modules')) : fwd(path.join(APT,'usr/lib/apache2/modules'));
  const av = projs.filter(p=>p.type!=='node' && p.server==='apache').map(p => {
    const docroot = `${R}/www/${p.folder}${p.docroot?'/'+p.docroot:''}`;
    // Windows: SetHandler "proxy:fcgi://127.0.0.1:<port>" menempelkan path
    // file berhuruf drive (C:/...) langsung ke URI proxy -> host terparse
    // rusak "DNS lookup failure for: 127.0.0.1:9084c:" (bug Apache 55345,
    // terbukti tes CI Windows keempat). Akhiri '#' juga gagal di Apache
    // 2.4.72 ini: 400 "URI cannot be parsed: fcgi://[127.0.0.1:9084#c:]/..."
    // (tes kelima). mod_fcgid (jalur Laragon) TIDAK ada di zip Apache
    // Lounge 2.4.72 (dicek isi zip: hanya mod_proxy_fcgi/mod_authnz_fcgi),
    // jadi tetap proxy_fcgi: akhiri handler dengan '/' supaya path file
    // jadi path URI (host/port bersih, terpisah dari huruf drive), backend
    // GENERIC (php-cgi bukan FPM, jangan prefix "proxy:fcgi://" di env),
    // dan SCRIPT_FILENAME ditetapkan eksplisit docroot+SCRIPT_NAME —
    // drive letter & spasi di path aman karena dikutip, port mengikuti
    // versi PHP project (9084/9083). ProxyPassMatch sengaja tidak dipakai:
    // ia melewati rewrite .htaccess (permalinks WordPress dsb).
    const handler = WIN
      ? `    SetHandler "proxy:fcgi://127.0.0.1:${PHP_VERSIONS[phpOf(p)].port}/"
    ProxyFCGIBackendType GENERIC
    ProxyFCGISetEnvIf "true" SCRIPT_FILENAME "${docroot}%{reqenv:SCRIPT_NAME}"`
      : `    SetHandler "proxy:unix:${R}/run/php-fpm-${phpOf(p)}.sock|fcgi://localhost"`;
    const body = `  ServerName ${p.domain}
  DocumentRoot "${docroot}"
  <Directory "${docroot}">
    Require all granted
    AllowOverride All
  </Directory>
  <FilesMatch "\\.php$">
${handler}
  </FilesMatch>`;
    return `<VirtualHost 127.0.0.1:${P.apache}>\n${body}\n</VirtualHost>` +
      (SETTINGS.https ? `\n<VirtualHost 127.0.0.1:${P.apacheHttps}>\n${body}
  SSLEngine on
  SSLCertificateFile "${CERTF}/${p.domain}.crt"
  SSLCertificateKeyFile "${CERTF}/${p.domain}.key"
</VirtualHost>` : '');
  }).join('\n');
  const apacheMime = WIN ? fwd(path.join(APACHE_DIR,'conf/mime.types')) : fwd(path.join(APT,'etc/mime.types'));
  writeAtomic(path.join(ROOT,'config/apache.conf'),
`ServerRoot "${R}"
ServerName localhost
PidFile "${R}/run/apache.pid"
ErrorLog "${R}/logs/apache-error.log"
Listen 127.0.0.1:${P.apache}
${SETTINGS.https ? `Listen 127.0.0.1:${P.apacheHttps}` : ''}
${mods.map(m=>`LoadModule ${m}_module "${modDir}/mod_${m}.so"`).join('\n')}
${SETTINGS.https ? `SSLSessionCache "shmcb:${R}/run/ssl_scache(512000)"
SSLSessionCacheTimeout 300` : ''}
${WIN ? 'Mutex default' : `Mutex "file:${R}/run"`}
DefaultRuntimeDir "${R}/run"
TypesConfig "${apacheMime}"
DirectoryIndex index.php index.html
<Directory />
  Require all denied
</Directory>
<VirtualHost 127.0.0.1:${P.apache}>
  ServerName _default_
  DocumentRoot "${R}/www"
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
    cmd: () => WIN
      ? [path.join(MARIA_DIR,'bin/mariadbd.exe'), '--console',
         `--basedir=${fwd(MARIA_DIR)}`, `--datadir=${fwd(path.join(ROOT,'data/mysql'))}`,
         `--port=${P.mariadb}`, '--bind-address=127.0.0.1',
         `--log-error=${fwd(path.join(ROOT,'logs/mariadb-error.log'))}`]
      : [path.join(APT,'usr/sbin/mariadbd'),
         `--basedir=${APT}/usr`, `--datadir=${ROOT}/data/mysql`,
         `--socket=${ROOT}/run/mariadb.sock`, `--pid-file=${ROOT}/run/mariadb.pid`,
         `--port=${P.mariadb}`, '--bind-address=127.0.0.1',
         `--log-error=${ROOT}/logs/mariadb-error.log`, '--user='+DB_USER] },
  php: { label: WIN ? 'PHP-CGI' : 'PHP-FPM', version:CFG.versions.php, port:null, size:CFG.sizes.php,
    cmd: () => [PHP_VERSIONS[activePhp()].fpm,
      '--fpm-config', path.join(ROOT,`config/php-fpm-${activePhp()}.conf`),
      '-c', path.join(ROOT,`config/php-${activePhp()}.ini`), '--nodaemonize'] },
  nginx: { label:'Nginx', version:CFG.versions.nginx, port:P.nginx, size:CFG.sizes.nginx,
    cmd: () => [WIN ? path.join(NGINX_DIR,'nginx.exe') : path.join(APT,'usr/sbin/nginx'),
      '-c', path.join(ROOT,'config/nginx.conf'), '-p', ROOT, '-g', 'daemon off;'] },
  apache: { label:'Apache', version:CFG.versions.apache, port:P.apache, size:CFG.sizes.apache,
    cmd: () => WIN
      ? [path.join(APACHE_DIR,'bin/httpd.exe'), '-f', path.join(ROOT,'config/apache.conf')]
      : [path.join(APT,'usr/sbin/apache2'), '-f', path.join(ROOT,'config/apache.conf'),
         '-DFOREGROUND'] },
};
const ORDER = ['mariadb','php','nginx','apache'];
// service -> komponen Quick Add yang memasangnya (php: versi aktif)
const SVC_COMPONENT = { mariadb:'mariadb', nginx:'nginx', apache:'apache' };
function svcInstalled(name) {
  if (name === 'php') return phpInstalled('8.4') || phpInstalled('8.3');
  if (!setupMod) return true;
  const c = setupMod.components().find(x => x.id === SVC_COMPONENT[name]);
  return c ? c.ok : true;
}
const svcComponentId = name => name === 'php' ? 'php-' + activePhp() : SVC_COMPONENT[name];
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
function run(cmd, args, env = ENV) {
  return new Promise((res, rej) => {
    const c = spawn(cmd, args, { env });
    let out = '';
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('error', rej); c.on('close', code => code === 0 ? res(out) : rej(new Error(out.slice(-500))));
  });
}

async function ensureMariaDb() {
  if (fs.existsSync(path.join(ROOT,'data/mysql/mysql'))) return;
  log('mariadb', 'inisialisasi data directory pertama kali...');
  fs.mkdirSync(path.join(ROOT,'data/mysql'), {recursive:true});
  if (WIN) {
    // mariadb-install-db.exe: root tanpa password secara bawaan; --password
    // sengaja tidak diisi supaya sama dengan perilaku Linux Larvagon.
    await run(dbBin('mariadb-install-db'),
      [`--datadir=${fwd(path.join(ROOT,'data/mysql'))}`]);
  } else {
    await run(path.join(APT,'usr/bin/mariadb-install-db'),
      [`--basedir=${APT}/usr`, `--datadir=${ROOT}/data/mysql`,
       '--auth-root-authentication-method=normal', '--skip-test-db', '--user='+DB_USER]);
  }
  log('mariadb', 'data directory siap');
}
async function seedDatabases() {
  const sql = projects().filter(p=>p.db).map(p =>
    `CREATE DATABASE IF NOT EXISTS \`${p.db}\`;
     CREATE TABLE IF NOT EXISTS \`${p.db}\`.pesan (id INT PRIMARY KEY, isi VARCHAR(255));
     INSERT IGNORE INTO \`${p.db}\`.pesan VALUES (1, 'Halo dari MariaDB Larvagon untuk project ${p.folder}!');`
  ).join('\n');
  if (!sql) return;
  await run(dbBin('mariadb'), [...dbConnArgs(), '-e', sql]);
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
// openssl.exe Apache Lounge mencari config default compile-time
// C:\Apache24\conf\openssl.cnf yang tidak ada di instalasi portable.
// Arahkan OPENSSL_CONF ke conf bundle terinstall (bin/win/apache/conf/);
// kalau file itu hilang, buat config minimal sendiri di data/certs/.
function opensslEnv() {
  if (!WIN) return ENV;
  const bundle = path.join(WINBIN, 'apache/conf/openssl.cnf');
  if (fs.existsSync(bundle)) return { ...ENV, OPENSSL_CONF: bundle };
  fs.mkdirSync(CERT_DIR, { recursive:true });
  const own = path.join(CERT_DIR, 'openssl.cnf');
  if (!fs.existsSync(own))
    fs.writeFileSync(own, '[ req ]\ndistinguished_name = dn\nprompt = no\n[ dn ]\n');
  return { ...ENV, OPENSSL_CONF: own };
}
async function ensureCerts() {
  fs.mkdirSync(CERT_DIR, {recursive:true});
  const caKey = path.join(CERT_DIR,'ca.key'), caCrt = path.join(CERT_DIR,'ca.crt');
  if (!fs.existsSync(caKey) || !fs.existsSync(caCrt)) {
    await run(OPENSSL, ['req','-x509','-newkey','rsa:2048','-nodes',
      '-keyout',caKey,'-out',caCrt,'-days','3650','-sha256',
      '-subj','/CN=Larvagon Local CA/O=Larvagon',
      '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign'], opensslEnv());
    if (!WIN) fs.chmodSync(caKey, 0o600);
    log('https','CA lokal Larvagon dibuat di data/certs/ca.crt');
  }
  for (const p of projects()) {
    const key = path.join(CERT_DIR, p.domain+'.key'), crt = path.join(CERT_DIR, p.domain+'.crt');
    if (fs.existsSync(key) && fs.existsSync(crt)) continue;
    const csr = path.join(CERT_DIR, p.domain+'.csr'), ext = path.join(CERT_DIR, p.domain+'.ext');
    await run(OPENSSL, ['req','-newkey','rsa:2048','-nodes','-keyout',key,'-out',csr,
      '-subj','/CN='+p.domain], opensslEnv());
    fs.writeFileSync(ext, `subjectAltName=DNS:${p.domain}\nextendedKeyUsage=serverAuth\n`);
    await run(OPENSSL, ['x509','-req','-in',csr,'-CA',caCrt,'-CAkey',caKey,'-CAcreateserial',
      '-out',crt,'-days','825','-sha256','-extfile',ext], opensslEnv());
    if (!WIN) fs.chmodSync(key, 0o600);
    fs.rmSync(csr,{force:true}); fs.rmSync(ext,{force:true});
    log('https', `sertifikat ${p.domain} diterbitkan`);
  }
}

// ---------- Fase 2: sinkronisasi /etc/hosts ----------
async function syncHosts() {
  let current = '';
  try { current = fs.readFileSync(HOSTS_FILE,'utf8'); } catch {}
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
  if (WIN) {
    // File hosts Windows butuh admin. Gagal = pesan jujur, aplikasi tetap jalan;
    // project tetap bisa dibuka lewat tombol Buka (proxy) di UI.
    try { fs.writeFileSync(HOSTS_FILE, next); }
    catch (e) {
      throw new Error('tidak bisa menulis file hosts Windows (butuh Jalankan sebagai Administrator). ' +
        'Domain .test belum terdaftar; project tetap bisa dibuka dari tombol Buka di UI.');
    }
  } else {
    // butuh izin admin: di lab sudo tanpa password; di komputer user nanti izin admin sekali
    await runInput('sudo', ['-n','tee','/etc/hosts'], next);
  }
  log('hosts', SETTINGS.hostsSync
    ? 'domain .test terdaftar di file hosts: ' + projects().map(p=>p.domain).join(', ')
    : 'blok Larvagon dihapus dari file hosts');
  return { ok:true, msg: SETTINGS.hostsSync ? 'hosts tersinkron' : 'hosts dibersihkan' };
}

async function restartWebIfRunning() {
  for (const n of ['nginx','apache']) if (children[n]) { await stopService(n); await startService(n); }
}

// folder project baru/hilang -> cert + hosts + config otomatis
let lastProjSig = '';
async function watchProjects() {
  const sig = projects().map(p=>p.folder+':'+p.domain+':'+p.server+':'+(p.php||'')+':'+p.type).join('|');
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
  const out = await run(dbBin('mariadb'),
    [...dbConnArgs(),'--batch','--skip-column-names','-e',sql]);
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
  const out = await run(dbBin('mariadb'),
    [...dbConnArgs(),'--batch','-e',finalSql]);
  const lines = out.replace(/\n$/,'').split('\n').filter(l=>l.length);
  if (!lines.length) return { columns:[], rows:[] };
  return { columns:lines[0].split('\t'), rows:lines.slice(1).map(l=>l.split('\t').map(v=>v==='NULL'?null:v)) };
}
async function dbBackup(db) {
  if (!IDENT.test(db)) throw new Error('nama database tidak valid');
  const dir = path.join(ROOT,'data/backup'); fs.mkdirSync(dir,{recursive:true});
  const stamp = new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
  const file = path.join(dir, `${db}-${stamp}.sql`);
  const dump = await run(dbBin('mariadb-dump'),
    [...dbConnArgs(),'--single-transaction',db]);
  fs.writeFileSync(file, dump);
  log('database', `backup ${db} -> data/backup/${path.basename(file)} (${dump.length} byte)`);
  return { ok:true, file:'data/backup/'+path.basename(file), bytes:dump.length };
}


// ---------- Fase 3: FPM per versi + aplikasi Node ----------
function neededPhpVersions() {
  const set = new Set([activePhp()]);
  for (const p of projects()) if (p.type!=='node') set.add(phpOf(p));
  return [...set].filter(phpInstalled);
}
async function startFpm(v) {
  if (fpmChildren[v] && !fpmChildren[v].killed) return { ok:true, msg:'sudah berjalan' };
  genConfigs();
  if (WIN) {
    const pv = PHP_VERSIONS[v];
    if (await portOpen(pv.port)) await waitPort(pv.port, false, 6000);
    if (await portOpen(pv.port))
      return { ok:false, msg:`Port FastCGI PHP ${v} (${pv.port}) sudah dipakai proses lain.` };
    const child = spawn(pv.cgi, ['-b', '127.0.0.1:'+pv.port, '-c', path.join(ROOT,`config/php-${v}.ini`)],
      { env: { ...ENV, PHP_FCGI_CHILDREN:'4', PHP_FCGI_MAX_REQUESTS:'0' },
        cwd: path.dirname(pv.cgi), windowsHide:true });
    fpmChildren[v] = child;
    const lf = fs.createWriteStream(path.join(ROOT,'logs',`php-cgi-${v}.log`), {flags:'a'});
    child.stdout.pipe(lf); child.stderr.pipe(lf);
    child.on('exit', (code,sig) => { log('php', `PHP-CGI ${v} berhenti (code=${code} signal=${sig||'-'})`);
      if (fpmChildren[v]===child) delete fpmChildren[v]; });
    if (await waitPort(pv.port, true, 15000) && fpmChildren[v]) {
      log('php', `PHP-CGI ${pv.version} berjalan (FastCGI 127.0.0.1:${pv.port})`);
      return { ok:true, msg:'berjalan' };
    }
    killTree(child);
    return { ok:false, msg:`PHP-CGI ${v} gagal menyala. Cek logs/php-cgi-${v}.log` };
  }
  const sock = path.join(ROOT,`run/php-fpm-${v}.sock`);
  try { fs.rmSync(sock,{force:true}); } catch {}
  const child = spawn(PHP_VERSIONS[v].fpm,
    ['--fpm-config', path.join(ROOT,`config/php-fpm-${v}.conf`),
     '-c', path.join(ROOT,`config/php-${v}.ini`), '--nodaemonize'],
    { env: ENV, cwd: ROOT });
  fpmChildren[v] = child;
  const lf = fs.createWriteStream(path.join(ROOT,'logs',`php-fpm-${v}.log`), {flags:'a'});
  child.stdout.pipe(lf); child.stderr.pipe(lf);
  child.on('exit', (code,sig) => { log('php', `PHP-FPM ${v} berhenti (code=${code} signal=${sig||'-'})`);
    if (fpmChildren[v]===child) delete fpmChildren[v]; });
  const t0 = Date.now();
  while (Date.now()-t0 < 15000) {
    if (fs.existsSync(sock) && fpmChildren[v]) { log('php',`PHP-FPM ${PHP_VERSIONS[v].version} berjalan (socket php-fpm-${v})`); return {ok:true,msg:'berjalan'}; }
    if (!fpmChildren[v]) break;
    await sleep(250);
  }
  return { ok:false, msg:`PHP-FPM ${v} gagal menyala. Cek logs/php-fpm-${v}.log` };
}
async function stopFpm(v) {
  const child = fpmChildren[v];
  if (!child) return { ok:true, msg:'sudah mati' };
  killTree(child);
  const t0 = Date.now();
  while (fpmChildren[v] && Date.now()-t0 < 8000) await sleep(200);
  if (fpmChildren[v]) { try { child.kill('SIGKILL'); } catch {} await sleep(400); }
  return { ok:true, msg:'mati' };
}
async function ensureFpmForProjects() {
  if (!Object.keys(fpmChildren).length) return; // service PHP mati: jangan nyalakan sendiri
  for (const v of neededPhpVersions()) await startFpm(v);
}
async function switchPhpVersion(v) {
  if (!PHP_VERSIONS[v] || !phpInstalled(v)) return { ok:false, msg:'versi PHP '+v+' belum terpasang' };
  SETTINGS.phpVersion = v; saveSettings(); genConfigs(); writeShims();
  if (Object.keys(fpmChildren).length) { await startFpm(v); await restartWebIfRunning(); }
  log('php', `versi PHP aktif diganti ke ${PHP_VERSIONS[v].version}`);
  return { ok:true, msg:'PHP aktif sekarang '+PHP_VERSIONS[v].version, phpVersion:v };
}
async function setProjectPhp(folder, v) {
  const proj = projects().find(p=>p.folder===folder);
  if (!proj) return { ok:false, msg:'project tidak ditemukan' };
  if (v && (!PHP_VERSIONS[v] || !phpInstalled(v))) return { ok:false, msg:'versi PHP belum terpasang' };
  const file = path.join(ROOT,'www',folder,'larvagon.json');
  let meta = {}; try { meta = JSON.parse(fs.readFileSync(file,'utf8')); } catch {}
  if (v) meta.php = v; else delete meta.php;
  fs.writeFileSync(file, JSON.stringify(meta,null,2)+'\n');
  genConfigs();
  if (Object.keys(fpmChildren).length) { await ensureFpmForProjects(); await restartWebIfRunning(); }
  lastProjSig = projects().map(p=>p.folder+':'+p.domain+':'+p.server+':'+(p.php||'')+':'+p.type).join('|');
  log('php', `project ${folder} memakai PHP ${v ? PHP_VERSIONS[v].version : 'aktif global ('+PHP_VERSIONS[activePhp()].version+')'}`);
  return { ok:true, msg:'PHP project '+folder+' = '+(v||'global') };
}
function startNodeApp(folder) {
  const proj = projects().find(p=>p.folder===folder && p.type==='node');
  if (!proj) return { ok:false, msg:'project Node tidak ditemukan' };
  if (nodeApps[folder] && !nodeApps[folder].killed) return { ok:true, msg:'sudah berjalan' };
  const child = spawn(NODE_EXE, ['server.js'],
    { cwd: path.join(ROOT,'www',folder), env: { ...larvagonEnv(), PORT:String(proj.port) },
      windowsHide:true });
  nodeApps[folder] = child;
  child.on('error', e => { log('node', folder + ' gagal jalan: ' + e.message + ' (Node terpasang? Quick Add di Pengaturan)');
    if (nodeApps[folder]===child) delete nodeApps[folder]; });
  const lf = fs.createWriteStream(path.join(ROOT,'logs',`node-${folder}.log`), {flags:'a'});
  child.stdout.pipe(lf); child.stderr.pipe(lf);
  child.on('exit', (code,sig) => { log('node', `${folder} berhenti (code=${code} signal=${sig||'-'})`);
    if (nodeApps[folder]===child) delete nodeApps[folder]; });
  log('node', `${folder} dinyalakan di port ${proj.port}`);
  return { ok:true, msg:'berjalan di port '+proj.port };
}
async function stopNodeApp(folder) {
  const child = nodeApps[folder];
  if (!child) return { ok:true, msg:'sudah mati' };
  killTree(child); await sleep(600);
  if (nodeApps[folder]) { try { child.kill('SIGKILL'); } catch {} }
  return { ok:true, msg:'mati' };
}

// ---------- Fase 3: terminal web ----------
function runTerminal(folder, command) {
  return new Promise(resolve => {
    const proj = projects().find(p=>p.folder===folder);
    if (!proj) return resolve({ ok:false, msg:'project tidak ditemukan' });
    const cmd = String(command||'').trim();
    if (!cmd) return resolve({ ok:false, msg:'perintah kosong' });
    if (cmd.length > 500) return resolve({ ok:false, msg:'perintah terlalu panjang (maks 500 karakter)' });
    const child = WIN
      ? spawn('cmd.exe', ['/d','/s','/c', cmd],
          { cwd: path.join(ROOT,'www',folder), env: larvagonEnv(), windowsHide:true })
      : spawn('/bin/bash', ['-c', cmd],
          { cwd: path.join(ROOT,'www',folder), env: larvagonEnv() });
    let out = '', done = false;
    const cap = d => { if (out.length < 65536) out += String(d).slice(0, 65536-out.length); };
    child.stdout.on('data', cap); child.stderr.on('data', cap);
    const timer = setTimeout(() => { if (!done) { killTree(child);
      out += '\n[Larvagon] perintah dihentikan: lewat batas 30 detik.'; } }, 30000);
    child.on('error', e => { if (!done) { done=true; clearTimeout(timer);
      resolve({ ok:false, msg:String(e.message||e), output:out }); } });
    child.on('close', code => { if (!done) { done=true; clearTimeout(timer);
      log('terminal', `${folder}$ ${cmd.slice(0,80)} -> exit ${code}`);
      resolve({ ok:true, exitCode:code, output:out || '(tidak ada output)' }); } });
  });
}

// ---------- Fase 3: Quick App ----------
const TEMPLATES = [
  { id:'php', name:'PHP Kosong', stack:'PHP · MariaDB', desc:'index.php + database siap, domain .test + HTTPS otomatis.' },
  { id:'wordpress', name:'WordPress', stack:'PHP · MariaDB', desc:'WordPress terbaru, wp-config terisi database Larvagon.' },
  { id:'laravel', name:'Laravel', stack:'PHP · Composer', desc:'composer create-project laravel/laravel, database MariaDB.' },
  { id:'node', name:'Node.js', stack:'Node · Bun siap', desc:'Server Node kecil di port sendiri, langsung jalan.' },
  { id:'nextjs', name:'Next.js', stack:'Next.js · React', desc:'App Router minimal, npm install otomatis, dev server di port sendiri.' },
];
function phpIndex(name, db) {
  return `<?php
$db = '${db}';
$pesan = '(database belum menjawab)';
try {
    $pdo = new PDO('mysql:host=127.0.0.1;port=${P.mariadb};dbname=' . $db, 'root', '');
    $pesan = $pdo->query('SELECT isi FROM pesan WHERE id=1')->fetchColumn();
} catch (Throwable $e) { $pesan = 'ERROR DB: ' . $e->getMessage(); }
header('Content-Type: text/html; charset=utf-8');
?>
<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${name}.test</title>
<style>body{font-family:system-ui,sans-serif;background:#f4f8f5;color:#16241b;display:grid;place-items:center;min-height:100vh;margin:0}
.card{background:#fff;border:1px solid #e0eae2;border-radius:18px;padding:28px 32px;max-width:560px}
h1{margin:0 0 6px;font-size:24px}.g{color:#15803d;font-weight:800}code{background:#eef4ef;padding:2px 7px;border-radius:6px}</style></head>
<body><div class="card">
<h1>Project <span class="g">${name}</span> jalan!</h1>
<p>Domain: <code><?= htmlspecialchars($_SERVER['HTTP_HOST'] ?? '-') ?></code></p>
<p>Web server: <code><?= htmlspecialchars($_SERVER['SERVER_SOFTWARE'] ?? '-') ?></code></p>
<p>PHP: <code><?= PHP_VERSION ?></code> (dieksekusi PHP Larvagon)</p>
<p>Hasil query MariaDB database <code><?= $db ?></code>:</p>
<p class="g"><?= htmlspecialchars((string)$pesan) ?></p>
</div></body></html>
`;
}
async function quickCreate(name, template, server) {
  name = String(name||'').trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(name))
    return { ok:false, msg:'Nama project: huruf kecil, angka, strip; mulai huruf; 2-31 karakter.' };
  if (!TEMPLATES.find(t=>t.id===template)) return { ok:false, msg:'template tidak dikenal' };
  const dir = path.join(ROOT,'www',name);
  if (fs.existsSync(dir)) return { ok:false, msg:'folder www/'+name+' sudah ada' };
  const srv = server === 'apache' ? 'apache' : 'nginx';
  // template butuh komponennya terpasang (Quick Add di Pengaturan)
  const compOk = id => !setupMod || (setupMod.components().find(c=>c.id===id)||{}).ok;
  if ((template === 'node' || template === 'nextjs') && !compOk('node'))
    return { ok:false, msg:'Node.js belum terpasang — pasang lewat Pengaturan > Quick Add dulu.' };
  if (template === 'laravel' && !compOk('composer'))
    return { ok:false, msg:'Composer belum terpasang — pasang lewat Pengaturan > Quick Add dulu.' };
  if (template !== 'node' && template !== 'nextjs' && !svcInstalled('php'))
    return { ok:false, msg:'PHP belum terpasang — pasang lewat Pengaturan > Quick Add dulu.' };
  const db = name.replace(/-/g,'_');
  log('quickapp', `membuat project ${name} dari template ${template}...`);
  try {
    if (template === 'php') {
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'index.php'), phpIndex(name, db));
      fs.writeFileSync(path.join(dir,'larvagon.json'), JSON.stringify(
        { name, domain:name+'.test', server:srv, stack:'PHP · '+(srv==='apache'?'Apache':'Nginx'), db },null,2)+'\n');
    } else if (template === 'wordpress') {
      const tar = path.join(ROOT,'bin/cache/wordpress-latest.tar.gz');
      if (!fs.existsSync(tar)) return { ok:false, msg:'cache WordPress belum ada di bin/cache' };
      fs.mkdirSync(dir,{recursive:true});
      await run('tar', ['-xzf', tar, '-C', dir, '--strip-components=1']);
      const salt = () => crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(path.join(dir,'wp-config.php'),
`<?php
define( 'DB_NAME', '${db}' );
define( 'DB_USER', 'root' );
define( 'DB_PASSWORD', '' );
define( 'DB_HOST', '127.0.0.1:${P.mariadb}' );
define( 'DB_CHARSET', 'utf8mb4' );
define( 'DB_COLLATE', '' );
define( 'AUTH_KEY', '${salt()}' );
define( 'SECURE_AUTH_KEY', '${salt()}' );
define( 'LOGGED_IN_KEY', '${salt()}' );
define( 'NONCE_KEY', '${salt()}' );
define( 'AUTH_SALT', '${salt()}' );
define( 'SECURE_AUTH_SALT', '${salt()}' );
define( 'LOGGED_IN_SALT', '${salt()}' );
define( 'NONCE_SALT', '${salt()}' );
$table_prefix = 'wp_';
define( 'WP_DEBUG', false );
if ( ! defined( 'ABSPATH' ) ) define( 'ABSPATH', __DIR__ . '/' );
require_once ABSPATH . 'wp-settings.php';
`);
      fs.writeFileSync(path.join(dir,'larvagon.json'), JSON.stringify(
        { name, domain:name+'.test', server:srv, stack:'WordPress · PHP', db },null,2)+'\n');
    } else if (template === 'laravel') {
      fs.mkdirSync(path.join(ROOT,'data/composer-home'),{recursive:true});
      const out = await new Promise((res,rej) => {
        const composerArgs = ['create-project','laravel/laravel',dir,'--no-interaction','--prefer-dist'];
        const c = WIN
          ? spawn('cmd.exe', ['/d','/s','/c', path.join(ROOT,'bin/shims/composer.cmd'), ...composerArgs],
              { env: larvagonEnv(), cwd: ROOT, windowsHide:true })
          : spawn(path.join(ROOT,'bin/shims/composer'), composerArgs,
              { env: larvagonEnv(), cwd: ROOT });
        let o=''; c.stdout.on('data',d=>o+=d); c.stderr.on('data',d=>o+=d);
        const t = setTimeout(()=>{ killTree(c); rej(new Error('composer create-project lewat 10 menit')); }, 600000);
        c.on('error',e=>{clearTimeout(t);rej(e);});
        c.on('close',code=>{clearTimeout(t);
          fs.writeFileSync(path.join(ROOT,'logs',`quickapp-${name}.log`), o);
          code===0?res(o):rej(new Error(o.slice(-800)));});
      });
      log('quickapp', 'composer selesai: ' + out.split('\n').filter(Boolean).slice(-2).join(' | '));
      const envFile = path.join(dir,'.env');
      let env = fs.readFileSync(envFile,'utf8');
      env = env.replace(/^DB_CONNECTION=.*/m,'DB_CONNECTION=mysql')
               .replace(/^#?\s*DB_HOST=.*/m,'DB_HOST=127.0.0.1')
               .replace(/^#?\s*DB_PORT=.*/m,'DB_PORT='+P.mariadb)
               .replace(/^#?\s*DB_DATABASE=.*/m,'DB_DATABASE='+db)
               .replace(/^#?\s*DB_USERNAME=.*/m,'DB_USERNAME=root')
               .replace(/^#?\s*DB_PASSWORD=.*/m,'DB_PASSWORD=')
               .replace(/^APP_URL=.*/m,'APP_URL=http://'+name+'.test');
      fs.writeFileSync(envFile, env);
      fs.writeFileSync(path.join(dir,'larvagon.json'), JSON.stringify(
        { name, domain:name+'.test', server:srv, stack:'Laravel · PHP', db, docroot:'public' },null,2)+'\n');
    } else if (template === 'node') {
      const used = new Set(projects().map(p=>p.port).filter(Boolean));
      let port = 3100; while (used.has(port) || await portOpen(port)) port++;
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'package.json'), JSON.stringify(
        { name, version:'1.0.0', private:true, scripts:{ start:'node server.js' } },null,2)+'\n');
      fs.writeFileSync(path.join(dir,'server.js'),
`const http = require('http');
const port = process.env.PORT || ${port};
http.createServer((req,res) => {
  res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
  res.end('<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${name}</title>' +
    '<style>body{font-family:system-ui,sans-serif;background:#f4f8f5;color:#16241b;display:grid;place-items:center;min-height:100vh;margin:0}' +
    '.card{background:#fff;border:1px solid #e0eae2;border-radius:18px;padding:28px 32px}h1{margin:0 0 6px}.g{color:#15803d;font-weight:800}' +
    'code{background:#eef4ef;padding:2px 7px;border-radius:6px}</style></head><body><div class="card">' +
    '<h1>Project <span class="g">${name}</span> jalan!</h1>' +
    '<p>Node: <code>' + process.version + '</code> di port <code>' + port + '</code> (Larvagon Quick App)</p>' +
    '</div></body></html>');
}).listen(port, '127.0.0.1', () => console.log('${name} jalan di http://127.0.0.1:' + port));
`);
      fs.writeFileSync(path.join(dir,'hello.js'),
`console.log('Halo dari ${name}! Runtime:', typeof Bun !== 'undefined' ? 'Bun ' + Bun.version : 'Node ' + process.version);
`);
      fs.writeFileSync(path.join(dir,'larvagon.json'), JSON.stringify(
        { name, domain:name+'.test', server:'node', stack:'Node.js', type:'node', port },null,2)+'\n');
    } else if (template === 'nextjs') {
      const used = new Set(projects().map(p=>p.port).filter(Boolean));
      let port = 3100; while (used.has(port) || await portOpen(port)) port++;
      fs.mkdirSync(path.join(dir,'app'),{recursive:true});
      fs.writeFileSync(path.join(dir,'package.json'), JSON.stringify(
        { name, version:'1.0.0', private:true,
          scripts:{ dev:'next dev', build:'next build', start:'node server.js' } },null,2)+'\n');
      fs.writeFileSync(path.join(dir,'next.config.mjs'), 'export default {};\n');
      fs.writeFileSync(path.join(dir,'app/layout.js'),
`export const metadata = { title: '${name} — Larvagon' };
export default function RootLayout({ children }) {
  return (<html lang="id"><body style={{fontFamily:'system-ui,sans-serif',background:'#f4f8f5',color:'#16241b',margin:0}}>{children}</body></html>);
}
`);
      fs.writeFileSync(path.join(dir,'app/page.js'),
`export default function Page() {
  return (<main style={{display:'grid',placeItems:'center',minHeight:'100vh'}}>
    <div style={{background:'#fff',border:'1px solid #e0eae2',borderRadius:18,padding:'28px 32px'}}>
      <h1 style={{margin:'0 0 6px'}}>Project <span style={{color:'#15803d'}}>${name}</span> jalan!</h1>
      <p>Next.js App Router di port <code>${port}</code> (Larvagon Quick App)</p>
    </div></main>);
}
`);
      fs.writeFileSync(path.join(dir,'server.js'),
`const { createServer } = require('http');
const { parse } = require('url');
const next = require('next');
const port = parseInt(process.env.PORT || '${port}', 10);
const app = next({ dev: process.env.NODE_ENV !== 'production' });
const handle = app.getRequestHandler();
app.prepare().then(() => {
  createServer((req, res) => handle(req, res, parse(req.url, true)))
    .listen(port, '127.0.0.1', () => console.log('${name} (Next.js) jalan di http://127.0.0.1:' + port));
});
`);
      // npm install next+react pakai Node portable Larvagon (registry npm)
      const npmCli = WIN ? path.join(ROOT,'bin/node/node_modules/npm/bin/npm-cli.js')
                         : path.join(ROOT,'bin/node/lib/node_modules/npm/bin/npm-cli.js');
      const out = await new Promise((res,rej) => {
        const c = spawn(NODE_EXE, [npmCli,'install','--no-audit','--no-fund','next','react','react-dom'],
          { cwd: dir, env: larvagonEnv(), windowsHide:true });
        let o=''; c.stdout.on('data',d=>o+=d); c.stderr.on('data',d=>o+=d);
        const t = setTimeout(()=>{ killTree(c); rej(new Error('npm install Next.js lewat 10 menit')); }, 600000);
        c.on('error',e=>{clearTimeout(t);rej(e);});
        c.on('close',code=>{clearTimeout(t);
          fs.mkdirSync(path.join(ROOT,'logs'),{recursive:true});
          fs.writeFileSync(path.join(ROOT,'logs',`quickapp-${name}.log`), o);
          code===0?res(o):rej(new Error(o.slice(-800)));});
      });
      log('quickapp', 'npm install Next.js selesai: ' + out.split('\n').filter(Boolean).slice(-2).join(' | '));
      fs.writeFileSync(path.join(dir,'larvagon.json'), JSON.stringify(
        { name, domain:name+'.test', server:'node', stack:'Next.js · React', type:'node', port },null,2)+'\n');
    }
  } catch (e) {
    log('quickapp', 'gagal membuat '+name+': '+(e.message||e));
    try { fs.rmSync(dir,{recursive:true,force:true}); } catch {}
    return { ok:false, msg:'Gagal membuat project (folder parsial dibersihkan, detail di logs/quickapp-'+name+'.log): '+String(e.message||e).slice(-400) };
  }
  // sinkronisasi Fase 2: cert + hosts + config + database
  try {
    await ensureCerts();
    if (SETTINGS.hostsSync) await syncHosts();
    genConfigs();
    if (children.mariadb && template!=='node' && template!=='nextjs') { try { await seedDatabases(); } catch(e) { log('quickapp','seed DB gagal: '+(e.message||e)); } }
    await ensureFpmForProjects();
    await restartWebIfRunning();
    if (template==='laravel' && children.mariadb) {
      try { await runTerminal(name, 'php artisan migrate --force'); } catch {}
    }
    if (template==='node' || template==='nextjs') { startNodeApp(name); await sleep(template==='nextjs'?4000:800); }
  } catch (e) { log('quickapp','sinkronisasi sesudah buat gagal: '+(e.message||e)); }
  lastProjSig = projects().map(p=>p.folder+':'+p.domain+':'+p.server+':'+(p.php||'')+':'+p.type).join('|');
  const proj = projects().find(p=>p.folder===name);
  log('quickapp', `project ${name} siap: ${proj ? proj.httpUrl : ''}`);
  return { ok:true, msg:'Project '+name+' siap', project:proj };
}

async function startService(name) {
  const svc = SERVICES[name];
  if (!svcInstalled(name)) {
    const msg = svc.label + ' belum terpasang — pasang lewat Pengaturan > Quick Add, lalu Start All lagi.';
    errors[name] = msg; log(name, msg);
    return { ok:false, skipped:true, msg };
  }
  delete errors[name];
  if (name === 'php') {
    delete errors[name]; genConfigs(); writeShims();
    for (const v of neededPhpVersions()) {
      const r = await startFpm(v);
      if (!r.ok) { errors[name] = r.msg; return r; }
    }
    return { ok:true, msg:'berjalan' };
  }
  if (children[name] && !children[name].killed) return { ok:true, msg:'sudah berjalan' };
  delete errors[name];
  genConfigs();
  if (svc.port && await portOpen(svc.port)) await waitPort(svc.port, false, 6000);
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
  const child = spawn(cmd, args, { env: ENV, cwd: ROOT, windowsHide:true });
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
  else { await sleep(1200); up = !!children[name]; }
  if (!up) {
    errors[name] = `${svc.label} gagal menyala. Cek logs/${name}.log`;
    log(name, errors[name]);
    killTree(child);
    return { ok:false, msg:errors[name] };
  }
  log(name, svc.port ? `berjalan di port ${svc.port}` : 'berjalan');
  if (name === 'mariadb') { try { await seedDatabases(); } catch(e) { log('mariadb','seed gagal: '+(e.message||e)); } }
  return { ok:true, msg:'berjalan' };
}

async function stopService(name) {
  if (name === 'php') {
    for (const v of Object.keys(fpmChildren)) await stopFpm(v);
    return { ok:true, msg:'mati' };
  }
  const child = children[name];
  if (!child) return { ok:true, msg:'sudah mati' };
  log(name, 'mematikan...');
  killTree(child);
  const t0 = Date.now();
  while (children[name] && Date.now()-t0 < 8000) await sleep(200);
  if (children[name]) { try { child.kill('SIGKILL'); } catch {} await sleep(500); }
  return { ok:true, msg:'mati' };
}

async function status() {
  const svcs = {};
  for (const name of ORDER) {
    const svc = SERVICES[name];
    const alive = name==='php' ? Object.keys(fpmChildren).length>0 : !!children[name];
    const answering = svc.port ? await portOpen(svc.port)
      : WIN ? alive && await portOpen(PHP_VERSIONS[activePhp()].port)
            : fs.existsSync(path.join(ROOT,`run/php-fpm-${activePhp()}.sock`)) && alive;
    svcs[name] = { label:svc.label,
      version: name==='php' ? PHP_VERSIONS[activePhp()].version : svc.version,
      port:svc.port, size:svc.size,
      running: alive && answering, alive, answering, error: errors[name] || null,
      installed: svcInstalled(name), component: svcComponentId(name),
      pid: name==='php' ? (fpmChildren[activePhp()] ? fpmChildren[activePhp()].pid : null)
                        : (alive ? children[name].pid : null) };
  }
  const registered = hostsBlockDomains();
  return { services: svcs, projects: projects(), logs: logBuf.slice(-40),
    settings: SETTINGS,
    hosts: { enabled: !!SETTINGS.hostsSync, registered: registered || [], blockPresent: registered !== null },
    https: { enabled: !!SETTINGS.https, caExists: fs.existsSync(path.join(CERT_DIR,'ca.crt')),
             nginxPort: P.nginxHttps, apachePort: P.apacheHttps },
    phpVersion: activePhp(),
    phpVersions: Object.entries(PHP_VERSIONS).map(([v,pv]) => ({
      id:v, version:pv.version, installed:phpInstalled(v), active:v===activePhp(),
      running:!!fpmChildren[v] })),
    runtimes: {
      node: { version:(CFG.versions&&CFG.versions.node)||'-', installed:fs.existsSync(NODE_EXE) },
      bun: { version:(CFG.versions&&CFG.versions.bun)||'-',
             installed:fs.existsSync(path.join(ROOT, WIN ? 'bin/bun/bun.exe' : 'bin/bun/bun')) },
      composer: { version:(CFG.versions&&CFG.versions.composer)||'-', installed:fs.existsSync(path.join(ROOT,'bin/composer/composer.phar')) } },
    templates: TEMPLATES,
    appVersion: APP_VERSION,
    setup: setupMod ? setupMod.setupStatus() : null,
    ports: P, ramMB: Math.round(process.memoryUsage().rss/1048576),
    binaryMB: CFG.binaryMB,
    downloadMB: setupMod ? Math.round(setupMod.components().filter(c=>c.ok).reduce((a,c)=>a+c.sizeMB,0)) : CFG.downloadMB };
}

// ---------- Fase 4: cek update (GitHub Releases) ----------
function checkUpdate() {
  return new Promise(res => {
    const https = require('https');
    const req = https.get('https://api.github.com/repos/reyzzprjkt/larvagon/releases/latest',
      { headers: { 'User-Agent': 'Larvagon/' + APP_VERSION, Accept: 'application/vnd.github+json' } }, r => {
        let d = ''; r.on('data', c => d += c); r.on('end', () => {
          if (r.statusCode === 404)
            return res({ ok:true, update:false, version:APP_VERSION,
              msg:'Belum ada release publik (repo masih private). Updater berfungsi penuh setelah release pertama diterbitkan.' });
          if (r.statusCode !== 200)
            return res({ ok:false, version:APP_VERSION, msg:'GitHub menjawab HTTP ' + r.statusCode });
          try {
            const rel = JSON.parse(d);
            const latest = String(rel.tag_name || '').replace(/^v/, '');
            const newer = latest && latest !== APP_VERSION;
            res({ ok:true, update:newer, version:APP_VERSION, latest,
                  msg: newer ? 'Versi baru tersedia: ' + latest : 'Sudah versi terbaru (' + APP_VERSION + ').' });
          } catch { res({ ok:false, version:APP_VERSION, msg:'respons GitHub tidak terbaca' }); }
        });
      });
    req.on('error', e => res({ ok:false, version:APP_VERSION, msg:'tidak terjangkau: ' + e.message }));
    req.setTimeout(8000, () => req.destroy(new Error('timeout')));
  });
}

// ---------- HTTP UI + API ----------
function readBody(req) {
  return new Promise(res => { let d=''; req.on('data',c=>d+=c);
    req.on('end',()=>{ try { res(JSON.parse(d||'{}')); } catch { res({}); } }); });
}
// ui.html hilang/salah path tidak boleh membunuh core sebelum listen:
// sajikan halaman darurat yang menyebut path yang dicari (bukti di layar).
const UI = (() => {
  for (const f of [path.join(ROOT,'ui.html'), path.join(RES,'ui.html')]) {
    try { const html = fs.readFileSync(f, 'utf8'); bootLog('ui.html dari ' + f); return html; } catch {}
  }
  bootLog(`ui.html TIDAK DITEMUKAN di ROOT=${ROOT} RES=${RES}`);
  return '<!doctype html><html lang="id"><meta charset="utf-8"><title>Larvagon</title>' +
    '<body style="font-family:system-ui;background:#0d2818;color:#eafff1;padding:2em">' +
    '<h1>🐛 Larvagon core jalan, ui.html tidak ditemukan</h1><p>ROOT=' + ROOT +
    '<br>RES=' + RES + '</p><p>Cek logs/core-boot.log di folder data Larvagon.</p></body></html>';
})();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (o, code=200) => { res.writeHead(code, {'Content-Type':'application/json'}); res.end(JSON.stringify(o)); };
  try {
    if (url.pathname === '/') { res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}); return res.end(UI); }
    if (url.pathname === '/logo.png') { res.writeHead(200, {'Content-Type':'image/png'}); return res.end(fs.readFileSync(fs.existsSync(path.join(ROOT,'logo.png')) ? path.join(ROOT,'logo.png') : path.join(RES,'logo.png'))); }
    if (url.pathname === '/api/status') return json(await status());
    if (url.pathname === '/api/setup/status')
      return json(setupMod ? setupMod.setupStatus() : { complete:false, components:[], error:'setup.js tidak ditemukan' });
    if (url.pathname === '/api/update/check') return json(await checkUpdate());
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
      if (action === 'setup' && name === 'run') {
        if (!setupMod) return json({ ok:false, msg:'setup.js tidak ditemukan' });
        if (setupMod.setupStatus().running) return json({ ok:false, msg:'setup sedang berjalan' });
        const body = await readBody(req);
        const opts = Array.isArray(body.components) ? { components: body.components }
          : { profile: body.profile };
        setupMod.runSetup(opts).then(r => { log('setup', r.ok ? 'setup selesai' : 'setup gagal: ' + r.msg);
          if (r.ok) { genConfigs(); writeShims(); } });
        return json({ ok:true, msg:'setup dimulai' });
      }
      if (action === 'components' && (name === 'install' || name === 'remove')) {
        if (!setupMod) return json({ ok:false, msg:'setup.js tidak ditemukan' });
        const body = await readBody(req);
        const id = String(body.id || '');
        if (name === 'install') {
          if (setupMod.setupStatus().running) return json({ ok:false, msg:'setup sedang berjalan' });
          setupMod.runSetup({ components: [id] }).then(r => {
            log('setup', r.ok ? 'komponen ' + id + ' terpasang' : 'pasang ' + id + ' gagal: ' + r.msg);
            if (r.ok) { genConfigs(); writeShims(); } });
          return json({ ok:true, msg:'memasang ' + id + '...' });
        }
        // hapus: matikan service terkait dulu supaya file tidak terkunci
        const svcOf = { mariadb:'mariadb', nginx:'nginx', apache:'apache' }[id];
        if (svcOf && children[svcOf]) await stopService(svcOf);
        if (id === 'php-8.4' || id === 'php-8.3') await stopFpm(id.slice(4));
        if (id === 'node') for (const f of Object.keys(nodeApps)) await stopNodeApp(f);
        const r = setupMod.removeComponent(id);
        if (r.ok) { genConfigs(); writeShims(); }
        return json(r);
      }
      if (action === 'start' && SERVICES[name]) return json(await startService(name));
      if (action === 'stop' && SERVICES[name]) return json(await stopService(name));
      if (action === 'start-all') { const r={}; for (const n of ORDER) r[n]=await startService(n);
        const skipped = ORDER.filter(n=>r[n].skipped);
        if (skipped.length) log('larvagon', 'Start All melewati yang belum terpasang: ' + skipped.join(', ') + ' (pasang lewat Pengaturan > Quick Add)');
        for (const p of projects()) if (p.type==='node') r['node:'+p.folder] = fs.existsSync(NODE_EXE) ? startNodeApp(p.folder) : { ok:false, skipped:true, msg:'Node.js belum terpasang — pasang lewat Pengaturan > Quick Add.' };
        return json(r); }
      if (action === 'stop-all') { const r={}; for (const f of Object.keys(nodeApps)) await stopNodeApp(f); for (const n of [...ORDER].reverse()) r[n]=await stopService(n); return json(r); }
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
      if (action === 'php' && name === 'version') {
        const body = await readBody(req);
        return json(await switchPhpVersion(String(body.version||'')));
      }
      if (action === 'project' && name === 'php') {
        const body = await readBody(req);
        return json(await setProjectPhp(String(body.folder||''), body.version ? String(body.version) : null));
      }
      if (action === 'terminal') {
        const body = await readBody(req);
        return json(await runTerminal(String(body.project||''), body.command));
      }
      if (action === 'quickapp') {
        const body = await readBody(req);
        return json(await quickCreate(body.name, body.template, body.server));
      }
      if (action === 'node' && (name==='start' || name==='stop')) {
        const body = await readBody(req);
        return json(name==='start' ? startNodeApp(String(body.folder||''))
                                   : await stopNodeApp(String(body.folder||'')));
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
      const port = p.type==='node' ? p.port : (p.server === 'apache' ? P.apache : P.nginx);
      const proxy = http.request({ host:'127.0.0.1', port, path:'/', headers:{ Host:p.type==='node' ? '127.0.0.1' : p.domain } }, pr => {
        res.writeHead(pr.statusCode, {'Content-Type': pr.headers['content-type']||'text/html; charset=utf-8'});
        pr.pipe(res);
      });
      proxy.on('error', e => { res.writeHead(502); res.end('Service '+p.server+' belum menyala: '+e.message); });
      return proxy.end();
    }
    res.writeHead(404); res.end('tidak ditemukan');
  } catch (e) { json({ ok:false, msg:String(e.message||e) }, 500); }
});
if (process.argv.includes('--setup')) {
  if (!setupMod) { console.error('setup.js tidak ditemukan'); process.exit(1); }
  const prof = (process.argv.find(a=>a.startsWith('--profile='))||'').split('=')[1];
  setupMod.runSetup({ profile: prof }).then(r => process.exit(r.ok ? 0 : 1));
} else {
  server.on('error', e => bootLog('SERVER ERROR: ' + (e && e.stack || e)));
  server.listen(P.ui, '127.0.0.1', async () => {
  log('larvagon', `UI berjalan di http://127.0.0.1:${P.ui}`);
  try { await ensureCerts(); } catch(e) { log('https','gagal membuat sertifikat: '+(e.message||e)); }
  genConfigs(); writeShims();
  if (SETTINGS.hostsSync) {
    try { await syncHosts(); } catch(e) { log('hosts','sinkronisasi hosts gagal (butuh izin admin/sudo): '+(e.message||e)); }
  }
  lastProjSig = projects().map(p=>p.folder+':'+p.domain+':'+p.server+':'+(p.php||'')+':'+p.type).join('|');
  setInterval(watchProjects, 3000);
  // Flavor Full: langsung setup semua komponen saat pertama jalan.
  // Flavor Lite: user memilih profil/komponen di Pengaturan.
  if (setupMod && setupMod.FLAVOR === 'full' && !setupMod.setupStatus().allComplete) {
    log('setup', 'flavor Full: memasang semua komponen...');
    setupMod.runSetup({ profile:'full' }).then(r => {
      log('setup', r.ok ? 'setup Full selesai' : 'setup Full gagal: ' + r.msg);
      if (r.ok) { genConfigs(); writeShims(); } });
  }
  if (process.argv.includes('--start-all')) {
    for (const n of ORDER) await startService(n);
    for (const p of projects()) if (p.type==='node') startNodeApp(p.folder);
    log('larvagon', 'Start All selesai');
  }
  });
}
process.on('SIGTERM', async () => { for (const f of Object.keys(nodeApps)) await stopNodeApp(f); for (const n of [...ORDER].reverse()) await stopService(n); process.exit(0); });
process.on('SIGINT', async () => { for (const f of Object.keys(nodeApps)) await stopNodeApp(f); for (const n of [...ORDER].reverse()) await stopService(n); process.exit(0); });
