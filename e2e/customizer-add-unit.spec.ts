import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
  );
});

async function readDraft(page: Page) {
  return page.evaluate(() => {
    const id = location.pathname.split('/')[2];
    const stored = localStorage.getItem(`megamek-unit-${id}`);
    return stored ? { id, ...JSON.parse(stored).state } : null;
  });
}

for (const catalogState of ['loading', 'failed'] as const) {
  test(`blank unit opens immediately with catalog ${catalogState} @customizer`, async ({
    page,
  }, testInfo) => {
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/units/custom', async (route) => {
      if (catalogState === 'loading') await pending;
      await route.abort();
    });
    try {
      await page.goto('/customizer');
      await page
        .getByRole('button', { name: 'Load from Library', exact: true })
        .click();
      const dialog = page.getByRole('dialog', {
        name: 'Add Unit',
        exact: true,
      });
      await expect(dialog).toBeVisible();
      if (catalogState === 'failed')
        await expect(dialog.getByRole('alert')).toBeVisible();
      else
        await expect(
          dialog.getByText('Loading units...', { exact: true }),
        ).toBeVisible();
      await dialog.screenshot({
        path: testInfo.outputPath(`add-unit-${catalogState}.png`),
        animations: 'disabled',
      });
      await dialog
        .getByRole('button', { name: 'New Blank Unit', exact: true })
        .click();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(/customizer\/[a-f0-9-]+\//);
      await expect.poll(async () => (await readDraft(page))?.tonnage).toBe(50);
      const draft = await readDraft(page);
      expect(draft.equipment).toEqual([]);
      expect(draft.techBase).toBe('Inner Sphere');
      await expect(
        page.getByRole('tab', { name: 'Mek', exact: true }),
      ).toHaveAttribute('aria-selected', 'true');
      release();
      await page.reload();
      await expect.poll(async () => (await readDraft(page))?.id).toBe(draft.id);
      expect((await readDraft(page)).tonnage).toBe(50);
      await page
        .getByRole('button', { name: 'Add Unit (Ctrl+O)', exact: true })
        .click();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole('button', { name: 'New Blank Unit' }),
      ).toBeEnabled();
      await page.keyboard.press('Escape');
      await page
        .getByRole('button', { name: 'Unit Actions', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: 'New unit', exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Import from Bundle' }),
      ).toBeVisible();
    } finally {
      release();
    }
  });
}

