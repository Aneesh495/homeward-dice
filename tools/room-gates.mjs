import assert from 'node:assert/strict';
import { createHmac, createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createApp } from '../src/server.mjs';
import { digest, replay, secret } from '../src/audit.mjs';
import { config, profiles } from '../src/rules.mjs';
import { fixture } from './seeded.mjs';
import { initial, terminal } from '../src/engine.mjs';
import { puzzles, puzzleConfig } from '../src/puzzles.mjs';
import { referenceMoves, referenceStep } from './oracle.mjs';

export async function serverAt(directory, botDelay = 1) {
  const app = createApp(directory, { botDelay });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { ...app, url: 'http://127.0.0.1:' + app.server.address().port,
    stop: async () => {
      const stopped = once(app.server, 'close');
      app.server.close();
      app.server.closeAllConnections();
      await stopped;
    } };
}

export async function http(origin, endpoint, { token, body, status = 200 } = {}) {
  const response = await fetch(origin + endpoint, { method: body ? 'POST' : 'GET',
    headers: { ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) });
  const outcome = await response.json();
  assert.equal(response.status, status, JSON.stringify(outcome));
  return outcome;
}

const urlFor = (id, path = '') => '/api/rooms/' + id + path;
const runCommand = (origin, id, token, body, status = 200) =>
  http(origin, urlFor(id, '/command'), { token, body, status });
const newCommand = (at, type, pawn) => ({ request: secret(16), type, pawn, at });

// Verify receipt indexing, rejection rule, seed commitment and result with separate code.
function referenceReceipt(seed, index, sides) {
  for (let block = 0; block < 64; block++) {
    const buffer = createHmac('sha256', Buffer.from(seed, 'hex'))
      .update('Homeward Dice stream v1/' + index + '/' + block).digest();
    const offset = buffer.findIndex(byte => byte - byte % sides + sides <= 256);
    if (offset !== -1) return { index, face: (buffer[offset] % sides) + 1, block, offset };
  }
  throw new Error('Receipt exceeded rejection budget');
}

export function independentResult(bundle, scenario = null) {
  const { head, events, seed } = bundle;
  if (seed) {
    const bytes = JSON.stringify(['Homeward Dice commitment v1', head.id, head.config, head.label, seed]);
    assert.equal(head.commitment, createHash('sha256').update(bytes).digest('hex'));
    if (head.starter) {
      assert.deepEqual(head.starter, referenceReceipt(seed, 0, head.config.seats));
      assert.equal(head.start, head.starter.face - 1);
    }
  }
  const cfg = head.config;
  let result = scenario ? structuredClone(scenario.state) : initial(cfg, head.start);
  let index = head.starter ? 1 : 0;
  for (const event of events) {
    assert.equal(event.actor, result.turn);
    if (event.type === 'roll') {
      assert.equal(result.die, 0);
      assert.equal(event.receipt.index, index);
      assert.equal(event.value, event.receipt.face);
      if (scenario && index === 0) assert.deepEqual(event.receipt, {
        index: 0, face: scenario.openingFace, block: null, offset: null
      });
      else if (seed) assert.deepEqual(event.receipt, referenceReceipt(seed, index, 6));
      result = referenceStep(cfg, result, event.value);
      index++;
    } else {
      assert(result.die);
      const move = referenceMoves(cfg, result).find(item => item.pawn === event.value);
      assert(move, 'Reference model rejected move at event ' + event.seq);
      result = referenceStep(cfg, result, result.die, move);
    }
  }
  if (bundle.result) assert.deepEqual(result, bundle.result);
  return result;
}

function publicShape(view, study = false) {
  assert.deepEqual(Object.keys(view).sort(), ['agents', 'count', 'events', 'hash', 'head', 'initial', 'mode', 'seats', 'seed', 'state', 'unavailable']);
  assert.equal(view.seed, null);
  assert.equal(view.head.config.study, study);
  assert.equal(Object.hasOwn(view.head, 'access'), false);
  assert.equal(Object.hasOwn(view.head, 'seed'), false);
}

