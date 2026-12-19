/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { expect, test, type Locator } from '@playwright/test';

import { itemIds } from './helpers/miniatureMounts';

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
    comparison.locator('svg[data-miniature-asset="atlas-r3"] image'),
  ).toHaveCount(1);
  await comparison.getByRole('button', { name: 'Compare current map' }).click();
  await expect(
    comparison.locator('svg[data-miniature-asset="atlas-r3"] image'),
  ).toHaveCount(2);
  const sculptures = comparison.locator('svg[data-sculpt]');
  await expect(sculptures).toHaveCount(2);
  await expect(comparison.locator('summary')).toContainText('stock items');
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

test('renders the selected stock equipment at three detail levels and recovers rear mounts @game', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/gameplay/miniatures');
  const comparison = page.getByRole('region', { name: 'Model comparison' });
  const candidate = comparison.locator('svg[data-sculpt=candidate]').first();
  const stock = comparison.getByRole('combobox', { name: 'Stock variant' });
  const search = page.getByRole('searchbox');
  await search.fill('AS7-D');
  await expect(stock).toHaveValue('atlas-as7-d');
  const appearance = comparison.getByRole('combobox', {
    name: 'Battle miniature',
  });
  await appearance.selectOption('fitted');
  await expect(candidate).toHaveAttribute('data-detail', '4');
  await expect
    .poll(() => itemIds(candidate, '[data-rear=true]'))
    .toEqual([
      'mount:Center Torso:medium-laser:0',
      'mount:Center Torso:medium-laser:1',
    ]);
  await expect(
    comparison.locator('svg[data-sculpt=current] [data-instance-id]'),
  ).toHaveCount(0);
  await comparison.locator('summary').click();
  const list = comparison.getByRole('list', { name: 'Stock equipment' });
  const internal = 'mount:recovered:single-heat-sink:Left Arm@4';
  await expect(
    candidate.locator('[data-instance-id="' + internal + '"]'),
  ).toHaveCount(0);
  await list.locator('[data-instance-id="' + internal + '"]').click();
  await expect(
    comparison.getByRole('button', { name: 'Internals' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() => itemIds(candidate, '[data-highlighted=true]'))
    .toEqual([internal]);
  await comparison.scrollIntoViewIfNeeded();
  await candidate.screenshot({ path: info.outputPath('internals.png') });
  await comparison.getByRole('button', { name: 'Reset view' }).click();
  await expect(candidate.locator('[data-highlighted=true]')).toHaveCount(0);
  const counts: number[] = [];
  for (const level of [1, 2, 4]) {
    const button = comparison.getByRole('radio', {
      name: level + '× voxel detail',
    });
    await button.click();
    await expect(button).toBeChecked();
    await expect(candidate).toHaveAttribute('data-detail', String(level));
    // The high-detail fitted casting refines curved surfaces while keeping
    // the same equipment IDs and part count.
    counts.push(Number(await candidate.getAttribute('data-triangles')));
    await candidate.screenshot({
      path: info.outputPath('atlas-' + level + '.png'),
    });
  }
  expect(counts[2]).toBeGreaterThan(counts[1]);
  expect(counts[1]).toBeGreaterThan(counts[0]);
  await search.fill('MAD-3R');
  await expect(stock).toHaveValue('marauder-mad-3r');
  await appearance.selectOption('fitted');
  await expect
    .poll(() => itemIds(candidate, '[data-family=ppc]'))
    .toEqual(['mount:Left Arm:ppc:0', 'mount:Right Arm:ppc:0']);
  await expect
    .poll(() => itemIds(candidate, '[data-location="Right Torso"]'))
    .toEqual(['mount:Right Torso:ac-5:0']);
  await candidate.screenshot({ path: info.outputPath('mad-3r.png') });
  await stock.selectOption('marauder-mad-3d');
  await appearance.selectOption('fitted');
  await expect
    .poll(() => itemIds(candidate, '[data-location="Right Torso"]'))
    .toEqual(['mount:Right Torso:large-laser:0']);
  await candidate.screenshot({ path: info.outputPath('mad-3d.png') });
  await comparison.getByRole('button', { name: 'Silhouette' }).click();
  await expect(comparison.locator('svg[data-sculpt]')).toHaveCount(4);
  const painted = comparison
    .getByRole('figure', { name: 'Map-size sample' })
    .locator('svg[data-sculpt=candidate]:not([data-silhouette])');
  await expect
    .poll(() => itemIds(painted, '[data-location="Right Torso"]'))
    .toEqual(['mount:Right Torso:large-laser:0']);
  await page.keyboard.press('Escape');
  await expect(comparison.locator('svg[data-sculpt]')).toHaveCount(2);
  await page.setViewportSize({ width: 320, height: 720 });
  await comparison.getByRole('button', { name: 'Compare current map' }).click();
  await expect(comparison.locator('svg[data-sculpt=current]')).toHaveCount(0);
  await stock.selectOption('marauder-mad-3r');
  await expect
    .poll(() => itemIds(candidate, '[data-location="Right Torso"]'))
    .toEqual(['mount:Right Torso:ac-5:0']);
  await candidate.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('narrow-stock.png') });
  await comparison.locator('summary').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('narrow-stock-controls.png') });
  expect(
    await comparison.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  for (const radio of await comparison.getByRole('radio').all()) {
    const box = await radio.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
  const four = comparison.getByRole('radio', { name: '4× voxel detail' });
  await four.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(candidate).toHaveAttribute('data-detail', '2');
  await expect(
    comparison.getByRole('radio', { name: '2× voxel detail' }),
  ).toBeFocused();
  expect(errors).toEqual([]);
});

