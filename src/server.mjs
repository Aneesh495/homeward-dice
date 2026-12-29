import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { RoomStore } from './rooms.mjs';
import { GameError, requireGame } from './rules.mjs';

const types = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', svg: 'image/svg+xml'
};
const browserModules = new Set(['board', 'rules', 'engine', 'puzzles', 'bots', 'exact', 'finite-exact']);
const webFiles = new Set(['index.html', 'app.mjs', 'view.mjs', 'worker.mjs', 'style.css', 'favicon.svg']);
const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'"
};

function json(response, status, value) {
  response.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

async function input(request) {
  requireGame(request.headers['content-type'] === 'application/json', 'content_type', 'Send a JSON body.', 415);
  const length = Number(request.headers['content-length']);
  requireGame(Number.isFinite(length) && length > 0 && length <= 8192,
    'body_size', 'A JSON body of at most 8192 bytes is required.', 413);
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    requireGame(size <= 8192, 'body_size', 'Request exceeds the maximum body size.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new GameError('invalid_json', 'Expected valid JSON.'); }
}

export function createApp(directory, options = {}) {
  const store = new RoomStore(directory, options);
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://local');
      const { pathname } = url;
      const credential = request.headers.authorization?.match(/^Bearer ([0-9a-f]{48})$/)?.[1] ?? '';
      if (request.method === 'POST') {
        const origin = request.headers.origin;
        requireGame(!origin || new URL(origin).host === request.headers.host,
          'cross_origin', 'Commands must come from the room origin.', 403);
      }
      if (pathname === '/api/rooms' && request.method === 'POST') {
        json(response, 201, store.create(await input(request)));
        return;
      }
      const route = pathname.match(/^\/api\/rooms\/([a-f0-9]{24})(?:\/(command|export|compare|exact))?$/);
      if (route) {
        const [, id, command] = route;
        if (request.method === 'GET' && !command) {
          json(response, 200, store.get(id, credential, Number(url.searchParams.get('after') ?? 0)));
          return;
        }
        if (request.method === 'GET' && command === 'export') {
          json(response, 200, store.export(id, credential));
          return;
        }
        if (request.method === 'GET' && command === 'compare') {
          json(response, 200, store.compare(id, credential, url.searchParams.get('profile')));
          return;
        }
        if (request.method === 'GET' && command === 'exact') {
          json(response, 200, store.exact(id, credential));
          return;
        }
        if (request.method === 'POST' && command === 'command') {
          json(response, 200, store.command(id, credential, await input(request)));
          return;
        }
      }
      if (request.method === 'GET') {
        let file;
        const name = pathname === '/' ? 'index.html' : pathname.slice(1);
        if (webFiles.has(name)) file = new URL('../web/' + name, import.meta.url);
        if (name.startsWith('core/') && browserModules.has(name.slice(5, -4)) && name.endsWith('.mjs')) {
          file = new URL('./' + name.slice(5), import.meta.url);
        }
        if (file) {
          const bytes = await readFile(file);
          response.writeHead(200, { ...headers, 'content-type': types[name.split('.').at(-1)] });
          response.end(bytes);
          return;
        }
      }
      json(response, 404, { code: 'not_found', message: 'Route was not found.' });
    } catch (error) {
      const handled = error instanceof GameError;
      if (!handled) (options.onError ?? console.error)(error.message);
      json(response, handled ? error.status : 500, {
        code: handled ? error.code : 'internal_error', message: handled ? error.message : 'Room service error.'
      });
    }
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  server.maxConnections = 48;
  server.on('close', () => store.close());
  return { server, store };
}
