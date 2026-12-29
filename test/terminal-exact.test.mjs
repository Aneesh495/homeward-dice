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

test('eventual exact study rejects malformed state geometry and terminal labels before solving', () => {
  const cfg = config({version:1,profile:'refuge',seats:2,pieces:1,track:8,homeLength:2});
  const root = {...initial(cfg),pawns:[[7],[7]]};
  const invalid = [
    null, {...root,pawns:[[7]]}, {...root,pawns:[[7,7],[7]]},
    {...root,pawns:[[8.5],[7]]}, {...root,pawns:[[9],[7]]},
    {...root,pawns:[[7],Array(1)]}, {...root,pawns:Array(2)},
    {...root,turn:2}, {...root,die:7}, {...root,rolls:-1},
    {...root,winner:0}, {...root,winner:0,draw:true}, {...root,pawns:[[8],[7]]}
  ];
  for (const state of invalid) {
    assert.throws(()=>exactStudy(cfg,state), {code:'invalid_state'});
  }
  const valid = exactStudy(cfg,root);
  assert.deepEqual(valid.equity.map(q=>[q.numerator,q.denominator]), [['5','9'],['4','9']]);
  const win=exactStudy(cfg,{...root,pawns:[[8],[7]],winner:0});
  assert.deepEqual(win.equity.map(q=>[q.numerator,q.denominator]), [['1','1'],['0','1']]);
});

test('eventual hypothetical miss remains a labeled unrolled analysis, not a finite pending move', async () => {
  const {finiteStudy}=await import('../src/finite-exact.mjs');
  const cfg=config({version:1,profile:'refuge',seats:2,pieces:1,track:8,homeLength:2});
  const root={...initial(cfg),pawns:[[7],[7]]};
  const miss={...root,die:4};
  const eventual=exactStudy(cfg,miss);
  assert.deepEqual(eventual.choices,[]);
  assert.deepEqual(eventual.equity,exactStudy(cfg,root).equity);
  assert.throws(()=>finiteStudy(cfg,miss),{code:'invalid_state'});
});
