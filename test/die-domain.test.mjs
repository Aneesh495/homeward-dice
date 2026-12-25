import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config } from '../src/rules.mjs';
import { initial, legalMoves } from '../src/engine.mjs';

test('hypothetical move queries reject impossible die faces', () => {
  const cfg=config({version:1,profile:'refuge',seats:2,pieces:1,track:12,homeLength:3});
  const state={...initial(cfg),pawns:[[0],[0]]};
  for(const face of [7,-1,.5,NaN,Infinity,'6',null]) {
    assert.throws(()=>legalMoves(cfg,state,face),{code:'invalid_face'});
  }
  assert.deepEqual(legalMoves(cfg,state,0),[]);
  assert.equal(legalMoves(cfg,state,6)[0].to,6);
});
