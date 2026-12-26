#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const inputs = [
  'LICENSE',
  'docs/finite-study.md',
  'fixtures/finite-study.json',
  'src/board.mjs',
  'src/engine.mjs',
  'src/finite-certificate.mjs',
  'src/finite-cli.mjs',
  'src/finite-exact.mjs',
  'src/finite-quotient-certificate.mjs',
  'src/finite-quotient.mjs',
  'src/rules.mjs',
  'src/study-entry.mjs',
  'tools/package-finite-study.mjs',
];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

/** Build only the explicit offline study source files, without a web/runtime
 * installation or package-registry dependency. The npm version is inherited
 * from the pinned toolchain; repeated builds in that toolchain must agree. */
export function packageFiniteStudy(destination) {
  const out = realpathSync(destination);
  if (!statSync(out).isDirectory()) throw Error('Expected an existing destination directory');
  const stage=mkdtempSync(join(tmpdir(),'homeward-finite-source-'));
  try {
    const version=JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;
    const spec={name:'homeward-dice-finite-study',version,private:true,type:'module',
      description:'Offline finite fictional-board mathematical study',license:'MIT',
      engines:{node:'>=24 <25'},bin:{'homeward-finite':'src/study-entry.mjs'},
      files:['src','fixtures','docs','LICENSE','source-manifest.json','tools/package-finite-study.mjs']};
    const entries=[];
    for(const name of inputs){
      const bytes=readFileSync(join(root,name));
      const target=join(stage,name);
      mkdirSync(dirname(target),{recursive:true});
      writeFileSync(target,bytes);
      chmodSync(target,name==='src/study-entry.mjs'?0o755:0o644);
      entries.push({path:name,bytes:bytes.length,sha256:hash(bytes)});
    }
    const metadata=Buffer.from(JSON.stringify(spec,null,2)+'\n');
    writeFileSync(join(stage,'package.json'),metadata);
    entries.push({path:'package.json',bytes:metadata.length,sha256:hash(metadata)});
    entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
    writeFileSync(join(stage,'source-manifest.json'),JSON.stringify({
      version:1,scope:'offline-finite-study-source',files:entries
    },null,2)+'\n');
    const npm=spawnSync('npm',['pack','--offline','--ignore-scripts','--json','--cache',join(stage,'.npm-cache'),'--pack-destination',out],
      {cwd:stage,encoding:'utf8',timeout:30_000,maxBuffer:2_000_000});
    if(npm.status!==0) throw Error('Offline packaging failed: '+(npm.stderr||npm.error?.message||npm.status));
    const result=JSON.parse(npm.stdout)[0];
    const filename=join(out,result.filename);
    const bytes=readFileSync(filename);
    return {filename,bytes:bytes.length,sha256:hash(bytes),inputs:entries.length};
  } finally {rmSync(stage,{recursive:true,force:true});}
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(packageFiniteStudy(process.argv[2]),null,2)); }
  catch(error) {console.error(error.message);process.exitCode=1;}
}
