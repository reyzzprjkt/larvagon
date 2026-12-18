const http = require('http');
const port = process.env.PORT || 3100;
http.createServer((req,res) => {
  res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
  res.end('<!doctype html><html lang="id"><head><meta charset="utf-8"><title>qnode</title>' +
    '<style>body{font-family:system-ui,sans-serif;background:#f4f8f5;color:#16241b;display:grid;place-items:center;min-height:100vh;margin:0}' +
    '.card{background:#fff;border:1px solid #e0eae2;border-radius:18px;padding:28px 32px}h1{margin:0 0 6px}.g{color:#15803d;font-weight:800}' +
    'code{background:#eef4ef;padding:2px 7px;border-radius:6px}</style></head><body><div class="card">' +
    '<h1>Project <span class="g">qnode</span> jalan!</h1>' +
    '<p>Node: <code>' + process.version + '</code> di port <code>' + port + '</code> (Larvagon Quick App)</p>' +
    '</div></body></html>');
}).listen(port, '127.0.0.1', () => console.log('qnode jalan di http://127.0.0.1:' + port));
