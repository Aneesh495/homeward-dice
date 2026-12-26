import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const fixture = fileURLToPath(new URL('../fixtures/finite-study.json', import.meta.url));
const run = args => spawnSync(process.execPath,[cli,...args],
  {encoding:'utf8',maxBuffer:16_000_000});
const parsed = result => {
  assert.equal(result.status,0,result.stderr);
  return JSON.parse(result.stdout);
};

test('offline finite study, detached JSON proof check and quotient from the actual CLI', () => {
  const dir = mkdtempSync(join(tmpdir(),'finite-study-'));
  try {
    const a = parsed(run(['finite',fixture,'--horizon','2','--certificate']));
    assert.equal(a.status,'exact');
    const certificate = join(dir,'certificate.json');
    writeFileSync(certificate,JSON.stringify(a.certificate));
    const proof = parsed(run(['verify-finite',certificate]));
    assert.equal(proof.valid,true);
    assert.equal(proof.denominator,'36');
    const wholeReport = join(dir,'report.json');
    writeFileSync(wholeReport,JSON.stringify(a));
    assert.deepEqual(parsed(run(['verify-finite',wholeReport])),proof);
    const quotient = parsed(run(['finite',fixture,'--horizon','2','--quotient']));
    assert.deepEqual(quotient.equity,a.equity);
    assert.equal('distribution' in quotient,false);
    assert.equal('certificate' in quotient,false);
    const bad = structuredClone(a.certificate);
    bad.nodes.find(n=>n.id===bad.root).edges.pop();
    writeFileSync(certificate,JSON.stringify(bad));
    assert.equal(run(['verify-finite',certificate]).status,1);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('offline CLI distinguishes unresolved budget from malformed input and incompatible modes', () => {
  const r = run(['finite',fixture,'--horizon','3','--budget','1','--certificate']);
  assert.equal(r.status,2);
  const unresolved = JSON.parse(r.stdout);
  assert.equal(unresolved.status,'unresolved');
  assert.equal('equity' in unresolved,false);
  assert.equal('certificate' in unresolved,false);
  assert.equal(run(['finite',fixture,'--quotient','--certificate']).status,1);
  assert.equal(run(['finite',fixture,'--horizon','2.5']).status,1);
  assert.equal(run(['finite',fixture,'--certificate-budget','1']).status,1);
  const dir = mkdtempSync(join(tmpdir(),'finite-invalid-'));
  try {
    const file = join(dir,'bad.json');
    writeFileSync(file,'{');
    assert.equal(run(['finite',file]).status,1);
    assert.equal(run(['finite',dir]).status,1);
  } finally { rmSync(dir,{recursive:true,force:true}); }
  assert.match(run(['--help']).stdout,/homeward-dice finite file\.json/);
});

test('offline quotient certificate uses its own verification mode and survives report wrapping', () => {
  const dir=mkdtempSync(join(tmpdir(),'quotient-proof-'));
  try {
    const result=parsed(run(['finite',fixture,'--horizon','2','--quotient-certificate']));
    assert.equal(result.status,'exact');
    assert.equal('distribution' in result,false);
    const file=join(dir,'proof.json');
    writeFileSync(file,JSON.stringify(result.certificate));
    const proof=parsed(run(['verify-finite',file]));
    assert.equal(proof.valid,true);
    assert.equal(proof.denominator,'72');
    writeFileSync(file,JSON.stringify(result));
    assert.deepEqual(parsed(run(['verify-finite',file])),proof);
    const bad=structuredClone(result.certificate);
    bad.rootFlipped=!bad.rootFlipped;
    writeFileSync(file,JSON.stringify(bad));
    assert.equal(run(['verify-finite',file]).status,1);
    const limit=run(['finite',fixture,'--horizon','2','--quotient-certificate','--certificate-budget','1']);
    assert.equal(limit.status,2);
    assert.equal(JSON.parse(limit.stdout).reason,'certificate-budget');
    assert.equal('certificate' in JSON.parse(limit.stdout),false);
    for(const flag of ['--certificate','--quotient']) {
      assert.equal(run(['finite',fixture,'--quotient-certificate',flag]).status,1);
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
