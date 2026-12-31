/**
 * One campaign open in two windows of the same browser: a save in one shows
 * in the other, unsaved work is never overwritten in silence, and the host of
 * a co-op session is the host in both. Also two campaigns in one window, where
 * the save of the first is answered after the second was opened.
 *
 * MOCK MODE (for mock-mode-auditor): `hybrid`. The production build, its API
 * routes and the SQLite store are real. One case fails a window's campaign
 * PUTs to keep its edit unsaved; no response is fabricated.
 *
 * @tags @campaign @coop
 */

import {
  expect,
  test,
  type APIRequestContext,
  type Page,
  type Route,
} from '@playwright/test';

import {
  advanceDayInUi,
  campaignDateText,
  openDashboard,
  seedSavedCampaign,
} from './helpers/campaignFlow';

const PASSWORD = 'HostPassword123!';

test.use({ serviceWorkers: 'block' });
test.describe.configure({ timeout: 90_000 });

function savedInWindow(page: Page, campaignId: string) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes(`/api/campaigns/${campaignId}`),
    { timeout: 20_000 },
  );
}

/** Keeps the window's campaign saves from leaving until `release`. */
async function holdSaves(page: Page, campaignId: string) {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  let arrive = (): void => undefined;
  const reached = new Promise<void>((resolve) => (arrive = resolve));
  const url = `**/api/campaigns/${campaignId}`;
  const hold = async (route: Route): Promise<void> => {
    if (route.request().method() === 'PUT') {
      arrive();
      await released;
    }
    await route.fallback();
  };
  await page.route(url, hold);
  return {
    reached,
    release: async () => {
      release();
      await page.unroute(url, hold);
    },
  };
}

/** The vault identity routes exist only for this run's id. */
function runHeaders(): Record<string, string> {
  return { 'x-playwright-e2e-run-id': process.env.PLAYWRIGHT_E2E_RUN_ID ?? '' };
}

async function hostCampaign(
  page: Page,
  request: APIRequestContext,
): Promise<{ campaignId: string; identityId: string }> {
  const identity = await request.post('/api/e2e/vault-identity', {
    headers: runHeaders(),
    data: { displayName: 'Two Window Host', password: PASSWORD },
  });
  expect(identity.status(), await identity.text()).toBe(201);
  const { id: identityId } = (await identity.json()) as { id: string };
  await page.goto('/gameplay/campaigns');
  await page.getByTestId('create-coop-campaign-btn').click();
  await page.getByTestId('create-coop-password-input').fill(PASSWORD);
  await page.getByTestId('create-coop-submit-btn').click();
  await page.waitForURL(/\/gameplay\/campaigns\/[^/]+$/, { timeout: 30_000 });
  await expect(page.getByTestId('end-coop-session-btn')).toBeVisible({
    timeout: 20_000,
  });
  return {
    campaignId: new URL(page.url()).pathname.split('/').at(-1) ?? '',
    identityId,
  };
}

/** The window owes the server nothing. */
async function expectSaved(page: Page): Promise<void> {
  await expect(
    page.getByTestId('campaign-save-status-card').getByText('Saved', {
      exact: true,
    }),
  ).toBeVisible();
}

test('a save in one window shows in the other, and unsaved work is kept', async ({
  context,
  page: first,
}) => {
  const campaignId = await seedSavedCampaign(first, 'Two Windows');
  const second = await context.newPage();
  await openDashboard(second, campaignId);

  const saved = savedInWindow(first, campaignId);
  const day = await advanceDayInUi(first);
  expect((await saved).status()).toBe(200);
  await expect.poll(() => campaignDateText(second)).toBe(day);

  // The first window's next day cannot be saved while the second moves on.
  await first.route(`**/api/campaigns/${campaignId}`, (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await advanceDayInUi(first);
  const own = await advanceDayInUi(first);
  const secondSaved = savedInWindow(second, campaignId);
  const theirs = await advanceDayInUi(second);
  expect((await secondSaved).status()).toBe(200);
  await expect(
    first.getByText(/was changed in another window/i).first(),
  ).toBeVisible();
  expect(await campaignDateText(first)).toBe(own);
  expect(await campaignDateText(second)).toBe(theirs);

  // Its own days survive the reload, and the player chooses.
  await first.unroute(`**/api/campaigns/${campaignId}`);
  await first.reload();
  await expect(
    first.getByTestId('campaign-pending-write-conflict'),
  ).toBeVisible({
    timeout: 20_000,
  });
  expect(await campaignDateText(first)).toBe(own);
  await first.getByTestId('campaign-conflict-take-server-btn').click();
  await first
    .getByRole('dialog')
    .getByRole('button', { name: 'Cancel' })
    .click();
  expect(await campaignDateText(first)).toBe(own);
  await first.getByTestId('campaign-conflict-take-server-btn').click();
  await first.getByTestId('campaign-conflict-confirm-server-btn').click();
  await expect.poll(() => campaignDateText(first)).toBe(theirs);
});

/** Goes to the campaign list, without loading the page again. */
async function openCampaignList(page: Page): Promise<void> {
  await page
    .getByRole('navigation')
    .getByText('Gameplay', { exact: true })
    .first()
    .click();
  await page.locator('a[href="/gameplay/campaigns"]:visible').first().click();
}

/** Opens a campaign from the list, without loading the page again. */
async function switchCampaign(page: Page, campaignId: string): Promise<void> {
  await openCampaignList(page);
  await page
    .getByTestId(`campaign-card-${campaignId}`)
    .getByRole('heading')
    .click();
  await page.waitForURL(`**/gameplay/campaigns/${campaignId}`);
  await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
    timeout: 20_000,
  });
}

