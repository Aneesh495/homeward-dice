#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './server.mjs';
import { RoomStore } from './rooms.mjs';
import { puzzles, puzzleConfig } from './puzzles.mjs';
import { replay, secret } from './audit.mjs';
import { GameError, isRecord, requireGame } from './rules.mjs';
import { FINITE_USAGE, runFiniteCommand } from './finite-cli.mjs';
const USAGE = 'homeward-dice serve [--host 127.0.0.1] [--port 8787] [--data .rooms]\nhomeward-dice demo\nhomeward-dice replay file.json\n' + FINITE_USAGE;

function output(value) {
  console.log(JSON.stringify(value, null, 2));
}

function demo() {
  const dir = mkdtempSync(join(tmpdir(), 'homeward-dice-demo-'));
  try {
    const store = new RoomStore(dir);
    const make = (puzzle, profile) => store.create({
      mode: 'local', agents: ['human', 'human'], config: puzzleConfig(puzzle, profile), puzzle: puzzle.id
    });
    const exactRoom = make(puzzles.waiting);
    const exact = store.exact(exactRoom.id, exactRoom.active.token);
    const challenge = make(puzzles.crossroads, 'refuge');
    const command = (type, at, pawn) => store.command(challenge.id, challenge.active.token,
      { type, at, pawn, request: secret(16) });
    command('roll', 0);
    const comparison = store.compare(challenge.id, challenge.active.token, 'travel');
    const move = command('move', 1, 2);
    const prefix = store.export(challenge.id, challenge.active.token);
    const checked = replay(prefix, { allowPrefix: true, scenario: puzzles.crossroads });
    output({ exact, comparison, command: move.event, result: checked.state, replay: prefix });
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      host: { type: 'string' },
      data: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      horizon: { type: 'string' },
      budget: { type: 'string' },
      certificate: { type: 'boolean' },
      quotient: { type: 'boolean' },
      'quotient-certificate': { type: 'boolean' },
      'certificate-budget': { type: 'string' }
    }
  });
  const [command, file] = positionals;
  if (values.help || command === 'help') {
    console.log(USAGE);
  } else if (command === 'serve') {
    const port = Number(values.port ?? 8787);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port.');
    const host = values.host ?? '127.0.0.1';
    const { server, store } = createApp(values.data ?? '.rooms');
    server.once('error', error => {
      store.close();
      console.error(error.message);
      process.exitCode = 1;
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
    server.listen(port, host, () => {
      const address = host.includes(':') ? '[' + host + ']' : host;
      console.log('Homeward Dice http://' + address + ':' + server.address().port);
    });
  } else if (command === 'demo') {
    demo();
  } else if (command === 'finite' || command === 'verify-finite') {
    requireGame(positionals.length === 2, 'finite_input', 'Expected exactly one study or certificate file.');
    const { result, exitCode } = runFiniteCommand(command, file, values);
    output(result);
    process.exitCode = exitCode;
  } else if (command === 'replay' && file) {
    requireGame(statSync(file).size <= 6_000_000, 'replay_size', 'Replay exceeds 6 MB.');
    let bundle;
    try { bundle = JSON.parse(readFileSync(file, 'utf8')); }
    catch (error) {
      if (error instanceof SyntaxError) throw new GameError('invalid_json', 'Expected valid replay JSON.');
      throw error;
    }
    requireGame(isRecord(bundle) && isRecord(bundle.head), 'invalid_bundle', 'Replay header is missing.');
    const scenario = Object.hasOwn(puzzles, bundle.head.label) ? puzzles[bundle.head.label] : null;
    const checked = replay(bundle, { allowPrefix: true, scenario });
    output({ mode: bundle.seed ? 'revealed' : 'prefix', moves: checked.events.length,
      commitment: checked.head.commitment, tip: checked.hash, result: checked.state });
  } else {
    console.log(USAGE);
    if (command && command !== 'help') process.exitCode = 1;
  }
} catch (error) {
  console.error((error.code ?? 'error') + ': ' + error.message);
  process.exitCode = 1;
}
