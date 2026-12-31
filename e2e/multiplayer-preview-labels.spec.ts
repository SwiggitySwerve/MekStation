import { expect, test } from '@playwright/test';

import { assertPreviewAccessibility } from './helpers/multiplayerPreviewAccessibility';

const hosted = 'Hosted matches may stop before the battle ends.';
const coop =
  'Co-op missions may fail to launch or record results. Co-op changes can be lost, even after a save or reload, so check results before advancing the day.';
const p2p =
  "Peer-to-peer lobbies can't connect because the connection service they use is unavailable. Battles also do not yet stay in sync between two players.";

for (const [route, sentence] of [
  ['/multiplayer', hosted],
  ['/gameplay/games', p2p],
  ['/gameplay/campaigns', coop],
  ['/gameplay/lobby/LAYTXT?host=1', p2p],
] as const) {
  test(`release limitation on ${route} @game`, async ({ page }) => {
    await page.goto(route);
    // The Games page keeps its peer-to-peer lobby folded.
    if (route === '/gameplay/games')
      await page
        .getByRole('main')
        .getByText('Networked 1v1', { exact: true })
        .click();
    await expect(page.getByText(sentence, { exact: true })).toBeVisible();
    await expect(
      page.getByRole('main').getByText('Preview', { exact: true }).first(),
    ).toBeVisible();
    await assertPreviewAccessibility(page);
    if (route === '/gameplay/campaigns') {
      await page.getByTestId('join-coop-campaign-btn').click();
      await expect(
        page.getByRole('dialog').getByText(coop, { exact: true }),
      ).toBeVisible();
      await expect(page.getByTestId('join-coop-submit-btn')).toBeInViewport();
      await page.setViewportSize({ width: 375, height: 667 });
      await expect(page.getByTestId('join-coop-submit-btn')).toBeInViewport();
      await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 });
      await assertPreviewAccessibility(page);
    }
  });
}

test('vault help separates sharing from disabled battles @game', async ({
  page,
}) => {
  await page.goto('/settings');
  await page.getByRole('tab', { name: 'P2P Sync', exact: true }).click();
  await expect(page.getByText(p2p, { exact: true })).toBeVisible();
  await expect(
    page.getByText('Share vault items with peers').first(),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Connect', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Connect', exact: true }),
  ).toHaveAccessibleDescription(
    "Sharing can't connect because the connection service it uses is unavailable.",
  );
  await assertPreviewAccessibility(page);
});

test('mobile multiplayer entry carries a text label @game', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/multiplayer');
  await expect(
    page
      .getByRole('navigation', { name: 'Mobile navigation' })
      .getByRole('link', { name: /Multiplayer.*Preview/ }),
  ).toBeVisible();
  await assertPreviewAccessibility(page);
});
