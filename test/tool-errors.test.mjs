
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = (tool, args) => spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: 'utf8', timeout: 20000 });

test('evidence reports an unknown command without a stack trace', () => {
  const result = run('tools/evidence.mjs', ['/no/such']);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /^Homeward Dice evidence: Use capture or verify\./);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});

test('network browser reports an invalid URL without a stack trace', () => {
  const result = run('tools/network-browser.mjs', ['/no/such']);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /^Homeward Dice network browser: Invalid URL/);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});

test('network host reports a failure without a stack trace', () => {
  const result = run('tools/network-host.mjs', ['/no/such']);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /^Homeward Dice network host:/);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});
