import type { Page } from '@playwright/test';

/**
 * From the filled-in Create Match form to a created match, with the 'Mechs
 * offered on the page between. Waiting for the lobby is up to the caller.
 */
export async function createMatch(page: Page): Promise<void> {
  await page.getByRole('button', { name: "Choose 'Mechs" }).click();
  // A cold server compiles this page on the first visit.
  await page.waitForURL(/\/multiplayer\/create$/, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Create Match' }).click();
}
