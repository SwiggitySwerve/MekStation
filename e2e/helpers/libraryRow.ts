import type { Locator, Page } from '@playwright/test';

/** Chassis/model are the first two cells at both responsive layouts. */
export function libraryRow(
  page: Page,
  dialog: Locator,
  unit: { chassis: string; model: string },
) {
  const cell = (n: number, text: string) =>
    page.locator(`td:nth-child(${n})`, {
      hasText: new RegExp(
        `^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`,
      ),
    });
  return (
    dialog
      .getByRole('row')
      .filter({ has: cell(1, unit.chassis) })
      // A unit without a model shows a dash.
      .filter({ has: cell(2, unit.model || '—') })
  );
}
