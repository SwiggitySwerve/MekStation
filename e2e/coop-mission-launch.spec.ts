/**
 * A co-op mission played from start to finish by two browsers: the host makes
 * a second force, the guest brings theirs, the host stays in Command HQ and
 * launches, reloads in mid-launch and resumes it, the guest takes the first turn, the host concedes from there, and
 * the battle counts on the campaign both of them see.
 */
import { expect, test } from '@playwright/test';

import {
  concede,
  cutLaunchShort,
  expectOnlyHostCanConcede,
  launchAndWatch,
  pickForces,
  startCoopMissionCampaign,
  takeFirstTurn,
} from './helpers/coopMission';

test('two players launch a co-op mission, fight it and see it counted', async ({
  browser,
  request,
}) => {
  test.setTimeout(150_000);
  const host = await (await browser.newContext()).newPage();
  const guest = await (await browser.newContext()).newPage();
  try {
    const { campaignId, launchPath, missionsPath } =
      await startCoopMissionCampaign(host, guest, request, 'Co-op Mission');
    await pickForces(host, guest, launchPath);
    await cutLaunchShort(host, guest, missionsPath);
    await launchAndWatch(host);
    await takeFirstTurn(guest);

    await expectOnlyHostCanConcede(guest);
    await concede(host);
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
