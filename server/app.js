import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { json } from 'node:stream/consumers';
import { recordBatch } from './batches.js';
import { RuleError } from './db.js';
import { recallCsv, tidyCode, trace } from './trace.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

// Reads the built front end once. Only these exact paths can be served, so "../" tricks find nothing.
function loadFiles(folder) {
  const files = new Map();
  if (!existsSync(folder)) return files;
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    const url = path.slice(join(folder).length).replaceAll('\\', '/');
    files.set(url, { type: TYPES[extname(path)] ?? 'application/octet-stream', body: readFileSync(path) });
  }
  files.set('/', files.get('/index.html'));
  return files;
}

async function readJson(req) {
  // Asking for this type also stops other websites from posting here with a plain form.
  if (!req.headers['content-type']?.startsWith('application/json')) throw new RuleError('Send JSON.', 415);
  // Node never reads more than the stated length, so checking the length first is enough.
  if (!(Number(req.headers['content-length']) <= 100_000)) throw new RuleError('The request is too large.', 413);
  try {
    return await json(req);
  } catch {
    throw new RuleError('The request is not valid JSON.', 400);
  }
}

export function createApp(db, folder = 'dist') {
  const files = loadFiles(folder);

  return createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, {
        'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      });
      res.end(body);
    };
    const sendJson = (status, data) => send(status, JSON.stringify(data), { 'Content-Type': 'application/json' });

    try {
      const url = new URL(`http://localhost${req.url}`);
      const code = url.searchParams.get('code');
      switch (`${req.method} ${url.pathname}`) {
        case 'GET /api/items':
          return sendJson(200, db.prepare('SELECT * FROM items ORDER BY code').all());
        case 'GET /api/trace':
          return sendJson(200, trace(db, code, url.searchParams.get('direction') ?? 'forward'));
        case 'GET /api/recall.csv':
          return send(200, recallCsv(db, code), {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="recall-${tidyCode(code)}.csv"`,
          });
        case 'POST /api/batches':
          return sendJson(201, recordBatch(db, await readJson(req)));
      }
      const file = req.method === 'GET' && files.get(url.pathname);
      if (file) return send(200, file.body, { 'Content-Type': file.type });
      sendJson(404, { error: 'Not found.' });
    } catch (error) {
      if (error instanceof RuleError) return sendJson(error.status, { error: error.message });
      console.error(error);
      sendJson(500, { error: 'Something went wrong on the server.' });
    }
  });
}
