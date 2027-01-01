/**
 * The steps of a co-op mission played by two or three browsers: the host (game
 * master, who stays in Command HQ), the guest and perhaps an ally, a second
 * guest. Used by the single-mission spec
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

/** A new force that takes the `unitIndex`-th unit left in the main force. */
async function addForce(
  page: Page,
  campaignId: string,
  name: string,
  unitIndex: number,
): Promise<void> {
  await page.goto(`/gameplay/campaigns/${campaignId}/forces`);
  await page.getByLabel('New Force Name').fill(name);
  await page.getByRole('button', { name: 'Add Force' }).click();
  // The main force comes first on the page.
  const listed = page.locator('[data-testid^="unit-force-"]').nth(unitIndex);
  const unitForce = page.getByTestId(
    (await listed.getAttribute('data-testid'))!,
  );
  await unitForce.selectOption({ label: name });
  await expect(unitForce).toBeEnabled();
}

/** A second force with the first unit of the main one, for the guest. */
export const addSecondForce = (page: Page, campaignId: string): Promise<void> =>
  addForce(page, campaignId, 'Second Lance', 0);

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
 * joined by `guest`, and by `ally` with a third force when there is one, which
 * holds the saved design named `savedDesign` or else a stock unit. The vault's identity afterwards is that of whoever joined last.
 */
export async function startCoopMissionCampaign(
  host: Page,
  guest: Page,
  request: APIRequestContext,
  namePrefix: string,
  ally?: Page,
  savedDesign?: string,
): Promise<ICoopMissionCampaign> {
  const { campaignId } = await createUniqueSeamCampaignWithMirroredRoster(
    host,
    {
      extraTemplates: 1,
      namePrefix,
      savedDesign,
    },
  );
  await openSeamMissionLaunchBriefing(host, campaignId);
  const launchPath = new URL(host.url()).pathname;
  const missionsPath = launchPath.replace(/\/missions\/.*/, '/missions');
  await addSecondForce(host, campaignId);
  if (ally)
    await addForce(host, campaignId, 'Third Lance', savedDesign ? 2 : 0);

  await seedIdentity(request, 'Mission Host', HOST_PASSWORD);
  const roomCode = await hostSession(host, campaignId);
  await seedIdentity(request, 'Mission Guest', GUEST_PASSWORD);
  await joinSession(guest, roomCode);
  await expect(host.getByTestId('coop-players')).toContainText('Mission Guest');
  if (ally) {
    await seedIdentity(request, 'Mission Ally', GUEST_PASSWORD);
    await joinSession(ally, roomCode);
    await expect(host.getByTestId('coop-players')).toContainText(
      'Mission Ally',
    );
  }
  return { campaignId, launchPath, missionsPath, roomCode };
}

/** Acknowledge the battle rules unless this player already has. */
async function reviewRules(page: Page): Promise<void> {
  const review = page.getByRole('button', { name: 'Review Rules' });
  const reviewed = page
    .getByTestId('shared-battle-rules')
    .locator('summary')
    .filter({
      hasText:
        /You reviewed these rules\.|Every member has reviewed these rules\./,
    });
  await expect(review.or(reviewed)).toBeVisible();
  if (await review.isVisible()) {
    await review.click();
    await page
      .getByRole('button', { name: 'I Have Reviewed These Rules' })
      .click();
  }
  await expect(reviewed).toBeVisible();
}

/**
 * Deploy `force`, unless a mission before this one is remembered. Deploy takes
 * the first free force, and with the host in Command HQ that can be the main one.
 */
async function deploy(page: Page, force: string): Promise<void> {
  const button = page.getByTestId('participation-deploy');
  if ((await button.getAttribute('aria-pressed')) !== 'true')
    await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  const own = page.getByTestId('mission-force-own');
  await own.selectOption(
    await own.locator('option', { hasText: force }).getAttribute('value'),
  );
}

/**
 * On the launch page of everybody: review the rules, the guest deploys the
 * second force, the ally the third, and the host stays in Command HQ. A later
 * mission may remember the picks; the end state is asserted either way.
 */
export async function pickForces(
  host: Page,
  guest: Page,
  launchPath: string,
  ally?: Page,
): Promise<void> {
  const pages = [host, guest, ...(ally ? [ally] : [])];
  await Promise.all(
    pages.map(async (page) => {
      await page.goto(launchPath);
      await reviewRules(page);
    }),
  );
  const hostHq = host.getByTestId('participation-command-hq');
  const forceOf = (name: string) =>
    host.getByLabel(`Force for ${name}`).locator('option:checked');
  // The host opens with the main force; until the guest hears of it, that
  // force looks free and Deploy would take it.
  await expect(guest.getByTestId('mission-forces')).toContainText(
    /Mission Host \(Host\): (?!Not Picked Yet)/,
  );
  await deploy(guest, 'Second Lance');
  if (ally) {
    // The same between the two guests: the ally takes what is left.
    await expect(ally.getByTestId('mission-forces')).toContainText(
      'Mission Guest: Second Lance',
    );
    await deploy(ally, 'Third Lance');
  }
  if ((await hostHq.getAttribute('aria-pressed')) !== 'true')
    await hostHq.click();
  await expect(hostHq).toHaveAttribute('aria-pressed', 'true');
  await expect(forceOf('Mission Guest')).toHaveText(/Second Lance/);
  if (ally) await expect(forceOf('Mission Ally')).toHaveText(/Third Lance/);
}

