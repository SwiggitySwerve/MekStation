/**
 * The steps of a co-op mission played by two browsers: the host (game master,
 * who stays in Command HQ) and one guest. Used by the single-mission spec
 * (coop-mission-launch) and the ten-mission campaign pack.
 */
import { expect, type APIRequestContext, type Page } from '@playwright/test';

import {
  createUniqueSeamCampaignWithMirroredRoster,
  openSeamMissionLaunchBriefing,
} from './seamCampaign';
import { battleAdvance, openBattleDetails } from './sharedBattle';

export const HOST_PASSWORD = 'HostPassword123!';
const GUEST_PASSWORD = 'GuestPassword123!';

export interface ICoopMissionCampaign {
  readonly campaignId: string;
  readonly launchPath: string;
  readonly missionsPath: string;
  readonly roomCode: string;
}

/** Replace the server vault's identity with one unlocked by `password`. */
export async function seedIdentity(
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

/** A second force with the first unit of the main one, for the guest. */
export async function addSecondForce(
  page: Page,
  campaignId: string,
): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}/forces`);
  await page.getByLabel('New Force Name').fill('Second Lance');
  await page.getByRole('button', { name: 'Add Force' }).click();
  const unitForce = page.locator('[data-testid^="unit-force-"]').first();
  await unitForce.selectOption({ label: 'Second Lance' });
  await expect(unitForce).toBeEnabled();
}

export async function hostSession(
  page: Page,
  campaignId: string,
): Promise<string> {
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

/** Join by room code from the campaign list, as a new or returning guest. */
export async function joinSession(page: Page, room: string): Promise<void> {
  await page.goto('/gameplay/campaigns');
  await page.getByTestId('join-coop-campaign-btn').click();
  await page.getByTestId('join-coop-room-code-input').fill(room);
  await page.getByTestId('join-coop-password-input').fill(GUEST_PASSWORD);
  await page.getByTestId('join-coop-submit-btn').click();
  await page.waitForURL(/campaigns\/[^/]+$/);
}

/**
 * A campaign with an accepted contract and two forces, hosted by `host` and
 * joined by `guest`.
 */
export async function startCoopMissionCampaign(
  host: Page,
  guest: Page,
  request: APIRequestContext,
  namePrefix: string,
): Promise<ICoopMissionCampaign> {
  const { campaignId } = await createUniqueSeamCampaignWithMirroredRoster(
    host,
    {
      extraTemplates: 1,
      namePrefix,
    },
  );
  await openSeamMissionLaunchBriefing(host, campaignId);
  const launchPath = new URL(host.url()).pathname;
  const missionsPath = launchPath.replace(/\/missions\/.*/, '/missions');
  await addSecondForce(host, campaignId);

  await seedIdentity(request, 'Mission Host', HOST_PASSWORD);
  const roomCode = await hostSession(host, campaignId);
  await seedIdentity(request, 'Mission Guest', GUEST_PASSWORD);
  await joinSession(guest, roomCode);
  await expect(host.getByTestId('coop-players')).toContainText('Mission Guest');
  return { campaignId, launchPath, missionsPath, roomCode };
}

/** Acknowledge the battle rules unless this player already has. */
async function reviewRules(page: Page): Promise<void> {
  const review = page.getByRole('button', {
    name: 'I Have Reviewed These Rules',
  });
  const reviewed = page.getByText('You reviewed these rules.');
  await expect(review.or(reviewed)).toBeVisible();
  if (await review.isVisible()) await review.click();
  await expect(reviewed).toBeVisible();
}

/**
 * On the launch page of both: review the rules, the guest deploys the second
 * force and the host stays in Command HQ. A later mission may remember the
 * picks; the end state is asserted either way.
 */
export async function pickForces(
  host: Page,
  guest: Page,
  launchPath: string,
): Promise<void> {
  await Promise.all([host.goto(launchPath), guest.goto(launchPath)]);
  for (const page of [host, guest]) await reviewRules(page);
  const deploy = guest.getByTestId('participation-deploy');
  const hostHq = host.getByTestId('participation-command-hq');
  const guestForce = host
    .getByLabel('Force for Mission Guest')
    .locator('option:checked');
  // The host opens with the main force; until the guest hears of it, that
  // force looks free and Deploy would take it.
  await expect(guest.getByTestId('mission-forces')).toContainText(
    /The Game Master: (?!Not Picked Yet)/,
  );
  if ((await deploy.getAttribute('aria-pressed')) !== 'true')
    await deploy.click();
  if ((await hostHq.getAttribute('aria-pressed')) !== 'true')
    await hostHq.click();
  await expect(deploy).toHaveAttribute('aria-pressed', 'true');
  // Deploy takes the first free force. In a later mission the host is already
  // in Command HQ, so that can be the main force.
  const ownForce = guest.getByTestId('mission-force-own');
  const second = await ownForce
    .locator('option', { hasText: 'Second Lance' })
    .getAttribute('value');
  await ownForce.selectOption(second);
  await expect(hostHq).toHaveAttribute('aria-pressed', 'true');
  await expect(guestForce).toHaveText(/Second Lance/);
}

/**
 * The host's page dies between the match and its encounter. The battle is on
 * the Missions page of both, and the host is brought back to a launch page
 * that opens it. Ends on the host's launch page, ready to launch.
 */
export async function cutLaunchShort(
  host: Page,
  guest: Page,
  missionsPath: string,
): Promise<void> {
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
}

/** The host launches from the launch page and ends up watching the battle. */
export async function launchAndWatch(host: Page): Promise<void> {
  await host.getByTestId('coop-launch-mission').click();
  await host.waitForURL(/\/gameplay\/encounters\//);
  await expect(
    host.getByText('You are watching this battle as game master', {
      exact: false,
    }),
  ).toBeVisible();
}

/**
 * The guest, on the Missions page, opens the battle, rolls initiative and
 * gets to their own first move.
 */
export async function takeFirstTurn(guest: Page): Promise<void> {
  await guest.getByRole('link', { name: 'Open Battle' }).click();
  await expect(battleAdvance(guest)).toContainText('Roll Initiative');
  await battleAdvance(guest).click();
  // The winner of the roll chooses; the computer chooses for itself.
  const goFirst = guest.getByRole('button', { name: 'Go first', exact: true });
  const myMove = guest.getByText('Plot or stay');
  await expect(goFirst.or(myMove).first()).toBeVisible();
  if (await goFirst.isVisible()) await goFirst.click();
  await expect(myMove).toBeVisible();
}

/** Only the host may concede; the guest is offered no control for it. */
export async function expectOnlyHostCanConcede(guest: Page): Promise<void> {
  await openBattleDetails(guest, 'Match Details');
  await expect(guest.getByTestId('concede-button')).toHaveCount(0);
}

/** The host concedes from the battle page. */
export async function concede(host: Page): Promise<void> {
  await host.getByTestId('concede-button').click();
  await host.getByTestId('concede-button-confirm').click();
}
