const http = require('http');
const fs = require('fs');
const path = require('path');
const { lookup } = require('./lib/dictcc');
const { findExample } = require('./lib/sentences');

const PORT = 3000;
const ROOT = __dirname;
const PROGRESS_FILE = path.join(ROOT, 'progress.json');
const WORDS_FILE = path.join(ROOT, 'words.json');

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

// words.json is the durable store; keep it in memory and write it back on change.
// Mutation + write happen synchronously within a handler, so concurrent requests
// can't interleave and lose updates.
const words = JSON.parse(fs.readFileSync(WORDS_FILE, 'utf8'));
const wordById = new Map(words.map((w) => [w.id, w]));

function saveWords() {
  fs.writeFileSync(WORDS_FILE, JSON.stringify(words, null, 2));
}

// Serialize dict.cc lookups so concurrent quiz requests stay polite.
let lookupChain = Promise.resolve();
function queueLookup(sv) {
  lookupChain = lookupChain.then(
    async () => (await lookup(sv)) || { de: null, pos: null, svForms: null }
  );
  return lookupChain;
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

  // Example sentence (Tatoeba). Returns the word's cached sentence if present,
  // else looks one up, persists it onto the word, and returns it. null = no match.
  if (req.method === 'GET' && req.url.startsWith('/api/example')) {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const word = wordById.get(Number(params.get('id')));
    if (!word) {
      res.writeHead(404);
      res.end('Unknown id');
      return;
    }
    if (word.example === undefined) {
      word.example = findExample(word); // string or null = "checked, no match"
      saveWords();
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: word.id, example: word.example }));
    return;
  }

  // Look up a word on dict.cc. With ?id=, persist the result onto that word.
  if (req.method === 'GET' && req.url.startsWith('/api/translate')) {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const sv = params.get('sv');
    if (!sv) {
      res.writeHead(400);
      res.end('Missing sv');
      return;
    }
    try {
      const data = await queueLookup(sv.toLowerCase());
      const id = params.get('id');
      if (id !== null) {
        const word = wordById.get(Number(id));
        if (word) {
          if (data.de) word.de = data.de; // keep existing translation if none found
          word.svForms = data.svForms; // string or null = "checked, no forms"
          word.pos = data.pos;
          saveWords();
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ sv, ...data }));
    } catch {
      res.writeHead(502);
      res.end('Lookup failed');
    }
    return;
  }

  // Add a new word to the store.
  if (req.method === 'POST' && req.url === '/api/words') {
    const body = await readBody(req);
    try {
      const { sv, de, svForms, pos } = JSON.parse(body);
      if (!sv || !de) {
        res.writeHead(400);
        res.end('sv and de required');
        return;
      }
      const id = words.reduce((max, w) => Math.max(max, w.id), -1) + 1;
      const word = { id, sv: String(sv), de: String(de), rank: null };
      if (svForms) {
        word.svForms = String(svForms);
        word.pos = pos || null;
      }
      words.push(word);
      wordById.set(id, word);
      saveWords();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(word));
    } catch {
      res.writeHead(400);
      res.end('Bad JSON');
    }
    return;
  }

  // Correct an existing word's fields.
  if (req.method === 'PATCH' && req.url === '/api/words') {
    const body = await readBody(req);
    try {
      const { id, de, svForms, pos } = JSON.parse(body);
      const word = wordById.get(Number(id));
      if (!word) {
        res.writeHead(404);
        res.end('Unknown id');
        return;
      }
      if (de !== undefined) word.de = String(de);
      if (svForms !== undefined) word.svForms = svForms ? String(svForms) : null;
      if (pos !== undefined) word.pos = pos;
      saveWords();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(word));
    } catch {
      res.writeHead(400);
      res.end('Bad JSON');
    }
    return;
  }

  // Delete a word from the store.
  if (req.method === 'DELETE' && req.url === '/api/words') {
    const body = await readBody(req);
    try {
      const { id } = JSON.parse(body);
      const word = wordById.get(Number(id));
      if (!word) {
        res.writeHead(404);
        res.end('Unknown id');
        return;
      }
      words.splice(words.indexOf(word), 1);
      wordById.delete(Number(id));
      saveWords();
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
