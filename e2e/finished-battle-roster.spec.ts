/** @spec docs/features/playing-a-battle.md#the-battle-screen */
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import { expectBattleRoster } from './helpers/battleRail';
import {
  completePhase,
  deleteIdentities,
  launchOneVersusOne,
} from './helpers/gmTwoPlayerMatchFlow';
import { expectNoOverlap } from './helpers/layout';
import {
  battlePanel,
  battlePhase,
  closeBattlePanel,
  expectBattleRoot,
} from './helpers/sharedBattle';

const DESKTOP = { width: 1440, height: 900 };

async function checkRoster(
  page: Page,
  unit: string,
  info: TestInfo,
  phoneViewport?: { width: number; height: number },
) {
  const { width } = phoneViewport ?? DESKTOP;
  if (phoneViewport) await page.setViewportSize(phoneViewport);
  const root = await expectBattleRoot(page, !phoneViewport);
  const result = page.getByTestId('match-result');
  await expect(result.getByRole('heading')).toHaveText('DRAW');
  await expect(battlePhase(page)).toContainText('Round 5');
  const replay = result.getByRole('link', { name: 'Watch Replay' });
  await expect(replay).toBeInViewport({ ratio: 1 });
  const panel = battlePanel(page);
  const ally = panel.getByTestId('rail-force-allied-list').getByRole('button');
  const name = panel.getByTestId('record-sheet-unit-name');
  const activate = phoneViewport ? 'tap' : 'click';
  await battlePhase(page)[activate]();
  await expect(ally).toHaveAccessibleName(new RegExp(unit));
  const unitId = (await ally.getAttribute('data-testid'))!.slice(
    'rail-unit-'.length,
  );
  await page.screenshot({
    path: info.outputPath(`roster-${unit}-${width}.png`),
  });
  await ally[activate]({ timeout: 5000 });
  await expect(root).toHaveAttribute('data-focus-unit', unitId);
  if (phoneViewport) await page.getByTestId('compact-focus').tap();
  const inspect = page.getByTestId('compact-unit');
  await expect(inspect).toHaveAccessibleName(new RegExp('^Inspect ' + unit));
  await inspect[activate]();
  await expect(name).toHaveText(unit);
  await page.screenshot({
    path: info.outputPath(`sheet-${unit}-${width}.png`),
  });
  await closeBattlePanel(page);

  // Check every row's centre and Tab order, then toggle focus off with Enter.
  await expectBattleRoster(page);
  await expectNoOverlap(
    [
      { label: 'Turn Order', locator: panel },
      { label: 'Match result', locator: result },
    ],
    'Finished battle at ' + width,
  );
  await replay.click({ trial: true, timeout: 5000 });
  await ally.press('Enter');
  await expect(panel).toBeHidden();
  await expect(root).not.toHaveAttribute('data-focus-unit');
  await expect(replay).toBeInViewport({ ratio: 1 });
  await replay.click({ trial: true, timeout: 5000 });
}

test('Turn Order and Watch Replay stay usable after a hosted draw @game @multiplayer', async ({
  browser,
  request,
}, info) => {
  test.setTimeout(180_000);
  const host = await browser.newPage({ viewport: DESKTOP });
  const guest = await browser.newPage({ viewport: DESKTOP, hasTouch: true });
  let ids: readonly string[] = [];
  try {
    const { identityIds, match } = await launchOneVersusOne({
      browser,
      request,
      hostPage: host,
      guestPage: guest,
      hostName: 'Dana',
      guestName: 'Cal',
      hostPassword: 'HostPassword123!',
      guestPassword: 'GuestPassword123!',
      turnLimit: '5',
    });
    ids = identityIds;
    // Up to six phases per round. Both players pass every activation.
    for (let step = 0; step < 5 * 6; step++) {
      if (await host.getByTestId('match-result').isVisible()) break;
      await completePhase(host, guest);
    }
    await checkRoster(host, 'Atlas AS7-D', info);
    await checkRoster(guest, 'Marauder MAD-3R', info);
    await checkRoster(guest, 'Marauder MAD-3R', info, {
      width: 568,
      height: 320,
    });
    await checkRoster(guest, 'Marauder MAD-3R', info, {
      width: 390,
      height: 844,
    });
    await guest.getByRole('link', { name: 'Watch Replay' }).tap();
    await expect(guest).toHaveURL(`/replay-library?replay=${match.matchId}`);
  } finally {
    await Promise.all([host.close(), guest.close()]);
    await deleteIdentities(request, ids);
  }
});
