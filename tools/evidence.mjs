import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { release } from 'node:os';
import { performance } from 'node:perf_hooks';
import { arena } from './arena.mjs';
import { engineGate, exactGate } from './engine-gates.mjs';
import { auditNegatives, independentResult, roomGate } from './room-gates.mjs';
import { digest, replay, sha256 } from '../src/audit.mjs';
import { puzzles } from '../src/puzzles.mjs';
import { puzzleConfig } from '../src/puzzles.mjs';
import { referenceMoves, referenceStep } from './oracle.mjs';

try {

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const names = ['rules', 'exact', 'arena', 'rooms', 'browser'];
const pack = data => JSON.stringify(data, null, 2) + '\n';
const read = file => JSON.parse(readFileSync(file, 'utf8'));

function source() {
  assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', 'Commit tracked inputs before capturing or verifying.');
  const revision = git('rev-parse', 'HEAD');
  const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
  tracked.sort();
  const hash = createHash('sha256');
  for (const file of tracked) hash.update(pack([file, sha256(readFileSync(file))]));
  return { revision, tree: git('rev-parse', 'HEAD^{tree}'), inputsSha256: hash.digest('hex') };
}

function semanticRooms(room) {
  assert.deepEqual(room.reconnect, { tornTail: true, committed: 1, idempotent: true,
    spectatorsReadOnly: true, wrongSeatRejected: true, wrongVersionRejected: true, activeSeedHidden: true, studyOffRejected: true });
  assert.equal(room.modes.length, 12);
  const strata = new Set();
  for (const match of [...room.modes, ...room.earlyFinishes]) {
    const { replay: packet } = match;
    const st = independentResult(packet);
    assert.deepEqual(replay(packet).state, st);
    assert.deepEqual([match.seats, match.study, match.profile],
      [packet.head.config.seats, packet.head.config.study, packet.head.config.profile]);
    assert.deepEqual([match.events, match.rolls, match.winner], [packet.events.length, st.rolls, st.winner]);
    assert.equal(match.agents.length, match.seats);
    const observedSeats = [...new Set(packet.events.map(event => event.actor)
      .filter(seat => match.agents[seat] === 'human'))].sort();
    assert.deepEqual(match.humanSeatsExercised, observedSeats);
    if (room.earlyFinishes.includes(match)) {
      assert(observedSeats.length < match.agents.filter(agent => agent === 'human').length);
    } else {
      assert.equal(observedSeats.length, match.agents.filter(agent => agent === 'human').length);
      strata.add([match.mode, match.seats, match.study].join(':'));
    }
  }
  for (const mode of ['local', 'private']) {
    for (const seats of [2, 3, 4]) {
      for (const study of [false, true]) assert(strata.has([mode, seats, study].join(':')));
    }
  }
  assert.equal(room.botModes.length, 6);
  const botStrata = room.botModes.map(match => {
    assert(match.agents.every(agent => ['strategic', 'greedy', 'rollout'].includes(agent)));
    assert.deepEqual(match.humanSeatsExercised, []);
    const packet = match.replay;
    const state = independentResult(packet);
    assert.deepEqual(replay(packet).state, state);
    assert.equal(match.seats, packet.head.config.seats);
    assert.equal(match.profile, packet.head.config.profile);
    assert.equal(match.study, packet.head.config.study);
    assert.equal(match.events, packet.events.length);
    assert.equal(match.winner, state.winner);
    assert.equal(match.rolls, state.rolls);
    return match.mode + ':' + match.seats;
  });
  assert.deepEqual(botStrata.sort(), ['local:2', 'local:3', 'local:4', 'private:2', 'private:3', 'private:4']);
  assert.equal(room.fixtures.length, 3);
  for (const [i, fixture] of room.fixtures.entries()) {
    const seats = i + 2;
    assert.equal(fixture.head.config.seats, seats);
    assert.equal(fixture.head.config.track, 52);
    assert.equal(fixture.head.config.pieces, 4);
    assert.deepEqual(fixture, read('fixtures/' + seats + '-seat.json'));
    assert.deepEqual(independentResult(fixture), replay(fixture).state);
  }
  assert.deepEqual(room.negatives, auditNegatives(room.fixtures[0]));
  assert.equal(room.comparison.face, 4);
  assert.equal(room.comparison.observedEvent, room.challenge.events[0].hash);
  assert.deepEqual(room.comparison.observedReceipt, room.challenge.events[0].receipt);
  assert.deepEqual(room.comparison.profiles.map(item => item.profile), ['refuge', 'travel']);
  for (const profile of room.comparison.profiles) {
    const cfg = puzzleConfig(puzzles.crossroads, profile.profile);
    const pending = referenceStep(cfg, puzzles.crossroads.state, 4);
    const expected = referenceMoves(cfg, pending);
    assert.deepEqual(profile.moves.map(({ pawn, from, to, safe, captured, finish, extra }) =>
      ({ pawn, from, to, safe, captured, finish, extra })), expected);
  }
  const state = independentResult(room.challenge, puzzles.crossroads);
  assert.deepEqual(state, room.observed);
  assert.deepEqual(state, replay(room.challenge, { allowPrefix: true, scenario: puzzles.crossroads }).state);
  assert.equal(room.challenge.events[1].value, 2);
  assert.equal(state.pawns[0][2], 56);
}

function semanticBrowser(suite) {
  assert(Array.isArray(suite.checks) && suite.checks.length >= 1 && suite.checks.length <= 3);
  const names = suite.checks.map(trace => trace.name);
  assert.equal(names[0], 'chromium');
  assert.equal(new Set(names).size, names.length);
  for (const trace of suite.checks) {
    assert(['chromium', 'firefox', 'webkit'].includes(trace.name));
    assert.equal(typeof trace.engine, 'string');
    semanticBrowserTrace(trace);
  }
}

function semanticBrowserTrace(trace) {
  assert.deepEqual(trace.browserErrors, []);
  assert.deepEqual(trace.externalRequests, []);
  assert.equal(trace.keyboard && trace.thirdPuzzle && trace.validatedCustomForm, true);
  assert.equal(trace.mobileWidth, 390);
  assert.equal(trace.privateClients, 3);
  assert.equal(trace.analysisOn && trace.analysisOff, true);
  assert.equal(trace.exact, '5/9');
  assert.equal(trace.comparison.replay.events[0].value, trace.comparison.roll);
  assert.equal(trace.comparison.replay.events[1].value, trace.comparison.chosenPawn);
  const state = independentResult(trace.comparison.replay, puzzles.crossroads);
  assert.equal(state.pawns[0][2], trace.comparison.checkedPosition);
  assert.equal(trace.comparison.checkedPosition, 56);
  assert.equal(trace.online.head.config.study, false);
  assert.deepEqual(independentResult(trace.online), replay(trace.online).state);
  assert(replay(trace.online).state.winner !== null);
}

function semanticNetwork(proof) {
  const revision = git('rev-parse', 'HEAD');
  assert.equal(proof.version, 1);
  assert.equal(proof.transport, 'https');
  assert.equal(proof.provider, 'Cloudflare Quick Tunnel');
  assert.equal(proof.host.authority.revision, revision);
  assert.equal(proof.host.authority.platform, 'darwin');
  assert.equal(proof.remote.platform, 'linux');
  assert.deepEqual([proof.macSeat, proof.linuxSeat], [0, 1]);
  assert.equal(proof.host.done && proof.reloaded && proof.spectatorReadOnly && proof.seedHiddenDuringPlay, true);
  assert.deepEqual(proof.browserErrors, []);
  assert(proof.host.hostEvents.length > 0 && proof.remoteEvents.length > 0);
  assert.equal(proof.replay.head.config.seats, 2);
  assert.deepEqual(proof.host.hostEvents, proof.replay.events.filter(event => event.actor === 0).map(event => event.seq));
  assert.deepEqual(proof.remoteEvents, proof.replay.events.filter(event => event.actor === 1).map(event => event.seq));
  assert.equal(typeof proof.replay.seed, 'string');
  assert.deepEqual(independentResult(proof.replay), replay(proof.replay).state);
}

function comparableArena({ measuredMs, ...rest }) {
  assert(Number.isFinite(measuredMs) && measuredMs > 0);
  return rest;
}

function readPacket(directory) {
  const index = read(join(directory, 'index.json'));
  assert.equal(index.version, 1);
  assert.deepEqual(index.source, source());
  const included = Object.hasOwn(index.files, 'network') ? [...names, 'network'] : names;
  assert.deepEqual(Object.keys(index.files).sort(), included.slice().sort());
  const data = {};
  for (const name of included) {
    const bytes = readFileSync(join(directory, name + '.json'));
    assert.equal(sha256(bytes), index.files[name]);
    data[name] = JSON.parse(bytes);
  }
  return { index, data };
}

function semantic(packet, expected) {
  assert.deepEqual(packet.rules, expected.rules);
  assert.deepEqual(packet.exact, expected.exact);
  assert.deepEqual(comparableArena(packet.arena), comparableArena(expected.arena));
  semanticRooms(packet.rooms);
  semanticBrowser(packet.browser);
  if (packet.network) semanticNetwork(packet.network);
}

function negativeControls(packet, expected) {
  const controls = [
    ['enumeration total', 'rules', value => { value.distinct += 1; }],
    ['exact probability', 'exact', value => { value[0].numerator = '6'; }],
    ['paired result', 'arena', value => { value.rows[0].a[0] = 1 - value.rows[0].a[0]; }],
    ['room event count', 'rooms', value => { value.modes[1].events++; }],
    ['observed UI move', 'browser', value => { value.checks[0].comparison.checkedPosition = 55; }]
  ];
  if (packet.data.network) controls.push(['HTTPS browser event', 'network',
    value => { value.remoteEvents[0] += 1; }]);
  return controls.map(([control, name, change]) => {
    const modified = structuredClone(packet.data[name]);
    change(modified);
    // Rebuild the ordinary content digest so the semantic check is what rejects this data.
    const index = { ...packet.index, files: { ...packet.index.files, [name]: sha256(pack(modified)) } };
    assert.equal(index.files[name], sha256(pack(modified)));
    assert.throws(() => semantic({ ...packet.data, [name]: modified }, expected), assert.AssertionError);
    return { control, modifiedDigest: index.files[name], originalDigest: packet.index.files[name], rejected: true };
  });
}

const [mode = 'capture', directory = '.evidence'] = process.argv.slice(2);
if (mode === 'capture') {
  const provenance = source();
  mkdirSync(directory, { recursive: true });
  const started = performance.now();
  const files = {};
  async function save(name, check) {
    const result = await check();
    const serialized = pack(result);
    writeFileSync(join(directory, name + '.json'), serialized);
    files[name] = sha256(serialized);
    console.log('Captured ' + name + ' ' + files[name]);
    return result;
  }
  const rooms = await save('rooms', roomGate);
  semanticRooms(rooms);
  const browser = await save('browser', async () => {
    const engines = (process.env.HOMEWARD_BROWSERS ?? 'chromium').split(',');
    assert.equal(engines[0], 'chromium');
    assert.equal(new Set(engines).size, engines.length);
    const checks = [];
    for (const name of engines) {
      const { browserGate } = await import('./browser.mjs');
      checks.push(await browserGate(name === 'chromium' ? join(directory, 'board.png') : undefined, name));
      console.log('Browser check passed for ' + name + ' ' + checks.at(-1).engine);
    }
    return { checks };
  });
  semanticBrowser(browser);
  const networkFile = join(directory, 'network.json');
  if (existsSync(networkFile)) {
    const proof = read(networkFile);
    semanticNetwork(proof);
    await save('network', () => proof);
  }
  await save('exact', exactGate);
  await save('rules', engineGate);
  const arenaResult = await save('arena', arena);
  assert.equal(arenaResult.rows.length, 5000);
  const report = {
    version: 1, source: provenance, command: 'npm run acceptance -- <directory>',
    runtime: { node: process.version, platform: process.platform, arch: process.arch, kernel: release(),
      cpuLimit: 1, memoryRssBytes: process.resourceUsage().maxRSS * 1024,
      totalWallMs: Math.round(performance.now() - started) },
    files
  };
  writeFileSync(join(directory, 'index.json'), pack(report));
  console.table(arenaResult.summary);
  console.log('Evidence captured for ' + provenance.revision);
} else if (mode === 'verify') {
  const packet = readPacket(directory);
  const expected = { rules: engineGate(), exact: exactGate(), arena: arena() };
  semantic(packet.data, expected);
  const negative = negativeControls(packet, expected);
  const result = { revision: packet.index.source.revision, evidenceIndex: digest(packet.index), controls: negative,
    audited: packet.data.rooms.negatives, pairs: packet.data.arena.rows.length, states: packet.data.rules.distinct,
    rooms: packet.data.rooms.modes.length + packet.data.rooms.botModes.length, exactCases: packet.data.exact.length,
    browserEngines: packet.data.browser.checks.map(trace => trace.name), httpsRoom: Boolean(packet.data.network) };
  writeFileSync(join(directory, 'verification.json'), pack(result));
  console.log(pack(result));
} else {
  throw new Error('Use capture or verify.');
}
} catch (error) {
  const reason = error && error.message ? error.message : String(error);
  console.error('Homeward Dice evidence: ' + reason);
  process.exitCode = 1;
}
