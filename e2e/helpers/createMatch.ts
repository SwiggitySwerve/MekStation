import type { Page } from '@playwright/test';

/**
 * From the filled-in Create Match form to a created match, with the 'Mechs
 * offered on the page between unless a seat asks for another one. Waiting for
 * the lobby is up to the caller.
 */
export async function createMatch(
  page: Page,
  mechs: Readonly<Record<string, string>> = {},
): Promise<void> {
  await page.getByRole('button', { name: "Choose 'Mechs" }).click();
  // A cold server compiles this page on the first visit.
  await page.waitForURL(/\/multiplayer\/create$/, { timeout: 60_000 });
  for (const [seat, mech] of Object.entries(mechs)) {
    await page.getByRole('button', { name: `${seat} 'Mech: ` }).click();
    const picker = page.getByRole('dialog');
    await picker.getByLabel(/^Search units/).fill(mech);
    await picker
      .getByRole('button', { name: `Choose ${mech}`, exact: true })
      .click();
  }
  await page.getByRole('button', { name: 'Create Match' }).click();
}
