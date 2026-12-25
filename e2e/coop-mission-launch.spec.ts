/**
 * A co-op mission played from start to finish by two browsers: the host makes
 * a second force, the guest brings theirs, the host stays in Command HQ and
 * launches, reloads in mid-launch and resumes it, the guest takes the first turn, the host concedes from there, and
 * the battle counts on the campaign both of them see. The host then corrects it
 * after a second battle, which is lost, and the next launch is a new battle.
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
  test.setTimeout(240_000);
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

    const fight = async (): Promise<string> => {
      await pickForces(host, guest, launchPath);
      await launchAndWatch(host);
      return host.url();
    };
    const lost = await fight();
    await concede(host);
    await expect(host.getByText('Opponent wins')).toBeVisible();

    // The guest stays on the dashboard while the host corrects the first.
    const ledger = `/gameplay/campaigns/${campaignId}/gm-ledger`;
    await guest.goto(`/gameplay/campaigns/${campaignId}`);
    await expect(guest.getByText(/^2 \/ \d+ battles fought/)).toBeVisible();
    await host.goto(ledger);
    const panel = host.getByTestId('battle-correction');
    const battles = panel.getByLabel('Battle', { exact: true });
    await expect(battles.locator('option')).toHaveCount(2);
    await battles.selectOption({ index: 1 });
    await panel.getByLabel('Result').selectOption('player');
    await panel
      .getByTestId('battle-correction-reason')
      .fill('The enemy gave up first.');
    await panel.getByTestId('battle-correction-ask').click();
    const loss = host.getByTestId('battle-correction-loss');
    await expect(loss).toContainText('Later Battles That No Longer Count');
    await host.getByTestId('battle-correction-confirm').click();
    await expect(loss).toBeHidden();
    await expect(guest.getByText(/^1 \/ \d+ battles fought/)).toBeVisible();
    await guest.goto(ledger);
    for (const page of [host, guest])
      await expect(page.getByTestId('battle-correction-row')).toContainText(
        'The enemy gave up first.',
      );
    await expect(panel.getByRole('alert')).toHaveCount(0);

    await host.goto(missionsPath);
    await expect(host.getByText('1 / 0')).toBeVisible();
    expect(await fight()).not.toBe(lost);
    await expect(host.getByTestId('concede-button')).toBeVisible();
  } finally {
    await Promise.all([host.context().close(), guest.context().close()]);
  }
});
