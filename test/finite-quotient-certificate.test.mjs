import assert from 'node:assert/strict';
import test from 'node:test';
import { config, MAX_ROLLS } from '../src/rules.mjs';
import { initial, roll } from '../src/engine.mjs';
import { finiteStudy } from '../src/finite-exact.mjs';
import { finiteEquityQuotient } from '../src/finite-quotient.mjs';
import { verifyFiniteQuotientCertificate } from '../src/finite-quotient-certificate.mjs';

function cfg(profile='sprint',pieces=2) {
  return config({version:1,profile,seats:2,pieces,track:8,homeLength:2});
}
function prove(c,state,horizon) {
  const a=finiteStudy(c,state,{horizon});
  const b=finiteEquityQuotient(c,state,{horizon,certificate:true});
  assert.equal(a.status,'exact');
  assert.equal(b.status,'exact');
  assert.deepEqual(b.equity,a.equity);
  assert.deepEqual(b.optimalPawns,a.optimalPawns);
  const r=verifyFiniteQuotientCertificate(b.certificate);
  assert.equal(r.valid,true);
  assert.equal(BigInt(r.numerator)*BigInt(b.equity[0].denominator),
    BigInt(r.denominator)*BigInt(b.equity[0].numerator));
  return r;
}

test('quotient proof replays every orbit against labelled recurrence', () => {
  let nodes=0, edges=0, members=0, roots=0;
  for(const profile of ['travel','refuge','blockade','relay','sprint']){
    const c=cfg(profile);
    for(const turn of [0,1]){
      for(const pawns of [[[0,0],[2,3]], [[3,1],[4,0]], [[6,7],[5,6]]]){
        const s={...initial(c,turn),pawns};
        for(const h of [0,1,2]){
          const states=[s,roll(c,s,2)];
          for(const root of states){
            const r=prove(c,root,h);
            nodes+=r.nodes;edges+=r.replayedEdges;members+=r.orbitMembers;roots++;
          }
        }
      }
    }
  }
  assert.equal(roots,180);
  assert.ok(nodes>roots);
  assert.ok(edges>0&&members>0);
  console.log('quotient proof: '+roots+' roots, '+nodes+' nodes, '+edges+' edges, '+members+' move orbit members replayed');
});

test('root seat complement and pawn aliases are scalar-only',()=>{
  const c=cfg();
  const root={...initial(c,1),pawns:[[1,0],[5,5]],die:1};
  const a=finiteEquityQuotient(c,root,{horizon:2,certificate:true});
  const swapped={...root,turn:0,pawns:[root.pawns[1].slice().reverse(),root.pawns[0].slice().reverse()]};
  const b=finiteEquityQuotient(c,swapped,{horizon:2,certificate:true});
  assert.deepEqual(a.equity,b.equity.slice().reverse());
  assert.ok(verifyFiniteQuotientCertificate(a.certificate).orbitMembers>0);
  assert.equal(a.certificate.root,b.certificate.root);
  assert.deepEqual(a.certificate.nodes,b.certificate.nodes);
  assert.equal(a.certificate.rootFlipped,true);
  assert.equal(b.certificate.rootFlipped,false);
});

test('incorrect proof masses, orientation, orbits and tie witnesses are rejected',()=>{
  const c=cfg(), state={...initial(c),pawns:[[1,0],[0,0]],die:1};
  const proof=finiteEquityQuotient(c,state,{horizon:2,certificate:true}).certificate;
  const change=(fn)=>{
    const mutated=structuredClone(proof);fn(mutated);
    assert.throws(()=>verifyFiniteQuotientCertificate(mutated),
      {code:'finite_quotient_certificate_invalid'});
  };
  const root=p=>p.nodes.find(n=>n.id===p.root);
  change(p=>{p.rootFlipped=!p.rootFlipped;});
  change(p=>{p.rootMass=String(BigInt(p.rootMass)+1n);});
  change(p=>{root(p).edges[0].flipped=!root(p).edges[0].flipped;});
  change(p=>{root(p).edges.pop();});
  change(p=>{root(p).selectedFrom=999;});
  change(p=>{root(p).state.pawns[0].reverse();});
  change(p=>{p.nodes.push(structuredClone(p.nodes[0]));});
  change(p=>{const n=p.nodes.find(x=>x.kind==='leaf');n.mass=String(BigInt(n.mass)===0n?1n:0n);});
  change(p=>{p.nodes=p.nodes.filter(x=>x.id!==root(p).edges[0].child);});
});

test('certificate budget is explicit, terminal root and match-cap leaves verify',()=>{
  const c=cfg('refuge',1), state={...initial(c),pawns:[[7],[7]]};
  const stopped=finiteEquityQuotient(c,state,{horizon:2,certificate:true,certificateBudget:1});
  assert.equal(stopped.status,'unresolved');
  assert.equal(stopped.reason,'certificate-budget');
  assert.equal('certificate' in stopped,false);
  prove(c,{...state,turn:1,rolls:MAX_ROLLS-1},1);
  prove(c,{...state,turn:1,winner:1,pawns:[[7],[8]]},2);
});
