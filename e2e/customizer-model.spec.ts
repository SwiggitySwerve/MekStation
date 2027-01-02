import { expect, test } from '@playwright/test';

import { loadStock, storedEquipment } from './helpers/customizerStock';

test.use({ serviceWorkers: 'block' });
// @spec docs/miniature-weapon-mounts.md
test('the customizer model panel tracks rotation, edits, collapse and narrow screens without blocky fallbacks @customizer', async ({
  page,
}, info) => {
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
  // the editor from a disclosure in the panel header.
  const internals = panel.getByRole('button', { name: 'Internals' });
  await expect(internals).toBeInViewport({ ratio: 1 });
  await panel.getByRole('button', { name: 'Collapse Model' }).click();
  await panel.getByRole('button', { name: 'Expand Model' }).click();
  const disclosure = panel.getByRole('button', { name: 'Model Credit' });
  const stage = panel.locator('svg[data-miniature-asset]');
  await expect(stage).toBeInViewport({ ratio: 1 });
  const photo = await stage.boundingBox();
  const credit = await disclosure.boundingBox();
  if (!photo || !credit) throw new Error('Model or credit is missing');
  expect(credit.y + credit.height).toBeLessThanOrEqual(photo.y);
  await expect(panel.getByText('173°')).toBeInViewport({ ratio: 1 });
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
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(
    panel.getByRole('button', { name: 'Rotate Right' }),
  ).toBeInViewport({ ratio: 1 });
  await expect(
    panel.getByRole('slider', { name: 'Model Angle' }),
  ).toBeInViewport({ ratio: 1 });
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const hint = panel.getByText(/fitted .*Loadout/i);
  await expect(hint).toBeInViewport({ ratio: 1 });
  const hintBounds = await hint.boundingBox();
  const dock = await page
    .getByRole('button', { name: 'Expand loadout' })
    .boundingBox();
  if (!hintBounds || !dock) throw new Error('Missing selection guidance');
  expect(hintBounds.y + hintBounds.height).toBeLessThanOrEqual(dock.y);
  const tonnage = page.getByRole('spinbutton', {
    name: 'Tonnage',
    exact: true,
  });
  await tonnage.focus();
  await expect(tonnage).toBeInViewport({ ratio: 1 });
  await expect(stage).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('model-edit-320.png') });
  await page.setViewportSize({ width: 390, height: 844 });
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

