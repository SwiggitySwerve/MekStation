import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';

import { createTestCampaign } from './fixtures/campaign';
import { deleteIdentities, seedIdentity } from './helpers/gmTwoPlayerMatchFlow';

async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as { __E2E_MODE__?: boolean }).__E2E_MODE__ === true,
    undefined,
    { timeout: 15_000 },
  );
}

function collectNextAssetFailures(page: Page): string[] {
  const failures: string[] = [];

  page.on('requestfailed', (request) => {
    const url = request.url();
    const failure = request.failure()?.errorText ?? 'request failed';
    if (url.includes('/_next/') && !failure.includes('ERR_ABORTED')) {
      failures.push(`${failure}: ${url}`);
    }
  });

  page.on('response', (response) => {
    const url = response.url();
    if (url.includes('/_next/') && response.status() >= 400) {
      failures.push(`${response.status()}: ${url}`);
    }
  });

  return failures;
}

async function expectNoNextAssetFailures(failures: string[]): Promise<void> {
  expect(failures, 'Next client route assets should load cleanly').toEqual([]);
}

/** Marks the loaded page; a full page load drops the mark. */
async function markLoadedPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.dataset.loadedOnce = 'yes';
  });
}

async function expectPageNotLoadedAgain(page: Page): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('data-loaded-once', 'yes');
}

const PASSWORD = 'SlowPagePassword123!';

