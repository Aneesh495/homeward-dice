import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../src/rules.mjs';
import { puzzles, puzzleConfig } from '../src/puzzles.mjs';
import { terminal, legalMoves } from '../src/engine.mjs';
import { replay, header, draw } from '../src/audit.mjs';

async function adapter() {
  const dir = await mkdtemp(join(tmpdir(), 'homeward-web-'));
  await mkdir(join(dir, 'core'));
  await copyFile(new URL('../web/local-table.mjs', import.meta.url), join(dir, 'local-table.mjs'));
  for (const name of ['board','rules','engine','puzzles','bots','exact','finite-exact']) {
    await copyFile(new URL('../src/' + name + '.mjs', import.meta.url), join(dir, 'core', name + '.mjs'));
  }
  return { dir, LocalTable: (await import(pathToFileURL(join(dir,'local-table.mjs')).href)).LocalTable };
}
const req = i => i.toString(16).padStart(32, '0');

test('browser-local puzzle uses real engine and exports native-verifiable v1 prefix', async () => {
  const { dir, LocalTable } = await adapter();
  try {
    const table = new LocalTable();
    await assert.rejects(table.create({config:puzzleConfig(puzzles.crossroads), mode:'private', agents:['human','human'], puzzle:'crossroads'}), /browser-local/);
    const { id, invites } = await table.create({config:puzzleConfig(puzzles.crossroads), mode:'local', agents:['human','human'], puzzle:'crossroads'});
    assert.deepEqual(invites, []);
    await table.command(id,{at:0, type:'roll', request:req(1)});
    const comparison = table.compare(id,'refuge');
    assert.equal(comparison.face,4);
    assert.equal(comparison.profiles[0].moves.find(x=>x.pawn===1).captured.length,1);
    assert.equal(comparison.profiles[1].moves.find(x=>x.pawn===1).safe,true);
    await table.command(id,{at:1,type:'move',pawn:2,request:req(2)});
    const exported=table.export(id);
    assert.equal(exported.seed,null);
    const checked=replay(exported,{allowPrefix:true,scenario:puzzles.crossroads});
    assert.deepEqual(checked.state,table.get(id).state);
    assert.equal(checked.state.pawns[0][2],56);
    await assert.rejects(table.command(id,{at:1,type:'roll',request:req(3)}), /advanced/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('completed browser-local match reveals exact independently verified native seed and all rolls', async () => {
  const { dir, LocalTable } = await adapter();
  try {
    const table = new LocalTable();
    const cfg=config({version:1,profile:'sprint',seats:2,pieces:1,track:8,homeLength:2,study:true});
    const { id }=await table.create({config:cfg,mode:'local',agents:['human','human']});
    let count=0;
    while (!terminal(table.get(id).state) && count<1000) {
      const state=table.get(id).state;
      await table.command(id,{at:count,type:state.die?'move':'roll',
        pawn:state.die?legalMoves(cfg,state)[0].pawn:undefined,request:req(count+1)});
      count++;
    }
    assert(terminal(table.get(id).state));
    const exported=table.export(id);
    assert.match(exported.seed,/^[a-f0-9]{64}$/);
    assert.deepEqual(exported.head,header(id,cfg,exported.seed));
    for (const event of exported.events.filter(event=>event.type==='roll')) {
      assert.deepEqual(event.receipt,draw(exported.seed,event.receipt.index,6));
    }
    assert.deepEqual(replay(exported).state,exported.result);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('browser-local bots advance authored turn without an HTTP request', async () => {
  const { dir, LocalTable } = await adapter();
  try {
    const table = new LocalTable({botDelay:1});
    const { id } = await table.create({config:puzzleConfig(puzzles.waiting),mode:'local',agents:['strategic','human'],puzzle:'waiting'});
    for (let i=0; i<200 && table.get(id).count===0; i++) await new Promise(resolve=>setTimeout(resolve,5));
    const view=table.get(id);
    assert.equal(view.count,1);
    assert.equal(view.state.turn,1);
    assert.equal(view.events[0].receipt.face,3);
    assert.equal(view.unavailable,false);
    assert.deepEqual(replay(table.export(id),{allowPrefix:true,scenario:puzzles.waiting}).state,view.state);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('local HTTP analysis worker resolves every actual core module dependency', async () => {
  const { createApp } = await import('../src/server.mjs');
  const dir = await mkdtemp(join(tmpdir(),'homeward-worker-'));
  const { server } = createApp(dir);
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    for(const name of ['engine','board','rules','puzzles','bots','exact','finite-exact']) {
      const response=await fetch(origin+'/core/'+name+'.mjs');
      assert.equal(response.status,200,name);
      assert.match(response.headers.get('content-type'),/javascript/);
      assert((await response.text()).length>0);
    }
  } finally {
    await new Promise(resolve=>server.close(resolve));
    await rm(dir,{recursive:true,force:true});
  }
});