test('a campaign opened while another one is being saved keeps its changes', async ({
  page,
}) => {
  const secondId = await seedSavedCampaign(page, 'Opened Second');
  const firstId = await seedSavedCampaign(page, 'Opened First');
  const heldSave = await holdSaves(page, firstId);
  const firstDay = await advanceDayInUi(page);
  await heldSave.reached;

  await switchCampaign(page, secondId);
  const answered = savedInWindow(page, firstId);
  await heldSave.release();
  expect((await answered).status()).toBe(200);
  await advanceDayInUi(page);
  const secondDay = await advanceDayInUi(page);
  await expectSaved(page);
  await page.reload();
  await expect.poll(() => campaignDateText(page)).toBe(secondDay);
  await expectSaved(page);

  await switchCampaign(page, firstId);
  await expect.poll(() => campaignDateText(page)).toBe(firstDay);
  await expectSaved(page);
});

test('a campaign only this browser has survives opening the list first', async ({
  page,
  request,
}) => {
  const other = await seedSavedCampaign(page, 'On the Server');
  const local = await seedSavedCampaign(page, 'Only in the List');
  expect((await request.delete(`/api/campaigns/${local}`)).ok()).toBe(true);

  // No dashboard GET has seen the missing record yet.
  await page.goto('/gameplay/campaigns');
  const adopt = page.getByTestId(`campaign-adopt-${local}`);
  await expect(adopt).toBeEnabled();
  await page.getByTestId(`campaign-card-${other}`).getByRole('heading').click();
  await page.waitForURL(`**/gameplay/campaigns/${other}`);
  await expectSaved(page);
  await page.goto('/gameplay/campaigns');
  await expect(adopt).toBeEnabled();
  await adopt.click();
  await expect(page.getByTestId(`campaign-card-${local}`)).toContainText(
    'Saved to the Server',
  );
  const saved = await request.get(`/api/campaigns/${local}`);
  expect(saved.status()).toBe(200);
  expect((await saved.json()).body.name).toMatch(/^Only in the List /);
});

test('a campaign only this browser has is kept when another one is opened', async ({
  page,
  request,
}) => {
  const otherId = await seedSavedCampaign(page, 'On The Server');
  const onlyHereId = await seedSavedCampaign(page, 'Only Here');
  const day = await campaignDateText(page);
  expect((await request.delete(`/api/campaigns/${onlyHereId}`)).ok()).toBe(
    true,
  );
  await page.reload();
  await expect(page.getByTestId('campaign-save-status-card')).toBeVisible({
    timeout: 20_000,
  });

  await switchCampaign(page, otherId);
  await page.reload();
  await openCampaignList(page);
  const adopt = page.getByTestId(`campaign-adopt-${onlyHereId}`);
  await expect(adopt).toBeVisible();
  await adopt.click();
  await expect(adopt).toHaveCount(0);
  expect((await request.get(`/api/campaigns/${onlyHereId}`)).status()).toBe(
    200,
  );
  await switchCampaign(page, onlyHereId);
  await expect.poll(() => campaignDateText(page)).toBe(day);
  await expectSaved(page);
});

/** An edit of the host that waits for Save Now, as a changed note does. */
async function editNotes(page: Page, description: string): Promise<void> {
  await page.evaluate((notes) => {
    type Campaign = { description?: string } | null;
    interface IStore {
      setState: (
        change: (state: { campaign: Campaign }) => { campaign: Campaign },
      ) => void;
    }
    const { __ZUSTAND_STORES__: stores } = window as unknown as {
      __ZUSTAND_STORES__: { campaign: IStore | (() => IStore) };
    };
    const { campaign: raw } = stores;
    const store = 'setState' in raw ? raw : raw();
    store.setState(({ campaign }) => ({
      campaign: { ...campaign, description: notes },
    }));
  }, description);
}

