/**
 * A hosted match on a generated map, by two players in their own browsers: the
 * host chooses it, the lobby shows both the same hexes, the guest reads them
 * once, and the battle opens on them.
 *
 * @tags @game @multiplayer
 */
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

import { createMatch, openBattlefield } from './helpers/createMatch';
import {
  deleteIdentities,
  launchHomeBattle,
  markReady,
  seedIdentity,
} from './helpers/gmTwoPlayerMatchFlow';

const PASSWORD = 'GeneratedMap123!';

interface IHex {
  readonly coordinate: { readonly q: number; readonly r: number };
}

/** The opening event, wherever a message of the match socket carries it. */
function openingIn(value: unknown): { hexTerrain?: IHex[] } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { type, payload } = value as { type?: unknown; payload?: object };
  if (type === 'game_created' && payload) return payload;
  for (const each of Object.values(value)) {
    const found = openingIn(each);
    if (found) return found;
  }
  return undefined;
}

interface IPlayer {
  readonly page: Page;
  readonly openings: { hexTerrain?: IHex[] }[];
  /** The paths of matches this browser read to the end. */
  readonly reads: string[];
}

async function openPlayer(browser: Browser): Promise<IPlayer> {
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const openings: IPlayer['openings'] = [];
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname.endsWith('/api/multiplayer/socket'))
      socket.on('framereceived', ({ payload }) => {
        const text = payload.toString();
        const opening =
          text.includes('game_created') && openingIn(JSON.parse(text));
        if (opening) openings.push(opening);
      });
  });
  const reads: string[] = [];
  // The development server runs effects twice and breaks the first read off.
  page.on('requestfinished', (request) => {
    const { pathname } = new URL(request.url());
    if (
      request.method() === 'GET' &&
      /^\/api\/multiplayer\/matches\/[^/]+$/.test(pathname)
    )
      reads.push(pathname);
  });
  return { page, openings, reads };
}

/** The hexes of a map preview: where each is and what is on it. */
async function hexesOf(preview: Locator): Promise<readonly string[]> {
  await expect(preview.getByTestId('hex-0-0')).toBeAttached({
    timeout: 30_000,
  });
  return preview
    .getByTestId(/^hex--?\d+--?\d+$/)
    .evaluateAll((hexes) =>
      hexes.map(
        (hex) =>
          `${hex.getAttribute('data-testid')} ${hex.getAttribute('data-terrain')}`,
      ),
    );
}

const lobbyMap = (page: Page) =>
  page
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: /^Map$/ }) });

/** The same moment on a phone and on a desk; it stays at desktop size. */
async function pictures(info: TestInfo, page: Page, name: string) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.screenshot({
      animations: 'disabled',
      fullPage: true,
      path: info.outputPath(`${name}-${width}.png`),
    });
  }
}

test('a host and a guest see and fight on the same generated map', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const ids: string[] = [];
  const host = await openPlayer(browser);
  const guest = await openPlayer(browser);
  try {
    ids.push((await seedIdentity(request, 'Dana', PASSWORD)).id);
    await host.page.goto('/multiplayer');
    await host.page.getByLabel('Vault Password').fill(PASSWORD);
    await host.page.getByLabel('Display Name').fill('Dana');
    const battlefield = await openBattlefield(host.page);
    await battlefield.getByRole('tab', { name: 'Generated Maps' }).click();
    const create = host.page.getByRole('button', { name: 'Choose Units' });
    await expect(create).toBeEnabled({ timeout: 60_000 });
    const chosen = await hexesOf(battlefield);
    expect(chosen).toHaveLength(217);
    expect(
      new Set(chosen.map((hex) => hex.split(' ')[1])).size,
    ).toBeGreaterThan(1);
    await pictures(info, host.page, 'create');

    const creation = host.page.waitForRequest(
      (sent) =>
        sent.method() === 'POST' &&
        sent.url().endsWith('/api/multiplayer/matches'),
    );
    await createMatch(host.page);
    const { config } = (await creation).postDataJSON() as {
      config: { board: { hexes: IHex[] }; onGeneratedMap?: true };
    };
    expect(config.onGeneratedMap).toBe(true);
    expect(JSON.stringify(config)).not.toMatch(/"(origin|recipe|seed|site)"/);
    await host.page.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 60_000,
    });
    expect(await hexesOf(lobbyMap(host.page))).toEqual(chosen);

    // The same password opens whoever was seeded last.
    ids.push((await seedIdentity(request, 'Bea', PASSWORD)).id);
    await guest.page.goto('/multiplayer');
    await guest.page.getByLabel('Vault Password').fill(PASSWORD);
    const join = guest.page.getByRole('button', { name: 'Join Match' });
    await expect(join).toBeDisabled();
    await guest.page
      .getByLabel('Room Code')
      .fill(new URL(host.page.url()).pathname.split('/').at(-1)!);
    await join.click();
    await guest.page.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 60_000,
    });
    expect(await hexesOf(lobbyMap(guest.page))).toEqual(chosen);
    await expect.poll(() => guest.reads).toHaveLength(1);

    // Seats change, and the map is not read again.
    await markReady(guest.page, 'bravo-1');
    await guest.page.getByRole('button', { name: 'Cancel Ready' }).click();
    await expect(
      guest.page.getByRole('button', { name: 'Ready', exact: true }),
    ).toBeEnabled();
    expect(guest.reads).toHaveLength(1);
    await pictures(info, host.page, 'lobby-host');
    await pictures(info, guest.page, 'lobby-guest');

    // A reload is another visit: the same map, read again once.
    await guest.page.reload();
    expect(await hexesOf(lobbyMap(guest.page))).toEqual(chosen);
    await expect.poll(() => guest.reads).toHaveLength(2);

    await launchHomeBattle(host.page, guest.page);
    for (const { openings } of [host, guest]) {
      await expect.poll(() => openings.length).toBeGreaterThan(0);
      expect(openings[0].hexTerrain).toEqual(config.board.hexes);
    }
    expect(guest.reads).toHaveLength(2);
  } finally {
    await deleteIdentities(request, ids);
    await host.page.context().close();
    await guest.page.context().close();
  }
});
