<?php
$db = 'warung';
$pesan = '(database belum menjawab)';
try {
    $pdo = new PDO('mysql:host=127.0.0.1;port=3306;dbname=' . $db, 'root', '');
    $pesan = $pdo->query('SELECT isi FROM pesan WHERE id=1')->fetchColumn();
} catch (Throwable $e) { $pesan = 'ERROR DB: ' . $e->getMessage(); }
header('Content-Type: text/html; charset=utf-8');
?>
<!doctype html><html lang="id"><head><meta charset="utf-8"><title><?= htmlspecialchars($_SERVER['HTTP_HOST'] ?? 'warung.test') ?></title>
<style>body{font-family:system-ui,sans-serif;background:#f4f8f5;color:#16241b;display:grid;place-items:center;min-height:100vh;margin:0}
.card{background:#fff;border:1px solid #e0eae2;border-radius:18px;padding:28px 32px;max-width:560px}
h1{margin:0 0 6px;font-size:24px}.g{color:#15803d;font-weight:800}code{background:#eef4ef;padding:2px 7px;border-radius:6px}</style></head>
<body><div class="card">
<h1>Project <span class="g">warung</span> jalan!</h1>
<p>Domain: <code><?= htmlspecialchars($_SERVER['HTTP_HOST'] ?? '-') ?></code></p>
<p>Web server: <code><?= htmlspecialchars($_SERVER['SERVER_SOFTWARE'] ?? '-') ?></code></p>
<p>PHP: <code><?= PHP_VERSION ?></code> (dieksekusi PHP-FPM Larvagon)</p>
<p>Hasil query MariaDB database <code><?= $db ?></code>:</p>
<p class="g"><?= htmlspecialchars((string)$pesan) ?></p>
</div></body></html>
