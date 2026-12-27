import { expect, type Page } from '@playwright/test';

export function campaignIdFromUrl(page: Page): string {
  const match = /\/gameplay\/campaigns\/([^/?#]+)/.exec(page.url());
  if (!match?.[1]) {
    throw new Error(`Campaign id missing from URL ${page.url()}`);
  }
  return decodeURIComponent(match[1]);
}

/** The guest's dashboard is live and shows none of the host's controls. */
export async function expectGuestDashboardSynced(page: Page): Promise<void> {
  await expect(page.getByTestId('coop-session-badge')).toContainText(
    'Co-op session: Guest',
    { timeout: 20_000 },
  );
  await expect(page.getByTestId('guest-mirror-sync-summary')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('campaign-sync-state')).toHaveAttribute(
    'data-sync-state',
    'live',
    { timeout: 20_000 },
  );
  await expect(page.getByTestId('host-gm-review-surface')).toHaveCount(0);
  await expect(page.getByTestId('host-command-authority-private')).toHaveCount(
    0,
  );
}
