/**
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md
 */
import { expect, test } from '@playwright/test';

import { loadStock, storedEquipment } from './helpers/customizerStock';
import { expectNonBlankRender } from './helpers/layout';
import { itemIds } from './helpers/miniatureMounts';

test.use({ serviceWorkers: 'block' });
test('the live model follows unsaved placement, undo, active design and a narrow screen @customizer', async ({
  page,
}, info) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.setViewportSize({ width: 1440, height: 940 });
  const atlas = await loadStock(page);
  const panel = page.getByTestId('customizer-model-panel');
  const toggle = page.getByTestId('customizer-model-toggle');
  const model = panel.locator('svg[data-sculpt=candidate]');
  await expect(panel).toHaveCount(0);
  const before = await storedEquipment(page);
  await toggle.click();
  await expect(model).toHaveAttribute('data-detail', '4');
  await expect(model).toHaveAttribute('data-model-id', 'atlas-as7-d');
  const painted = model.locator('image[data-miniature-render="smooth"]');
  await expectNonBlankRender(painted, 'Atlas live model');
  await expect
    .poll(() => itemIds(model, '[data-rear=true]'))
    .toEqual([
      'mount:Center Torso:medium-laser:0',
      'mount:Center Torso:medium-laser:1',
    ]);
  const initialView = await painted.getAttribute('href');
  await page.screenshot({ path: info.outputPath('editor.png') });
  await panel.getByRole('button', { name: 'Rotate Right' }).click();
  await expect(panel.getByRole('slider', { name: 'Model Angle' })).toHaveValue(
    '173',
  );
  await expect
    .poll(async () => (await painted.getAttribute('href')) !== initialView)
    .toBe(true);
  await expectNonBlankRender(painted, 'Rotated Atlas live model');
  await panel.getByText('2×', { exact: true }).click();
  await expect(model).toHaveAttribute('data-detail', '2');
  await panel.getByRole('checkbox', { name: 'Show Internals' }).check();
  await expect(
    model.locator('path[data-family=heat-sink]').first(),
  ).toBeVisible();
  await panel.getByRole('checkbox', { name: 'Show Internals' }).uncheck();
  await panel.getByText('4×', { exact: true }).click();
  expect(await storedEquipment(page)).toEqual(before);
  await page.getByRole('tab', { name: 'Equipment', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Search equipment', exact: true })
    .fill('Small Laser');
  await page
    .getByRole('button', { name: 'Add Small Laser', exact: true })
    .click();
  const id = (await storedEquipment(page)).find(
    (item) => item.equipmentId === 'small-laser',
  )?.instanceId;
  expect(id).toBeTruthy();
  const part = model.locator('path[data-instance-id="' + id + '"]');
  await expect(part).toHaveCount(0);
  await expect(panel).toContainText('1 unassigned item');
  await page.getByRole('tab', { name: 'Critical Slots', exact: true }).click();
  await page
    .getByRole('button', {
      name: 'Select Small Laser in unallocated loadout',
      exact: true,
    })
    .click();
  await page
    .getByRole('region', { name: 'Equipment placement' })
    .getByRole('combobox', { name: 'Place selected equipment' })
    .selectOption('Left Arm');
  await expect(part.first()).toHaveAttribute('data-location', 'Left Arm');
  await expect(panel).not.toContainText('1 unassigned item');
  await page.getByRole('button', { name: /^Undo(?::|$)/ }).click();
  await expect(part).toHaveCount(0);
  await page.getByRole('button', { name: /^Redo(?::|$)/ }).click();
  await expect(part.first()).toHaveAttribute('data-location', 'Left Arm');
  await page
    .getByRole('group', { name: 'Left Arm critical slots' })
    .getByRole('gridcell', { name: 'Slot 7: Small Laser' })
    .click();
  await expect(part.first()).toHaveAttribute('data-highlighted', 'true');
  await page
    .getByRole('region', { name: 'Equipment placement' })
    .getByRole('combobox', { name: 'Place selected equipment' })
    .selectOption('Left Torso');
  await expect(part.first()).toHaveAttribute('data-location', 'Left Torso');
  await page.screenshot({ path: info.outputPath('edited.png') });
  const changed = await storedEquipment(page);
  await loadStock(page, 'Marauder MAD-3R', 'MAD-3R', true);
  await expect(panel).toContainText('Marauder');
  await expectNonBlankRender(painted, 'Marauder live model');
  await expect
    .poll(() => itemIds(model, '[data-family=ppc]'))
    .toEqual(['mount:Left Arm:ppc:0', 'mount:Right Arm:ppc:0']);
  await expect(part).toHaveCount(0);
  await page.getByRole('tab', { name: 'Atlas AS7-D', exact: true }).click();
  await expect(part.first()).toHaveAttribute('data-location', 'Left Torso');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeInViewport();
  await expect(model).toBeInViewport();
  await expect(
    page.getByText('Unit "Marauder MAD-3R" loaded', { exact: true }),
  ).toBeHidden({ timeout: 12000 });
  await page.screenshot({ path: info.outputPath('editor-phone.png') });
  await panel.getByText('2×', { exact: true }).click();
  await expect(model).toHaveAttribute('data-detail', '2');
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(toggle).toBeInViewport();
  await expect(model).toBeInViewport();
  const selection = panel.getByText(
    'Select an item in the loadout to highlight it.',
  );
  await expect(selection).toBeVisible();
  await page.screenshot({ path: info.outputPath('editor-320.png') });
  await panel.getByText('4×', { exact: true }).click();
  await expect(model).toHaveAttribute('data-detail', '4');
  await panel.getByRole('button', { name: 'Rotate Right' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByRole('button', { name: 'Collapse Model' }).click();
  await expect(model).toHaveCount(0);
  await panel.getByRole('button', { name: 'Expand Model' }).click();
  await expect(part.first()).toHaveAttribute('data-location', 'Left Torso');
  await toggle.click();
  await expect(panel).toHaveCount(0);
  expect(await storedEquipment(page, atlas)).toEqual(changed);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(failures).toEqual([]);
});
