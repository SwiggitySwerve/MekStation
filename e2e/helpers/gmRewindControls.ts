/**
 * Reach the host GM's rewind control on the networked surface.
 *
 * Open Match details from the shared battle menu before looking for host controls.
 */

import { expect, type Locator, type Page } from '@playwright/test';

import { openBattleDetails } from './sharedBattle';

/** Open the battle menu if needed and return the visible preview button. */
export async function openGmRewindControls(page: Page): Promise<Locator> {
  await openBattleDetails(page, 'Match details');
  const side = page.getByTestId('networked-surface-side');
  await expect(side).toBeVisible();
  const preview = side.getByTestId('networked-gm-rewind-preview-btn');
  await expect(preview).toBeVisible({ timeout: 20_000 });
  return preview;
}
