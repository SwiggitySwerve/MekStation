/**
 * A co-op mission played from start to finish by two browsers: the host makes
 * a second force, the guest brings theirs, the host stays in Command HQ and
 * launches, reloads in mid-launch and resumes it, the guest takes the first turn, the host concedes from there, and
 * the battle counts on the campaign both of them see.
 */
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

import {
  createUniqueSeamCampaignWithMirroredRoster,
  openSeamMissionLaunchBriefing,
} from './helpers/seamCampaign';
import { battleAdvance, openBattleDetails } from './helpers/sharedBattle';

const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';

async function seedIdentity(
  request: APIRequestContext,
  displayName: string,
  password: string,
): Promise<void> {
  const response = await request.post('/api/e2e/vault-identity', {
    headers: {
      'x-playwright-e2e-run-id': process.env.PLAYWRIGHT_E2E_RUN_ID ?? '',
    },
    data: { displayName, password },
  });
  expect(response.status(), await response.text()).toBe(201);
}

async function addSecondForce(page: Page, campaignId: string): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}/forces`);
  await page.getByLabel('New Force Name').fill('Second Lance');
  await page.getByRole('button', { name: 'Add Force' }).click();
  const unitForce = page.locator('[data-testid^="unit-force-"]').first();
  await unitForce.selectOption({ label: 'Second Lance' });
  await expect(unitForce).toBeEnabled();
}

async function hostSession(page: Page, campaignId: string): Promise<string> {
  await page.goto(`/gameplay/campaigns/${campaignId}`);
  await page.getByRole('button', { name: 'Host Co-op Session' }).click();
  await page.getByLabel('Vault Password').fill(HOST_PASSWORD);
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/multiplayer/matches') &&
      response.request().method() === 'POST',
  );
  await page.getByTestId('host-coop-session-confirm').click();
  const body = (await (await created).json()) as {
    readonly roomCode?: string;
    readonly meta?: { readonly roomCode?: string };
  };
  const room = body.roomCode ?? body.meta?.roomCode;
  if (!room) throw new Error('The session has no room code');
  return room;
}

async function joinSession(page: Page, room: string): Promise<void> {
  await page.goto('/gameplay/campaigns');
  await page.getByTestId('join-coop-campaign-btn').click();
  await page.getByTestId('join-coop-room-code-input').fill(room);
  await page.getByTestId('join-coop-password-input').fill(GUEST_PASSWORD);
  await page.getByTestId('join-coop-submit-btn').click();
  await page.waitForURL(/campaigns\/[^/]+$/);
}

async function reviewRules(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: 'I Have Reviewed These Rules' })
    .click();
}

test('two players launch a co-op mission, fight it and see it counted', async ({
  browser,
  request,
}) => {
  test.setTimeout(150_000);
  const host = await (await browser.newContext()).newPage();
  const guest = await (await browser.newContext()).newPage();
  try {
    const { campaignId } = await createUniqueSeamCampaignWithMirroredRoster(
      host,
      { extraTemplates: 1, namePrefix: 'Co-op Mission' },
    );
    await openSeamMissionLaunchBriefing(host, campaignId);
    const launchPath = new URL(host.url()).pathname;
    const missionsPath = launchPath.replace(/\/missions\/.*/, '/missions');
    await addSecondForce(host, campaignId);

    await seedIdentity(request, 'Mission Host', HOST_PASSWORD);
    const room = await hostSession(host, campaignId);
    await seedIdentity(request, 'Mission Guest', GUEST_PASSWORD);
    await joinSession(guest, room);
    await expect(host.getByTestId('coop-players')).toContainText(
      'Mission Guest',
    );

    await Promise.all([host.goto(launchPath), guest.goto(launchPath)]);
    for (const page of [host, guest]) await reviewRules(page);
    // The host opens with the main force; until the guest hears of it, that
    // force looks free and Deploy would take it.
    await expect(guest.getByTestId('mission-forces')).toContainText(
      'The Game Master: Co-op Mission',
    );
    await guest.getByRole('button', { name: /^deploy onto the map/i }).click();
    await host.getByRole('button', { name: /^remain in command hq/i }).click();
    await expect(
      host.getByLabel('Force for Mission Guest').locator('option:checked'),
    ).toHaveText(/Second Lance/);

    // The host's page dies between the match and its encounter. The battle is
    // on the Missions page of both, and the host's next launch opens it.
    const link = '**/api/encounters/*/hosted-link';
    await host.route(link, (route) => route.abort());
    const cutShort = host.waitForEvent('requestfailed');
    await host.getByTestId('coop-launch-mission').click();
    await cutShort;
    await host.goto(missionsPath);
    await host.unroute(link);
    await guest.goto(missionsPath);
    await expect(guest.getByText(/once the host resumes/)).toBeVisible();
    await host.getByRole('link', { name: 'Resume Launch' }).click();
    await host.getByRole('button', { name: /^remain in command hq/i }).click();
    await host.getByTestId('coop-launch-mission').click();
    await host.waitForURL(/\/gameplay\/encounters\//);
    await expect(
      host.getByText('You are watching this battle as game master', {
        exact: false,
      }),
    ).toBeVisible();

    await guest.getByRole('link', { name: 'Open Battle' }).click();
    await expect(battleAdvance(guest)).toContainText('Roll Initiative');
    await battleAdvance(guest).click();
    // The winner of the roll chooses; the computer chooses for itself.
    const goFirst = guest.getByRole('button', {
      name: 'Go first',
      exact: true,
    });
    const myMove = guest.getByText('Plot or stay');
    await expect(goFirst.or(myMove).first()).toBeVisible();
    if (await goFirst.isVisible()) await goFirst.click();
    await expect(myMove).toBeVisible();

    await openBattleDetails(guest, 'Match Details');
    await expect(guest.getByTestId('concede-button')).toHaveCount(0);
    await host.getByTestId('concede-button').click();
    await host.getByTestId('concede-button-confirm').click();
    await expect(guest.getByText('Opponent wins')).toBeVisible();

    await Promise.all(
      [host, guest].map((page) =>
        page.goto(`/gameplay/campaigns/${campaignId}`),
      ),
    );
    for (const page of [host, guest]) {
      await expect(page.getByText('Campaign Battle Rules')).toBeVisible();
      await expect(page.getByText('Using defaults').first()).toBeVisible();
      await expect(page.getByText('Cannot confirm these rules')).toHaveCount(0);
    }
    await host.goto(missionsPath);
    await expect(host.getByText('0 / 1')).toBeVisible();
  } finally {
    await Promise.all([host.context().close(), guest.context().close()]);
  }
});
