import assert from 'node:assert/strict';
import test from 'node:test';
import { config, MAX_ROLLS } from '../src/rules.mjs';
import { initial, roll } from '../src/engine.mjs';
import { finiteStudy } from '../src/finite-exact.mjs';
import { finiteEquityQuotient } from '../src/finite-quotient.mjs';

function cfg(profile, pieces = 2) {
  return config({ version:1, profile, seats:2, pieces, track:8, homeLength:2 });
}

function compare(c,s,h) {
  const baseline = finiteStudy(c,s,{horizon:h,budget:100000});
  const quotient = finiteEquityQuotient(c,s,{horizon:h,budget:100000});
  assert.equal(baseline.status,'exact');
  assert.equal(quotient.status,'exact');
  assert.deepEqual(quotient.equity,baseline.equity);
  assert.deepEqual(quotient.optimalPawns,baseline.optimalPawns);
  assert.equal(quotient.bestPawn,baseline.bestPawn);
  assert.deepEqual(quotient.choices,baseline.choices.map(({pawn,equity}) => ({pawn,equity})));
  assert.equal('distribution' in quotient,false);
  return {baseline,quotient};
}

test('quotient preserves exact labelled equity and every original root action', () => {
  let compared = 0;
  for (const profile of ['travel','refuge','blockade','relay','sprint']) {
    const c = cfg(profile);
    for (const pawns of [[[-1,-1],[-1,-1]], [[0,0],[0,0]], [[0,2],[3,4]], [[5,7],[6,7]]]) {
      for (const turn of [0,1]) {
        const s = {...initial(c,turn),pawns:pawns.map(row=>row.slice())};
        compare(c,s,3);
        compared++;
        for (const face of [1,4,6]) {
          const pending = roll(c,s,face);
          compare(c,pending,2);
          compared++;
        }
      }
    }
  }
  assert.equal(compared,160);
});

test('seat reversal complements scalar equity and pawn permutations remap alternatives', () => {
  const c = cfg('relay');
  const root = {...initial(c),pawns:[[3,5],[0,4]]};
  const s = roll(c,root,2);
  const a = compare(c,s,3).quotient;
  const swapped = {...s,turn:1-s.turn,pawns:[s.pawns[1].slice(),s.pawns[0].slice()]};
  const b = compare(c,swapped,3).quotient;
  assert.deepEqual(b.equity,a.equity.slice().reverse());
  assert.deepEqual(b.optimalPawns,a.optimalPawns);
  for (let i=0;i<a.choices.length;i++) assert.deepEqual(b.choices[i].equity,a.choices[i].equity.slice().reverse());
  const perm = {...s,pawns:s.pawns.map(row=>row.slice().reverse())};
  const p = compare(c,perm,3).quotient;
  assert.deepEqual(p.equity,a.equity);
  assert.deepEqual(p.optimalPawns,a.optimalPawns.map(i=>1-i).sort((x,y)=>x-y));
  for (const action of a.choices) assert.deepEqual(p.choices.find(x=>x.pawn===1-action.pawn).equity,action.equity);
});

test('quotient reduces actual expansion while preserving finite outcome value', () => {
  const c = cfg('sprint');
  const s = {...initial(c),pawns:[[0,0],[0,0]]};
  const {baseline,quotient} = compare(c,s,5);
  assert.ok(quotient.visited < baseline.visited);
  assert.ok(quotient.equivalentActionsPruned > 0);
  console.log('labelled states',baseline.visited,'quotient states',quotient.visited,
    'equivalent actions',quotient.equivalentActionsPruned);
});

test('cutoff, actual match cap and unresolved budget retain scalar-only contract', () => {
  const c = cfg('refuge',1);
  const s = {...initial(c),rolls:MAX_ROLLS-1,pawns:[[7],[-1]]};
  compare(c,s,1);
  compare(c,roll(c,s,1),0);
  const limited = finiteEquityQuotient(c,initial(c),{horizon:3,budget:1});
  assert.equal(limited.status,'unresolved');
  assert.equal(limited.reason,'state-budget');
  assert.equal('equity' in limited,false);
});
