import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox, webkit } from 'playwright-core';
import { config } from '../src/rules.mjs';
import { puzzles } from '../src/puzzles.mjs';
import { terminal } from '../src/engine.mjs';
import { http, independentResult, serverAt } from './room-gates.mjs';

const locations = [
  process.env.HOMEWARD_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'
].filter(Boolean);

const engines = { chromium, firefox, webkit };

export async function launchBrowser(name = 'chromium') {
  assert(Object.hasOwn(engines, name), 'Unsupported browser engine ' + name);
  if (name === 'chromium') {
    const executablePath = locations.find(existsSync);
    assert(executablePath, 'Set HOMEWARD_CHROME to a Chrome or Chromium executable.');
    return chromium.launch({ executablePath, headless: true, args: ['--disable-dev-shm-usage'] });
  }
  return engines[name].launch({ headless: true });
}

export async function browserGate(screenshot, name = 'chromium') {
  const dir = mkdtempSync(join(tmpdir(), 'homeward-browser-'));
  const app = await serverAt(dir, 5);
  let browser;
  const errors = [];
  const external = [];
  try {
    browser = await launchBrowser(name);
    async function client(options) {
      const context = await browser.newContext(options);
      await context.route('**/*', async route => {
        if (route.request().url().startsWith(app.url + '/')) await route.continue();
        else {
          external.push(route.request().url());
          await route.abort();
        }
      });
      const page = await context.newPage();
      page.setDefaultTimeout(10_000);
      page.on('pageerror', error => errors.push(error.message));
      return page;
    }
    const page = await client({ viewport: { width: 1440, height: 1100 } });
    await page.goto(app.url);
    await page.getByRole('button', { name: 'Open position' }).nth(0).click();
    await page.locator('#roll').waitFor();
    await page.locator('#roll').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Pawn 3 · finish' }).waitFor();
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await page.getByRole('button', { name: 'Compare pinned profiles' }).click();
    await page.getByRole('heading', { name: 'Same roll · 4' }).waitFor();
    assert.match(await page.locator('#comparison').textContent(), /Pawn 2 · track 9 · capture 1/);
    assert.match(await page.locator('#comparison').textContent(), /Pawn 2 · track 9 · safe/);
    await page.getByRole('button', { name: 'Analyze position' }).click();
    await page.getByRole('heading', { name: 'Sampled equity' }).waitFor();
    assert.match(await page.locator('#analysis').textContent(), /96 trials per choice/);
    if (screenshot) await page.screenshot({ path: screenshot, fullPage: true });
    await page.getByRole('button', { name: 'Pawn 3 · finish' }).focus();
    await page.keyboard.press('Enter');
    await page.getByText('Event 2 / 2').waitFor();
    await page.getByText('Coral · 2/4 home').waitFor();
    const match = page.url().match(/#room=([a-f0-9]+)\.([a-f0-9]+)/);
    assert(match);
    const challenge = await http(app.url, '/api/rooms/' + match[1] + '/export', { token: match[2] });
    assert.equal(independentResult(challenge, puzzles.crossroads).pawns[0][2], 56);
    await page.getByRole('button', { name: 'Timeline', exact: true }).click();
    await page.getByRole('button', { name: 'Previous event' }).click();
    await page.getByText('Coral · 1/4 home').waitFor();
    await page.getByRole('button', { name: 'Live', exact: true }).click();
    await page.getByText('Coral · 2/4 home').waitFor();
    await page.getByRole('button', { name: 'Fairness', exact: true }).click();
    await page.getByText('Revealed at the end of play').waitFor();

    await page.getByRole('button', { name: 'New table', exact: true }).click();
    await page.getByRole('button', { name: 'Open position' }).nth(1).click();
    await page.getByRole('heading', { name: 'One step each' }).waitFor();
    await page.getByRole('button', { name: 'Study', exact: true }).click();
    await page.getByRole('button', { name: 'Analyze position' }).click();
    await page.getByText(/5\/9 for Coral/).waitFor();

    await page.getByRole('button', { name: 'New table', exact: true }).click();
    await page.getByRole('button', { name: 'Open position' }).nth(2).click();
    await page.getByRole('heading', { name: 'Bring both home' }).waitFor();
    await page.locator('#roll').click();
    await page.getByRole('button', { name: 'Pawn 1 · finish · roll again' }).click();
    await page.getByText('Event 2 / 2').waitFor();
    await page.getByText('Coral · 1/2 home').waitFor();
    await page.getByRole('heading', { name: 'Coral to play' }).waitFor();

    await page.getByRole('button', { name: 'New table', exact: true }).click();
    await page.locator('#profile').selectOption('custom');
    await page.getByLabel('Allow stacks').uncheck();
    await page.getByLabel('Blockades', { exact: true }).check();
    await page.getByRole('button', { name: 'Start table' }).click();
    await page.getByText('Blockades require stacking.').waitFor();
    await page.getByLabel('Allow stacks').check();
    await page.getByRole('button', { name: 'Start table' }).click();
    await page.getByText('Custom rules', { exact: true }).last().waitFor();

    const cfg = config({ version: 1, profile: 'sprint', seats: 2, pieces: 1, track: 8, homeLength: 2 });
    const online = await http(app.url, '/api/rooms', { status: 201,
      body: { config: cfg, mode: 'private', agents: ['human', 'human'] } });
    const seatInvites = online.invites.filter(access => access.seats.length);
    const spectator = online.invites.find(access => !access.seats.length);
    const narrowViewport = { viewport: { width: 390, height: 844 } };
    const second = await client(name === 'firefox' ? narrowViewport : { ...narrowViewport, isMobile: true, hasTouch: true });
    const watch = await client();
    const invite = role => app.url + '/#room=' + online.id + '.' + role.token;
    await Promise.all([page.goto(invite(seatInvites[0])), second.goto(invite(seatInvites[1])), watch.goto(invite(spectator))]);
    await watch.getByRole('heading', { name: 'The board' }).waitFor();
    assert.equal(await watch.locator('#study-tab').isVisible(), false);
    assert.equal(await watch.locator('#roll').isVisible(), false);
    assert.equal(await second.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    const path = '/api/rooms/' + online.id;
    let position = await http(app.url, path, { token: spectator.token });
    const played = new Set();
    for (let index = 0; !terminal(position.state) && index < 300; index++) {
      const seat = position.state.turn;
      const actor = seat === 0 ? page : second;
      const button = position.state.die ? actor.locator('#moves button').first() : actor.locator('#roll');
      await button.waitFor({ timeout: 6000 });
      await button.click();
      await actor.getByText('Event ' + (position.count + 1) + ' / ' + (position.count + 1), { exact: true }).waitFor();
      played.add(seat);
      position = await http(app.url, path, { token: spectator.token });
    }
    assert(terminal(position.state), 'Browser match did not finish in 300 events');
    assert.equal(played.size, 2);
    const onlineReplay = await http(app.url, path + '/export', { token: spectator.token });
    independentResult(onlineReplay);
    await watch.getByRole('heading', { name: /wins/ }).waitFor();
    await watch.getByRole('button', { name: 'Fairness', exact: true }).click();
    await watch.getByText(onlineReplay.seed, { exact: true }).waitFor();
    const download = watch.waitForEvent('download');
    await watch.getByRole('button', { name: 'Download replay' }).click();
    assert.equal((await download).suggestedFilename(), 'homeward-' + online.id + '.json');
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    return { name, engine: browser.version(), browserErrors: errors, externalRequests: external,
      keyboard: true, thirdPuzzle: true, validatedCustomForm: true, mobileWidth: 390, privateClients: 3, analysisOn: true, analysisOff: true,
      comparison: { roll: 4, chosenPawn: 2, checkedPosition: 56, replay: challenge }, exact: '5/9',
      online: onlineReplay };
  } finally {
    if (browser) {
      await Promise.allSettled(browser.contexts().map(context => context.close()));
      await browser.close();
    }
    await app.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}
