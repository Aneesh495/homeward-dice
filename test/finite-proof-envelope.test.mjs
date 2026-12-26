import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../src/rules.mjs';
import { initial } from '../src/engine.mjs';
import { finiteEquityQuotient } from '../src/finite-quotient.mjs';
import { verifyFiniteQuotientCertificate } from '../src/finite-quotient-certificate.mjs';

test('six-roll detached quotient proofs fit the stated node and byte envelope',()=>{
  const cases=[['refuge',14580,16254],['relay',16412,18541],['sprint',14413,15857]];
  for(const [profile,expansions,nodes] of cases){
    const c=config({version:1,profile,seats:2,pieces:2,track:8,homeLength:2});
    const s={...initial(c),pawns:[[0,0],[0,0]]};
    const result=finiteEquityQuotient(c,s,{horizon:6,budget:20000,certificate:true,
      certificateBudget:nodes});
    assert.equal(result.status,'exact',profile);
    assert.equal(result.visited,expansions,profile);
    const proof=verifyFiniteQuotientCertificate(result.certificate);
    assert.equal(proof.nodes,nodes);
    assert.equal(proof.expanded,expansions);
    assert.equal(BigInt(proof.numerator)*BigInt(result.equity[0].denominator),
      BigInt(proof.denominator)*BigInt(result.equity[0].numerator));
    const bytes=Buffer.byteLength(JSON.stringify(result.certificate));
    assert.ok(bytes<32_000_000,profile);
    const short=finiteEquityQuotient(c,s,{horizon:6,budget:20000,certificate:true,
      certificateBudget:nodes-1});
    assert.equal(short.status,'unresolved',profile);
    assert.equal(short.reason,'certificate-budget');
    assert.equal('equity' in short,false);
    assert.equal('certificate' in short,false);
    console.log(profile+' proof nodes='+nodes+' edges='+proof.replayedEdges+
      ' orbit-members='+proof.orbitMembers+' bytes='+bytes);
  }
});
