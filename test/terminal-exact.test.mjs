import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/rules.mjs';
import { initial } from '../src/engine.mjs';
import { exactStudy } from '../src/exact.mjs';

test('terminal draw has no hypothetical choices or state-budget use', () => {
  const cfg = config({ version: 1, profile: 'refuge', seats: 2, pieces: 1, track: 8, homeLength: 4 });
  const state = { ...initial(cfg), die: 1, draw: true, pawns: [[7], [9]] };
  const report = exactStudy(cfg, state, 1);
  assert.equal(report.visited, 0);
  assert.equal(report.missLoops, 0);
  assert.deepEqual(report.choices, []);
  assert.deepEqual(report.equity.map(({ numerator, denominator }) => [numerator, denominator]), [['1','2'], ['1','2']]);
});
