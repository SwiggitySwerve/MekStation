/**
 * A friend on another computer at home joins a co-op campaign: the host opens
 * the door on the campaign page, the friend enters with the code, looks at the
 * campaign, fights its mission, and keeps their place when the door is opened
 * again.
 */
import { expect, test, type Page } from '@playwright/test';

import {
  addSecondForce,
  hostSession,
  HOST_PASSWORD,
  seedIdentity,
} from './helpers/coopMission';
import {
  closeDoor,
  fillHomeAddress,
  openDoor,
  picture,
} from './helpers/homeDoor';
import {
  createUniqueSeamCampaignWithMirroredRoster,
  openSeamMissionLaunchBriefing,
} from './helpers/seamCampaign';
import { battleAdvance } from './helpers/sharedBattle';

async function enter(
  friend: Page,
  door: { url: string; code: string },
): Promise<void> {
  await friend.goto(door.url);
  await friend.getByLabel('Code').fill(door.code);
  await friend.getByLabel('Your Name').fill('Robin');
  await friend.getByRole('button', { name: 'Join Game' }).click();
}

test.afterEach(({ request }) => closeDoor(request));

test('a friend joins the co-op campaign over the home network', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const host = await (await browser.newContext()).newPage();
  const friend = await (await browser.newContext()).newPage();
  const refused: string[] = [];
  friend.on('response', (response) => {
    // The battle page also asks for these two lists and does without them.
    if (
      response.status() === 403 &&
      !/\/api\/(forces|pilots)$/.test(response.url())
    )
      refused.push(response.url());
  });
  try {
    const { campaignId } = await createUniqueSeamCampaignWithMirroredRoster(
      host,
      { extraTemplates: 1, namePrefix: 'Home Door' },
    );
    await openSeamMissionLaunchBriefing(host, campaignId);
    const launchPath = new URL(host.url()).pathname;
    await addSecondForce(host, campaignId);
    await seedIdentity(request, 'Mission Host', HOST_PASSWORD);
    await hostSession(host, campaignId);

    const door = await openDoor(host);
    await enter(friend, door);
    await friend.waitForURL(`**/gameplay/campaigns/${campaignId}`);
    await expect(host.getByTestId('coop-players')).toContainText('Robin');
    await expect(friend.getByTestId('coop-session-badge')).toBeVisible();
    await expect(friend.getByTestId('home-door-control')).toHaveCount(0);
    // Only the host saves, so a guest reads nothing about saving.
    await expect(
      friend.getByRole('status', { name: 'Campaign save status' }),
    ).toHaveCount(0);
    await picture(host, info, 'host-campaign');
    await picture(friend, info, 'friend-campaign');

    // The record goes out without the seed of the host's dice, and nothing
    // else the host has saved is reachable.
    // A newer read can cancel the first after its headers arrive. Inspect
    // the complete response the guest actually receives.
    const recordUrl = `${door.url}/api/campaigns/${campaignId}`;
    const [read] = await Promise.all([
      friend.waitForEvent(
        'requestfinished',
        (done) => done.method() === 'GET' && done.url() === recordUrl,
      ),
      friend.reload(),
    ]);
    const record = await read.response();
    if (!record) throw new Error('The guest received no campaign record');
    expect(record.status()).toBe(200);
    const { body } = (await record.json()) as { body: object };
    expect(body).toHaveProperty('rosterProjection');
    expect(body).not.toHaveProperty('rngSeed');
    for (const path of ['/api/campaigns', '/api/forces', '/api/pilots'])
      expect((await friend.request.get(door.url + path)).status()).toBe(403);

    await Promise.all([
      host.goto(launchPath),
      friend.goto(door.url + launchPath),
    ]);
    for (const page of [host, friend])
      for (const name of ['Review Rules', 'I Have Reviewed These Rules'])
        await page.getByRole('button', { name }).click();
    await expect(friend.getByTestId('mission-forces')).toContainText(
      /Mission Host \(Host\): .*The host cannot rewind while deployed, even in open play\./,
    );
    const deploy = friend.getByRole('button', { name: /^deploy on the map/i });
    await deploy.click();
    await expect(deploy).toHaveAttribute('aria-pressed', 'true');
    await host.getByRole('button', { name: /^remain in command hq/i }).click();
    await expect(
      host.getByLabel('Force for Robin').locator('option:checked'),
    ).toHaveText(/Second Lance/);
    await expect(friend.getByTestId('mission-forces')).toContainText(
      /Mission Host \(Host\): Command HQ.*The host is the game master, sees both sides and can rewind\./,
    );
    await picture(friend, info, 'friend-mission');
    await host.getByTestId('coop-launch-mission').click();
    await host.waitForURL(/\/gameplay\/encounters\//);

    // The launch page, the missions and the dashboard all lead into the battle.
    const openBattle = friend.getByRole('link', { name: 'Open Battle' });
    await expect(openBattle).toBeVisible();
    await friend.goto(`${door.url}/gameplay/campaigns/${campaignId}/missions`);
    await expect(openBattle).toBeVisible();
    await friend.goto(`${door.url}/gameplay/campaigns/${campaignId}`);
    await expect(openBattle).toBeVisible();
    await picture(friend, info, 'friend-open-battle');
    await openBattle.click();
    await expect(battleAdvance(friend)).toContainText('Roll Initiative');
    // The friend's page is loaded again in the middle of the battle.
    await friend.reload();
    await expect(battleAdvance(friend)).toContainText('Roll Initiative');
    await picture(friend, info, 'friend-battle');
    await battleAdvance(friend).click();

    // Once the door closes, what the friend's open page asks is refused.
    expect(refused).toEqual([]);

    // The host closes the door and opens it again: the friend keeps their
    // place in the battle.
    await host.goto(`/gameplay/campaigns/${campaignId}`);
    await host.getByRole('button', { name: 'Turn Off' }).click();
    const again = await openDoor(host);
    expect(again.code).not.toBe(door.code);
    // The new code is only for newcomers. Robin returns with the same cookie.
    await friend.goto(again.url);
    await friend.waitForURL(`**/gameplay/campaigns/${campaignId}`);
    await friend.goto(again.url + launchPath);
    await expect(openBattle).toBeVisible();
    await expect(host.getByText('Robin', { exact: false })).not.toHaveCount(0);

    // A player's own MekStation keeps the campaign to read when the host is
    // away. Here one server plays both computers.
    const own = await host.context().newPage();
    await own.goto('/multiplayer');
    const join = own.getByTestId('away-games');
    await fillHomeAddress(join, again.url);
    await join.getByLabel('Invitation Code').fill(again.code);
    await join.getByLabel('Your Name').fill('Kim');
    await join.getByRole('button', { name: 'Join With Code' }).click();
    const copy = join.getByRole('link', { name: 'Read the Campaign' });
    await expect(copy).toBeVisible({ timeout: 15_000 });
    await host.getByRole('button', { name: 'Turn Off' }).click();
    await picture(own, info, 'own-joined', copy);
    await copy.click();
    await expect(own.getByRole('heading', { level: 1 })).toContainText(
      'Home Door',
    );
    await expect(
      own.getByRole('table', { name: 'Units' }).getByRole('row'),
    ).not.toHaveCount(1);
    await picture(own, info, 'own-campaign');
  } finally {
    await Promise.all([host.context().close(), friend.context().close()]);
  }
});