test('a host reviews what another window left and discards it only on purpose', async ({
  context,
  page: first,
  request,
}) => {
  const { campaignId, identityId } = await hostCampaign(first, request);
  const serverNotes = async (): Promise<string | undefined> => {
    const row = await request.get(`/api/campaigns/${campaignId}`);
    return ((await row.json()) as { body: { description?: string } }).body
      .description;
  };
  try {
    const second = await context.newPage();
    await openDashboard(second, campaignId);
    await expectSaved(second);
    await editNotes(second, 'Notes of the other window');
    await second.close();

    await editNotes(first, 'Notes of this window');
    const saved = savedInWindow(first, campaignId);
    await first.getByTestId('campaign-save-now-btn').click();
    expect((await saved).status()).toBe(200);
    await expect(first.getByTestId('campaign-other-edits')).toBeVisible();

    // Shown beside the server's version, also after a reload.
    await first.getByRole('button', { name: 'Review Changes' }).click();
    const review = first.getByTestId('campaign-pending-write-conflict');
    await expect(review).toContainText('Notes of the other window');
    await expect(review).toContainText('Notes of this window');
    await first.reload();
    await expect(review).toContainText('Notes of the other window', {
      timeout: 20_000,
    });
    expect(await serverNotes()).toBe('Notes of this window');

    const discard = review.getByTestId('campaign-conflict-take-server-btn');
    const question = first.getByRole('dialog', { name: 'Use Server Version?' });
    await discard.click();
    await expect(question).toContainText('This cannot be undone.');
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toHaveCount(0);
    await expect(review).toContainText('Notes of the other window');

    await discard.click();
    await question.getByTestId('campaign-conflict-confirm-server-btn').click();
    await expect(review).toHaveCount(0);
    await expect(first.getByTestId('campaign-other-edits')).toHaveCount(0);
    expect(await serverNotes()).toBe('Notes of this window');
  } finally {
    await request.delete('/api/e2e/vault-identity', {
      headers: runHeaders(),
      data: { ids: [identityId] },
    });
  }
});

test("the host's other windows are the host too", async ({
  context,
  page: first,
  request,
}) => {
  const { campaignId, identityId } = await hostCampaign(first, request);
  try {
    const second = await context.newPage();
    await openDashboard(second, campaignId);
    await expect(second.getByTestId('end-coop-session-btn')).toBeVisible();
    await expect(second.getByTestId('sign-in-coop-session-btn')).toHaveCount(0);

    // Days pass in either window; both show them and the server has them. A
    // day reaches the other window with its save, never before, and a click
    // there meanwhile does not add a second one.
    for (const [acting, watching] of [
      [second, first],
      [first, second],
    ]) {
      const heldSave = await holdSaves(acting, campaignId);
      const before = await campaignDateText(watching);
      const day = await advanceDayInUi(acting);
      await heldSave.reached;
      expect(await campaignDateText(watching)).toBe(before);
      await watching.getByTestId('advance-day-btn').click();
      await heldSave.release();
      await expect(
        watching.getByText(/already advanced/i).first(),
      ).toBeVisible();
      for (const page of [acting, watching]) {
        await expect.poll(() => campaignDateText(page)).toBe(day);
        await expectSaved(page);
      }
      const saved = savedInWindow(watching, campaignId);
      await watching.getByTestId('advance-day-btn').click();
      expect((await saved).status()).toBe(200);
      await expect.poll(() => campaignDateText(watching)).not.toBe(day);
      await expect
        .poll(() => campaignDateText(acting))
        .toBe(await campaignDateText(watching));
      for (const page of [acting, watching]) {
        await expect(page.getByTestId('advance-day-btn')).toBeEnabled();
        await expect(page.getByTestId('campaign-save-refused')).toHaveCount(0);
        await expect(page.getByTestId('campaign-save-conflict')).toHaveCount(0);
        await expectSaved(page);
      }
    }

    // With every other window closed the host signs in again.
    await first.close();
    await second.close();
    const later = await context.newPage();
    await openDashboard(later, campaignId);
    await later.getByTestId('sign-in-coop-session-btn').click();
    await later.getByLabel('Vault Password').fill(PASSWORD);
    await later.getByTestId('sign-in-coop-session-confirm').click();
    await expect(later.getByTestId('sign-in-coop-session-dialog')).toHaveCount(
      0,
      { timeout: 20_000 },
    );
    await expect(later.getByTestId('sign-in-coop-session-btn')).toHaveCount(0);
    await expect(later.getByTestId('end-coop-session-btn')).toBeVisible({
      timeout: 20_000,
    });
    const day = await advanceDayInUi(later);
    await expect
      .poll(async () => {
        const row = await request.get(`/api/campaigns/${campaignId}`);
        const body = (await row.json()) as { body: { currentDate: string } };
        return new Date(body.body.currentDate).toISOString().slice(0, 10);
      })
      .toBe(
        await later
          .getByTestId('day-advance-current-date')
          .getAttribute('datetime'),
      );
    expect(await campaignDateText(later)).toBe(day);

    // Ending it in one window ends it in the other.
    const fourth = await context.newPage();
    await openDashboard(fourth, campaignId);
    await fourth.getByTestId('end-coop-session-btn').click();
    await fourth.getByTestId('end-coop-session-confirm').click();
    for (const page of [fourth, later]) {
      await expect(page.getByTestId('host-coop-session-btn')).toBeVisible({
        timeout: 20_000,
      });
    }
  } finally {
    await request.delete('/api/e2e/vault-identity', {
      headers: runHeaders(),
      data: { ids: [identityId] },
    });
  }
});
