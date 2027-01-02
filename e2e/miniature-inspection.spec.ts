import { expect, test } from '@playwright/test';

import { loadStock, storedEquipment } from './helpers/customizerStock';

test.use({ serviceWorkers: 'block' });

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('miniature inspection marks a fitted weapon through rotation and lists internals @game', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/gameplay/miniatures');
  await page.getByRole('link', { name: 'Choose Model' }).click();
  await page.getByRole('searchbox').fill('Peacekeeper PKP-1A');
  const panel = page.getByRole('region', { name: 'Model Comparison' });
  await expect(
    panel.getByRole('combobox', { name: 'Stock variant' }),
  ).toHaveValue('peacekeeper-pkp-1a');
  const svg = panel.locator(
    'svg[data-miniature-asset="peacekeeper-95t-original"]',
  );
  await expect(svg.locator('image')).toBeVisible({ timeout: 30_000 });
  await panel.getByText('Equipment', { exact: true }).click();
  const choice = panel.getByRole('button', { name: /ER PPC.*Left Arm/ });
  await choice.click();
  const mark = svg.locator('[data-highlighted="true"]');
  await expect(mark).toBeVisible();
  await expect(mark).toHaveAttribute(
    'data-instance-id',
    (await choice.getAttribute('data-instance-id'))!,
  );
  await expect(mark).toContainText(/ER PPC.*Left Arm/);
  const circle = mark.locator('circle').first();
  const x = await circle.getAttribute('cx');
  await panel.getByRole('button', { name: 'Rotate Right' }).click();
  await expect(circle).not.toHaveAttribute('cx', x!);
  await expect(mark).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('selected-weapon-phone.png') });
  await choice.click();
  await expect(mark).toHaveCount(0);
  const internals = panel.getByRole('button', {
    name: 'Internals',
    exact: true,
  });
  await internals.click();
  const list = panel.getByRole('list', { name: 'Internal equipment' });
  await expect(list).toBeVisible();
  await expect(list).not.toContainText('ER PPC');
  await expect(list).toContainText(/Arm|Torso|Leg|Head/);
  await internals.click();
  await expect(list).toHaveCount(0);
});

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('miniature inspection resamples the same artwork and reveals actual internal items @customizer', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 940 });
  const route = await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
  const before = await storedEquipment(page, route);
  await page.getByTestId('customizer-model-toggle').click();
  const panel = page.getByTestId('customizer-model-panel');
  const image = panel.locator(
    'svg[data-miniature-asset="archangel-l2r2-original"] image',
  );
  await expect(image).toBeVisible({ timeout: 30_000 });
  const pixels = () =>
    image.evaluate(async (el) => {
      const png = new Image();
      png.src = el.getAttribute('href')!;
      await png.decode();
      return {
        width: png.naturalWidth,
        height: png.naturalHeight,
        href: png.src,
      };
    });
  const original = await pixels();
  const choose = async (name: string) => {
    const radio = panel.getByRole('radio', { name });
    await radio.locator('..').click();
    await expect(radio).toBeChecked();
    return pixels();
  };
  const low = await choose('1×');
  const medium = await choose('2×');
  for (const axis of ['width', 'height'] as const) {
    expect(low[axis]).toBeLessThan(medium[axis]);
    expect(medium[axis]).toBeLessThan(original[axis]);
  }
  expect((await choose('4×')).href === original.href).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByRole('button', { name: 'Internals' }).click();
  const list = panel.getByRole('list', { name: 'Internal equipment' });
  await expect(list).toBeVisible();
  await expect(list).toContainText(/Arm|Leg|Torso|Head/);
  await expect(list).toContainText('2 × Double Heat Sink · Left Arm');
  await list.getByRole('listitem').first().scrollIntoViewIfNeeded();
  await expect(list.getByRole('listitem').first()).toBeInViewport();
  await expect(panel.getByRole('button', { name: 'Internals' })).toBeInViewport(
    { ratio: 1 },
  );
  await expect(
    panel.getByRole('slider', { name: 'Model Angle' }),
  ).toBeInViewport({ ratio: 1 });
  await expect(image).toBeInViewport({ ratio: 1 });
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.screenshot({ path: info.outputPath('draft-internal-items.png') });
  await list.getByRole('listitem').last().scrollIntoViewIfNeeded();
  await expect(list.getByRole('listitem').last()).toBeInViewport();
  await panel.getByRole('button', { name: 'Internals' }).click();
  await expect(list).toHaveCount(0);
  expect(await storedEquipment(page, route)).toEqual(before);
});

