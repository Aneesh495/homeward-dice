import assert from 'node:assert/strict';
import test from 'node:test';
import { board } from '../src/board.mjs';
import { config, profiles } from '../src/rules.mjs';
import { initial, roll, advance, legalMoves } from '../src/engine.mjs';
import { puzzles, puzzleConfig } from '../src/puzzles.mjs';
import { exactStudy } from '../src/exact.mjs';
import { sampleStudy } from '../src/bots.mjs';
import { auditNegatives, independentResult, rechain, roomGate } from '../tools/room-gates.mjs';
import { exactGate } from '../tools/engine-gates.mjs';
import { fixture } from '../tools/seeded.mjs';
import { RoomStore } from '../src/rooms.mjs';
import { replay, secret } from '../src/audit.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setup(profile, inputs = {}) {
  return config({ version: 1, seats: 2, profile, ...inputs });
}

test('configuration rejects unknown versions, mutated profiles and unsupported customs', () => {
  assert.throws(() => setup('travel', { version: 2 }), { code: 'invalid_config' });
  assert.throws(() => setup('travel', { rules: profiles.refuge.rules }), { code: 'invalid_config' });
  assert.throws(() => setup('custom', { rules: { ...profiles.travel.rules, blockade: true } }), { code: 'invalid_config' });
  assert.throws(() => setup('travel', { unknown: true }), { code: 'invalid_config' });
  assert.deepEqual(config(setup('travel')), setup('travel'));
});

test('edition adaptation launches on a six, passes occupied squares, bars own landings and bounces', () => {
  const cfg = setup('travel');
  const start = initial(cfg);
  assert.equal(roll(cfg, start, 5).turn, 1);
  assert.equal(advance(cfg, roll(cfg, start, 6), 3).pawns[0][3], 0);
  const state = { ...start, pawns: [[0, 2, 55, -1], [-1, -1, -1, -1]] };
  assert.equal(legalMoves(cfg, state, 2).find(item => item.pawn === 0), undefined);
  assert.equal(legalMoves(cfg, state, 3).find(item => item.pawn === 0).to, 3);
  const bounced = legalMoves(cfg, state, 3).find(item => item.pawn === 2);
  assert.deepEqual(bounced.path, [56, 55, 54]);
  assert.equal(bounced.finish, false);
});

test('blockades stop opponent paths, protection allows sharing, and Relay bonuses are single', () => {
  const cfg = setup('blockade', { pieces: 2 });
  const state = { ...initial(cfg), pawns: [[2, 56], [30, 30]] };
  assert.equal(legalMoves(cfg, state, 4).length, 0);
  const refuge = puzzleConfig(puzzles.crossroads, 'refuge');
  const moves = legalMoves(refuge, puzzles.crossroads.state, 4);
  assert.equal(moves[0].captured.length, 1);
  assert.equal(moves[1].safe, true);
  assert.equal(moves[1].captured.length, 0);
  assert.equal(moves[2].finish, true);
  assert.equal(moves[2].to, board(refuge).goal);
  const relay = setup('relay', { pieces: 1 });
  const pending = roll(relay, { ...initial(relay), pawns: [[50], [51]] }, 6);
  assert.equal(legalMoves(relay, pending)[0].extra, true);
  assert.equal(advance(relay, pending, 0).winner, 0);
});

test('rational equity falls within independently computed absorbing-chain bounds', () => {
  assert.equal(exactGate().length, 10);
  assert.throws(() => exactStudy(setup('travel'), initial(setup('travel'))), { code: 'outside_exact_slice' });
});

test('sampling is seeded, vector-valued and reports every cutoff', () => {
  const cfg = setup('refuge', { seats: 4, pieces: 1 });
  const state = roll(cfg, initial(cfg), 6);
  const options = { trials: 8, horizon: 16, seed: 11 };
  const result = sampleStudy(cfg, state, options);
  assert.deepEqual(result, sampleStudy(cfg, state, options));
  const row = result.choices[0];
  assert.equal(row.equity.length, 4);
  assert.equal(row.equity.reduce((a, b) => a + b), 1);
  assert.equal(Object.values(row.stops).reduce((a, b) => a + b), 8);
});

