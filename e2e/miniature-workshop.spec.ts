import { expect, test } from '@playwright/test';

test('compares both models, rotates them together and filters the catalog @game', async ({
  page,
}, info) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/gameplay/miniatures');
  const comparison = page.getByRole('region', { name: 'Model comparison' });
  await expect(
    comparison.getByRole('heading', { name: 'Atlas' }),
  ).toBeVisible();
  await expect(page).toHaveTitle(/Miniature Workshop/);
  await expect(
    comparison.locator('svg[data-miniature-asset="atlas-original"] image'),
  ).toHaveCount(1);
  await comparison.getByRole('button', { name: 'Compare current map' }).click();
  await expect(
    comparison.locator('svg[data-miniature-asset="atlas-original"] image'),
  ).toHaveCount(2);
  const sculptures = comparison.locator('svg[data-sculpt]');
  await expect(sculptures).toHaveCount(2);
  await expect(
    comparison.locator('summary').filter({ hasText: 'stock items' }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('workshop.png') });
  const shapes = () =>
    sculptures.evaluateAll((els) =>
      els.map((el) => el.querySelector('path')?.getAttribute('d')),
    );
  const before = await shapes();
  await comparison.getByRole('button', { name: 'Rotate right' }).click();
  const after = await shapes();
  expect(after.every((shape, i) => shape && shape !== before[i])).toBe(true);
  await comparison.getByRole('button', { name: 'Map angle' }).click();
  await comparison
    .getByRole('combobox', { name: 'Pose' })
    .selectOption('prone');
  await expect(comparison.locator('svg[data-posture=prone]')).toHaveCount(2);
  await page.getByRole('searchbox').fill('Daedalus');
  await expect(
    page.getByRole('button', { name: /Inspect Daedalus/ }),
  ).toHaveCount(2);
  await page.getByRole('button', { name: 'Inspect Daedalus Quad' }).click();
  await expect(comparison).toContainText('Quad');
  await page.getByRole('button', { name: 'Reset view' }).click();
  await expect(
    comparison.getByRole('button', { name: 'Map angle' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(comparison.getByRole('combobox', { name: 'Pose' })).toHaveValue(
    'standing',
  );
  await expect(
    comparison.getByRole('slider', { name: 'Rotate models' }),
  ).toHaveValue('143');
  await page.screenshot({ path: info.outputPath('quad.png') });
  await page.getByRole('searchbox').fill('AS7-K');
  await expect(
    comparison.getByRole('combobox', { name: 'Stock variant' }),
  ).toHaveValue('atlas-as7-k');
  await page.getByRole('searchbox').fill('Peacekeeper');
  await expect(
    page.getByRole('button', { name: /Inspect Peacekeeper/ }),
  ).toHaveCount(2);
  await page.getByRole('button', { name: /Inspect Peacekeeper.*95 t/ }).click();
  await expect(comparison).toContainText('95 t');
  await page.screenshot({ path: info.outputPath('peacekeeper.png') });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.getByRole('searchbox').fill('');
  await page.getByRole('button', { name: 'Inspect King Crab Biped' }).click();
  await expect(
    comparison.getByRole('heading', { name: 'King Crab' }),
  ).toBeInViewport();
  await page.screenshot({ path: info.outputPath('narrow-workshop.png') });
  // The select draws its arrow over its own right 29 px, so the text has to
  // stop before that.
  await page.getByRole('searchbox').fill('AS7-D');
  expect(
    await comparison
      .getByRole('combobox', { name: 'Battle miniature' })
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingRight)),
  ).toBeGreaterThanOrEqual(29);
  expect(
    await page
      .locator('main')
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  expect(failures).toEqual([]);
});

test('previews weapon mounts without applying them and follows the device switch @game', async ({
  page,
}) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/gameplay/miniatures');
  const catalog = page.getByRole('region', { name: 'Miniature catalog' });
  const comparison = page.getByRole('region', { name: 'Model comparison' });
  const filter = catalog.getByRole('button', { name: 'Weapon mounts' });
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  const cards = catalog.getByRole('button', { name: /^Preview / });
  // Every installed mount is a card, reachable by paging: the cards on each
  // page add up to the total the catalog reports.
  const status = catalog.getByText(/^\d+–\d+ of \d+$/);
  await expect(status).toHaveText(/^1–12 of \d+$/);
  await expect(cards).toHaveCount(12);
  const total = Number((await status.textContent())!.split(' of ')[1]);
  expect(total).toBeGreaterThan(12);
  const next = catalog.getByRole('button', { name: 'Next page' });
  for (let seen = 12; seen < total; seen += 12) {
    await next.click();
    await expect(status).toHaveText(
      seen + 1 + '–' + Math.min(seen + 12, total) + ' of ' + total,
    );
    await expect(cards).toHaveCount(Math.min(12, total - seen));
  }
  await expect(next).toBeDisabled();
  await catalog.getByRole('searchbox').fill('WSP-3S');
  await expect(cards).toHaveCount(1);
  await cards.first().click();
  const appearance = comparison.getByRole('combobox', {
    name: 'Battle miniature',
  });
  await expect(appearance).toHaveValue('');
  await expect(
    comparison.locator('svg[data-miniature-asset="trial-wasp-3s"] image'),
  ).toHaveCount(1);
  expect(
    await page.evaluate(() => localStorage.getItem('mekstation.miniatures.v1')),
  ).toBeNull();
  const use = catalog.getByRole('group', {
    name: /^Battle appearance for Wasp WSP-3S/,
  });
  await use.getByRole('button', { name: 'Use in Battle' }).focus();
  await page.keyboard.press('Enter');
  await expect(appearance).toHaveValue('trial-wasp-3s');
  expect(
    JSON.parse(
      (await page.evaluate(() =>
        localStorage.getItem('mekstation.miniatures.v1'),
      )) ?? '{}',
    ),
  ).toEqual({ 'wasp-wsp-3s': 'trial-wasp-3s' });
  await use.getByRole('button', { name: 'Use Automatic' }).click();
  await expect(appearance).toHaveValue('');
  const mountSwitch = catalog.getByRole('switch', {
    name: 'Show Fitted Weapon Mounts',
  });
  await mountSwitch.click();
  await expect(mountSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(use).toContainText(
    'which shows this weapon mount while Show Fitted Weapon Mounts is on',
  );
  await page.reload();
  await expect(
    page
      .getByRole('region', { name: 'Miniature catalog' })
      .getByRole('switch', { name: 'Show Fitted Weapon Mounts' }),
  ).toHaveAttribute('aria-checked', 'true');
  expect(failures).toEqual([]);
});

test('does not offer the retired procedural fitted option in Battle miniature @game', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/gameplay/miniatures');
  const comparison = page.getByRole('region', { name: 'Model comparison' });
  const stock = comparison.getByRole('combobox', { name: 'Stock variant' });
  const search = page.getByRole('searchbox');
  await search.fill('AS7-D');
  await expect(stock).toHaveValue('atlas-as7-d');
  const appearance = comparison.getByRole('combobox', {
    name: 'Battle miniature',
  });
  await expect(appearance.locator('option[value="fitted"]')).toHaveCount(0);
  await expect(
    comparison.locator('svg[data-miniature-asset="atlas-original"] image'),
  ).toHaveCount(1);
  expect(errors).toEqual([]);
});
