import { expect, type Locator } from '@playwright/test';

import { expectTouchTargets } from './compactLayout';

export const armorList = (panel: Locator) =>
  panel.getByRole('button', { name: 'Armor List', exact: true });

/** The overview reads across locations. The list reads down them. */
export async function expectArmorOverview(panel: Locator) {
  const section = panel.locator('[data-armor-table][data-armor-overview]');
  await expect(section).toBeVisible();
  await expect(armorList(panel)).toHaveAttribute('aria-pressed', 'false');
  await expectTouchTargets(panel.locator(':scope > header'));
  const table = section.getByRole('table');
  await expect(table.getByRole('columnheader')).toHaveCount(8);
  for (const name of [
    'Head',
    'Center Torso',
    'Left Torso',
    'Right Torso',
    'Left Arm',
    'Right Arm',
    'Left Leg',
    'Right Leg',
  ]) {
    await expect(
      table.getByRole('columnheader', { name, exact: true }),
    ).toBeVisible();
  }
  for (const name of ['Front', 'Rear', 'Structure']) {
    await expect(
      table.getByRole('rowheader', { name, exact: true }),
    ).toBeVisible();
  }
  await expect(table).toBeInViewport({ ratio: 1 });
  await expect(table.getByTestId(/^location-armor-/)).toHaveCount(11);
  await expect(table.getByTestId(/^location-structure-/)).toHaveCount(8);
}

export async function openArmorList(panel: Locator, action: 'tap' | 'click') {
  const toggle = armorList(panel);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle[action]();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('[data-armor-overview]')).toBeHidden();
  await expect(panel.getByTestId(/^location-row-/)).toHaveCount(8);
}