async function play(origin, cfg, mode, agents) {
  const created = await http(origin, '/api/rooms', { body: { config: cfg, mode, agents }, status: 201 });
  const { id, invites, active } = created;
  const first = await http(origin, urlFor(id), { token: active.token });
  publicShape(first, cfg.study);
  let view = first;
  const acted = new Set();
  const started = Date.now();
  while (!terminal(view.state)) {
    assert(Date.now() - started < 120_000, 'Match matrix timeout');
    const seat = view.state.turn;
    const access = invites.find(invite => invite.seats.includes(seat));
    if (access && agents[seat] === 'human') {
      const move = referenceMoves(cfg, view.state)[0];
      await runCommand(origin, id, access.token, newCommand(view.count, view.state.die ? 'move' : 'roll', move?.pawn));
      acted.add(seat);
    } else {
      await new Promise(resolve => setTimeout(resolve, 3));
    }
    view = await http(origin, urlFor(id, '?after=' + view.count), { token: active.token });
  }
  const bundle = await http(origin, urlFor(id, '/export'), { token: active.token });
  independentResult(bundle);
  assert.deepEqual(replay(bundle).state, bundle.result);
  const moves = bundle.events.filter(event => event.type === 'move');
  assert(moves.length > 0 && bundle.seed);
  return { mode, seats: cfg.seats, agents, profile: cfg.profile, study: cfg.study,
    humanSeatsExercised: [...acted].sort(), events: bundle.events.length, rolls: bundle.result.rolls,
    winner: bundle.result.winner, replay: bundle };
}

export function rechain(bundle) {
  let previous = digest(bundle.head);
  for (const event of bundle.events) {
    event.prev = previous;
    const { hash, ...payload } = event;
    event.hash = digest(payload);
    previous = event.hash;
  }
  return bundle;
}

export function auditNegatives(bundle) {
  const cases = [
    ['face', 'invalid_receipt', packet => {
      const event = packet.events.find(item => item.type === 'roll');
      event.value = event.value % 6 + 1;
      event.receipt.face = event.value;
    }],
    ['move', 'illegal_move', packet => { packet.events.find(item => item.type === 'move').value = 99; }],
    ['seat', 'unauthorized_turn', packet => { packet.events[0].actor = (packet.events[0].actor + 1) % packet.head.config.seats; }],
    ['winner', 'invalid_result', packet => { packet.result.winner = (packet.result.winner + 1) % packet.head.config.seats; }],
    ['starter', 'invalid_starter', packet => { packet.head.starter.offset = (packet.head.starter.offset + 1) % 32; }]
  ];
  return cases.map(([label, code, mutate]) => {
    const packet = structuredClone(bundle);
    mutate(packet);
    rechain(packet);
    assert.throws(() => replay(packet), { code });
    return { label, code, rebuiltChain: true };
  });
}