/** A match of somebody else, by its room code. */
async function hostedRoomCode(request: APIRequestContext): Promise<string> {
  const auth = await request.post('/api/multiplayer/auth/token', {
    data: { password: PASSWORD },
  });
  const { token } = (await auth.json()) as { token: string };
  const created = await request.post('/api/multiplayer/matches', {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      displayName: 'Dana',
      layout: '1v1',
      config: { mapRadius: 5, turnLimit: 5 },
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  return ((await created.json()) as { roomCode: string }).roomCode;
}

/**
 * Joins a lobby while `meet` handles the files its page needs, until the app
 * is loaded again. Answers how many there were: no page links to a lobby, so
 * none of its own was fetched before. `thenPress` runs once the first is met.
 */
async function joinLobbyMeeting(
  page: Page,
  roomCode: string,
  meet: (route: Route) => Promise<void>,
  thenPress?: (join: Locator) => Promise<void>,
): Promise<number> {
  await page.goto('/multiplayer');
  await waitForHydration(page);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Vault Password').fill(PASSWORD);
  await page.getByLabel('Room code').fill(roomCode);
  await markLoadedPage(page);
  let met = 0;
  let loadsAgain = false;
  page.on('request', (request) => {
    loadsAgain ||= request.isNavigationRequest();
  });
  await page.context().route('**/_next/**', async (route) => {
    if (loadsAgain) return route.continue();
    met += 1;
    return meet(route);
  });
  const join = page.getByRole('button', { name: 'Join match' });
  await join.click();
  await expect.poll(() => met).toBeGreaterThan(0);
  if (thenPress) await thenPress(join);
  await page.waitForURL(`/multiplayer/lobby/${roomCode}`, { timeout: 30_000 });
  return met;
}

const signInKept = (page: Page): Promise<boolean> =>
  page.evaluate(() =>
    JSON.stringify({ ...sessionStorage }).includes('wireToken'),
  );

test.describe('a lobby whose page files', () => {
  const ids: string[] = [];
  let roomCode: string;
  test.beforeEach(async ({ request }) => {
    ids.push((await seedIdentity(request, 'Dana', PASSWORD)).id);
    roomCode = await hostedRoomCode(request);
    ids.push((await seedIdentity(request, 'Robin', PASSWORD)).id);
  });
  test.afterEach(({ request }) => deleteIdentities(request, ids.splice(0)));

  /** Holds a file longer than Next.js waits for it. */
  const comeTooLate = async (route: Route): Promise<void> => {
    await new Promise((done) => setTimeout(done, 5_000));
    await route.continue().catch(() => undefined);
  };

  // Next.js gives up on them and loads the app again in every case.
  for (const [how, meet, thenPress] of [
    ['do not come', (route: Route) => route.abort(), undefined],
    ['come too late', comeTooLate, undefined],
    [
      'come too late for two presses',
      comeTooLate,
      (join: Locator) => join.click(),
    ],
  ] as const) {
    test(`${how} opens without asking for the password again`, async ({
      page,
    }) => {
      const met = await joinLobbyMeeting(page, roomCode, meet, thenPress);
      expect(met).toBeGreaterThan(0);
      await expect(page.locator('html')).not.toHaveAttribute(
        'data-loaded-once',
        'yes',
      );
      await expect(
        page.locator('[data-slot-id]').filter({ hasText: 'Robin' }),
      ).toBeVisible({ timeout: 20_000 });
    });
  }

  test('come too late for a player who turned elsewhere keep no sign-in', async ({
    page,
  }) => {
    let turned = false;
    await page.goto('/multiplayer');
    await waitForHydration(page);
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Vault Password').fill(PASSWORD);
    await page.getByLabel('Room code').fill(roomCode);
    let met = 0;
    await page.context().route('**/_next/**', (route) => {
      if (turned) return route.continue();
      met += 1;
      return comeTooLate(route);
    });
    await page.getByRole('button', { name: 'Join match' }).click();
    await expect.poll(() => met).toBeGreaterThan(0);
    expect(await signInKept(page)).toBe(true);
    turned = true;
    await page.getByRole('link', { name: 'Back to Dashboard' }).click();
    await page.waitForURL('/');
    await expect.poll(() => signInKept(page)).toBe(false);
  });
});

test.describe('production client route transitions', () => {
  test('dashboard Gameplay link renders the Gameplay route, not only its URL', async ({
    page,
  }) => {
    const assetFailures = collectNextAssetFailures(page);

    await page.goto('/');
    await waitForHydration(page);

    await page.locator('a[href="/gameplay"]').first().click();

    await expect(page).toHaveURL('/gameplay');
    await expect(page.getByTestId('page-title')).toHaveText('Gameplay');
    await expectNoNextAssetFailures(assetFailures);
  });

  test('a page whose data comes slowly opens without loading the app again', async ({
    page,
  }) => {
    let send = (): void => undefined;
    const sent = new Promise<void>((resolve) => {
      send = resolve;
    });
    let held = 0;
    // The service worker asks too, which only a route of the context sees.
    await page
      .context()
      .route('**/_next/data/**/gameplay/demo.json*', async (route) => {
        held += 1;
        await sent;
        await route.continue();
      });
    await page.goto('/gameplay/games');
    await waitForHydration(page);
    await markLoadedPage(page);
    await page.getByRole('link', { name: 'Guided Battle' }).first().click();
    await page.waitForTimeout(4_000);
    expect(held).toBeGreaterThan(0);
    send();

    await expect(page).toHaveURL('/gameplay/demo');
    await expectPageNotLoadedAgain(page);
  });

  test('Campaigns create action renders the campaign wizard after client routing', async ({
    page,
  }) => {
    const assetFailures = collectNextAssetFailures(page);

    await page.goto('/gameplay/campaigns');
    await waitForHydration(page);

    await page.getByTestId('create-campaign-btn').click();

    await expect(page).toHaveURL('/gameplay/campaigns/create');
    await expect(page.getByTestId('campaign-name-input')).toBeVisible();
    await expectNoNextAssetFailures(assetFailures);
  });

  test('mobile menu Quick Game link renders Quick Game content after client routing', async ({
    page,
  }) => {
    const assetFailures = collectNextAssetFailures(page);

    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');
    await waitForHydration(page);

    await page.getByRole('button', { name: /open menu/i }).click();
    await page
      .locator('[data-testid="mobile-menu"] a[href="/gameplay/quick"]')
      .click();

    await expect(page).toHaveURL('/gameplay/quick');
    await expect(page.getByTestId('start-quick-game-btn')).toBeVisible();
    await expectNoNextAssetFailures(assetFailures);
  });

  // Development never reloaded here, so only a production build can fail these.
  test('campaign tabs open without loading the app again', async ({ page }) => {
    const assetFailures = collectNextAssetFailures(page);

    await page.goto('/gameplay/campaigns');
    await waitForHydration(page);
    const campaignId = await createTestCampaign(page, { persist: true });
    const campaignUrl = `/gameplay/campaigns/${campaignId}`;
    await markLoadedPage(page);

    for (const tab of ['/personnel', '/forces', '/missions']) {
      const link = page.locator(`nav a[href="${campaignUrl}${tab}"]`).first();
      await link.click();
      await expect(page).toHaveURL(`${campaignUrl}${tab}`);
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expectPageNotLoadedAgain(page);
    }
    await expectNoNextAssetFailures(assetFailures);
  });

  test('a compendium unit opens without loading the app again', async ({
    page,
  }) => {
    const assetFailures = collectNextAssetFailures(page);

    await page.goto('/compendium/units');
    await waitForHydration(page);
    const unit = page
      .locator('main tbody a[href^="/compendium/units/"]')
      .first();
    const href = await unit.getAttribute('href');
    await markLoadedPage(page);
    await unit.click();

    await expect(page).toHaveURL(href ?? '');
    await expect(
      page.locator('main tbody a[href^="/compendium/units/"]'),
    ).toHaveCount(0);
    await expect(page.locator('h1').first()).toBeVisible();
    await expectPageNotLoadedAgain(page);
    await expectNoNextAssetFailures(assetFailures);
  });
});
