/**
 * A hosted match with hidden information, by two players and a watcher in
 * their own browsers. What each browser receives is read off its socket: no
 * message may name an enemy design before a unit of that side has found it.
 *
 * @tags @game @multiplayer
 */
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from '@playwright/test';

import { createMatch } from './helpers/createMatch';
import {
  advancePhase,
  deferToOtherSeat,
  passActivations,
} from './helpers/gmTwoPlayerTurns';
import { plotGroundRoute } from './helpers/interactiveQuickSkirmish';

const PASSWORD = 'HiddenMatch123!';
const HEADERS = {
  'x-playwright-e2e-run-id': process.env.PLAYWRIGHT_E2E_RUN_ID ?? '',
};
const MINE = 'player-1';
const THEIRS = 'opponent-1';

interface ISeat {
  readonly page: Page;
  /** Everything the match socket sent this browser, in order. */
  readonly received: string[];
}

async function openSeat(browser: Browser): Promise<ISeat> {
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();
  const received: string[] = [];
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname.endsWith('/api/multiplayer/socket'))
      socket.on('framereceived', ({ payload }) =>
        received.push(payload.toString()),
      );
  });
  return { page, received };
}

async function identity(
  request: APIRequestContext,
  displayName: string,
): Promise<string> {
  const response = await request.post('/api/e2e/vault-identity', {
    headers: HEADERS,
    data: { displayName, password: PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { readonly id: string }).id;
}

async function ready(page: Page, slot: string): Promise<void> {
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await expect(
    page.locator(`[data-slot-id="${slot}"]`).getByText('Ready', {
      exact: true,
    }),
  ).toBeVisible({ timeout: 15_000 });
}

/** Plots the walk that ends nearest the middle row, toward the enemy. */
async function walkForward(page: Page): Promise<void> {
  const cells = page.locator(
    '[data-reachable="true"][data-movement-option-costs*="walk:"]',
  );
  await expect(cells.first()).toBeAttached({ timeout: 15_000 });
  const nearest = await cells.evaluateAll((nodes) =>
    nodes
      .filter((node) =>
        /walk:reachable/.test(
          node.getAttribute('data-movement-option-states') ?? '',
        ),
      )
      .map((node) => node.getAttribute('data-testid') ?? '')
      .sort(
        (a, b) =>
          Math.abs(Number(/-?\d+$/.exec(a.replace(/^hex-/, ''))?.[0])) -
          Math.abs(Number(/-?\d+$/.exec(b.replace(/^hex-/, ''))?.[0])),
      )
      .at(0),
  );
  await plotGroundRoute(page, 'mouse', nearest);
  const walk = page.getByTestId('budget-option-walk');
  if (!(await walk.isVisible()))
    await page.getByTestId('compact-orders').click();
  await walk.click();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('movement-lock-in-btn').click();
}

const unit = (page: Page, id: string) => page.getByTestId(`unit-token-${id}`);

test('each side and a watcher learn of the enemy only by finding it', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(240_000);
  const host = await openSeat(browser);
  const guest = await openSeat(browser);
  const watcher = await openSeat(browser);
  const identities: string[] = [];
  const shot = (page: Page, name: string) =>
    page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}.png`),
    });
  try {
    identities.push(await identity(request, 'Hidden Host'));
    await host.page.goto('/multiplayer');
    await host.page.getByLabel('Vault Password').fill(PASSWORD);
    await host.page.getByLabel('Display name').fill('Hidden Host');
    await host.page.getByLabel('Map radius').fill('8');
    await host.page.getByLabel('Turn limit').fill('5');
    await host.page.getByLabel('Hidden Information').selectOption('identified');
    await shot(host.page, 'create-match-1440');
    await host.page.setViewportSize({ width: 390, height: 844 });
    await host.page.getByLabel('Hidden Information').scrollIntoViewIfNeeded();
    await shot(host.page, 'create-match-390');
    await host.page.setViewportSize({ width: 1440, height: 900 });
    await createMatch(host.page, {
      'Alpha 1': 'Warhammer WHM-6R',
      'Bravo 1': 'BattleMaster BLR-1G',
    });
    await host.page.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 90_000,
    });
    const roomCode = new URL(host.page.url()).pathname.split('/').at(-1)!;

    identities.push(await identity(request, 'Hidden Guest'));
    await guest.page.goto('/multiplayer');
    await guest.page.getByLabel('Vault Password').fill(PASSWORD);
    await guest.page.getByLabel('Room code').fill(roomCode);
    await guest.page.getByRole('button', { name: 'Join match' }).click();
    await guest.page.waitForURL(/\/multiplayer\/lobby\/[A-Z0-9]+$/, {
      timeout: 30_000,
    });
    await ready(host.page, 'alpha-1');
    await ready(guest.page, 'bravo-1');
    await shot(guest.page, 'lobby-1440');
    await host.page.getByRole('button', { name: 'Launch match' }).click();

    await expect(unit(host.page, MINE)).toBeVisible({ timeout: 30_000 });
    await expect(unit(guest.page, THEIRS)).toBeVisible({ timeout: 30_000 });
    await expect(unit(host.page, THEIRS)).toHaveCount(0);
    await expect(unit(guest.page, MINE)).toHaveCount(0);
    await shot(host.page, 'start-1440');

    identities.push(await identity(request, 'Hidden Watcher'));
    await watcher.page.goto('/multiplayer');
    await watcher.page.getByLabel('Vault Password').fill(PASSWORD);
    await watcher.page.getByRole('button', { name: 'Sign In' }).click();
    await watcher.page.locator('a[href^="/multiplayer/spectate/"]').click();
    await expect(watcher.page.getByTestId('spectator-indicator')).toBeVisible({
      timeout: 30_000,
    });
    for (const id of [MINE, THEIRS])
      await expect(unit(watcher.page, id)).toHaveCount(0);

    // Nobody has met: no message names what the other side brought. (The host
    // chose both 'Mechs, but the battle does not tell it them again.)
    const battle = ({ received }: ISeat) =>
      received.filter((text) => text.includes('fog_view_updated')).join('\n');
    expect(battle(guest)).toMatch(/battlemaster/i);
    expect(guest.received.join('\n')).not.toMatch(/warhammer/i);
    expect(battle(host)).toMatch(/warhammer/i);
    expect(battle(host)).not.toMatch(/battlemaster|opponent-1/i);
    expect(watcher.received.join('\n')).not.toMatch(
      /warhammer|battlemaster|opponent-1|player-1/i,
    );

    await advancePhase(host.page, guest.page);
    const { winner, first } = await deferToOtherSeat(host.page, guest.page);
    // Fourteen hexes apart, and sensors reach ten.
    for (const page of [first, winner]) await walkForward(page);
    for (const { page } of [host, guest, watcher])
      for (const id of [MINE, THEIRS])
        await expect(unit(page, id)).toBeVisible({ timeout: 15_000 });

    // A contact: something is there, and no more.
    expect(guest.received.join('\n')).not.toMatch(/warhammer/i);
    await unit(guest.page, MINE).click();
    await shot(guest.page, 'contact-1440');

    // The phase ends with the unit in sight: its design is known now.
    await passActivations(host.page, guest.page);
    await advancePhase(host.page, guest.page);
    await expect
      .poll(() => battle(guest), { timeout: 15_000 })
      .toMatch(/warhammer/i);
    await shot(guest.page, 'identified-1440');
    await shot(watcher.page, 'watcher-1440');
    for (const [seat, name] of [
      [guest, 'identified-390'],
      [watcher, 'watcher-390'],
    ] as const) {
      await seat.page.setViewportSize({ width: 390, height: 844 });
      await shot(seat.page, name);
    }

    // A reload gives the same picture back.
    await guest.page.reload();
    await expect(unit(guest.page, MINE)).toBeVisible({ timeout: 30_000 });
  } finally {
    await Promise.all(
      [host, guest, watcher].map(({ page }) => page.context().close()),
    );
    if (identities.length > 0)
      await request.delete('/api/e2e/vault-identity', {
        headers: HEADERS,
        data: { ids: identities },
      });
  }
});
