import { expect, type Locator } from '@playwright/test';

import { expectTouchTargets } from './compactLayout';

export const armorList = (panel: Locator): Locator =>
  panel.getByRole('button', { name: 'Armor List', exact: true });

/** A narrow record may omit the model visually if the chassis fits on one line. */
export async function expectRecordTitleLine(title: Locator): Promise<void> {
  const lines = await title.evaluate(
    (el) =>
      el.getBoundingClientRect().height /
      parseFloat(getComputedStyle(el).lineHeight),
  );
  expect(lines, 'Record name on one line').toBeCloseTo(1, 1);
}

/** The overview reads across locations. The list reads down them. */
export async function expectArmorOverview(panel: Locator): Promise<void> {
  const section = panel.locator('[data-armor-table][data-armor-overview]');
  await expect(panel).toHaveAttribute('data-battle-panel', 'unit');
  await expect(panel).toHaveAttribute('data-unit-record', 'read-only');
  await expect(section).toBeVisible();
  await expect(armorList(panel)).toHaveAttribute('aria-pressed', 'false');
  await expectTouchTargets(panel.locator(':scope > header'));
  const silhouette = section.locator('svg[data-armor-silhouette]');
  await expect(silhouette).toHaveAttribute('aria-hidden', 'true');
  await expect(silhouette).toBeInViewport({ ratio: 1 });
  await expect(silhouette.locator('[data-armor-part]')).toHaveCount(8);
  await expect(silhouette.locator('circle')).toHaveCount(0);
  const table = section.getByRole('table');
  const locations = table.locator('th[scope="col"]');
  await expect(table.locator('thead tr')).toHaveCount(1);
  await expect(locations).toHaveText(
    ['HD', 'LA', 'LT', 'CT', 'RT', 'RA', 'LL', 'RL'],
    { useInnerText: true },
  );
  for (const [index, name] of [
    'Head',
    'Left Arm',
    'Left Torso',
    'Center Torso',
    'Right Torso',
    'Right Arm',
    'Left Leg',
    'Right Leg',
  ].entries()) {
    await expect(locations.nth(index)).toHaveAccessibleName(name);
    await expect(locations.nth(index)).toBeVisible();
  }
  const edges = await table
    .locator('[data-torso-edge]')
    .evaluateAll((cells: HTMLTableCellElement[]) =>
      cells.map((cell) => {
        const edge = getComputedStyle(cell, '::after');
        return [
          cell.cellIndex,
          cell.dataset.torsoEdge,
          edge.width,
          edge.borderLeftWidth,
          edge.borderLeftStyle,
        ];
      }),
    );
  expect(edges, 'Torso dividers on the heading and all three readings').toEqual(
    Array(4)
      .fill([
        [3, 'left', '2px', '2px', 'solid'],
        [5, 'right', '2px', '2px', 'solid'],
      ])
      .flat(),
  );
  for (const name of ['Front', 'Rear', 'Structure']) {
    await expect(
      table.getByRole('rowheader', { name, exact: true }),
    ).toBeVisible();
  }
  await expect(table).toBeInViewport({ ratio: 1 });
  await expect(table.getByTestId(/^location-armor-/)).toHaveCount(11);
  await expect(table.getByTestId(/^location-structure-/)).toHaveCount(8);
  const invalidReadings = await table
    .getByTestId(/^location-(armor|structure)-/)
    .evaluateAll((cells) =>
      cells
        .filter((cell) => {
          const [current, maximum] = (cell.getAttribute('aria-label') ?? '')
            .split('/')
            .map(Number);
          if (
            !cell.hasAttribute('aria-label') ||
            cell.textContent?.trim() !== String(current)
          )
            return true;
          const damaged =
            current > 0 && current < maximum && !cell.hasAttribute('data-lost');
          const bars = cell.querySelectorAll('[data-points-left]');
          return damaged
            ? bars.length !== 1 || !bars[0].checkVisibility()
            : bars.length !== 0;
        })
        .map((cell) => cell.getAttribute('data-testid')),
    );
  expect(
    invalidReadings,
    'Show current points and a bar only for damage',
  ).toEqual([]);
}

export async function openArmorList(
  panel: Locator,
  action: 'tap' | 'click',
): Promise<void> {
  const toggle = armorList(panel);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  const losses = await panel
    .locator(
      '[data-armor-overview] [data-lost][data-testid^=location-structure-]',
    )
    .evaluateAll((cells) =>
      cells.map((cell) => ({
        location: cell
          .getAttribute('data-testid')!
          .slice('location-structure-'.length),
        tint: getComputedStyle(cell).backgroundColor,
      })),
    );
  await toggle[action]();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.locator('[data-armor-overview]')).toBeHidden();
  await expect(panel.getByTestId(/^location-row-/)).toHaveCount(8);
  for (const { location, tint } of losses) {
    expect(tint).not.toBe('rgba(0, 0, 0, 0)');
    await expect(panel.getByTestId('location-row-' + location)).toHaveCSS(
      'background-color',
      tint,
    );
  }
}