test.describe('touch model editing', () => {
  test.use({ hasTouch: true, isMobile: true });
  // @spec docs/miniature-weapon-mounts.md
  test('a phone load notice leaves the open model and rotation accessible @customizer', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem('mekstation:customizer-model-open', 'true');
    });
    await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
    const panel = page.getByTestId('customizer-model-panel');
    const notice = page.getByTestId('toast-container');
    await expect(panel).toBeVisible();
    await expect(notice).toContainText('Archangel C-ANG-OA Dominus');
    const bounds = await panel.boundingBox();
    const alert = await notice.boundingBox();
    const bar = await page.getByTestId('customizer-section-bar').boundingBox();
    if (!bounds || !alert || !bar)
      throw new Error('Missing panel, alert or section bar');
    await page.screenshot({ path: info.outputPath('phone-model-loading.png') });
    expect(alert.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(alert.y + alert.height).toBeLessThanOrEqual(bounds.y);
    const firstWeight = page.locator('[data-weight-dot="engine"]');
    const weight = await firstWeight.boundingBox();
    if (!weight) throw new Error('Missing engine weight');
    expect(alert.y + alert.height).toBeLessThanOrEqual(weight.y);
    const fix = page.getByRole('button', { name: 'Go to Cooling' });
    const fixBox = await fix.boundingBox();
    if (!fixBox) throw new Error('Missing Cooling shortcut');
    expect(fixBox.y).toBeGreaterThanOrEqual(alert.y + alert.height);
    expect(fixBox.height).toBeGreaterThanOrEqual(44);
    const tonnage = page.getByRole('spinbutton', {
      name: 'Tonnage',
      exact: true,
    });
    const firstEdit = await tonnage.boundingBox();
    if (!firstEdit) throw new Error('Missing first field during confirmation');
    expect(
      firstEdit.y + firstEdit.height,
      'Tonnage during confirmation',
    ).toBeLessThanOrEqual(bounds.y);
    await expect(notice).toBeVisible();
    await expect(notice).toBeHidden();
    await expect(tonnage).toBeInViewport({ ratio: 1 });
    await tonnage.focus();
    const field = await tonnage.boundingBox();
    const settled = await panel.boundingBox();
    if (!field || !settled) throw new Error('Missing tonnage or panel');
    expect(field.y + field.height).toBeLessThanOrEqual(settled.y);
    await expect(
      panel.getByRole('slider', { name: 'Model Angle' }),
    ).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('phone-model-editing.png') });
    await expect(fix).toBeInViewport({ ratio: 1 });
    await fix.tap();
    const count = page.locator('#heat-sink-count');
    await expect(count).toBeFocused();
    await expect(count).toBeInViewport({ ratio: 1 });
    await expect(panel).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('phone-model-cooling.png') });
  });

  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  test('a tablet load confirmation leaves the Loadout actions clear @customizer', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 820, height: 930 });
    await page.addInitScript(() =>
      localStorage.setItem('mekstation:customizer-model-open', 'true'),
    );
    await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
    const notice = page.getByTestId('toast-container');
    await expect(notice).toContainText('Archangel C-ANG-OA Dominus');
    const menu = page.getByRole('button', { name: 'More loadout actions' });
    await expect(menu).toBeInViewport({ ratio: 1 });
    const alert = await notice.boundingBox();
    const editor = await page.getByTestId('customizer-workspace').boundingBox();
    if (!alert || !editor)
      throw new Error('Missing tablet workspace or notice');
    await page.screenshot({ path: info.outputPath('tablet-actions.png') });
    expect(
      alert.x + alert.width,
      'Notification stays in the editor',
    ).toBeLessThanOrEqual(editor.x + editor.width);
    expect(
      await menu.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        );
      }),
    ).toBe(true);
    await expect(notice).toBeVisible();
  });

  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  test('the model title and capacity figures stay legible on a phone @customizer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
    await page.getByTestId('customizer-model-toggle').tap();
    const panel = page.getByTestId('customizer-model-panel');
    await expect(panel.locator('svg[data-miniature-asset] image')).toBeVisible({
      timeout: 30000,
    });
    const name = panel.getByText('Archangel C-ANG-OA Dominus', { exact: true });
    const title = await name.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(el).lineHeight),
      overflow: el.scrollWidth - el.clientWidth,
    }));
    expect
      .soft(title.height, 'Full draft name on one line')
      .toBeLessThanOrEqual(title.line + 1);
    expect(title.overflow).toBeLessThanOrEqual(1);
    const status = page.getByRole('region', { name: 'Unit status' });
    const weight = status.getByTestId('unit-info-stat-weight');
    expect
      .soft(
        await weight
          .getByText('Weight', { exact: true })
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
        'Weight label',
      )
      .toBeGreaterThanOrEqual(14);
    expect
      .soft(
        await weight
          .getByText('100.0', { exact: true })
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
        'Weight value',
      )
      .toBeGreaterThanOrEqual(16);
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const widths = await status
        .getByTestId(/^unit-info-stat-(weight|slots|heat)$/)
        .evaluateAll((nodes) =>
          nodes.map((el) => el.scrollWidth - el.clientWidth),
        );
      expect(widths).toHaveLength(3);
      expect(
        Math.max(...widths),
        'Readout overflow at ' + width,
      ).toBeLessThanOrEqual(1);
      expect(
        await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
  });

  // @spec src/components/gameplay/miniatureWorkshop/RULES.md
  test('landscape editing keeps the active field and model controls reachable @customizer', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() =>
      localStorage.setItem('mekstation:customizer-model-open', 'true'),
    );
    await loadStock(page);
    const panel = page.getByTestId('customizer-model-panel');
    const field = page.getByRole('spinbutton', {
      name: 'Tonnage',
      exact: true,
    });
    await page.setViewportSize({ width: 568, height: 320 });
    const toast = page.getByTestId('toast-container');
    await expect(toast).toContainText('Atlas AS7-D');
    const alert = await toast.boundingBox();
    if (!alert) throw new Error('Missing load message');
    for (const column of [page.getByTestId('customizer-workspace'), panel]) {
      const region = await column.boundingBox();
      if (!region) throw new Error('Missing editor or model');
      expect(region.y).toBeGreaterThanOrEqual(alert.y + alert.height);
      expect(region.height).toBeGreaterThanOrEqual(44);
    }
    await expect(toast).toBeHidden();
    await field.scrollIntoViewIfNeeded();
    await field.focus();
    await expect(field).toBeInViewport({ ratio: 1 });
    const turn = panel.getByRole('button', { name: 'Rotate Right' });
    await turn.scrollIntoViewIfNeeded();
    await expect(turn).toBeInViewport({ ratio: 1 });
    await turn.tap();
    await expect(panel.getByRole('slider')).toHaveValue('173');
    await expect(field).toBeInViewport({ ratio: 1 });
    expect(
      await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath('landscape-live-edit.png') });
  });
});

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('a desktop weapon placement retains compact mouse controls @customizer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
  await page.getByTestId('customizer-model-toggle').click();
  await page
    .getByRole('button', { name: /^Select Heavy PPC.* in Left Arm$/ })
    .click();
  const control = page.getByRole('button', {
    name: 'Unassign Selected Equipment',
  });
  await expect(control).toBeInViewport({ ratio: 1 });
  expect(
    await control.evaluate((el) => el.getBoundingClientRect().height),
  ).toBe(32);
});