export async function roomGate() {
  const dir = mkdtempSync(join(tmpdir(), 'homeward-room-gate-'));
  let app = await serverAt(dir);
  try {
    const cfg = config({ version: 1, profile: 'refuge', seats: 2, pieces: 2, track: 12, homeLength: 3 });
    const incompatible = await http(app.url, '/api/rooms', { body: {
      config: { ...cfg, version: 2 }, mode: 'private', agents: ['human', 'human']
    }, status: 400 });
    assert.equal(incompatible.code, 'invalid_config');
    const first = await http(app.url, '/api/rooms', { body: { config: cfg, mode: 'private', agents: ['human', 'human'] }, status: 201 });
    const viewer = first.invites.find(invite => !invite.seats.length);
    const state = await http(app.url, urlFor(first.id), { token: viewer.token });
    publicShape(state);
    assert.equal((await http(app.url, urlFor(first.id, '/exact'), { token: viewer.token, status: 403 })).code, 'study_disabled');
    assert.equal((await http(app.url, urlFor(first.id), { status: 403 })).code, 'room_access');
    const actor = first.invites.find(invite => invite.seats.includes(state.state.turn));
    const other = first.invites.find(invite => invite.seats.length && invite !== actor);
    const cmd = newCommand(0, 'roll');
    assert.equal((await runCommand(app.url, first.id, viewer.token, cmd, 403)).code, 'unauthorized_turn');
    assert.equal((await runCommand(app.url, first.id, other.token, cmd, 403)).code, 'unauthorized_turn');
    const played = await runCommand(app.url, first.id, actor.token, cmd);
    const duplicate = await runCommand(app.url, first.id, actor.token, cmd);
    assert.deepEqual(duplicate.event, played.event);
    assert.equal(duplicate.duplicate, true);
    assert.equal((await runCommand(app.url, first.id, actor.token, newCommand(0, 'roll'), 409)).code, 'stale_turn');
    const prefix = await http(app.url, urlFor(first.id, '/export'), { token: viewer.token });
    assert.deepEqual(Object.keys(prefix).sort(), ['events', 'head', 'result', 'seed']);
    assert.equal(prefix.seed, null);
    await app.stop();
    appendFileSync(join(dir, first.id, 'events.jsonl'), '{"torn":');
    app = await serverAt(dir);
    const reconnected = await http(app.url, urlFor(first.id, '?after=1'), { token: actor.token });
    assert.equal(reconnected.hash, played.event.hash);
    assert.equal(reconnected.count, 1);
    assert.deepEqual(reconnected.events, []);
    assert.equal((await runCommand(app.url, first.id, actor.token, cmd)).duplicate, true);

    const modes = [];
    const earlyFinishes = [];
    for (const mode of ['local', 'private']) {
      for (const seats of [2, 3, 4]) {
        for (const bots of [false, true]) {
          const profile = Object.keys(profiles)[modes.length % 5];
          const study = bots;
          const cfg = config({ version: 1, profile, seats, study, pieces: 2, track: 8, homeLength: 2 });
          const agents = Array.from({ length: seats }, (_, index) => bots && index > 0 ?
            ['human', 'strategic', 'greedy', 'rollout'][index] : 'human');
          const humans = agents.filter(agent => agent === 'human').length;
          let match;
          for (let attempt = 0; attempt < 3; attempt++) {
            match = await play(app.url, cfg, mode, agents);
            if (match.humanSeatsExercised.length === humans) break;
            earlyFinishes.push(match);
            assert(earlyFinishes.length <= 8, 'Room matrix retry budget was exhausted.');
          }
          assert.equal(match.humanSeatsExercised.length, humans, 'A complete match must exercise every human seat.');
          modes.push(match);
        }
      }
    }
    // Keep all-bot rooms in separate temporary storage to preserve the human-seat retry budget.
    const botModes = [];
    const botApp = await serverAt(join(dir, 'bot-tables'));
    try {
      for (const mode of ['local', 'private']) {
        for (const seats of [2, 3, 4]) {
          const cfg = config({ version: 1, profile: 'sprint', seats, study: true, pieces: 2, track: 8, homeLength: 2 });
          const agents = ['strategic', 'greedy', 'rollout', 'strategic'].slice(0, seats);
          botModes.push(await play(botApp.url, cfg, mode, agents));
        }
      }
    } finally { await botApp.stop(); }
    const fixtures = [];
    for (const [i, seats] of [2, 3, 4].entries()) {
      // Seeded deterministic full-length fixtures are generated independently of live room secrets.
      const seed = (i + 1).toString(16).padStart(64, '0');
      const packet = fixture(config({ version: 1, profile: ['travel', 'refuge', 'relay'][i], seats }), seed);
      independentResult(packet);
      assert.deepEqual(replay(packet).state, packet.result);
      fixtures.push(packet);
    }
    const cross = await http(app.url, '/api/rooms', { status: 201, body: {
      config: puzzleConfig(puzzles.crossroads, 'refuge'), mode: 'private',
      agents: ['human', 'human'], puzzle: 'crossroads'
    } });
    await runCommand(app.url, cross.id, cross.active.token, newCommand(0, 'roll'));
    const comparison = await http(app.url, urlFor(cross.id, '/compare?profile=travel'), { token: cross.active.token });
    assert.equal(comparison.face, 4);
    await runCommand(app.url, cross.id, cross.active.token, newCommand(1, 'move', 2));
    const challenge = await http(app.url, urlFor(cross.id, '/export'), { token: cross.active.token });
    assert.equal(challenge.seed, null);
    assert.equal(Object.hasOwn(puzzles.crossroads, 'seed'), false);
    const observed = independentResult(challenge, puzzles.crossroads);
    assert.equal(observed.pawns[0][2], 56);
    return { reconnect: { tornTail: true, committed: 1, idempotent: true, spectatorsReadOnly: true,
      wrongSeatRejected: true, wrongVersionRejected: true, activeSeedHidden: true, studyOffRejected: true },
    modes, earlyFinishes, botModes, fixtures, comparison, challenge, observed, negatives: auditNegatives(fixtures[0]) };
  } finally {
    await app.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}
