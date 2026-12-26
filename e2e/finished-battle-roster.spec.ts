/** @spec docs/features/playing-a-battle.md#the-battle-screen */
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import { expectBattleRoster, expectReadableRoster } from './helpers/battleRail';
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
  openBattleDetails,
} from './helpers/sharedBattle';

const DESKTOP = { width: 1440, height: 900 };

async function expectClearUnitNames(page: Page, roster: boolean) {
  const labels = page.getByTestId('tabletop-label');
  await expect(labels).toHaveCount(2);
  await expect(async () => {
    await expectNoOverlap(
      [
        { label: 'Result', locator: page.getByTestId('match-result') },
        ...(roster ? [{ label: 'Roster', locator: battlePanel(page) }] : []),
        ...[0, 1].map((i) => ({
          label: 'Unit ' + i,
          locator: labels.nth(i).locator(':scope > g > rect').first(),
        })),
      ],
      'Map names',
    );
  }).toPass({ timeout: 2000 });
}

async function checkRoster(
  page: Page,
  unit: string,
  outcome: 'DRAW' | 'VICTORY' | 'DEFEAT',
  info: TestInfo,
  phoneViewport?: { width: number; height: number },
) {
  const { width } = phoneViewport ?? DESKTOP;
  if (phoneViewport) await page.setViewportSize(phoneViewport);
  const root = await expectBattleRoot(page, !phoneViewport);
  const result = page.getByTestId('match-result');
  await expect(result.getByRole('heading')).toHaveText(outcome);
  if (outcome === 'DRAW')
    await expect(battlePhase(page)).toContainText('Round 5');
  const replay = result.getByRole('link', { name: 'Watch Replay' });
  await expect(replay).toBeInViewport({ ratio: 1 });
  const panel = battlePanel(page);
  const ally = panel.getByTestId('rail-force-allied-list').getByRole('button');
  const name = panel.getByTestId('record-sheet-unit-name');
  if (await panel.isVisible()) await closeBattlePanel(page);
  const activate = phoneViewport ? 'tap' : 'click';
  await expectClearUnitNames(page, false);
  await expect(battlePhase(page).getByText('Inspect Units')).toBeVisible();
  await battlePhase(page)[activate]();
  await expect(ally).toHaveAccessibleName(new RegExp(unit));
  await expectReadableRoster(page);
  await expectClearUnitNames(page, true);
  await expect(panel.getByText('Morale', { exact: true })).toBeVisible();
  await expect(panel).not.toContainText('Battle complete.');
  const unitId = (await ally.getAttribute('data-testid'))!.slice(
    'rail-unit-'.length,
  );
  const marker = await ally.evaluate(
    (el) => getComputedStyle(el, '::before').backgroundColor,
  );
  const side = await ally.getAttribute('data-side');
  const morale = panel.getByTestId('morale-row-' + side);
  const meterMarker = await morale.evaluate(
    (el) => getComputedStyle(el, '::before').backgroundColor,
  );
  const glyph = page
    .locator(`[data-testid="tabletop-label"][data-unit-id="${unitId}"]`)
    .getByTestId(/^tabletop-label-side-/);
  const mapColor = await glyph.evaluate((el) => getComputedStyle(el).fill);
  expect(marker).toEqual(mapColor);
  expect(meterMarker).toEqual(mapColor);
  expect(
    await ally
      .getByTestId('rail-unit-' + unitId + '-label')
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(13);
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
  const badge = panel.getByTestId('record-sheet-side-badge');
  await expect(badge).toHaveAttribute('data-side', side!);
  await expect(badge).toHaveCSS('color', marker);
  await expect(badge).toHaveText(side === 'player' ? 'Alpha' : 'Bravo');
  await expectNoOverlap(
    [
      { label: 'Unit details', locator: panel },
      { label: 'Match result', locator: result },
    ],
    'Unit details at ' + width,
  );
  await expect(replay).toBeInViewport({ ratio: 1 });
  if (phoneViewport) {
    await panel.getByRole('button', { name: 'Armor' })[activate]();
    await expect(panel.getByTestId('location-armor-head')).toBeInViewport({
      ratio: 1,
    });
    await expect(replay).toBeInViewport({ ratio: 1 });
    await expect(panel.getByTestId('compact-panel-close')).toBeInViewport({
      ratio: 1,
      timeout: 2000,
    });
    await page.screenshot({
      path: info.outputPath(`armor-${unit}-${width}.png`),
    });
    await panel.getByTestId('compact-panel-close').tap();
    await expect(panel).toBeHidden();
  } else {
    await closeBattlePanel(page);
  }

  // Check every row's centre and Tab order, then toggle focus off with Enter.
  await expectBattleRoster(page);
  await expectNoOverlap(
    [
      { label: 'Turn Order', locator: panel },
      { label: 'Match result', locator: result },
    ],
    'Finished battle at ' + width,
  );
  await expect(replay).toBeInViewport({ ratio: 1 });
  await replay.click({ trial: true, timeout: 5000 });
  await ally.press('Enter');
  await expect(panel).toBeHidden();
  await expect(root).not.toHaveAttribute('data-focus-unit');
  await expect(replay).toBeInViewport({ ratio: 1 });
  await replay.click({ trial: true, timeout: 5000 });
}

for (const [ending, hostOutcome, guestOutcome] of [
  ['draw', 'DRAW', 'DRAW'],
  ['host concedes', 'DEFEAT', 'VICTORY'],
  ['guest concedes', 'VICTORY', 'DEFEAT'],
] as const)
  test(`Turn Order and Watch Replay stay usable after a hosted battle: ${ending} @game @multiplayer`, async ({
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
      if (ending === 'draw') {
        // Up to six phases per round. Both players pass every activation.
        for (let step = 0; step < 5 * 6; step++) {
          if (await host.getByTestId('match-result').isVisible()) break;
          await completePhase(host, guest);
        }
      } else {
        const conceding = ending === 'host concedes' ? host : guest;
        await openBattleDetails(conceding, 'Match Details');
        await conceding.getByTestId('concede-button').click();
        await conceding.getByTestId('concede-button-confirm').click();
      }
      await checkRoster(host, 'Atlas AS7-D', hostOutcome, info);
      for (const viewport of [
        undefined,
        { width: 390, height: 844 },
        { width: 568, height: 320 },
      ]) {
        await checkRoster(
          guest,
          'Marauder MAD-3R',
          guestOutcome,
          info,
          viewport,
        );
      }
      await guest.getByRole('link', { name: 'Watch Replay' }).tap();
      await expect(guest).toHaveURL(`/replay-library?replay=${match.matchId}`);
    } finally {
      await Promise.all([host.close(), guest.close()]);
      await deleteIdentities(request, ids);
    }
  });