test('independent replay and semantic rechain controls reject modified completed evidence', () => {
  const packet = fixture(setup('sprint', { track: 8, homeLength: 2, pieces: 2 }), '1'.repeat(64));
  assert.equal(independentResult(packet).winner, packet.result.winner);
  assert.equal(auditNegatives(packet).length, 5);
});

test('full HTTP room matrix covers local and private play, bots and rejoin after a torn write', { timeout: 120_000 }, async () => {
  const result = await roomGate();
  assert.equal(result.modes.length, 12);
  assert.equal(result.botModes.length, 6);
  assert.equal(result.fixtures.length, 3);
});

test('a second writer cannot open active room storage', () => {
  const path = mkdtempSync(join(tmpdir(), 'homeward-writer-test-'));
  const store = new RoomStore(path);
  try {
    assert.throws(() => new RoomStore(path), { code: 'writer_lock' });
    store.close();
    new RoomStore(path).close();
  } finally {
    store.close();
    rmSync(path, { recursive: true, force: true });
  }
});

test('puzzle fixes the opening receipt and keeps later rolls on a private room seed', () => {
  const path = mkdtempSync(join(tmpdir(), 'homeward-puzzle-test-'));
  const store = new RoomStore(path);
  try {
    const cfg = puzzleConfig(puzzles.crossroads);
    const create = () => store.create({
      config: cfg, mode: 'local', agents: ['human', 'human'], puzzle: 'crossroads'
    });
    const a = create();
    const b = create();
    const result = key => {
      const event = store.command(key.id, key.active.token, { at: 0, type: 'roll', request: secret(16) }).event;
      return { receipt: event.receipt, packet: store.export(key.id, key.active.token) };
    };
    const left = result(a);
    const right = result(b);
    assert.deepEqual(left.receipt, { index: 0, face: 4, block: null, offset: null });
    assert.deepEqual(left.receipt, right.receipt);
    assert.notEqual(left.packet.head.commitment, right.packet.head.commitment);
    assert.equal(left.packet.seed, null);
    const modified = structuredClone(left.packet);
    modified.events[0].value = 5;
    modified.events[0].receipt.face = 5;
    rechain(modified);
    assert.throws(() => replay(modified, { allowPrefix: true, scenario: puzzles.crossroads }), { code: 'invalid_receipt' });
  } finally {
    store.close();
    rmSync(path, { recursive: true, force: true });
  }
});

test('configuration uses a literal profile name, not a coercible object', () => {
  for (const profile of [['travel'], {toString: () => 'travel'}, 0, null]) {
    assert.throws(() => setup(profile), {code: 'invalid_config'});
  }
  const pinned = setup('travel');
  assert.equal(typeof pinned.profile, 'string');
  assert.deepEqual(config(JSON.parse(JSON.stringify(pinned))), pinned);
});

test('exported evidence remains an independent prefix after the room advances', async () => {
  const {header,startSession,makeEvent,append,exportSession} = await import('../src/audit.mjs');
  const cfg=setup('travel'), seed='1'.repeat(64);
  const session=startSession(header('a'.repeat(24),cfg,seed));
  const prefix=exportSession(session,seed);
  append(session,makeEvent(session,seed,session.state.turn,'roll',null,'a'.repeat(32)));
  assert.equal(prefix.events.length,0);
  const fresh=exportSession(session,seed);
  fresh.head.config.rules.six=false;
  fresh.events[0].receipt.face=99;
  assert.equal(session.head.config.rules.six,true);
  assert.notEqual(session.events[0].receipt.face,99);
  assert.equal(replay(prefix,{allowPrefix:true}).events.length,0);
});

test('exact state budget counts active recursive solves as well as completed memo entries', () => {
  const cfg = setup('refuge', { pieces: 1, track: 8, homeLength: 4 });
  const state = { ...initial(cfg), pawns: [[7], [9]] };
  assert.throws(() => exactStudy(cfg, state, 1), { code: 'exact_budget' });
  assert.throws(() => exactStudy(cfg, state, 2), { code: 'exact_budget' });
  const result = exactStudy(cfg, state, 3);
  assert.equal(result.visited, 3);
  assert.deepEqual(result.equity, exactStudy(cfg, state).equity);
  for (const bad of [0, 1.5, Infinity, 4097])
    assert.throws(() => exactStudy(cfg, state, bad), { code: 'exact_budget' });
});
