import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';

// @spec docs/miniature-weapon-mounts.md
test('Force paint persists in the Workshop and leaves the opposing preview and print alone @game', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/gameplay/miniatures');
  const viewer = page.getByRole('region', { name: 'Model Comparison' });
  const appearance = viewer.getByRole('combobox', { name: 'Battle Miniature' });
  const paint = viewer.getByRole('combobox', { name: 'Force Paint' });
  const opposing = viewer.getByRole('button', { name: 'Opposing Colors' });
  const image = viewer.locator('svg[data-miniature-asset="atlas-r3"] image');
  // Compare the rendered PNG at the same pose, excluding labels and swatches.
  const render = async () => {
    const href = await image.getAttribute('href');
    if (!href?.startsWith('data:image/png;base64,'))
      throw new Error('Missing Workshop PNG');
    return createHash('sha256').update(href).digest('hex');
  };
  await expect(paint).toHaveValue('team');
  await appearance.selectOption('atlas-r3');
  await expect(image).toBeVisible({ timeout: 25_000 });
  const team = await render();
  await viewer.getByText('View', { exact: true }).click();
  await opposing.click();
  const opponent = await render();
  expect(opponent).not.toBe(team);
  await paint.selectOption({ label: 'House Kurita' });
  await expect(opposing).toHaveAttribute('aria-pressed', 'true');
  expect(await render()).toBe(opponent);
  await viewer.getByRole('button', { name: 'Reset View' }).click();
  await expect(paint).toHaveValue('DC');
  const preset = await render();
  expect([team, opponent]).not.toContain(preset);
  await page.screenshot({ path: info.outputPath('paint-workshop-preset.png') });

  await page.setViewportSize({ width: 360, height: 800 });
  await paint.selectOption('custom');
  const armor = viewer.getByLabel('Armor', { exact: true });
  const trim = viewer.getByLabel('Trim', { exact: true });
  await armor.fill('#ff00ff');
  const armorOnly = await render();
  expect(armorOnly).not.toBe(preset);
  await trim.fill('#00cc99');
  const custom = await render();
  expect(custom).not.toBe(armorOnly);
  await page.reload();
  await expect(paint).toHaveValue('custom');
  await expect(armor).toHaveValue('#ff00ff');
  await expect(trim).toHaveValue('#00cc99');
  await expect(appearance).toHaveValue('atlas-r3');
  await expect.poll(render).toBe(custom);
  const studio = viewer.locator('svg[data-sculpt="candidate"]');
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await paint.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(image).toBeVisible();
    await expect(studio).toBeInViewport({ ratio: 1 });
    const header = await page.getByTestId('app-top-bar').boundingBox();
    const subject = await studio.boundingBox();
    const editor = await paint.boundingBox();
    const selector = await appearance.boundingBox();
    if (!header || !subject || !editor || !selector)
      throw new Error('Workshop layout is missing');
    expect(subject.y).toBeGreaterThanOrEqual(header.y + header.height);
    expect(subject.y + subject.height).toBeLessThanOrEqual(selector.y);
    expect(subject.y + subject.height).toBeLessThanOrEqual(editor.y);
    const rotation = viewer.getByRole('group', {
      name: 'Rotation',
      exact: true,
    });
    await expect(rotation).toBeInViewport({ ratio: 1 });
    const turn = await rotation.boundingBox();
    if (!turn) throw new Error('Missing phone rotation controls');
    expect(turn.y).toBeGreaterThanOrEqual(subject.y + subject.height);
    expect(turn.y + turn.height).toBeLessThanOrEqual(selector.y);
    const label = await viewer
      .getByText('Battle Miniature', { exact: true })
      .boundingBox();
    if (!label) throw new Error('Missing appearance label');
    expect(turn.y + turn.height + 4).toBeLessThanOrEqual(label.y);
    const caption = viewer
      .locator('figcaption')
      .getByText('Atlas AS7-D', { exact: true });
    await expect(caption).toBeInViewport({ ratio: 1 });
    await expect(armor).toBeInViewport({ ratio: 1 });
    await expect(trim).toBeInViewport({ ratio: 1 });
    await page.screenshot({
      path: info.outputPath(
        viewport.width === 360
          ? 'paint-workshop-phone.png'
          : 'paint-workshop-390.png',
      ),
    });

    // Tabbing back from paint must bring the controls above it into view.
    await paint.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(appearance).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    const equipment = viewer
      .locator('summary')
      .filter({ hasText: 'Equipment' });
    await expect(equipment).toBeFocused();
    await expect(equipment).toBeInViewport({ ratio: 1 });
    const focused = await equipment.boundingBox();
    const model = await studio.boundingBox();
    if (!focused || !model) throw new Error('Missing equipment or model');
    expect(focused.y).toBeGreaterThanOrEqual(model.y + model.height);
    const focusTurn = await rotation.boundingBox();
    if (!focusTurn) throw new Error('Missing rotation after focus');
    expect(focused.y).toBeGreaterThanOrEqual(focusTurn.y + focusTurn.height);
    await viewer.getByRole('link', { name: 'Paint', exact: true }).click();
    const group = viewer.getByRole('group', { name: 'Appearance' });
    await expect(group).toBeFocused();
    await expect(appearance).toBeInViewport({ ratio: 1 });
    const target = await appearance.boundingBox();
    const afterJump = await rotation.boundingBox();
    if (!target || !afterJump) throw new Error('Missing controls after Paint');
    expect(target.y).toBeGreaterThanOrEqual(afterJump.y + afterJump.height);
  }
  await viewer.getByRole('button', { name: 'Use Team Colors' }).click();
  await expect(paint).toHaveValue('team');
  await expect(appearance).toHaveValue('atlas-r3');
  await expect.poll(render).toBe(team);
});