/**
 * The host gives the mission a MegaMek board with a pond in the middle, and
 * reloads. Both launch pages then name it.
 */
export async function chooseBoard(host: Page, guest: Page): Promise<void> {
  const hexes = Array.from({ length: 16 * 17 }, (_, index) => {
    const column = String((index % 16) + 1).padStart(2, '0');
    const row = String(Math.floor(index / 16) + 1).padStart(2, '0');
    const pond = column === '09' && Number(row) > 6 && Number(row) < 12;
    return `hex ${column}${row} 0 "${pond ? 'water:1' : ''}" ""`;
  });
  const ground = host.getByTestId('coop-mission-ground');
  await ground.locator('summary').click();
  await host.getByTestId('map-board-input').setInputFiles({
    name: 'Long Pond.board',
    mimeType: 'text/plain',
    buffer: Buffer.from(['size 16 17', ...hexes, 'end'].join('\n')),
  });
  await expect(ground.getByTestId('legend-terrain-water')).toBeVisible();
  await host.reload();
  await host.getByRole('button', { name: /^remain in command hq/i }).click();
  await expect(ground).toContainText('Ground · MegaMek Board Long Pond');
  const named = guest.getByText('MegaMek Board Long Pond');
  await expect(named).toBeVisible();
  await guest.reload();
  await expect(named).toBeVisible();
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
  await expectWatchingMission(host);
}

/** The watching host gets GM tools on the map and no orders of their own. */
export async function expectWatchingMission(host: Page): Promise<void> {
  const tools = host.getByTestId('compact-details-action');
  await expect(tools).toBeVisible();
  await expect(tools).toHaveAttribute('title', 'Game Master Tools');
  await expect(host.getByTestId('compact-orders')).toHaveCount(0);
}

/**
 * The guest, on the Missions page, opens the battle, rolls initiative and
 * gets to the first move of the players. An ally opens it as well: a battle
 * waits for everybody who deployed. Returns them in the order they move,
 * which follows from their player ids and so differs from run to run.
 */
export async function takeFirstTurn(
  guest: Page,
  ally?: Page,
): Promise<readonly Page[]> {
  const players = [guest, ...(ally ? [ally] : [])];
  await Promise.all(
    players.map((page) =>
      page.getByRole('link', { name: 'Open Battle' }).click(),
    ),
  );
  await expect(battleAdvance(guest)).toContainText('Roll Initiative');
  await battleAdvance(guest).click();
  // The winner of the roll chooses; the computer chooses for itself.
  const goFirst = guest.getByRole('button', { name: 'Go first', exact: true });
  const move = (page: Page) => page.getByText('Plot or stay');
  const mover = async (): Promise<Page | undefined> => {
    for (const page of players) if (await move(page).isVisible()) return page;
    return undefined;
  };
  await expect
    .poll(
      async () => (await goFirst.isVisible()) || (await mover()) !== undefined,
    )
    .toBe(true);
  if (await goFirst.isVisible()) await goFirst.click();
  await expect.poll(async () => (await mover()) !== undefined).toBe(true);
  const first = (await mover())!;
  return [first, ...players.filter((page) => page !== first)];
}

/** Only the host may concede; the guest is offered no control for it. */
export async function expectOnlyHostCanConcede(guest: Page): Promise<void> {
  await openBattleDetails(guest, 'Match Details');
  await expect(guest.getByTestId('concede-button')).toHaveCount(0);
}

/** A host who only watches has their controls behind a button on the board. */
export async function openGameMasterTools(host: Page): Promise<void> {
  const side = host.getByTestId('networked-surface-side');
  // A new activation closes the panel, so it may take a second click.
  await expect(async () => {
    if (await side.isVisible()) return;
    await host.getByTestId('compact-details-action').click({ timeout: 2_000 });
    await expect(side).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

/** The host concedes from the battle page. */
export async function concede(host: Page, timeout?: number): Promise<void> {
  await openGameMasterTools(host);
  await host.getByTestId('concede-button').click({ timeout });
  await host.getByTestId('concede-button-confirm').click({ timeout });
}
