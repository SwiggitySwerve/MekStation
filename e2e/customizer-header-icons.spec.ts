import { expect, test, type Locator } from '@playwright/test';

async function readSymbol(button: Locator) {
  return button.evaluate((element) => {
    const svg = element.querySelector('svg');
    if (!svg) return null;
    const symbol = svg.getBoundingClientRect();
    const drawing = svg.getBBox();
    const target = element.getBoundingClientRect();
    const style = getComputedStyle(svg);
    return {
      width: symbol.width,
      height: symbol.height,
      drawnWidth: (drawing.width * symbol.width) / svg.viewBox.baseVal.width,
      strokeWidth: Number.parseFloat(style.strokeWidth),
      targetWidth: target.width,
      targetHeight: target.height,
      color: style.color,
      name: svg.dataset.iconName,
      size: svg.dataset.iconSize,
      centerY: Math.abs(
        symbol.y + symbol.height / 2 - target.y - target.height / 2,
      ),
    };
  });
}

test('customizer header symbols stay legible and preserve their actions @customizer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1351, height: 912 });
  await page.goto('/customizer');
  await page
    .getByRole('button', { name: 'Load from Library', exact: true })
    .click();
  const library = page.getByRole('dialog');
  await library.getByRole('combobox').first().selectOption('canonical');
  await page
    .getByPlaceholder('Search by chassis or variant...')
    .fill('Atlas AS7-D');
  await page.getByText('AS7-D', { exact: true }).click();
  await page.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await library.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Critical Slots', exact: true }).click();
  const unitUrl = page.url();
  const header = page.getByTestId('customizer-command-header');
  // @spec openspec/changes/compact-battle-header/specs/app-navigation/spec.md
  const menu = header.getByRole('button', {
    name: 'MekStation menu',
    exact: true,
  });
  await expect(menu.locator('img')).toHaveCSS('width', '40px');
  await expect(menu.getByTestId('mekstation-wordmark')).toBeVisible();
  const toggle = header.getByRole('button', {
    name: 'Hide Loadout Panel',
    exact: true,
  });
  const sidebarBackground = await toggle.evaluate(
    (button) => getComputedStyle(button).backgroundColor,
  );
  await expect(toggle.locator('svg')).toHaveAttribute(
    'data-icon-name',
    'panel-right-close',
  );
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle.locator('svg')).toHaveAttribute(
    'data-icon-name',
    'panel-right-open',
  );
  expect(
    await toggle.evaluate((button) => getComputedStyle(button).backgroundColor),
  ).not.toBe(sidebarBackground);
  const measurements = [];
  for (const name of [
    'MekStation menu',
    'Add Unit (Ctrl+O)',
    'Unit Actions',
    'Save active unit to library',
    'Open Loadout Drawer',
    'Hide Loadout Panel',
  ]) {
    const button = header.getByRole('button', { name, exact: true });
    const symbol = await readSymbol(button);
    expect(symbol).not.toBeNull();
    // From 1024px Save is a compact labelled button (36px tall, 16px icon),
    // so it no longer outweighs the header's 24px icon commands.
    const save = name === 'Save active unit to library';
    expect(symbol!.width).toBe(save ? 16 : 24);
    expect(symbol!.size).toBe(save ? 'inline' : 'toolbar');
    expect(symbol!.name).toBeTruthy();
    expect(symbol!.centerY).toBeLessThanOrEqual(1);
    expect(symbol!.height).toEqual(symbol!.width);
    expect(symbol!.drawnWidth).toBeGreaterThanOrEqual(save ? 12 : 19);
    expect(symbol!.strokeWidth).toBe(2);
    // The menu, Add Unit and Save show visible text labels on wide screens.
    if (
      [
        'MekStation menu',
        'Add Unit (Ctrl+O)',
        'Save active unit to library',
      ].includes(name)
    ) {
      expect(symbol!.targetWidth).toBeGreaterThanOrEqual(44);
    } else {
      expect(symbol!.targetWidth).toBe(44);
    }
    expect(symbol!.targetHeight).toBe(save ? 36 : 44);
    measurements.push({ name, ...symbol });
  }
  // Save state is spelled out beside Save, never a bare dot on the button.
  await expect(header.getByTestId('unit-save-label')).toHaveText(
    /^Not in Library(?:\s*\u00b7\s*Draft Saved)?$/,
  );
  await expect(
    header
      .getByRole('button', { name: 'Save active unit to library', exact: true })
      .getByText('Save to Library', { exact: true }),
  ).toBeVisible();
  await expect(header.locator('[data-save-dot]')).toHaveCount(0);
  await header.screenshot({
    path: testInfo.outputPath('header-wide.png'),
    animations: 'disabled',
  });
  const open = header.getByRole('button', {
    name: 'Add Unit (Ctrl+O)',
    exact: true,
  });
  await open.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  const drawerButton = header.getByRole('button', {
    name: 'Open Loadout Drawer',
    exact: true,
  });
  await drawerButton.click();
  const drawer = page.getByRole('dialog', {
    name: 'Unit Loadout',
    exact: true,
  });
  await expect(drawer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(drawerButton).toBeFocused();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(page.url()).toBe(unitUrl);
  await header.screenshot({
    path: testInfo.outputPath('header-sidebar.png'),
    animations: 'disabled',
  });
  for (const width of [1055, 768, 320, 360, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    // Save changes height at 1024px and buttons transition their size, so
    // read the symbols once it has settled.
    await expect
      .poll(async () =>
        Math.round(
          (await readSymbol(
            header.getByRole('button', {
              name: 'Save active unit to library',
              exact: true,
            }),
          ))!.targetHeight,
        ),
      )
      .toBe(width >= 1024 ? 36 : 44);
    await expect(menu).toBeInViewport({ ratio: 1 });
    await expect(menu.locator('img')).toBeVisible({ visible: width >= 768 });
    await expect(menu.getByTestId('mekstation-wordmark')).toBeVisible({
      visible: width >= 1024,
    });
    expect
      .soft(
        await header.evaluate((el) => el.scrollWidth - el.clientWidth),
        'command row at ' + width,
      )
      .toBe(0);
    if (width < 640) {
      // The model toggle moves to the section row on narrow phones.
      await expect(
        header.getByRole('button', { name: 'Show Model' }),
      ).toBeVisible({ visible: width >= 360 });
      await expect(header.getByTestId('unit-save-label')).toHaveCount(0);
      await expect(header.getByRole('tab', { selected: true })).toBeInViewport({
        ratio: 1,
      });
      await expect(
        header.getByRole('button', { name: /^Close / }),
      ).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: testInfo.outputPath('editor-' + width + '.png'),
        animations: 'disabled',
      });

      // @spec openspec/specs/unit-info-banner/spec.md
      // @spec openspec/specs/color-system/spec.md
      const status = page.getByRole('region', { name: 'Unit status' });
      const cells = status.getByTestId(/^unit-info-stat-(weight|slots|heat)$/);
      await expect(cells).toHaveCount(3);
      const warning = status.locator('[data-status-label="with-amount"]');
      await expect(warning).toHaveText('Runs Hot');
      const key = page.getByRole('button', { name: 'Colour Key', exact: true });
      const tools = page.getByRole('button', { name: 'Critical slot tools' });
      const sectionName = page
        .getByRole('button', { name: /^Section: Critical Slots/ })
        .getByText('Critical Slots', { exact: true });
      const unitName = header.locator('[data-unit-tab-name]');
      for (const cell of [
        key,
        tools,
        warning,
        sectionName,
        unitName,
        ...(await cells.all()),
      ]) {
        await expect(cell).toBeInViewport({ ratio: 1 });
        expect
          .soft(
            await cell.evaluate((el) => el.scrollWidth - el.clientWidth),
            (await cell.innerText()) + ' at ' + width,
          )
          .toBeLessThanOrEqual(1);
      }
      const toolbar = await tools.evaluate((el) => {
        const row = el.parentElement!;
        return {
          overflow: row.scrollWidth - row.clientWidth,
          small: [...row.querySelectorAll('button')].filter(
            (button) =>
              button.clientHeight &&
              (button.offsetHeight < 44 || button.offsetWidth < 44),
          ).length,
        };
      });
      expect
        .soft(toolbar, 'slot controls at ' + width)
        .toEqual({ overflow: 0, small: 0 });
    }
    for (const name of [
      'MekStation menu',
      'Add Unit (Ctrl+O)',
      'Unit Actions',
      'Save active unit to library',
    ]) {
      const symbol = await readSymbol(
        header.getByRole('button', { name, exact: true }),
      );
      // Phones keep the 24px symbols so drawn glyphs stay at least 20px; the
      // 44px targets, not the symbols, set the header width. From 1024px
      // Save is the compact labelled button (16px icon, 36px tall).
      const compactSave =
        name === 'Save active unit to library' && width >= 1024;
      expect(symbol!.width).toBe(compactSave ? 16 : 24);
      expect(symbol!.strokeWidth).toBe(2);
      expect(symbol!.targetHeight).toBe(compactSave ? 36 : 44);
      expect(symbol!.centerY).toBeLessThanOrEqual(1);
    }
    const close = header.getByRole('button', { name: /^Close / }).first();
    expect((await readSymbol(close))!.size).toBe('inline');
    expect((await readSymbol(close))!.width).toBe(16);
  }
  expect((await readSymbol(open))!.drawnWidth).toBeGreaterThanOrEqual(20);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBe(0);
  await header.screenshot({
    path: testInfo.outputPath('header-phone.png'),
    animations: 'disabled',
  });
  await testInfo.attach('header-symbols.json', {
    body: JSON.stringify(measurements, null, 2),
    contentType: 'application/json',
  });
});
