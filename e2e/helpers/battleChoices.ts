import type { Locator } from '@playwright/test';

/** A Game Master choice opens as ordinary rows in its own panel. */
export async function chooseBattleValue(
  field: Locator,
  option: string | { label: string },
): Promise<void> {
  await field.click();
  const choices = field
    .page()
    .locator('[id="' + (await field.getAttribute('aria-controls')) + '"]');
  if (typeof option === 'string')
    await choices.locator('button[value="' + option + '"]').click();
  else
    await choices
      .getByRole('button', { name: option.label, exact: true })
      .click();
}
