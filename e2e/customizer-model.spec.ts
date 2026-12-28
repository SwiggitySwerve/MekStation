import { expect, test } from '@playwright/test';

import { loadStock, storedEquipment } from './helpers/customizerStock';

test.use({ serviceWorkers: 'block' });
test('the customizer model panel tracks rotation, edits, collapse and narrow screens without blocky fallbacks @customizer', async ({
  page,
}) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.setViewportSize({ width: 1440, height: 940 });
  const atlas = await loadStock(page);
  const panel = page.getByTestId('customizer-model-panel');
  const toggle = page.getByTestId('customizer-model-toggle');
  await expect(panel).toHaveCount(0);
  const before = await storedEquipment(page);
  await toggle.click();
  await expect(panel).toBeVisible();
  const licence = panel.getByRole('link', { name: /^CC / });
  await expect(licence).toBeInViewport();
  await panel.getByRole('button', { name: 'Rotate Right' }).click();
  await expect(panel.getByRole('slider', { name: 'Model Angle' })).toHaveValue(
    '173',
  );
  expect(await storedEquipment(page)).toEqual(before);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeInViewport();
  // The credit must not push the controls off a phone's panel: it opens over
  // the editor from a disclosure on the model.
  const internals = panel.getByRole('checkbox', { name: 'Show Internals' });
  await expect(internals).toBeInViewport({ ratio: 1 });
  await panel.getByRole('button', { name: 'Collapse Model' }).click();
  await panel.getByRole('button', { name: 'Expand Model' }).click();
  const disclosure = panel.getByRole('button', { name: 'Model Credit' });
  const rest = await internals.boundingBox();
  await disclosure.click();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page
      .getByRole('region', { name: 'Model Credit' })
      .getByRole('link', { name: /^CC / }),
  ).toBeInViewport();
  expect(await internals.boundingBox()).toEqual(rest);
  await disclosure.click();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(panel).toHaveCount(0);
  expect(await storedEquipment(page, atlas)).toEqual(before);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(failures).toEqual([]);
});
