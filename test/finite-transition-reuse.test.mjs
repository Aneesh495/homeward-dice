import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/rules.mjs';
import { initial, roll, terminal, legalMoves, advance, applyMove } from '../src/engine.mjs';
import { finiteStudy } from '../src/finite-exact.mjs';
import { finiteEquityQuotient } from '../src/finite-quotient.mjs';

test('enumerated moves yield exactly the checked public transitions on reachable game histories',()=>{
  let seed=5711, compared=0;
  const next=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;};
  for(const profile of ['travel','refuge','blockade','relay','sprint'])for(const seats of [2,3,4]){
    const cfg=config({version:1,profile,seats,pieces:4,track:52,homeLength:6});
    for(let sample=0;sample<20;sample++){
      let state=initial(cfg,sample%seats);
      for(let tick=0;tick<60&&!terminal(state);tick++){
        if(!state.die){state=roll(cfg,state,1+next(6));continue;}
        const actions=legalMoves(cfg,state);
        const snapshot=JSON.stringify(state);
        for(const action of actions){
          assert.deepEqual(applyMove(cfg,state,action),advance(cfg,state,action.pawn));compared++;
        }
        assert.equal(JSON.stringify(state),snapshot);
        state=advance(cfg,state,actions[next(actions.length)].pawn);
      }
    }
  }
  assert.ok(compared>10000, String(compared));
});

test('finite studies retain all root alternatives and matching exact equity',()=>{
  for(const profile of ['travel','refuge','blockade','relay','sprint']){
    const cfg=config({version:1,profile,seats:2,pieces:3,track:8,homeLength:2});
    const root={...initial(cfg),pawns:[[0,2,4],[1,3,5]]};
    for(const face of [1,2,4,6]){
      const state=roll(cfg,root,face), options={horizon:2,budget:100000};
      const a=finiteStudy(cfg,state,options), b=finiteEquityQuotient(cfg,state,options);
      assert.equal(a.status,'exact');assert.equal(b.status,'exact');
      assert.deepEqual(b.equity,a.equity); assert.deepEqual(b.choices,a.choices.map(({pawn,equity})=>({pawn,equity})));
      if(state.die)assert.deepEqual(a.choices.map(c=>c.pawn),legalMoves(cfg,state).map(m=>m.pawn));
    }
  }
});
