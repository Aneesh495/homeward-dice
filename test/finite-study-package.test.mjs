import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { packageFiniteStudy } from '../tools/package-finite-study.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
function cmd(bin,args,cwd) {
  return spawnSync(bin,args,{cwd,encoding:'utf8',maxBuffer:16_000_000,timeout:30_000});
}
function result(p) {
  assert.equal(p.status,0,p.stderr);
  return JSON.parse(p.stdout);
}

test('source-only study package is reproducible, installs offline and replays both proof formats',()=>{
  const tmp=mkdtempSync(join(tmpdir(),'finite-study-package-test-'));
  try{
    const dirs=['a','b','relocated'].map(x=>join(tmp,x));
    dirs.forEach(x=>mkdirSync(x));
    const a=packageFiniteStudy(dirs[0]), b=packageFiniteStudy(dirs[1]);
    assert.equal(a.sha256,b.sha256);
    assert.deepEqual(readFileSync(a.filename),readFileSync(b.filename));
    const install=join(tmp,'install');
    const p=cmd('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund','--omit=dev',
      '--cache',join(tmp,'cache'),'--prefix',install,a.filename],tmp);
    assert.equal(p.status,0,p.stderr);
    const installed=join(install,'node_modules','homeward-dice-finite-study');
    const manifest=JSON.parse(readFileSync(join(installed,'source-manifest.json'),'utf8'));
    assert.equal(manifest.files.length,a.inputs);
    for(const item of manifest.files){
      const data=readFileSync(join(installed,item.path));
      assert.equal(data.length,item.bytes);
      assert.equal(hash(data),item.sha256);
    }
    assert.deepEqual(readdirSync(join(installed,'src')).sort(),
      ['board.mjs','engine.mjs','finite-certificate.mjs','finite-cli.mjs','finite-exact.mjs',
        'finite-quotient-certificate.mjs','finite-quotient.mjs','rules.mjs','study-entry.mjs'].sort());
    const repack=result(cmd(process.execPath,[join(installed,'tools/package-finite-study.mjs'),dirs[2]],tmp));
    assert.deepEqual(readFileSync(repack.filename),readFileSync(a.filename));
    const entry=join(install,'node_modules','.bin','homeward-finite');
    const fixture=join(installed,'fixtures','finite-study.json');
    const labelled=result(cmd(entry,['finite',fixture,'--horizon','2','--certificate'],tmp));
    const quotient=result(cmd(entry,['finite',fixture,'--horizon','2','--quotient-certificate'],tmp));
    assert.deepEqual(labelled.equity,quotient.equity);
    for(const report of [labelled,quotient]){
      const file=join(tmp,'proof.json');
      writeFileSync(file,JSON.stringify(report));
      assert.equal(result(cmd(entry,['verify-finite',file],tmp)).valid,true);
    }
    const bad=structuredClone(quotient);
    bad.certificate.rootFlipped=!bad.certificate.rootFlipped;
    const file=join(tmp,'tampered.json');
    writeFileSync(file,JSON.stringify(bad));
    assert.equal(cmd(entry,['verify-finite',file],tmp).status,1);
    assert.equal(cmd(entry,['serve'],tmp).status,1);
    console.log('offline source-only package: '+a.inputs+' inputs, '+a.bytes+' bytes, sha256='+a.sha256);
  } finally {rmSync(tmp,{recursive:true,force:true});}
});