test('Add Unit keeps catalog loading and optional starting settings in one flow @customizer', async ({
  page,
}, testInfo) => {
  await page.goto('/customizer');
  await page
    .getByRole('button', { name: 'Load from Library', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await expect(
    dialog.getByRole('button', { name: 'New Blank Unit' }),
  ).toBeVisible();
  await dialog.getByRole('combobox').first().selectOption('canonical');
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill('Atlas AS7-D');
  await dialog.getByText('AS7-D', { exact: true }).click();
  await dialog.screenshot({
    path: testInfo.outputPath('add-unit-catalog.png'),
    animations: 'disabled',
  });
  await dialog.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('tab', { name: 'Atlas AS7-D', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  const atlas = await readDraft(page);
  await page
    .getByRole('button', { name: 'Add Unit (Ctrl+O)', exact: true })
    .click();
  // Wide layout: the primary and secondary buttons sit side by side, left
  // aligned, the same height, 12px apart. Each carries its own caption right
  // under it, starting at that button's left edge.
  const primary = dialog.getByRole('button', { name: 'New Blank Unit' });
  const secondary = dialog.getByRole('button', {
    name: 'Set Up a New Unit…',
  });
  const helper = dialog.getByText('A 50-ton Inner Sphere Mech.');
  const secondaryHelper = dialog.getByText('Pick type, tonnage and tech.');
  const [pBox, sBox, hBox, shBox] = await Promise.all([
    primary.boundingBox(),
    secondary.boundingBox(),
    helper.boundingBox(),
    secondaryHelper.boundingBox(),
  ]);
  expect(Math.abs(pBox!.height - sBox!.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(pBox!.y - sBox!.y)).toBeLessThanOrEqual(1);
  expect(sBox!.x - (pBox!.x + pBox!.width)).toBeCloseTo(12, 0);
  expect(Math.abs(hBox!.x - pBox!.x)).toBeLessThanOrEqual(1);
  expect(hBox!.y).toBeGreaterThanOrEqual(pBox!.y + pBox!.height);
  // The blank-unit caption stays inside its own button's column ...
  expect(hBox!.x + hBox!.width).toBeLessThanOrEqual(pBox!.x + pBox!.width + 1);
  // ... and the settings caption sits under the settings button.
  expect(Math.abs(shBox!.x - sBox!.x)).toBeLessThanOrEqual(1);
  expect(shBox!.y).toBeGreaterThanOrEqual(sBox!.y + sBox!.height);
  await dialog.getByRole('button', { name: 'Set Up a New Unit…' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('heading', { name: 'Create New Unit' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole('button', { name: 'Add Unit (Ctrl+O)', exact: true })
    .click();
  const blank = dialog.getByRole('button', {
    name: 'New Blank Unit',
    exact: true,
  });
  await expect(blank).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath('add-unit-phone.png'),
    animations: 'disabled',
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBe(0);
  await blank.click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await readDraft(page))?.id).not.toBe(atlas.id);
  await expect(
    page.getByRole('tablist', { name: 'Open units' }).getByRole('tab'),
  ).toHaveCount(2);
  await page.getByRole('tab', { name: 'Atlas AS7-D', exact: true }).click();
  await expect.poll(async () => (await readDraft(page))?.id).toBe(atlas.id);
  expect((await readDraft(page)).equipment).toEqual(atlas.equipment);
});

for (const [width, height] of [
  [844, 390],
  [740, 360],
  [667, 375],
] as const) {
  test(`Add Unit dialog shows at least three whole rows and keeps controls reachable in landscape ${width}x${height} @customizer`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    try {
      await page.addInitScript(() =>
        Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
      );
      await page.goto('/customizer');
      await page
        .getByRole('button', { name: 'Load from Library', exact: true })
        .click();
      const dialog = page.getByRole('dialog', {
        name: 'Add Unit',
        exact: true,
      });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.locator('tbody > tr[aria-rowindex]').first(),
      ).toBeVisible();

      const layout = await dialog.evaluate((dialogEl) => {
        const table = dialogEl.querySelector(
          'table[aria-label="Available units"]',
        );
        const list = table?.parentElement;
        const thead = table?.querySelector('thead');
        if (!table || !list) throw new Error('Missing unit list table');

        const dialogRect = dialogEl.getBoundingClientRect();
        const listRect = list.getBoundingClientRect();
        const theadRect = thead ? thead.getBoundingClientRect() : null;
        const visibleTop =
          theadRect && theadRect.height > 0
            ? Math.max(listRect.top, theadRect.bottom)
            : listRect.top;

        const rows = Array.from(
          dialogEl.querySelectorAll('tbody > tr[aria-rowindex]'),
        );
        let wholeVisibleRows = 0;
        let maxEraHeight = 0;
        for (const row of rows.slice(0, 30)) {
          const r = row.getBoundingClientRect();
          if (
            r.height > 0 &&
            r.top >= visibleTop - 0.5 &&
            r.bottom <= listRect.bottom + 0.5
          ) {
            wholeVisibleRows += 1;
            const eraSpan = row.querySelector<HTMLElement>(
              'td:nth-child(8) > span',
            );
            if (eraSpan) {
              maxEraHeight = Math.max(
                maxEraHeight,
                eraSpan.getBoundingClientRect().height,
              );
            }
          }
        }

        const getControl = (selector: string) =>
          dialogEl.querySelector<HTMLElement>(selector);
        const getButton = (label: string) =>
          Array.from(dialogEl.querySelectorAll<HTMLElement>('button')).find(
            (b) => b.textContent?.trim() === label,
          ) ?? null;

        const required: Record<string, HTMLElement | null> = {
          search: getControl('input[placeholder*="Search by chassis"]'),
          source: getControl('select[aria-label="Unit source"]'),
          techBase: getControl('select[aria-label="Tech base"]'),
          weightClass: getControl('select[aria-label="Weight class"]'),
          count:
            Array.from(dialogEl.querySelectorAll<HTMLElement>('span')).find(
              (s) => /units? found/.test(s.textContent ?? ''),
            ) ?? null,
          cancel: getButton('Cancel'),
          load: getButton('Load Unit'),
          blank: getButton('New Blank Unit'),
          setup: getButton('Set Up a New Unit…'),
        };

        const controlBoxes: Array<{
          name: string;
          rect: DOMRect;
          reachable: boolean;
          inViewport: boolean;
        }> = [];
        for (const [name, el] of Object.entries(required)) {
          if (!el) throw new Error(`Missing control: ${name}`);
          const rect = el.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;
          const hit =
            rect.width > 0 && rect.height > 0
              ? document.elementFromPoint(cx, cy)
              : null;
          controlBoxes.push({
            name,
            rect,
            reachable: Boolean(hit && (hit === el || el.contains(hit))),
            inViewport:
              rect.width > 0 &&
              rect.height > 0 &&
              rect.left >= -1 &&
              rect.top >= -1 &&
              rect.right <= window.innerWidth + 1 &&
              rect.bottom <= window.innerHeight + 1,
          });
        }

        const overlaps: string[] = [];
        for (let i = 0; i < controlBoxes.length; i++) {
          const a = controlBoxes[i];
          for (let j = i + 1; j < controlBoxes.length; j++) {
            const b = controlBoxes[j];
            const xOverlap =
              Math.min(a.rect.right, b.rect.right) -
              Math.max(a.rect.left, b.rect.left);
            const yOverlap =
              Math.min(a.rect.bottom, b.rect.bottom) -
              Math.max(a.rect.top, b.rect.top);
            if (xOverlap > 1 && yOverlap > 1) {
              overlaps.push(`${a.name} overlaps ${b.name}`);
            }
          }
          const listXOverlap =
            Math.min(a.rect.right, listRect.right) -
            Math.max(a.rect.left, listRect.left);
          const listYOverlap =
            Math.min(a.rect.bottom, listRect.bottom) -
            Math.max(a.rect.top, listRect.top);
          if (listXOverlap > 1 && listYOverlap > 1) {
            overlaps.push(`${a.name} overlaps unit list`);
          }
        }

        return {
          docOverflowX:
            document.documentElement.scrollWidth - window.innerWidth,
          dialogOverflowX: dialogEl.scrollWidth - dialogEl.clientWidth,
          listOverflowX: list.scrollWidth - list.clientWidth,
          dialogInViewport:
            dialogRect.left >= -1 &&
            dialogRect.top >= -1 &&
            dialogRect.right <= window.innerWidth + 1 &&
            dialogRect.bottom <= window.innerHeight + 1,
          listHeight: listRect.height,
          wholeVisibleRows,
          maxEraHeight,
          unreachable: controlBoxes
            .filter((c) => !c.reachable || !c.inViewport)
            .map((c) => c.name),
          overlaps,
          rowCount: Number(table.getAttribute('aria-rowcount') ?? 0),
        };
      });

      expect(layout.dialogInViewport).toBe(true);
      expect(layout.docOverflowX).toBeLessThanOrEqual(0);
      expect(layout.dialogOverflowX).toBeLessThanOrEqual(1);
      expect(layout.listOverflowX).toBeLessThanOrEqual(1);
      expect(layout.unreachable).toEqual([]);
      expect(layout.overlaps).toEqual([]);
      expect(layout.wholeVisibleRows).toBeGreaterThanOrEqual(3);
      expect(layout.maxEraHeight).toBeGreaterThan(0);
      expect(layout.maxEraHeight).toBeLessThanOrEqual(24);

      // Scroll the list to its very last row and verify it is visible.
      const lastRowVisible = await dialog.evaluate(async (dialogEl) => {
        const table = dialogEl.querySelector(
          'table[aria-label="Available units"]',
        )!;
        const list = table.parentElement!;
        const thead = table.querySelector('thead');
        const rowCount = Number(table.getAttribute('aria-rowcount') ?? 0);
        for (let step = 0; step < 5; step++) {
          list.scrollTop = list.scrollHeight;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        const lastRow = dialogEl.querySelector(
          `tbody > tr[aria-rowindex="${rowCount}"]`,
        );
        if (!lastRow) return { found: false, scrollTop: list.scrollTop };
        const listRect = list.getBoundingClientRect();
        const theadRect = thead ? thead.getBoundingClientRect() : null;
        const visibleTop =
          theadRect && theadRect.height > 0
            ? Math.max(listRect.top, theadRect.bottom)
            : listRect.top;
        const rowRect = lastRow.getBoundingClientRect();
        return {
          found: true,
          scrollTop: list.scrollTop,
          inView:
            rowRect.height > 0 &&
            rowRect.top >= visibleTop - 1 &&
            rowRect.bottom <= listRect.bottom + 1,
        };
      });
      expect(lastRowVisible.found).toBe(true);
      expect(lastRowVisible.scrollTop).toBeGreaterThan(0);
      expect(lastRowVisible.inView).toBe(true);

      // Controls stay usable by keyboard: filter, select a row, reach Load Unit and Cancel.
      const search = dialog.getByPlaceholder('Search by chassis or variant...');
      await search.fill('Atlas AS7-D');
      await dialog.getByLabel('Tech base').selectOption('Inner Sphere');
      await dialog.getByLabel('Weight class').selectOption('Assault');
      const atlasRow = dialog
        .getByRole('row', { name: /Atlas.*AS7-D/ })
        .first();
      await atlasRow.focus();
      await page.keyboard.press('Space');
      await expect(atlasRow).toHaveAttribute('aria-selected', 'true');
      const loadButton = dialog.getByRole('button', {
        name: 'Load Unit',
        exact: true,
      });
      await expect(loadButton).toBeEnabled();
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus();
      await expect(
        dialog.getByRole('button', { name: 'Cancel', exact: true }),
      ).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(loadButton).toBeFocused();

      // The dialog reaches the screen's edge, where the phone draws its home bar.
      const homeBar = 21;
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', {
        insets: { bottom: homeBar },
      });
      await expect
        .poll(async () => {
          const box = await loadButton.boundingBox();
          return box ? height - (box.y + box.height) : -1;
        })
        .toBeGreaterThanOrEqual(homeBar);
    } finally {
      await context.close();
    }
  });
}

test('Add Unit dialog preserves search, filters and selected unit across portrait and landscape rotation @customizer', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  try {
    await page.addInitScript(() =>
      Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
    );
    await page.goto('/customizer');
    await page
      .getByRole('button', { name: 'Load from Library', exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.locator('tbody > tr[aria-rowindex]').first(),
    ).toBeVisible();

    const search = dialog.getByPlaceholder('Search by chassis or variant...');
    const source = dialog.getByLabel('Unit source');
    const techBase = dialog.getByLabel('Tech base');
    const weightClass = dialog.getByLabel('Weight class');
    const loadButton = dialog.getByRole('button', {
      name: 'Load Unit',
      exact: true,
    });

    await source.selectOption('canonical');
    await techBase.selectOption('Inner Sphere');
    await weightClass.selectOption('Assault');
    await search.fill('Atlas');

    const atlasRow = dialog.getByRole('row', { name: /Atlas.*AS7-D/ }).first();
    await atlasRow.click();
    await expect(atlasRow).toHaveAttribute('aria-selected', 'true');
    await expect(loadButton).toBeEnabled();

    // Rotate portrait -> landscape.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(dialog).toBeVisible();
    await expect(search).toHaveValue('Atlas');
    await expect(source).toHaveValue('canonical');
    await expect(techBase).toHaveValue('Inner Sphere');
    await expect(weightClass).toHaveValue('Assault');
    await expect(atlasRow).toHaveAttribute('aria-selected', 'true');
    await expect(loadButton).toBeEnabled();
    await expect
      .poll(() =>
        dialog.evaluate((dialogEl) => {
          const table = dialogEl.querySelector(
            'table[aria-label="Available units"]',
          );
          const list = table?.parentElement;
          const thead = table?.querySelector('thead');
          if (!table || !list) return 0;
          const listRect = list.getBoundingClientRect();
          const theadRect = thead ? thead.getBoundingClientRect() : null;
          const visibleTop =
            theadRect && theadRect.height > 0
              ? Math.max(listRect.top, theadRect.bottom)
              : listRect.top;
          return Array.from(
            dialogEl.querySelectorAll('tbody > tr[aria-rowindex]'),
          ).filter((row) => {
            const r = row.getBoundingClientRect();
            return (
              r.height > 0 &&
              r.top >= visibleTop - 0.5 &&
              r.bottom <= listRect.bottom + 0.5
            );
          }).length;
        }),
      )
      .toBeGreaterThanOrEqual(3);

    // Rotate landscape -> portrait.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog).toBeVisible();
    await expect(search).toHaveValue('Atlas');
    await expect(source).toHaveValue('canonical');
    await expect(techBase).toHaveValue('Inner Sphere');
    await expect(weightClass).toHaveValue('Assault');
    await expect(atlasRow).toHaveAttribute('aria-selected', 'true');
    await expect(loadButton).toBeEnabled();
  } finally {
    await context.close();
  }
});

for (const width of [1366, 390]) {
  test(`start with an exact design and duplicate its draft at ${width}px @customizer`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
    await page.goto('/customizer');
    const setup = page.getByRole('form', { name: 'New unit' });
    await expect(setup).toBeVisible({ timeout: 7000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Load from Library' }),
    ).toBeInViewport();
    await expect(
      setup.getByRole('button', { name: 'Create Unit' }),
    ).toBeInViewport();
    await expect(setup.getByText('Copy Current')).toHaveCount(0);
    await setup
      .getByRole('combobox', { name: 'Tonnage', exact: true })
      .selectOption('65');
    await setup
      .getByRole('combobox', { name: 'Walk MP', exact: true })
      .selectOption('4');
    await setup
      .getByRole('spinbutton', { name: 'Year', exact: true })
      .fill('3052');
    await setup.getByRole('radio', { name: 'Clan' }).check();
    await expect(setup.getByRole('status')).toContainText(
      /65 t.*4\/6 MP.*260 engine/,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBe(0);
    await page.screenshot({
      path: testInfo.outputPath(`unit-setup-${width}.png`),
      animations: 'disabled',
    });
    const free = (await setup.getByRole('status').innerText()).match(
      /([\d.]+) t free/,
    )!;
    expect(free).toBeTruthy();
    const create = setup.getByRole('button', { name: 'Create Unit' });
    await create.focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(() => readDraft(page))
      .toMatchObject({
        tonnage: 65,
        engineRating: 260,
        year: 3052,
        techBase: 'Clan',
        equipment: [],
      });
    const source = await readDraft(page);
    const weight = page.getByTestId('unit-info-stat-weight');
    const expectedWeight = `${(65 - Number(free[1])).toFixed(1)} / 65.0 t`;
    await expect(weight).toContainText(expectedWeight);
    await page.reload();
    await expect
      .poll(() => readDraft(page))
      .toMatchObject({
        id: source.id,
        year: 3052,
        tonnage: 65,
        engineRating: 260,
      });
    await expect(weight).toContainText(expectedWeight);
    await page
      .getByRole('button', { name: 'Unit Actions', exact: true })
      .click();
    await page.getByRole('button', { name: 'Duplicate Active Unit' }).click();
    await expect
      .poll(() => readDraft(page))
      .toMatchObject({
        id: expect.not.stringMatching(new RegExp(source.id)),
        tonnage: 65,
        year: 3052,
        engineRating: 260,
        techBase: 'Clan',
      });
    const copy = await readDraft(page);
    expect(copy.id).toBeTruthy();
    expect(copy.name).toMatch(/Copy/);
    await page
      .getByRole('button', { name: 'Increase tonnage', exact: true })
      .click();
    await expect
      .poll(() => readDraft(page))
      .toMatchObject({ id: copy.id, tonnage: 70 });
    const original = await page.evaluate(
      (id) => JSON.parse(localStorage.getItem(`megamek-unit-${id}`)!).state,
      source.id,
    );
    expect(original).toMatchObject({
      name: source.name,
      tonnage: 65,
      year: 3052,
    });
  });
}

for (const [width, height] of [
  [320, 568],
  [360, 640],
  [390, 844],
  [1366, 768],
]) {
  test(`correct a year and browse equipment from a new unit at ${width}px @customizer`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.goto('/customizer');
    const setup = page.getByRole('form', { name: 'New unit' });
    const create = setup.getByRole('button', { name: 'Create Unit' });
    await expect(create).toBeInViewport({ ratio: 1 });
    await page.screenshot({
      path: testInfo.outputPath(`unit-setup-start-${width}.png`),
      animations: 'disabled',
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBe(0);
    const year = setup.getByRole('spinbutton', { name: 'Year' });
    await year.fill('0');
    await create.focus();
    await page.keyboard.press('Enter');
    await expect(year).toBeFocused();
    await expect(setup.getByRole('alert')).toContainText(/Enter a year/);
    await expect(year).toBeInViewport({ ratio: 1 });
    await page.screenshot({
      path: testInfo.outputPath(`unit-setup-error-${width}.png`),
      animations: 'disabled',
    });
    // A sticky action bar can cover an input that intersects the viewport.
    await expect
      .poll(
        () =>
          year.evaluate((field) => {
            const bounds = field.getBoundingClientRect();
            return (
              document.elementFromPoint(
                bounds.x + bounds.width / 2,
                bounds.y + bounds.height / 2,
              ) === field
            );
          }),
        { timeout: 1500 },
      )
      .toBe(true);
    await year.fill('3052');
    await year.press('Enter');
    await expect(page.getByTestId('customizer-workbench')).toBeVisible();
    if (width < 768) {
      const pairs = await Promise.all(
        ['weight', 'slots', 'heat'].map((id) =>
          page.getByTestId(`unit-info-stat-${id}`).evaluate((box) => {
            const spans = Array.from(
              box.querySelectorAll('span:not([role=tooltip])'),
              (s) => s.getBoundingClientRect(),
            ).filter((r) => r.width && r.height);
            if (!spans.length) throw new Error('Capacity is hidden');
            return {
              left: Math.min(...spans.map((s) => s.left)),
              right: Math.max(...spans.map((s) => s.right)),
            };
          }),
        ),
      );
      expect(pairs[0].right).toBeLessThan(pairs[1].left);
      expect(pairs[1].right).toBeLessThan(pairs[2].left);
    }
    const browse = page.getByRole('button', {
      name: 'Browse Equipment',
      exact: true,
    });
    await expect(browse).toBeInViewport({ ratio: 1, timeout: 3000 });
    await page.screenshot({
      path: testInfo.outputPath(`unit-setup-enter-${width}.png`),
      animations: 'disabled',
    });
    await browse.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('textbox', { name: 'Search equipment' }),
    ).toBeFocused();
    await expect(browse).toHaveCount(0);
    expect((await readDraft(page)).equipment).toEqual([]);
  });
}

test('the longest unit names fit the Add Unit window without sideways scrolling, and each unit keeps its facts @customizer', async ({
  page,
}, info) => {
  // Only the longest names of each family and one well-known unit. The other
  // thousands of rows fit wherever these do.
  await page.route('**/data/units/*/index.json*', async (route) => {
    const response = await route.fetch();
    const catalog: { units: { id: string; chassis: string; model: string }[] } =
      await response.json();
    const lengths: ((unit: (typeof catalog.units)[number]) => number)[] = [
      ({ chassis }) => chassis.length,
      ({ model }) => model.length,
      ({ chassis, model }) =>
        Math.max(
          ...`${chassis} ${model}`.split(/\s/).map((word) => word.length),
        ),
    ];
    const longest = lengths.flatMap((length) =>
      catalog.units.toSorted((a, b) => length(b) - length(a)).slice(0, 5),
    );
    const units = catalog.units.filter(
      (unit) => longest.includes(unit) || unit.model === 'AS7-D-DC',
    );
    await route.fulfill({
      response,
      json: { ...catalog, units, totalUnits: units.length },
    });
  });
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/customizer');
  await page
    .getByRole('button', { name: 'Load from Library', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  const table = dialog.getByRole('table', { name: 'Available units' });
  await expect(table).toBeVisible();
  // Rows are built near the visible part of the list. Pass all of them, so
  // every name is there to be measured.
  await expect
    .poll(
      () =>
        table.evaluate((element) => {
          const waiting = element.querySelector('tr[data-row-group]');
          waiting?.scrollIntoView();
          return waiting === null;
        }),
      { intervals: [50] },
    )
    .toBe(true);
  const built = table.locator('tbody > tr[aria-rowindex]');
  expect(await built.count()).toBe(
    Number(await table.getAttribute('aria-rowcount')) - 1,
  );

  for (const [width, height] of [
    [320, 480],
    [390, 844],
    [639, 900],
    [640, 900],
    [768, 1024],
    [820, 1180],
    [1023, 768],
    [1024, 768],
    [1024, 1366],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    const sideways = await dialog.evaluate((element) =>
      [element, ...element.querySelectorAll('*')]
        .filter((part) => /auto|scroll/.test(getComputedStyle(part).overflowX))
        .map((part) => part.scrollWidth - part.clientWidth),
    );
    expect
      .soft(Math.max(...sideways), `sideways scroll at ${width}x${height}`)
      .toBe(0);
    const row = table.getByRole('row').filter({ hasText: 'AS7-D-DC' }).first();
    await row.scrollIntoViewIfNeeded();
    for (const fact of [
      'Atlas',
      'AS7-D-DC',
      '100 t',
      'BattleMech',
      'IS',
      'Juggernaut',
      '2776',
      'Star League',
    ])
      expect
        .soft(await row.innerText(), `${fact} at ${width}x${height}`)
        .toContain(fact);
    await page.screenshot({
      path: info.outputPath(`add-unit-${width}x${height}.png`),
    });
  }
});