// @spec src/components/gameplay/miniatureWorkshop/RULES.md
test('the model leaves weight labels legible across workspace widths @customizer', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadStock(page, 'Archangel C-ANG-OA', 'C-ANG-OA Dominus');
  await page.getByTestId('customizer-model-toggle').click();
  const panel = page.getByTestId('customizer-model-panel');
  await expect(panel.locator('svg[data-miniature-asset]')).toBeVisible({
    timeout: 30000,
  });
  const subtotal = page.getByTestId('structure-subtotal');
  const caption = subtotal.getByText('Structure, Systems & Armor:');
  const lines = await caption.evaluate(
    (el) =>
      el.getBoundingClientRect().height /
      parseFloat(getComputedStyle(el).lineHeight),
  );
  expect(lines).toBeLessThanOrEqual(1.1);
  const notice = page.getByTestId('tab-issue-notice');
  await expect(
    notice.getByRole('button', { name: 'Go to Cooling' }),
  ).toBeVisible();
  const summary = notice.getByTestId('tab-issue-notice-summary');
  await expect(summary).toContainText('Runs Hot');
  expect(
    await summary.evaluate((el) => el.getBoundingClientRect().width),
  ).toBeLessThanOrEqual(1);
  const toggle = page.getByTestId('customizer-model-toggle');
  await toggle.click();
  await expect(panel).toHaveCount(0);
  await expect(summary).toContainText('Runs Hot');
  expect(
    await summary.evaluate((el) => el.getBoundingClientRect().width),
  ).toBeGreaterThan(1);
  await toggle.click();
  await expect(panel).toBeVisible();
  for (const [width, height] of [
    [1440, 900],
    [1280, 800],
    [1024, 768],
    [820, 930],
    [568, 320],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    const workspace = page.getByTestId('customizer-workspace');
    await expect(workspace).toBeInViewport();
    await expect
      .poll(() => workspace.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
    const field = page.getByRole('spinbutton', {
      name: 'Tonnage',
      exact: true,
    });
    await field.scrollIntoViewIfNeeded();
    await field.focus();
    await expect(field).toBeInViewport({ ratio: 1 });
    await page.screenshot({
      path: info.outputPath('model-workspace-' + width + '.png'),
    });
  }
});
