const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;
const ROOT = __dirname;
const PROGRESS_FILE = path.join(ROOT, 'progress.json');

const MIME = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
};

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => resolve(body));
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (req.method === 'GET' && req.url === '/api/progress') {
    if (!fs.existsSync(PROGRESS_FILE)) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ bins: {}, mastered: [] }));
      return;
    }
    serveFile(res, PROGRESS_FILE);
    return;
  }

  if (req.method === 'POST' && req.url === '/api/progress') {
    const body = await readBody(req);
    try {
      JSON.parse(body); // validate
      fs.writeFileSync(PROGRESS_FILE, body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    } catch {
      res.writeHead(400);
      res.end('Bad JSON');
    }
    return;
  }

  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(ROOT, filePath.split('?')[0]);
  serveFile(res, filePath);
});

server.listen(PORT, () => {
  console.log(`Starry Wall running at http://localhost:${PORT}`);
});