test('shows installed leg jets, a right-arm hatchet and internal capacitors on the selected design @game', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/gameplay/miniatures');
  const viewer = page.getByRole('region', { name: 'Model comparison' });
  const stock = viewer.getByRole('combobox', { name: 'Stock variant' });
  const model = viewer.locator('svg[data-sculpt=candidate]').first();
  const search = page.getByRole('searchbox');
  const selectFitted = async (code: string, id: string) => {
    await search.fill(code);
    await expect(stock).toHaveValue(id);
    const appearance = viewer.getByRole('combobox', {
      name: 'Battle miniature',
    });
    if (await appearance.count()) await appearance.selectOption('fitted');
    await expect(viewer.locator('summary')).toContainText('stock items');
  };
  await selectFitted('HCT-3F', 'hatchetman-hct-3f');
  await expect
    .poll(() => itemIds(model, '[data-family=jump]'))
    .toEqual([
      'source:Left Leg:4',
      'source:Left Leg:5',
      'source:Right Leg:4',
      'source:Right Leg:5',
    ]);
  await expect
    .poll(() =>
      itemIds(model, '[data-family=melee][data-location="Right Arm"]'),
    )
    .toEqual([expect.stringMatching(/hatchet/)]);
  await expectFramed(model);
  await model.screenshot({ path: info.outputPath('hatchetman-fitted.png') });

  await selectFitted('CLS-5S', 'colossus-cls-5s');
  await expect
    .poll(() => itemIds(model, '[data-family=jump]'))
    .toEqual([
      'source:Center Torso:10',
      'source:Left Leg:4',
      'source:Right Leg:4',
    ]);
  await expect(model.locator('[data-family=melee]')).toHaveCount(0);
  const capacitors = ['source:Left Arm:5', 'source:Right Arm:5'];
  const cannons = await itemIds(model, '[data-family=ppc]');
  expect(cannons).toHaveLength(2);
  for (const id of capacitors) {
    await expect(model.locator(`[data-instance-id="${id}"]`)).toHaveCount(0);
  }
  const internals = viewer.getByRole('button', { name: 'Internals' });
  await internals.click();
  await expect
    .poll(() => itemIds(model, '[data-family=utility]'))
    .toEqual(capacitors);
  expect(await itemIds(model, '[data-family=ppc]')).toEqual(cannons);
  await expectFramed(model);
  await model.screenshot({ path: info.outputPath('colossus-internals.png') });
  await internals.click();
  await expect(model.locator('[data-family=utility]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

async function expectFramed(svg: Locator) {
  const result = await svg.evaluate((node) => {
    const model = node as SVGSVGElement;
    const frame = model.viewBox.baseVal;
    const box = model.getBBox();
    const gaps = [
      box.x - frame.x,
      box.y - frame.y,
      frame.x + frame.width - box.x - box.width,
      frame.y + frame.height - box.y - box.height,
    ];
    return {
      filled: box.width > 0 && box.height > 0,
      margin: Math.min(...gaps),
    };
  });
  expect(result.filled).toBe(true);
  expect(result.margin).toBeGreaterThanOrEqual(0);
}

test('opens every voxel study with its own equipped body and a clear frame @game', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1030 });
  await page.goto('/gameplay/miniatures');
  const collection = page.getByRole('region', { name: 'Miniature catalog' });
  const filter = collection.getByRole('button', { name: 'Voxel studies' });
  const viewer = page.getByRole('region', { name: 'Model comparison' });
  const model = viewer.locator('svg[data-sculpt=candidate]').first();
  const stock = viewer.getByRole('combobox', { name: 'Stock variant' });
  const shots = new Set<string>();
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  const items = collection.getByRole('button', { name: /^Inspect / });
  const next = collection.getByRole('button', { name: 'Next page' });
  const silhouette = viewer.getByRole('button', { name: 'Silhouette' });
  const sample = viewer.getByRole('figure', { name: 'Map-size sample' });
  const pose = viewer.getByRole('combobox', { name: 'Pose' });
  for (const count of [12, 6]) {
    await expect(items).toHaveCount(count);
    await expect(collection.locator('[aria-live]')).toHaveText(
      count === 12 ? '1–12 of 18' : '13–18 of 18',
    );
    await collection.screenshot({
      path: info.outputPath('catalog-' + count + '.png'),
    });
    for (const item of await items.all()) {
      const art = item.locator('svg[data-model-id]');
      const id = await art.getAttribute('data-model-id');
      if (!id || shots.has(id))
        throw new Error('Missing or duplicate body ' + id);
      shots.add(id);
      await item.click();
      await expect(item).toHaveAttribute('aria-pressed', 'true');
      await expect(stock).toHaveValue(id);
      const appearance = viewer.getByRole('combobox', {
        name: 'Battle miniature',
      });
      if (await appearance.count()) await appearance.selectOption('fitted');
      await expect(viewer.locator('summary')).toContainText('stock items');
      await expect(model).toHaveAttribute('data-model-id', id);
      await expect(model).toHaveAttribute('data-detail', '4');
      const visibleIds = await itemIds(model, '');
      expect(visibleIds.length, id).toBeGreaterThan(0);
      const stockIds = await viewer
        .locator('li button[data-instance-id]')
        .evaluateAll((els) =>
          els.map((el) => el.getAttribute('data-instance-id')),
        );
      expect(stockIds).toEqual(expect.arrayContaining(visibleIds));
      await expectFramed(model);
      await model.screenshot({ path: info.outputPath('study-' + id + '.png') });
      await silhouette.click();
      const small = sample.locator('svg:not([data-silhouette])');
      await expectFramed(small);
      expect(await itemIds(small, '')).toEqual(visibleIds);
      await sample.screenshot({
        path: info.outputPath('small-' + id + '.png'),
      });
      await silhouette.click();
      if (
        count === 6 &&
        id === (await items.last().locator('svg').getAttribute('data-model-id'))
      ) {
        await viewer.getByRole('button', { name: 'Map angle' }).click();
        await viewer.getByRole('button', { name: 'Rotate left' }).click();
        for (const name of ['standing', 'prone', 'wrecked']) {
          await pose.selectOption(name);
          await expect(model).toHaveAttribute('data-posture', name);
          await expectFramed(model);
          await model.screenshot({
            path: info.outputPath('angle-' + name + '.png'),
          });
        }
      }
    }
    if (count === 12) await next.click();
  }
  await expect(next).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 720 });
  await collection.getByRole('button', { name: 'Previous page' }).click();
  await expect(items).toHaveCount(12);
  await filter.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('catalog-phone.png') });
  for (const control of [
    filter,
    next,
    collection.getByRole('button', { name: 'Previous page' }),
  ]) {
    const size = await control.boundingBox();
    expect(size?.height).toBeGreaterThanOrEqual(44);
    expect(size?.width).toBeGreaterThanOrEqual(44);
  }
  expect(
    await collection.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await collection.getByRole('searchbox').fill('AS7-K');
  await expect(items).toHaveCount(1);
  await expect(stock).toHaveValue('atlas-as7-k');
  await collection.getByRole('searchbox').fill('Daedalus');
  await expect(items).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(filter).toHaveAttribute('aria-pressed', 'false');
  await expect(items).toHaveCount(12);
  expect(errors).toEqual([]);
});