for (const { search, variant, body, copy, missing } of [
  {
    search: 'Blade BLD-XR',
    variant: 'BLD-XR',
    body: 'blade-small-l3r3-original',
    copy: 'blade-original',
    missing: [/Light PPC.*Left Arm/i, /Light AC\/2.*Left Arm/i],
  },
  {
    search: 'Dasher II 3',
    variant: '3',
    body: 'dasher-ii-l3r3-original',
    copy: 'dasher-ii-original',
    missing: [/ER PPC.*Center Torso/i],
  },
]) {
  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  test(
    'miniature inspection reports only the missing weapons on a copy of ' +
      search +
      ' @customizer',
    async ({ page }, info) => {
      await page.setViewportSize({ width: 1440, height: 940 });
      const route = await loadStock(page, search, variant);
      const before = await storedEquipment(page, route);
      const panel = page.getByTestId('customizer-model-panel');
      await page.getByTestId('customizer-model-toggle').click();
      const model = panel.locator('svg[data-miniature-asset]');
      const warning = panel.getByText(/weapons? missing from preview/);
      await expect(model).toHaveAttribute('data-miniature-asset', body, {
        timeout: 30_000,
      });
      await expect(warning).toHaveCount(0);
      await page
        .getByRole('button', { name: 'Unit Actions', exact: true })
        .click();
      await page.getByRole('button', { name: 'Duplicate Active Unit' }).click();
      await expect
        .poll(() => new URL(page.url()).pathname.split('/')[2])
        .not.toBe(route.split('/')[2]);
      await expect(model).toHaveAttribute('data-miniature-asset', copy, {
        timeout: 30_000,
      });
      const saved = await storedEquipment(page);
      const draftName = await page
        .getByRole('tab', { selected: true, name: /\(Copy\)$/ })
        .getAttribute('aria-label');
      expect(draftName).toBeTruthy();
      await expect(panel.getByText(draftName!, { exact: true })).toBeVisible();
      expect(saved.map((w) => w.equipmentId)).toEqual(
        before.map((w) => w.equipmentId),
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(warning).toBeInViewport({ ratio: 1 });
      await panel.getByRole('button', { name: 'Enlarge Model' }).click();
      const enlarged = page.getByRole('dialog', {
        name: draftName!,
        exact: true,
      });
      await expect(
        enlarged.locator('svg[data-miniature-asset]'),
      ).toHaveAttribute('data-miniature-asset', copy);
      await expect(
        enlarged.getByText(/weapons? missing from preview/),
      ).toBeVisible();
      await enlarged.getByRole('button', { name: 'Close dialog' }).click();
      const rotation = panel.getByRole('slider', { name: 'Model Angle' });
      await expect(rotation).toBeInViewport({ ratio: 1 });
      const angle = await rotation.inputValue();
      await warning.click();
      await expect(warning.locator('..')).toHaveAttribute('open', '');
      await expect(rotation).toHaveValue(angle);
      const list = panel.getByRole('list', {
        name: 'Weapons missing from preview',
      });
      const rows = list.getByRole('listitem');
      await expect(rows).toHaveCount(missing.length);
      for (const text of missing)
        await expect(list.getByText(text)).toBeVisible();
      await expect(rows.last()).toBeInViewport({ ratio: 1 });
      await expect(rotation).toBeInViewport({ ratio: 1 });
      await expect(model).toBeInViewport({ ratio: 1 });
      await expect(
        panel.getByText('The loadout is unchanged.', { exact: false }),
      ).toBeVisible();
      await expect(panel.getByText(/unassigned item/)).toHaveCount(0);
      expect(
        await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await page.screenshot({ path: info.outputPath(copy + '-omissions.png') });
      await panel.getByRole('button', { name: 'Collapse Model' }).click();
      await expect(warning).toHaveCount(0);
      await panel.getByRole('button', { name: 'Expand Model' }).click();
      await expect(warning).toBeVisible();
      expect(await storedEquipment(page)).toEqual(saved);
      await page.goto(route);
      await expect(model).toHaveAttribute('data-miniature-asset', body, {
        timeout: 30_000,
      });
      await expect(warning).toHaveCount(0);
      expect(await storedEquipment(page, route)).toEqual(before);
    },
  );
}
