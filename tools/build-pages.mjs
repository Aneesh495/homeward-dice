import { mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
const out = new URL('../build/pages/', import.meta.url);
await rm(out, { recursive: true, force: true });
await mkdir(new URL('core/', out), { recursive: true });
for (const name of ['app.mjs','view.mjs','worker.mjs','local-table.mjs','style.css']) {
  await copyFile(new URL('../web/' + name, import.meta.url), new URL(name, out));
}
for (const name of ['board','rules','engine','puzzles','bots','exact','finite-exact']) {
  await copyFile(new URL('../src/' + name + '.mjs', import.meta.url), new URL('core/' + name + '.mjs', out));
}
const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
await writeFile(new URL('index.html', out), html.replace('<html lang="en">', '<html lang="en" data-mode="browser-local">')
  .replace('<option value="private">Private room</option>', ''));
await writeFile(new URL('.nojekyll', out), '');
