import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { replay } from '../src/audit.mjs';
import { puzzles } from '../src/puzzles.mjs';

const root = new URL('../build/pages/', import.meta.url);
const prefix = '/homeward-dice/';
const types = { html: 'text/html', mjs: 'text/javascript', css: 'text/css' };
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (!pathname.startsWith(prefix)) { response.writeHead(404).end(); return; }
  const name = pathname.slice(prefix.length) || 'index.html';
  if (!/^(?:core\/)?[a-z.-]+$/.test(name)) { response.writeHead(404).end(); return; }
  try {
    const data = await readFile(new URL(name, root));
    response.writeHead(200, { 'content-type': types[name.split('.').at(-1)] ?? 'application/octet-stream' });
    response.end(data);
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const production = process.argv.includes('--production');
const origin = production ? 'https://aneesh495.github.io' : 'http://127.0.0.1:' + server.address().port;
const executablePath = [process.env.HOMEWARD_CHROME,'/usr/bin/google-chrome','/usr/bin/chromium'].filter(Boolean).find(existsSync);
let browser;
const errors=[], unexpected=[];
try {
  if (production) {
    const expected = await readFile(new URL('app.mjs', root));
    let matching = false;
    for (let n=0; n<6 && !matching; n++) {
      const response = await fetch(origin + prefix + 'app.mjs', {cache:'no-store', signal:AbortSignal.timeout(10000)}).catch(()=>null);
      matching = response?.ok === true && expected.equals(Buffer.from(await response.arrayBuffer()));
      if (!matching && n<5) await new Promise(resolve=>setTimeout(resolve,5000));
    }
    assert.equal(matching,true,'live application must match the tested revision');
  }
  browser=await chromium.launch({executablePath,headless:true});
  async function pageFor(viewport) {
    const context=await browser.newContext({viewport,acceptDownloads:true});
    await context.route('**/*',async route=>{
      if(route.request().url().startsWith(origin+prefix)) return route.continue();
      unexpected.push(route.request().url()); await route.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('response',response=>{if(response.status()>=400)errors.push(response.status()+' '+response.url());});
    await page.goto(origin+prefix);
    return page;
  }
  const page=await pageFor({width:1440,height:900});
  await page.getByText('Play in this tab with the original rules', {exact:false}).waitFor();
  assert.equal(await page.locator('select[name=mode] option').count(),1);
  await page.getByRole('button',{name:'Open position'}).nth(0).click();
  await page.locator('#roll').click();
  await page.getByRole('button',{name:'Pawn 3 · finish'}).waitFor();
  await page.getByRole('button',{name:'Study',exact:true}).click();
  await page.getByRole('button',{name:'Compare pinned profiles'}).click();
  await page.getByRole('heading',{name:'Same roll · 4'}).waitFor();
  assert.match(await page.locator('#comparison').textContent(),/Pawn 2 · track 9 · capture 1/);
  assert.match(await page.locator('#comparison').textContent(),/Pawn 2 · track 9 · safe/);
  await page.getByRole('button',{name:'Analyze position'}).click();
  await page.getByRole('heading',{name:'Sampled equity'}).waitFor();
  await page.getByRole('button',{name:'Pawn 3 · finish'}).click();
  await page.getByText('Event 2 / 2').waitFor();
  await page.getByRole('button',{name:'Timeline',exact:true}).click();
  await page.getByRole('button',{name:'Previous event'}).click();
  await page.getByText('Coral · 1/4 home').waitFor();
  await page.getByRole('button',{name:'Live',exact:true}).click();
  await page.getByText('Coral · 2/4 home').waitFor();
  await page.getByRole('button',{name:'Fairness',exact:true}).click();
  const waiting=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download replay'}).click();
  const file=await waiting;
  const saved=JSON.parse(await readFile(await file.path(),'utf8'));
  assert.equal(replay(saved,{allowPrefix:true,scenario:puzzles.crossroads}).state.pawns[0][2],56);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const mobile=await pageFor({width:390,height:844});
  await mobile.getByRole('button',{name:'Open position'}).nth(1).click();
  await mobile.getByRole('heading',{name:'One step each'}).waitFor();
  await mobile.getByRole('button',{name:'Study',exact:true}).click();
  await mobile.getByRole('button',{name:'Analyze position'}).click();
  await mobile.getByText(/5\/9 for Coral/).waitFor();
  assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  console.log((production ? 'Production browser:' : 'Hosted browser:') + ' local-only setup, real puzzle play, exact and sampled analyses, replay verification, desktop/mobile, no external requests.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
