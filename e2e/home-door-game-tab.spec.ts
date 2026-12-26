/**
 * A friend's own MekStation opens the game in a tab of a browser that blocks
 * new tabs, as every player's browser does. Playwright switches that off, so
 * these tests start a Chromium that keeps it. The host answers later than the
 * five seconds for which a click may open a tab.
 */
import {
  chromium,
  expect,
  test,
  type Browser,
  type Page,
} from '@playwright/test';
import { type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createMatch } from './helpers/createMatch';
import {
  deleteIdentities,
  openContextPage,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';
import {
  closeDoor,
  fillHomeAddress,
  openDoor,
  picture,
} from './helpers/homeDoor';
import {
  HOME_PASSWORD,
  hostHomeLobby,
  launchHomeBattle,
  matchingRequest,
} from './helpers/homeDoorAllow';
import { OWN_SERVER, startOwnServer } from './helpers/ownServer';
import { openBattleDetails } from './helpers/sharedBattle';

const LONGER_THAN_A_CLICK_COUNTS = 6000;

test.skip(!existsSync(OWN_SERVER), 'Needs a production build to start twice.');
test.setTimeout(180_000);

let browser: Browser;
let host: Page;
let friend: Page;
let dataDir: string;
let server: ChildProcess;
let hostId: string;
let door: { url: string; code: string };
let matchId: string;

test.beforeEach(async ({ request }) => {
  browser = await chromium.launch({
    // The small headless Chromium never blocks a tab.
    channel: 'chromium',
    ignoreDefaultArgs: ['--disable-popup-blocking'],
  });
  dataDir = mkdtempSync(path.join(tmpdir(), 'game-tab-'));
  [host, friend] = await Promise.all([
    openContextPage(browser),
    openContextPage(browser),
  ]);
  hostId = (await seedIdentity(request, 'Dana', HOME_PASSWORD)).id;
  const own = await startOwnServer(dataDir);
  server = own.server;
  const lobby = await hostHomeLobby(host);
  ({ door } = lobby);
  ({ matchId } = lobby.match);
  await friend.goto(`${own.url}/multiplayer`);
});

test.afterEach(async ({ request }) => {
  server?.kill();
  await deleteIdentities(request, [hostId]);
  await browser.close();
  rmSync(dataDir, { recursive: true, force: true });
  await closeDoor(request);
});

const form = () => friend.getByTestId('away-games');

async function ask(address = door.url) {
  await fillHomeAddress(form(), address);
  await form().getByLabel('Your Name').fill('Robin');
  await form().getByRole('button', { name: 'Ask to Join' }).click();
  return matchingRequest(host, 'Robin', form().getByTestId('away-check-word'));
}

/** The one tab beside the friend's own page. */
async function gameTab(): Promise<Page> {
  await expect.poll(() => friend.context().pages().length).toBe(2);
  return friend.context().pages()[1]!;
}

test('the game opens after a slow Allow and a slow return, once each', async ({}, info) => {
  const request = await ask();
  await friend.waitForTimeout(LONGER_THAN_A_CLICK_COUNTS);
  await request.getByRole('button', { name: 'Allow' }).click();
  const tab = await gameTab();
  await tab.waitForURL(`${door.url}/multiplayer/lobby/*?game=${matchId}`);
  await expect(tab.locator('[data-slot-id="bravo-1"]')).toContainText('You', {
    timeout: 20_000,
  });
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await expect(form()).toBeVisible();
  const open = form().getByRole('button', { name: 'Open as Robin' });
  const other = 'Join a Different Game by Invitation';
  const inTab = form().getByText(/already open in another tab/);
  await friend.evaluate(() => {
    window.addEventListener('message', ({ data }) => {
      if (data === 'from the game page') document.title = data;
    });
  });
  for (const route of ['Open as Robin', 'Ask to Join', 'Join With Code']) {
    if (route !== 'Open as Robin') {
      await form().getByRole('button', { name: other }).click();
      await expect(inTab).toBeHidden();
      await fillHomeAddress(form(), door.url);
      await form().getByLabel('Your Name').fill('Robin');
      if (route === 'Join With Code')
        await form().getByLabel('Invitation Code').fill(door.code);
    }
    // The message must not lead the host's page to the friend's own MekStation.
    // This cannot see a race that Firefox alone had with a sending frame.
    await tab.evaluate(() => {
      sessionStorage.removeItem('source');
      window.addEventListener('message', ({ data, source }) => {
        if (data?.type !== 'mekstation:open-game') return;
        const { parent, opener } = source as Window;
        for (const found of [source as Window, parent, opener as Window | null])
          found?.postMessage('from the game page', '*');
        sessionStorage.setItem(
          'source',
          parent === source && opener === null ? 'leads nowhere' : 'leads on',
        );
      });
    });
    await form().getByRole('button', { name: route }).click();
    await expect(inTab).toBeVisible();
    // The game's own tab took the new address, and no other stayed.
    expect(await gameTab()).toBe(tab);
    await tab.waitForURL(`${door.url}/multiplayer/lobby/*?game=${matchId}`);
    await expect(tab.locator('[data-slot-id="bravo-1"]')).toContainText('You', {
      timeout: 20_000,
    });
    expect(await tab.evaluate(() => sessionStorage.getItem('source'))).toBe(
      'leads nowhere',
    );
    expect(await friend.title()).not.toBe('from the game page');
  }
  await picture(friend, info, 'game-tab-already-open', open);

  await tab.close();
  await friend.route('**/api/multiplayer/away-games', async (route) => {
    if (route.request().method() === 'POST')
      await new Promise((done) => setTimeout(done, LONGER_THAN_A_CLICK_COUNTS));
    await route.continue();
  });
  await open.click();
  const again = await gameTab();
  await again.waitForURL(`${door.url}/multiplayer/lobby/*?game=${matchId}`, {
    timeout: 20_000,
  });
  expect(friend.context().pages()).toHaveLength(2);
});

test('the waiting tab shows the word and closes when the host declines', async ({}, info) => {
  const request = await ask();
  const tab = await gameTab();
  const word = await form().getByTestId('away-check-word').innerText();
  await expect(tab.getByTestId('away-check-word')).toHaveText(word);
  await picture(tab, info, 'game-tab-waiting');
  await request.getByRole('button', { name: 'Decline' }).click();
  await expect(form().getByText(/^The host declined\./)).toBeVisible();
  await expect.poll(() => friend.context().pages().length).toBe(1);
  await picture(friend, info, 'declined', form());

  // Without a tab one button opens the game.
  await friend.evaluate(() => {
    const open = window.open;
    window.open = () => {
      window.open = open;
      return null;
    };
  });
  const second = await ask();
  await second.getByRole('button', { name: 'Allow' }).click();
  await expect(form().getByText(/did not open a tab/)).toBeVisible();
  await picture(friend, info, 'no-tab', form());
  await form().getByRole('button', { name: 'Open as Robin' }).click();
  await (
    await gameTab()
  ).waitForURL(`${door.url}/multiplayer/lobby/*?game=${matchId}`);
});

test('a forgotten guest’s seat is freed with one button, and a finished battle stops asking the door', async ({}, info) => {
  await (await ask()).getByRole('button', { name: 'Allow' }).click();
  const lost = await gameTab();
  const seat = host.locator('[data-slot-id="bravo-1"]');
  await expect(seat).toContainText('Robin', { timeout: 20_000 });
  await host.getByText('Remembered Devices').click();
  // The newest device is last; earlier tests on this server left theirs.
  const remembered = host.getByTestId('home-door-device');
  await remembered
    .last()
    .getByRole('button', { name: /^Forget/ })
    .click();
  await expect(lost.getByRole('heading', { name: 'Join Again' })).toBeVisible({
    timeout: 30_000,
  });
  await picture(lost, info, 'forgotten-in-lobby');
  const free = seat.getByRole('button', { name: 'Free Bravo Seat' });
  await expect(free).toBeVisible({ timeout: 20_000 });
  await picture(host, info, 'free-seat', free);
  await free.click();
  await expect(seat).toContainText('Open Seat');

  await form()
    .getByRole('button', { name: 'Join a Different Game by Invitation' })
    .click();
  await (await ask()).getByRole('button', { name: 'Allow' }).click();
  // The tab that said Join Again has the game now.
  await expect(form().getByText(/already open in another tab/)).toBeVisible();
  const game = await gameTab();
  expect(game).toBe(lost);
  await expect(seat).toContainText('Robin', { timeout: 20_000 });
  await launchHomeBattle(host, game);
  await openBattleDetails(game, 'Match Details');
  await game.getByTestId('concede-button').click();
  await game.getByTestId('concede-button-confirm').click();
  const control = host.getByTestId('home-door-control');
  await expect(
    control.getByRole('button', { name: 'Close Guest Access' }),
  ).toBeVisible({ timeout: 30_000 });
  await control.getByText('Remembered Devices').click();
  await picture(host, info, 'finished-forget', control);
  const before = await remembered.count();
  await remembered
    .last()
    .getByRole('button', { name: /^Forget/ })
    .click();
  await expect(remembered).toHaveCount(before - 1);

  // The next lobby takes over the address of the finished battle.
  await host.goto('/multiplayer');
  await host.getByLabel('Vault Password').fill(HOME_PASSWORD);
  await createMatch(host);
  await host.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/);
  await openDoor(host);
  // One refusal ends it, but the socket may be between two tries.
  await game.waitForTimeout(12_000);
  const tries: string[] = [];
  game.on('websocket', (socket) => tries.push(socket.url()));
  game.on('request', (sent) => {
    if (sent.url().includes('/api/door/')) tries.push(sent.url());
  });
  await game.waitForTimeout(25_000);
  expect(tries).toEqual([]);
  await expect(game.getByTestId('match-result')).toBeVisible();
  await expect(game.getByText(/Reconnecting|connection was lost/i)).toHaveCount(
    0,
  );
  await picture(game, info, 'finished-guest');
});
