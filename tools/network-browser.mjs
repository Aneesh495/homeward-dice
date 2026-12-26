import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { terminal } from '../src/engine.mjs';
import { replay, secret } from '../src/audit.mjs';
import { http, independentResult } from './room-gates.mjs';

try {

const parsed = new URL(process.env.HOMEWARD_PROBE_ORIGIN);
assert(/^[a-z0-9-]+\.trycloudflare\.com$/.test(parsed.host) && parsed.protocol === 'https:' &&
  parsed.href === parsed.origin + '/', 'Expected an HTTPS Quick Tunnel origin.');
const origin = parsed.origin;
const probeKey = process.env.HOMEWARD_PROBE_KEY;
assert(/^[a-f0-9]{48}$/.test(probeKey ?? ''), 'Missing probe bootstrap key.');
const revision = process.env.GITHUB_SHA;

async function exercise() {
  const info = await http(origin, '/__homeward_probe', { token: probeKey });
  assert.equal(info.authority.revision, revision);
  assert.equal(info.authority.platform, 'darwin');
  assert.equal(process.platform, 'linux');
  const route = '/api/rooms/' + info.id;
  const status = await fetch(origin + route, { signal: AbortSignal.timeout(5000) });
  assert.equal(status.status, 403);
  const opening = await http(origin, route, { token: info.watch });
  assert.equal(opening.seed, null);
  const remote = { platform: process.platform, arch: process.arch, node: process.version };
  const { launchBrowser } = await import('./browser.mjs');
  const browser = await launchBrowser();
  const browserErrors = [];
  const actions = [];
  let packet;
  try {
    const open = async token => {
      const context = await browser.newContext();
      const tab = await context.newPage();
      tab.setDefaultTimeout(12_000);
      tab.on('pageerror', error => browserErrors.push(error.message));
      await tab.goto(origin + '/#room=' + info.id + '.' + token);
      await tab.getByRole('heading', { name: 'The board' }).waitFor();
      return tab;
    };
    const [seat, spectator] = await Promise.all([open(info.away), open(info.watch)]);
    assert.equal(await spectator.locator('#roll').isVisible(), false);
    const started = Date.now();
    let current = opening;
    let reloaded = false;
    while (!terminal(current.state)) {
      assert(Date.now() - started < 100_000, 'Timed out before the HTTPS room finished.');
      if (current.state.turn === 1) {
        const cursor = current.count;
        await seat.getByText('Event ' + cursor + ' / ' + cursor, { exact: true }).waitFor();
        const control = current.state.die ? seat.locator('#moves button').first() : seat.locator('#roll');
        await control.click();
        // The host can append its own turn before this client observes the suffix.
        let accepted;
        for (let attempt = 0; attempt < 16; attempt++) {
          const advanced = await http(origin, route + '?after=' + cursor, { token: info.watch });
          accepted = advanced.events[0];
          if (accepted) break;
          await pause(100);
        }
        assert.equal(accepted?.actor, 1);
        assert.equal(accepted.type, current.state.die ? 'move' : 'roll');
        actions.push(accepted.seq);
        if (!reloaded) {
          await seat.reload();
          await seat.getByRole('heading', { name: 'The board' }).waitFor();
          reloaded = true;
        }
      } else await pause(130);
      current = await http(origin, route + '?after=' + current.count, { token: info.watch });
    }
    const rejected = await http(origin, route + '/command', { token: info.watch, status: 403, body: {
      type: 'roll', at: current.count, request: secret(16)
    } });
    assert.equal(rejected.code, 'unauthorized_turn');
    await spectator.getByRole('heading', { name: /wins/ }).waitFor();
    await spectator.getByRole('button', { name: 'Fairness', exact: true }).click();
    await spectator.getByText(current.seed, { exact: true }).waitFor();
    const downloaded = spectator.waitForEvent('download');
    await spectator.getByRole('button', { name: 'Download replay' }).click();
    const file = await (await downloaded).path();
    packet = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(independentResult(packet), replay(packet).state);
    assert.deepEqual(packet.result, current.state);
    assert.deepEqual(actions, packet.events.filter(event => event.actor === 1).map(event => event.seq));
    assert.equal(packet.head.commitment, opening.head.commitment);
    assert.deepEqual(browserErrors, []);
    let host;
    for (let attempt = 0; attempt < 5; attempt++) {
      host = await http(origin, '/__homeward_proof', { token: probeKey });
      if (host.done) break;
      await pause(250);
    }
    assert.equal(host.done, true);
    assert.deepEqual(host.authority, info.authority);
    assert.deepEqual(host.hostEvents, packet.events.filter(event => event.actor === 0).map(event => event.seq));
    assert(host.hostEvents.length > 0 && actions.length > 0);
    const record = { version: 1, transport: 'https', provider: 'Cloudflare Quick Tunnel', host, remote,
      remoteEvents: actions, browser: browser.version(), macSeat: 0, linuxSeat: 1, spectatorReadOnly: true,
      reloaded, seedHiddenDuringPlay: true, browserErrors, replay: packet };
    writeFileSync(process.argv[2], JSON.stringify(record, null, 2) + '\n');
    console.log('Verified cross-machine HTTPS room with ' + actions.length + ' browser events and ' +
      host.hostEvents.length + ' host events.');
  } finally {
    await Promise.allSettled(browser.contexts().map(context => context.close()));
    await browser.close();
  }
}

try { await exercise(); }
catch (error) {
  // Playwright's navigation diagnostics can include private invite fragments.
  console.error(String(error.message).replace(/#room=[a-f0-9]+\.[a-f0-9]+/g, '#room=[redacted]'));
  process.exitCode = 1;
}
} catch (error) {
  const reason = error && error.message ? error.message : String(error);
  console.error('Homeward Dice network browser: ' + reason);
  process.exitCode = 1;
}
