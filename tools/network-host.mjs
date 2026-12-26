import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, request as upstreamRequest } from 'node:http';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { config } from '../src/rules.mjs';
import { legalMoves, terminal } from '../src/engine.mjs';
import { secret } from '../src/audit.mjs';
import { http, serverAt } from './room-gates.mjs';

try {

const directory = process.argv[2];
assert(directory, 'Provide a new working directory for a disposable probe.');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', 'Run the network host from a clean revision.');
mkdirSync(directory, { mode: 0o700 });
const probeKey = secret(24);
const authority = { platform: process.platform, arch: process.arch, node: process.version, revision: git('rev-parse', 'HEAD') };
const cfg = config({ version: 1, profile: 'sprint', seats: 2, pieces: 2, track: 12, homeLength: 3 });
const app = await serverAt(join(directory, 'tables'));
const created = await http(app.url, '/api/rooms', { status: 201, body: {
  config: cfg, mode: 'private', agents: ['human', 'human']
} });
const route = '/api/rooms/' + created.id;
const local = created.invites.find(role => role.seats.includes(0));
const away = created.invites.find(role => role.seats.includes(1));
const watch = created.invites.find(role => role.seats.length === 0);
let joined = false;
let done = false;
let hostEvents = [];
const gateway = createServer((incoming, reply) => {
  const incomingUrl = new URL(incoming.url, 'http://local');
  const path = incomingUrl.pathname;
  if (incoming.method === 'GET' && path === '/__homeward_probe' &&
    incoming.headers.authorization === 'Bearer ' + probeKey) {
    joined = true;
    reply.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    reply.end(JSON.stringify({ id: created.id, away: away.token, watch: watch.token, authority }));
    return;
  }
  if (incoming.method === 'GET' && path === '/__homeward_proof' &&
    incoming.headers.authorization === 'Bearer ' + probeKey) {
    reply.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    reply.end(JSON.stringify({ authority, hostEvents, done }));
    return;
  }
  const publicAsset = incoming.method === 'GET' && (['/', '/app.mjs', '/view.mjs', '/style.css', '/worker.mjs'].includes(path) ||
    /^\/core\/(board|rules|engine|puzzles|bots|exact)\.mjs$/.test(path));
  const readMatch = incoming.method === 'GET' && (path === route || path === route + '/export');
  const act = incoming.method === 'POST' && path === route + '/command';
  if (!publicAsset && !readMatch && !act) {
    reply.writeHead(404).end();
    return;
  }
  const upstream = upstreamRequest(new URL(path + incomingUrl.search, app.url), {
    method: incoming.method, headers: incoming.headers, timeout: 8000
  }, response => {
    reply.writeHead(response.statusCode, response.headers);
    response.pipe(reply);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (reply.headersSent) reply.destroy();
    else reply.writeHead(502).end();
  });
  incoming.pipe(upstream);
});
gateway.listen(0, '127.0.0.1');
await once(gateway, 'listening');
const endpoint = 'http://127.0.0.1:' + gateway.address().port;
writeFileSync(join(directory, 'bootstrap.key'), probeKey, { mode: 0o600, flag: 'wx' });
writeFileSync(join(directory, 'endpoint.txt'), endpoint + '\n', { mode: 0o600, flag: 'wx' });
console.log('Probe gateway listening on ' + endpoint);

const abort = new AbortController();
const expires = setTimeout(() => abort.abort(), 540_000);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => abort.abort());
try {
  while (!abort.signal.aborted) {
    if (joined && !done) {
      const current = await http(app.url, route, { token: local.token });
      if (terminal(current.state)) done = true;
      else if (current.state.turn === 0) {
        const move = legalMoves(cfg, current.state)[0];
        const outcome = await http(app.url, route + '/command', { token: local.token, body: {
          at: current.count, type: move ? 'move' : 'roll', pawn: move?.pawn, request: secret(16)
        } });
        hostEvents.push(outcome.event.seq);
      }
    }
    await pause(160, undefined, { signal: abort.signal });
  }
} catch (error) {
  if (error.name !== 'AbortError') throw error;
} finally {
  clearTimeout(expires);
  const closed = once(gateway, 'close');
  gateway.close();
  gateway.closeAllConnections();
  await closed;
  await app.stop();
}
} catch (error) {
  const reason = error && error.message ? error.message : String(error);
  console.error('Homeward Dice network host: ' + reason);
  process.exitCode = 1;
}
