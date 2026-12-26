import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
}

test('--help and -h print usage and exit 0', () => {
  for (const flag of ['--help', '-h']) {
    const result = run([flag]);
    assert.equal(result.status, 0, flag + ' exit status');
    assert.match(result.stdout, /homeward-dice serve/);
    assert.match(result.stdout, /homeward-dice replay file\.json/);
    assert.equal(result.stderr, '');
  }
});
