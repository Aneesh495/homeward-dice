import assert from 'node:assert/strict';
import { board } from '../src/board.mjs';
import { advance, initial, legalMoves, positionKey, roll, terminal } from '../src/engine.mjs';
import { config, profiles } from '../src/rules.mjs';
import { exactStudy } from '../src/exact.mjs';
import { comparable, intervalEquity, referenceMoves, referenceStep } from './oracle.mjs';

function check(cfg, state, faces) {
  let transitions = 0;
  let weight = 0;
  for (const face of faces) {
    const moves = referenceMoves(cfg, state, face);
    assert.deepEqual(legalMoves(cfg, state, face).map(comparable), moves);
    const pending = roll(cfg, state, face);
    assert.deepEqual(pending, referenceStep(cfg, state, face));
    transitions++;
    if (!moves.length) weight += 2;
    for (const move of moves) {
      const result = advance(cfg, pending, move.pawn);
      assert.deepEqual(result, referenceStep(cfg, pending, face, move));
      transitions++;
      weight += 2 / moves.length;
    }
  }
  assert.equal(weight, 12);
  return transitions;
}

const faces = [1, 2, 3, 4, 5, 6];

export function engineGate() {
  const sections = [];
  let terminals = 0;
  for (const profile of Object.keys(profiles)) {
    const cfg = config({ version: 1, profile, track: 12, homeLength: 3, pieces: 2, seats: 2 });
    const queue = [initial(cfg)];
    const seen = new Set([positionKey(queue[0])]);
    let transitions = 0;
    for (let index = 0; index < queue.length; index++) {
      const state = queue[index];
      if (terminal(state)) {
        assert.equal(legalMoves(cfg, state).length, 0);
        assert(state.pawns[state.winner].every(position => position === board(cfg).goal));
        terminals++;
        continue;
      }
      transitions += check(cfg, state, faces);
      // The independent model drives reachability; compare implementations at every unique node.
      for (const face of faces) {
        const pending = referenceStep(cfg, state, face);
        const successors = pending.die ? referenceMoves(cfg, pending).map(move => referenceStep(cfg, pending, face, move)) : [pending];
        for (const successor of successors) {
          const normalized = { ...successor, rolls: 0 };
          const key = positionKey(normalized);
          if (seen.has(key)) continue;
          seen.add(key);
          queue.push(normalized);
        }
      }
    }
    sections.push({ profile, reachable: queue.length, transitions, branchMass: '12/12 under uniform legal choice' });
  }
  let rotations = 0;
  for (const seats of [2, 4]) {
    for (const profile of Object.keys(profiles)) {
      const cfg = config({ version: 1, profile, track: 12, homeLength: 3, pieces: 2, seats });
      for (let position = -1; position < board(cfg).goal; position++) {
        const state = { ...initial(cfg), pawns: Array.from({ length: seats }, (_, i) => [position, (position + 1 + i) % 11]) };
        for (const face of faces) {
          const original = legalMoves(cfg, state, face).map(comparable);
          const rotated = { ...state, turn: 1, pawns: [state.pawns.at(-1), ...state.pawns.slice(0, -1)] };
          const observed = legalMoves(cfg, rotated, face).map(comparable);
          assert.deepEqual(observed, original.map(move => ({ ...move, captured: move.captured.map(piece => ({
            ...piece, seat: (piece.seat + 1) % seats
          })).sort((a, b) => a.seat - b.seat || a.pawn - b.pawn) })));
          rotations++;
        }
      }
    }
  }
  const distinct = sections.reduce((sum, section) => sum + section.reachable, 0);
  assert(distinct >= 10_000);
  for (const cfg of [config({ version: 1, profile: 'travel', seats: 2 }),
    config({ version: 1, profile: 'blockade', seats: 2 })]) {
    const s = { ...initial(cfg), rolls: 4999 };
    assert.equal(roll(cfg, s, 1).draw, true);
    const lastTurn = roll(cfg, s, 6);
    assert.equal(lastTurn.die, 6);
    assert.equal(advance(cfg, lastTurn, 0).draw, true);
  }
  return { sections, distinct, terminals, rotations };
}

export function exactGate() {
  const cases = [];
  const specs = [
    ['refuge', [[55], [55]], 0, 0], ['refuge', [[55], [55]], 1, 0],
    ['refuge', [[53], [55]], 0, 0], ['refuge', [[51], [54]], 0, 0],
    ['refuge', [[54, 52], [55, 53]], 0, 2], ['relay', [[54, 51], [56, 51]], 0, 2],
    ['relay', [[55, 53], [55, 54]], 1, 0], ['sprint', [[55, 52], [53, 55]], 0, 4],
    ['sprint', [[51], [51]], 1, 0], ['sprint', [[52, 55], [53, 54]], 1, 3]
  ];
  for (const [profile, pawns, turn, die] of specs) {
    const cfg = config({ version: 1, profile, seats: 2, pieces: pawns[0].length });
    const state = { ...initial(cfg, turn), pawns, die };
    const result = exactStudy(cfg, state);
    const oracle = intervalEquity(cfg, state);
    const estimate = result.equity[0];
    const p = Number(estimate.numerator) / Number(estimate.denominator);
    assert(p >= oracle.lower - 1e-13 && p <= oracle.upper + 1e-13, JSON.stringify({ cfg, state, p, oracle }));
    assert(oracle.upper - oracle.lower < 2e-11);
    cases.push({ profile, pawns, turn, die, ...estimate, oracle, visited: result.visited, missLoops: result.missLoops });
  }
  assert.equal(cases[0].numerator + '/' + cases[0].denominator, '5/9');
  return cases;
}
