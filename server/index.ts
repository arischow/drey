import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { buildExport } from '../shared/export.ts';
import type { Program } from '../shared/types.ts';
import { seed } from './seed.ts';
import { HttpError, localDate, Store } from './store.ts';

const root = resolve(import.meta.dirname, '..');
const dataFolder = resolve(process.env.DREY_DATA ?? join(root, 'data'));
const port = Number(process.env.PORT ?? 4417);
const dev = process.argv.includes('--dev');
const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);

const store = new Store(dataFolder);
if (store.isNew && !process.env.DREY_EMPTY) seed(store);

/** What the app of an AI assistant has to run. In the Mac app, that's a single file with its packages in it (mac/build.sh). */
function assistantProgram(): Program {
  const script = ['mcp.js', 'mcp.ts'].map((file) => join(import.meta.dirname, file)).find((file) => existsSync(file))!;
  return { command: process.execPath, args: ['--disable-warning=ExperimentalWarning', script], env: { DREY_DATA: dataFolder } };
}

async function readJson(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 20_000_000) throw new HttpError(413, 'Too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const [resource, itemId, action] = url.pathname.split('/').slice(2).map(decodeURIComponent);
  const method = req.method ?? 'GET';
  const body = method === 'GET' ? undefined : await readJson(req);
  const send = (value: unknown = {}) => {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value ?? {}));
  };

  switch (`${method} ${resource}${itemId ? '/:id' : ''}${action ? `/${action}` : ''}`) {
    case 'GET cards': return send(store.searchCards(url.searchParams.get('q') ?? '', Number(url.searchParams.get('text')) || 0));
    case 'POST cards': return send(store.createCard(body));
    case 'GET cards/:id': return send(store.card(itemId));
    case 'GET cards/:id/boards': return send(store.boardsWith(itemId));
    case 'GET cards/:id/links': return send(store.linksTo(itemId));
    case 'PATCH cards/:id': return send(store.updateCard(itemId, body));
    case 'DELETE cards/:id': return send(store.deleteCard(itemId));
    case 'DELETE empty-cards': return send(store.deleteEmptyCards());
    case 'GET links': return send(store.linkedCards());
    case 'GET boards': return send(store.boards());
    case 'POST boards': return send(store.createBoard(body));
    case 'GET boards/:id': return send(store.boardContents(itemId));
    case 'PATCH boards/:id': return send(store.renameBoard(itemId, body));
    case 'PUT boards/:id/layout': return send(store.saveLayout(itemId, body));
    case 'DELETE boards/:id': return send(store.deleteBoard(itemId));
    case 'GET version': return send(store.version());
    case 'GET trash': return send(store.trash());
    case 'DELETE trash': return send(store.deleteForGood(body));
    case 'POST trash/:id/restore': return send(store.restore(body.kind, itemId));
    case 'GET assistant': return send(assistantProgram());
    case 'GET backups': return send(store.backups());
    case 'POST backups': store.backupNow(); return send(store.backups());
    case 'GET export': {
      const files = Object.entries(buildExport(store.exportData(), store.findTitle));
      const zip = zipSync(Object.fromEntries(files.map(([path, content]) => [path, strToU8(content)])));
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="drey-export-${localDate(new Date())}.zip"`,
      });
      return res.end(zip);
    }
  }
  throw new HttpError(404, 'Not found');
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json',
};

// Read once, when the server starts. A newer Mac app can be installed over this one while it's open,
// and the page has to stay the one that belongs to this server.
const dist = join(root, 'dist');
const page = new Map(dev || !existsSync(dist) ? [] : readdirSync(dist, { recursive: true, encoding: 'utf8' })
  .filter((file) => extname(file)).map((file) => [file, readFileSync(join(dist, file))]));

function staticFile(res: ServerResponse, url: URL) {
  const path = decodeURIComponent(url.pathname).slice(1);
  const file = extname(path) ? path : 'index.html';
  const content = page.get(file);
  if (!content) throw new HttpError(404, 'Not found');
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': file.startsWith('assets/') ? 'max-age=31536000, immutable' : 'no-cache',
    // The page may only talk to this server, so notes can't leave the computer.
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(content);
}

const server = createServer(async (req, res) => {
  try {
    // Only this computer's own page may use the API, not other websites open in the same browser.
    if (!allowedHosts.has(req.headers.host ?? '')) throw new HttpError(403, 'Forbidden');
    const { origin } = req.headers;
    if (origin && !allowedHosts.has(origin.replace(/^http:\/\//, ''))) throw new HttpError(403, 'Forbidden');
    const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else if (vite) vite.middlewares(req, res);
    else staticFile(res, url);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : error instanceof URIError ? 400 : 500;
    if (status === 500) console.error(error);
    if (res.headersSent) return void res.end();
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong' : (error as Error).message }));
  }
});

const vite = dev
  ? await (await import('vite')).createServer({ root, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' })
  : undefined;

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. drey may already be running at http://localhost:${port}`
    : error.message);
  process.exit(1);
});

const backup = () => {
  try { store.backupIfDue(); } catch (error) { console.error('Backup failed:', error); }
};

server.listen(port, '127.0.0.1', () => {
  backup();
  setInterval(backup, 60 * 60 * 1000).unref();
  console.log(`drey is running at http://localhost:${port}\nYour data is in ${dataFolder}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.closeAllConnections();
    server.close(() => { store.close(); process.exit(0); });
  });
}