test('compares both models, rotates them together and filters the catalog @game', async ({
  page,
}, info) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/gameplay/miniatures');
  const comparison = page.getByRole('region', { name: 'Model Comparison' });
  await expect(
    comparison.getByRole('heading', { name: 'Atlas' }),
  ).toBeVisible();
  await expect(page).toHaveTitle(/Miniature Workshop/);
  await expect(
    comparison.locator('svg[data-miniature-asset="atlas-original"] image'),
  ).toHaveCount(1);
  await comparison.getByRole('button', { name: 'Compare Current Map' }).click();
  await expect(
    comparison.locator('svg[data-miniature-asset="atlas-original"] image'),
  ).toHaveCount(2);
  const sculptures = comparison.locator('svg[data-sculpt]');
  await expect(sculptures).toHaveCount(2);
  await expect(
    comparison.locator('summary').filter({ hasText: /Equipment.*20 items/ }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('workshop.png') });
  const shapes = () =>
    sculptures.evaluateAll((els) =>
      els.map((el) => el.querySelector('path')?.getAttribute('d')),
    );
  const before = await shapes();
  await comparison.getByRole('button', { name: 'Rotate Right' }).click();
  const after = await shapes();
  expect(after.every((shape, i) => shape && shape !== before[i])).toBe(true);
  await comparison.getByText('View', { exact: true }).click();
  await comparison.getByRole('button', { name: 'Map Angle' }).click();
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
  await page.getByRole('button', { name: 'Reset View' }).click();
  await expect(
    comparison.getByRole('button', { name: 'Map Angle' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(comparison.getByRole('combobox', { name: 'Pose' })).toHaveValue(
    'standing',
  );
  await expect(
    comparison.getByRole('slider', { name: 'Rotate Models' }),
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
  await page.getByRole('link', { name: 'Choose Model' }).click();
  await expect(page.getByRole('searchbox')).toBeInViewport({ ratio: 1 });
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
      .getByRole('combobox', { name: 'Battle Miniature' })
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
  const catalog = page.getByRole('region', { name: 'Miniature Catalog' });
  const comparison = page.getByRole('region', { name: 'Model Comparison' });
  const moreFilters = catalog.getByText('More Filters', { exact: true });
  const mountSwitch = catalog.getByRole('switch', {
    name: 'Show Fitted Weapon Mounts',
  });
  const openFilters = async () => {
    await expect(moreFilters).toBeVisible();
    if (!(await mountSwitch.isVisible())) await moreFilters.click();
    await expect(mountSwitch).toBeVisible();
  };
  await openFilters();
  const filter = catalog.getByRole('button', { name: 'Weapon Mounts' });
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
  const next = catalog.getByRole('button', { name: 'Next Page' });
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
    name: 'Battle Miniature',
  });
  await expect(appearance).toHaveValue('');
  await expect(
    comparison.locator('svg[data-miniature-asset="trial-wasp-3s"] image'),
  ).toHaveCount(1);
  expect(
    await page.evaluate(() => localStorage.getItem('mekstation.miniatures.v1')),
  ).toBeNull();
  const use = catalog.getByRole('group', {
    name: /^Battle Appearance For Wasp WSP-3S/,
  });
  await use.getByRole('button', { name: 'Use In Battle' }).focus();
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
  await openFilters();
  await expect(mountSwitch).toHaveAttribute('aria-checked', 'false');
  await mountSwitch.click();
  await expect(mountSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(use).toContainText(
    'which shows this weapon mount while Show Fitted Weapon Mounts is on',
  );
  await page.reload();
  await openFilters();
  await expect(mountSwitch).toHaveAttribute('aria-checked', 'true');
  expect(failures).toEqual([]);
});

test('does not offer the retired procedural fitted option in Battle miniature @game', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/gameplay/miniatures');
  const comparison = page.getByRole('region', { name: 'Model Comparison' });
  const stock = comparison.getByRole('combobox', { name: 'Stock variant' });
  const search = page.getByRole('searchbox');
  await search.fill('AS7-D');
  await expect(stock).toHaveValue('atlas-as7-d');
  const appearance = comparison.getByRole('combobox', {
    name: 'Battle Miniature',
  });
  await expect(appearance.locator('option[value="fitted"]')).toHaveCount(0);
  await expect(
    comparison.locator('svg[data-miniature-asset="atlas-original"] image'),
  ).toHaveCount(1);
  expect(errors).toEqual([]);
});
