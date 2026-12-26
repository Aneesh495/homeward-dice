import assert from 'node:assert/strict';
import test from 'node:test';
import { config, MAX_ROLLS } from '../src/rules.mjs';
import { initial, roll } from '../src/engine.mjs';
import { finiteStudy } from '../src/finite-exact.mjs';
import { verifyFiniteCertificate } from '../src/finite-certificate.mjs';

function cfg(profile = 'refuge', pieces = 1) {
  return config({ version: 1, profile, seats: 2, pieces, track: 8, homeLength: 2 });
}

function verifyStudy(c, state, h) {
  const result = finiteStudy(c, state, { horizon: h, certificate: true });
  const evidence = verifyFiniteCertificate(JSON.parse(JSON.stringify(result.certificate)));
  assert.equal(evidence.valid, true);
  assert.equal(evidence.denominator, String(6n ** BigInt(h)));
  assert.equal(evidence.expanded, result.visited);
  assert.equal(evidence.replayedEdges, result.transitions);
  const names = ['seat0Win', 'seat1Win', 'matchDraw', 'horizonDraw'];
  names.forEach((name, i) => {
    const f = result.distribution[name];
    assert.equal(BigInt(f.numerator) * BigInt(evidence.denominator),
      BigInt(evidence.counts[i]) * BigInt(f.denominator));
  });
  return result;
}

test('complete finite witness independently replays every local recurrence and serializes deterministically', () => {
  for (const profile of ['travel','refuge','blockade','relay','sprint']) {
    const c = cfg(profile, 2);
    const state = { ...initial(c), pawns: [[0, 3], [5, 7]] };
    const result = verifyStudy(c, state, 3);
    const repeat = finiteStudy(c,state,{horizon:3,certificate:true});
    assert.equal(JSON.stringify(result.certificate), JSON.stringify(repeat.certificate));
    const reordered = { pawns: state.pawns, draw: state.draw, winner: state.winner,
      rolls: state.rolls, die: state.die, turn: state.turn, extra: 'study label' };
    assert.equal(JSON.stringify(result.certificate),
      JSON.stringify(finiteStudy(c,reordered,{horizon:3,certificate:true}).certificate));
    assert.ok(result.certificate.nodes.length >= result.visited);
  }
});

test('proof includes exact current pending action and distinct cap/cutoff leaves', () => {
  const c = cfg('refuge');
  const state = { ...initial(c), rolls: MAX_ROLLS - 1, pawns: [[7],[-1]] };
  const result = verifyStudy(c,state,1);
  const nodes = result.certificate.nodes;
  assert.ok(nodes.some(node => node.kind === 'leaf' && node.state.draw));
  assert.ok(nodes.some(node => node.kind === 'leaf' && node.state.winner === 0));
  const pending = roll(c,state,1);
  const last = verifyStudy(c,pending,0);
  assert.equal(last.bestPawn,0);
  assert.equal(last.certificate.nodes.find(n => n.id === last.certificate.root).kind,'move');
  const cutoff = verifyStudy(c,initial(c),0);
  assert.equal(cutoff.certificate.nodes.length,1);
  assert.equal(cutoff.distribution.horizonDraw.numerator,'1');
});

test('independent verifier rejects mutated masses, omitted transitions, wrong children and unreachable nodes', () => {
  const c = cfg(), state = initial(c);
  const original = verifyStudy(c,state,3).certificate;
  function reject(change) {
    const bad = structuredClone(original);
    change(bad);
    assert.throws(() => verifyFiniteCertificate(bad));
  }
  reject(bad => {
    const leaf = bad.nodes.find(n => n.kind === 'leaf');
    const i = leaf.counts.findIndex(x => x !== '0');
    const j = (i + 1) % 4;
    [leaf.counts[i], leaf.counts[j]] = [leaf.counts[j], leaf.counts[i]];
  });
  reject(bad => bad.nodes.find(n => n.id === bad.root).edges.pop());
  reject(bad => {
    const edges = bad.nodes.find(n => n.id === bad.root).edges;
    edges[0].face = 2;
  });
  reject(bad => {
    const root = bad.nodes.find(n => n.id === bad.root);
    root.edges[0].child = bad.root;
  });
  reject(bad => bad.nodes.push(structuredClone(bad.nodes[0])));
  reject(bad => {
    const other = verifyStudy(c, {...state, draw:true}, 0).certificate.nodes[0];
    bad.nodes.push(other);
  });
  reject(bad => { bad.nodes.find(n => n.id === bad.root).counts[0] = '01'; });
  reject(bad => { bad.budget = 1; });
  reject(bad => { bad.nodeBudget = 1; });
});

test('policy witness verifies tie-break rather than only equal equity', () => {
  const c = cfg('refuge',2);
  const s = { ...initial(c), pawns: [[2,2],[1,3]] };
  const pending = roll(c,s,1);
  const result = verifyStudy(c,pending,2);
  assert.deepEqual(result.optimalPawns,[0,1]);
  const bad = structuredClone(result.certificate);
  bad.nodes.find(n => n.id === bad.root).selected = 1;
  assert.throws(() => verifyFiniteCertificate(bad), /Selected policy/);
});

test('exhausted state or certificate budget returns no partial witness', () => {
  const c = cfg(), s = initial(c);
  for (const [opts, reason] of [
    [{budget:1}, 'state-budget'],
    [{certificateBudget:1}, 'certificate-budget'],
  ]) {
    const r = finiteStudy(c,s,{horizon:3,certificate:true,...opts});
    assert.equal(r.status,'unresolved');
    assert.equal(r.reason,reason);
    assert.equal('certificate' in r,false);
    assert.equal('equity' in r,false);
  }
});
