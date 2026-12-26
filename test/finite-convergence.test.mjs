import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/rules.mjs';
import { initial } from '../src/engine.mjs';
import { exactStudy } from '../src/exact.mjs';
import { finiteStudy } from '../src/finite-exact.mjs';
import { finiteEquityQuotient } from '../src/finite-quotient.mjs';

function matches(fraction, n, d) {
  assert.equal(BigInt(fraction.numerator)*d,n*BigInt(fraction.denominator));
}

test('finite one-step microgame oscillates toward independently derived eventual equity', () => {
  const c = config({version:1,profile:'refuge',seats:2,pieces:1,track:8,homeLength:2});
  const state = {...initial(c),pawns:[[7],[7]]};
  matches(exactStudy(c,state).equity[0],5n,9n);
  // One face wins, one preserves turn, four pass:
  // p(h)=1/6+p(h-1)/6+4(1-p(h-1))/6=5/6-p(h-1)/2.
  // Therefore p(h)=5/9-(-1)^h/(18*2^h), and draw(h)=(5/6)^h.
  for(let h=0;h<=16;h++){
    const a = finiteStudy(c,state,{horizon:h});
    const b = finiteEquityQuotient(c,state,{horizon:h});
    assert.equal(a.status,'exact');
    assert.equal(b.status,'exact');
    const power=2n**BigInt(h);
    const sign=h%2===0?1n:-1n;
    matches(a.equity[0],10n*power-sign,18n*power);
    matches(a.distribution.horizonDraw,5n**BigInt(h),6n**BigInt(h));
    assert.deepEqual(a.equity,b.equity);
    assert.equal(a.distribution.matchDraw.numerator,'0');
  }
});

test('explicit finite budget envelope across three multi-pawn profiles', () => {
  // The quotient fits all of these measured six-roll fixtures under the
  // stated budget. A labelled budget failure is never treated as equality.
  for(const profile of ['refuge','relay','sprint']){
    const c=config({version:1,profile,seats:2,pieces:2,track:8,homeLength:2});
    const state={...initial(c),pawns:[[0,0],[0,0]]};
    for (const h of [3,4,5,6]) {
      const a=finiteStudy(c,state,{horizon:h,budget:20000});
      const b=finiteEquityQuotient(c,state,{horizon:h,budget:20000});
      assert.equal(b.status,'exact');
      assert.ok(b.visited<=20000);
      if(a.status==='exact') assert.deepEqual(a.equity,b.equity);
      else {
        assert.equal(a.status,'unresolved');
        assert.equal(a.reason,'state-budget');
        assert.equal('equity' in a,false);
      }
    }
  }
});
