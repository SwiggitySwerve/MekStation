import { expect, type Locator, type Page } from '@playwright/test';

/**
 * From the filled-in Create Match form to a created match, with the units
 * offered on the page between unless a seat asks for another one. Waiting for
 * the lobby is up to the caller.
 */
export async function createMatch(
  page: Page,
  units: Readonly<Record<string, string>> = {},
): Promise<void> {
  await page.getByRole('button', { name: 'Choose Units' }).click();
  // A cold server compiles this page on the first visit.
  await page.waitForURL(/\/multiplayer\/create$/, { timeout: 60_000 });
  for (const [seat, unit] of Object.entries(units))
    await chooseUnit(page, seat, unit);
  await page.getByRole('button', { name: 'Create Match' }).click();
}

/** Opens the battlefield of the Create Match form, if it is closed. */
export async function openBattlefield(page: Page): Promise<Locator> {
  const fold = page.locator('details').filter({
    has: page.getByRole('tablist', {
      name: 'Kind of map',
      includeHidden: true,
    }),
  });
  const line = fold.locator('summary').first();
  await expect(line).toBeVisible();
  if ((await fold.getAttribute('open')) === null) await line.click();
  return fold;
}

/** Sets the size of a preset map in the Create Match form. */
export async function setMapRadius(page: Page, radius: number): Promise<void> {
  const fold = await openBattlefield(page);
  await fold.getByLabel('Map Radius').fill(String(radius));
}

/** Gives a seat a unit, on the page before the lobby or in the lobby. */
export async function chooseUnit(
  page: Page,
  seat: string,
  unit: string,
): Promise<void> {
  const button = page.getByRole('button', { name: `${seat} Unit: ` });
  await button.click();
  const picker = page.getByRole('dialog');
  await picker.getByLabel(/^Search units/).fill(unit);
  await picker
    .getByRole('button', { name: `Choose ${unit}`, exact: true })
    .click();
  await expect(button).toHaveAccessibleName(`${seat} Unit: ${unit}`);
}
