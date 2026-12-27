/** Campaign creation with a server-saved design, through the create wizard. */

import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';

/**
 * Checks the design is offered for combat, then adds it on the wizard's roster
 * step. Resolves to its roster row and that row's own unit id.
 */
export async function addSavedDesignToRoster(
  page: Page,
  request: APIRequestContext,
  name: string,
  customId: string,
): Promise<{
  readonly selected: Locator;
  readonly rosterId: string | undefined;
}> {
  const catalog = await request.get('/api/units/custom/combat-catalog');
  expect(catalog.ok()).toBe(true);
  expect((await catalog.json()).customCombatRefs).toContain(customId);

  await page.goto('/gameplay/campaigns/create');
  await page.getByTestId('campaign-name-input').fill(name);
  await page.getByTestId('wizard-next-btn').click();
  await page.getByTestId('wizard-next-btn').click();
  await page.getByTestId('wizard-next-btn').click();
  await page
    .getByRole('button', { name: `Add saved design ${name}`, exact: true })
    .click();
  const selected = page.locator('[data-unit-source="custom"]');
  await expect(selected).toHaveAttribute('data-unit-ref', customId);
  const rosterId = (await selected.getAttribute('data-testid'))?.replace(
    /^roster-unit-/,
    '',
  );
  expect(rosterId).toBeTruthy();
  expect(rosterId).not.toBe(customId);
  return { selected, rosterId };
}

/** Submits the wizard and resolves to the id its save wrote. */
export async function submitWizardForId(page: Page): Promise<string> {
  const savedResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes('/api/campaigns/') &&
      response.ok(),
  );
  await page.getByTestId('wizard-submit-btn').click();
  const saved = await savedResponse;
  return new URL(saved.url()).pathname.split('/').pop()!;
}
