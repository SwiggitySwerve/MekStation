import { expect, test, type Locator, type Page } from '@playwright/test';

import javaWeapons from '../public/data/equipment/official/weapons/java-registry.json';

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
  );
});
const CATALOG_COLUMNS = [
  'name',
  'damage',
  'range',
  'minimumRange',
  'heat',
  'weight',
  'criticalSlots',
  'actions',
] as const;
const SORT_LABEL_COLUMNS = ['name', 'weight', 'criticalSlots'] as const;
async function draft(page: Page) {
  return page.evaluate(() => {
    const id = location.pathname.split('/')[2];
    return JSON.parse(localStorage.getItem(`megamek-unit-${id}`)!).state as {
      equipment: {
        instanceId: string;
        equipmentId: string;
        location?: string;
        slots?: number[];
      }[];
    };
  });
}
async function loadAtlas(page: Page) {
  await page.goto('/customizer');
  await page.getByRole('button', { name: 'Load from Library' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await dialog.getByRole('combobox').first().selectOption('canonical');
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill('Atlas AS7-D');
  await dialog.getByText('AS7-D', { exact: true }).click();
  await dialog.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Equipment', exact: true }).click();
}
async function hideUnmatchedAmmo(page: Page, hidden: boolean) {
  await page.getByRole('button', { name: /^Visibility filters/ }).click();
  const toggle = page.getByRole('button', {
    name: 'Ammo Without Weapon',
    exact: true,
  });
  if ((await toggle.getAttribute('aria-pressed')) !== String(hidden))
    await toggle.click();
  await page.keyboard.press('Escape');
}
const details = (page: Page, name: string) =>
  page.getByRole('button', { name: `Details for ${name}`, exact: true });
const catalogHeader = (page: Page) =>
  page.locator('[aria-label="Sort equipment columns"]');
async function columnCenters(root: Locator) {
  return root.evaluate(
    (element, columns) => {
      const centers: Record<string, number> = {};
      for (const column of columns) {
        const cell = element.querySelector(`[data-catalog-column="${column}"]`);
        if (!cell) throw new Error(`missing data-catalog-column=${column}`);
        const box = cell.getBoundingClientRect();
        centers[column] = box.x + box.width / 2;
      }
      return centers;
    },
    [...CATALOG_COLUMNS],
  );
}
async function expectColumnsAligned(page: Page, row: Locator) {
  const headerCenters = await columnCenters(catalogHeader(page));
  const rowCenters = await columnCenters(row);
  for (const column of CATALOG_COLUMNS) {
    expect(
      Math.abs(rowCenters[column] - headerCenters[column]),
      `${column} center`,
    ).toBeLessThanOrEqual(2);
  }
  // Name reads left-aligned; numeric columns read right-aligned, so each sort
  // label shares the edge its values align to.
  const edges = async (root: Locator) =>
    root.evaluate(
      (element, columns) => {
        const result: Record<string, { left: number; right: number }> = {};
        for (const column of columns) {
          const cell = element.querySelector(
            `[data-catalog-column="${column}"]`,
          );
          if (!cell) throw new Error(`missing data-catalog-column=${column}`);
          const text = cell.querySelector('span') ?? cell;
          const box = text.getBoundingClientRect();
          result[column] = { left: box.left, right: box.right };
        }
        return result;
      },
      [...SORT_LABEL_COLUMNS],
    );
  const labelEdges = await edges(catalogHeader(page));
  const rowEdges = await edges(row);
  expect(
    Math.abs(labelEdges.name.left - rowEdges.name.left),
    'name sort label to row',
  ).toBeLessThanOrEqual(2);
  for (const column of ['weight', 'criticalSlots'] as const) {
    expect(
      Math.abs(labelEdges[column].right - rowEdges[column].right),
      `${column} sort label to row`,
    ).toBeLessThanOrEqual(2);
  }
}
async function expectClickTarget(target: Locator) {
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.width).toBeGreaterThanOrEqual(44);
}
async function noDocumentOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}
async function rowName(row: Locator) {
  const label = await row
    .getByRole('button', { name: /^Details for / })
    .getAttribute('aria-label');
  return label?.slice('Details for '.length) ?? '';
}

async function expectInitialScrollBoundary(page: Page) {
  const scroll = page.getByTestId('equipment-catalog-scroll');
  await expect(scroll).toHaveJSProperty('scrollTop', 0);
  const list = (await scroll.boundingBox())!;
  const footer = (await page
    .getByTestId('equipment-pagination')
    .boundingBox())!;
  // After an add, its confirmation line sits between the list and the pager
  // (equipment-browser spec), so the list ends above that line instead.
  const confirmationTop = await page
    .getByTestId('equipment-pagination')
    .locator('xpath=preceding-sibling::p[@role="status"][1]')
    .evaluate((line) =>
      line.classList.contains('sr-only')
        ? null
        : line.getBoundingClientRect().top,
    );
  const below = confirmationTop ?? footer.y;
  expect(
    below - list.y - list.height,
    'visible separation above pagination',
  ).toBeGreaterThanOrEqual(8);
  await expect(scroll).toHaveCSS('overflow-y', 'auto');
  await expect(scroll.locator('..')).toHaveAttribute('data-more-below', 'true');
  // A paged list shows its page line alone: no scroll cue beside the pager
  // and none over the rows.
  await expect(
    page.getByTestId('equipment-pagination').getByText(/^Page 1 of \d+$/),
  ).toBeVisible();
  await expect(page.getByTestId('more-below-cue')).toHaveCount(0);
  // Whole rows reach the pager: only the 8px separation (plus rounding) sits
  // between the list and the pager, not an empty band of list.
  expect(
    below - list.y - list.height,
    'no dead band above pagination',
  ).toBeLessThanOrEqual(10);
  const rowInGap = await page.evaluate(
    ({ x, y }) =>
      document
        .elementsFromPoint(x, y)
        .some((element) =>
          element.closest('[data-testid="equipment-catalog-row"]'),
        ),
    { x: list.x + list.width / 2, y: list.y + list.height + 4 },
  );
  expect(rowInGap, 'rows must be clipped before the pagination gap').toBe(
    false,
  );
  // On every width the list ends on a whole row: no row is cut by the
  // bottom of the scroll viewport above the pager. Rows scroll inside the
  // viewport's padding box, so measure to its inner edge, not its border.
  const cutRows = await scroll.evaluate((viewport) => {
    const bottom =
      viewport.getBoundingClientRect().top +
      viewport.clientTop +
      viewport.clientHeight;
    return Array.from(
      viewport.querySelectorAll('[data-testid="equipment-catalog-row"]'),
    ).filter((row) => {
      const box = row.getBoundingClientRect();
      return box.top < bottom - 1 && box.bottom > bottom + 1;
    }).length;
  });
  expect(cutRows, 'last visible row is whole').toBe(0);
}

test('each open unit keeps its catalog page, search and inspected row @customizer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await loadAtlas(page);
  const catalog = () =>
    page.getByRole('tab', { name: 'Equipment', exact: true }).click();
  const search = page.getByRole('textbox', {
    name: 'Search equipment',
    exact: true,
  });
  await search.fill('a');
  const next = page.getByRole('button', { name: 'Next page', exact: true });
  await next.click();
  await next.click();
  const pager = page.getByTestId('equipment-pagination');
  await expect(pager).toContainText('Page 3 of');
  const list = page.getByTestId('equipment-catalog-scroll');
  const row = list.getByTestId('equipment-catalog-row').nth(8);
  const name = await rowName(row);
  const detail = row.getByRole('button', {
    name: 'Details for ' + name,
    exact: true,
  });
  await detail.click();
  const offset = await list.evaluate((element) => element.scrollTop);
  expect(offset).toBeGreaterThan(0);
  const checkPosition = async () => {
    await expect(search).toHaveValue('a');
    await expect(pager).toContainText('Page 3 of');
    await expect(detail).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(() => list.evaluate((element) => element.scrollTop))
      .toBe(offset);
  };
  await page.getByRole('tab', { name: 'Armor', exact: true }).click();
  await catalog();
  await checkPosition();
  await page
    .getByRole('button', { name: 'Add Unit (Ctrl+O)', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'New Blank Unit', exact: true })
    .click();
  await expect(
    page.getByRole('tablist', { name: 'Open units' }).getByRole('tab'),
  ).toHaveCount(2);
  await catalog();
  await expect(search).toHaveValue('');
  await expect(pager).toContainText('Page 1 of');
  await search.fill('Small Laser');
  await page.getByRole('tab', { name: 'Atlas AS7-D', exact: true }).click();
  await catalog();
  await checkPosition();
});

test('short catalog results have an end marker without pagination @customizer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadAtlas(page);
  await page
    .getByRole('textbox', { name: 'Search equipment', exact: true })
    .fill('ER PPC');
  await expect(page.getByTestId('equipment-catalog-row')).toHaveCount(1);
  await expect(page.getByTestId('equipment-pagination')).toHaveCount(0);
  await expect(page.getByText('End of results · 1 item')).toBeVisible();
  await details(page, 'ER PPC').click();
  await expect(
    page.getByTestId('equipment-catalog-scroll').locator('..'),
  ).toHaveAttribute('data-more-below', 'false');
  await expect(page.getByText('End of results · 1 item')).toBeInViewport({
    ratio: 1,
  });
  await page.getByRole('button', { name: 'Add ER PPC', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'ER PPC.' }),
  ).toBeVisible();
});

test('electronics and compatible ammo update without changing unrelated filters @customizer', async ({
  page,
}, testInfo) => {
  await loadAtlas(page);
  const search = page.getByRole('textbox', {
    name: 'Search equipment',
    exact: true,
  });
  await page.getByRole('button', { name: 'Electronics', exact: true }).click();
  const before = await page
    .getByTestId('equipment-catalog-row')
    .allTextContents();
  expect(before.length).toBeGreaterThan(0);
  await hideUnmatchedAmmo(page, true);
  expect(
    await page.getByTestId('equipment-catalog-row').allTextContents(),
  ).toEqual(before);
  await hideUnmatchedAmmo(page, false);
  expect(
    await page.getByTestId('equipment-catalog-row').allTextContents(),
  ).toEqual(before);
  await page.getByRole('button', { name: 'Ammo', exact: true }).click();
  await hideUnmatchedAmmo(page, true);
  await search.fill('SRM Ammo');
  await expect(details(page, 'SRM Ammo')).toBeVisible();
  await search.fill('LRM Ammo');
  await expect(details(page, 'LRM Ammo')).toBeVisible();
  await search.fill('Gauss Ammo');
  await expect(details(page, 'Gauss Ammo')).toBeHidden();
  await page.getByRole('button', { name: 'Ballistic', exact: true }).click();
  await search.fill('Gauss Rifle');
  await page
    .getByRole('button', { name: 'Add Gauss Rifle', exact: true })
    .click();
  await page.getByRole('button', { name: 'Ammo', exact: true }).click();
  await search.fill('Gauss Ammo');
  await expect(details(page, 'Gauss Ammo')).toBeVisible();
  await page.getByRole('button', { name: /^Undo(?::|$)/ }).click();
  await expect(details(page, 'Gauss Ammo')).toBeHidden();
  await page.getByRole('button', { name: /^Redo(?::|$)/ }).click();
  await expect(details(page, 'Gauss Ammo')).toBeVisible();
  await page.getByRole('button', { name: 'Electronics', exact: true }).click();
  await search.fill('');
  await page.screenshot({
    path: testInfo.outputPath('electronics-desktop.png'),
    animations: 'disabled',
  });
});

test('add and place cancels cleanly and persists with one undo on desktop and mobile @customizer', async ({
  page,
}, testInfo) => {
  await loadAtlas(page);
  await page
    .getByRole('textbox', { name: 'Search equipment', exact: true })
    .fill('Small Laser');
  const before = (await draft(page)).equipment;
  await details(page, 'Small Laser').click();
  const options = page.getByRole('button', {
    name: 'Add options for Small Laser',
    exact: true,
  });
  const add = page.getByRole('menuitem', {
    name: 'Add and place Small Laser',
    exact: true,
  });
  await options.click();
  await add.click();
  const dialog = page.getByRole('dialog', {
    name: 'Add and Place Equipment',
    exact: true,
  });
  await expect(dialog.getByRole('option', { name: /^Head / })).toHaveJSProperty(
    'disabled',
    true,
  );
  await expect(
    dialog.getByRole('button', { name: 'Add and Place', exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole('combobox', { name: 'Equipment location' })
    .selectOption('Left Arm');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await draft(page)).equipment).toEqual(before);
  await options.click();
  await add.click();
  await dialog
    .getByRole('combobox', { name: 'Equipment location' })
    .selectOption('Left Arm');
  await dialog
    .getByRole('button', { name: 'Add and Place', exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const placed = (await draft(page)).equipment;
  expect(placed).toHaveLength(before.length + 1);
  expect(placed.find((e) => e.equipmentId === 'small-laser')).toMatchObject({
    location: 'Left Arm',
    slots: [6],
  });
  await page.getByRole('button', { name: /^Undo(?::|$)/ }).click();
  expect((await draft(page)).equipment).toEqual(before);
  await page.getByRole('button', { name: /^Redo(?::|$)/ }).click();
  expect((await draft(page)).equipment).toEqual(placed);
  await page.screenshot({
    path: testInfo.outputPath('catalog-desktop.png'),
    animations: 'disabled',
  });
  await page.reload();
  await page
    .getByRole('textbox', { name: 'Search equipment', exact: true })
    .fill('Small Laser');
  await details(page, 'Small Laser').click();
  await expect(options).toBeVisible();
  expect((await draft(page)).equipment).toEqual(placed);
  await page.setViewportSize({ width: 390, height: 844 });
  await options.click();
  await add.click();
  await expect(dialog).toBeInViewport();
  await dialog
    .getByRole('combobox', { name: 'Equipment location' })
    .selectOption('Right Arm');
  await page.screenshot({
    path: testInfo.outputPath('placement-mobile.png'),
    animations: 'disabled',
  });
  await dialog
    .getByRole('button', { name: 'Add and Place', exact: true })
    .click();
  await expect(dialog).toBeHidden();
  expect(
    (await draft(page)).equipment.filter(
      (e) => e.equipmentId === 'small-laser',
    ),
  ).toHaveLength(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const row = page.getByTestId('equipment-catalog-row').first();
  expect(await row.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  expect(
    Number(
      await row
        .getByTestId('equipment-catalog-row-fill')
        .evaluate((e) => getComputedStyle(e).opacity),
    ),
  ).toBeLessThanOrEqual(0.4);
  await page.screenshot({
    path: testInfo.outputPath('catalog-mobile.png'),
    animations: 'disabled',
  });
});

test('real Mech Mortar damage stays accessible in two phone stat lines @customizer', async ({
  page,
}) => {
  const mortar = javaWeapons.items.find(
    (item) => item.id === 'is-mech-mortar-1-registry',
  );
  if (!mortar) throw new Error('Missing pinned Mech Mortar entry');
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadAtlas(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const search = page.getByRole('textbox', {
    name: 'Search equipment',
    exact: true,
  });
  await search.fill(mortar.name);
  const row = page
    .getByTestId('equipment-catalog-row')
    .filter({ has: details(page, mortar.name) });
  const stats = row.getByTestId('equipment-catalog-stats');
  const combat = stats.locator(':scope > span').first();
  const fullText = `Damage ${mortar.damage} · Range ${mortar.ranges.short}/${mortar.ranges.medium}/${mortar.ranges.long} · Min ${mortar.ranges.minimum}`;
  await expect(combat).toHaveAttribute('title', fullText);
  await expect(combat).toContainText(`Damage ${mortar.damage}`);
  await expect(combat).toHaveCSS('text-overflow', 'ellipsis');
  await expect(combat).toHaveCSS('white-space', 'nowrap');
  expect((await stats.boundingBox())?.height).toBeLessThanOrEqual(40);
  const mortarHeight = (await row.boundingBox())?.height;
  expect(mortarHeight).toBeDefined();
  await search.fill('Small Laser');
  const shortRow = page
    .getByTestId('equipment-catalog-row')
    .filter({ has: details(page, 'Small Laser') });
  await expect(shortRow).toBeVisible();
  expect((await shortRow.boundingBox())?.height).toBe(mortarHeight);
  await search.fill(mortar.name);
  await row
    .getByRole('button', { name: `Add ${mortar.name}`, exact: true })
    .click();
  const warning =
    "1 error: Overweight by 2.0 t · 1 warning: 'Mech Mortar 1 has no ammunition";
  const summary = page.getByTestId('tab-issue-notice-summary');
  await expect(summary).toHaveText(warning);
  await expect(summary).toHaveAttribute('title', warning);
  await expect(summary).toHaveAccessibleName(warning);
  expect((await summary.boundingBox())?.height).toBeLessThanOrEqual(40);
  await expect(
    page.getByRole('button', { name: 'Show All Issues', exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(summary).toHaveCSS('display', 'inline');
});

test('catalog rows stay dense and column-aligned on desktop and mobile @customizer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadAtlas(page);
  const search = page.getByRole('textbox', {
    name: 'Search equipment',
    exact: true,
  });
  await expect(page.getByTestId('equipment-catalog-row').first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Add options for / }),
  ).toHaveCount(25);
  const rows = page.getByTestId('equipment-catalog-row');
  await expectInitialScrollBoundary(page);
  const rangeHeader = catalogHeader(page).locator(
    '[data-catalog-column="range"]',
  );
  await expect(rangeHeader).toHaveText('Range (hex)');
  await expect(rangeHeader).toHaveAttribute(
    'title',
    'Short / medium / long range in hexes',
  );
  expect((await rangeHeader.boundingBox())!.height).toBeLessThan(20);
  const ammoRow = rows.filter({ has: details(page, 'AC/10 Ammo') });
  await expect(ammoRow.locator('[data-catalog-column="damage"]')).toHaveText(
    '—',
  );
  await expect(
    ammoRow.locator('[data-catalog-column="category"]'),
  ).toContainText('10 shots/t');
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: testInfo.outputPath('catalog-initial-wide.png'),
    animations: 'disabled',
  });
  const visible = await rows.count();
  expect(visible).toBe(25);
  // Rows that fit grow evenly (at most 12px each, equipment-browser spec) so
  // whole rows reach the pager; density is the row height before that growth.
  const rowFill = await page
    .getByTestId('equipment-catalog-scroll')
    .evaluate(
      (viewport) =>
        parseFloat(
          getComputedStyle(viewport).getPropertyValue('--catalog-row-fill'),
        ) || 0,
    );
  expect(rowFill).toBeLessThanOrEqual(12);
  let longest = { name: '', length: 0, index: 0 };
  for (let index = 0; index < visible; index += 1) {
    const row = rows.nth(index);
    const box = await row.boundingBox();
    expect(box).not.toBeNull();
    expect(
      box!.height - rowFill,
      `collapsed row ${index} height`,
    ).toBeLessThanOrEqual(48);
    // Bound names so comparison columns remain grouped together.
    const nameCell = row.locator('[data-catalog-column="name"]');
    expect((await nameCell.boundingBox())!.width).toBeGreaterThanOrEqual(220);
    expect((await nameCell.boundingBox())!.width).toBeLessThanOrEqual(420);
    await expect(
      nameCell.locator('[data-icon-name="chevron-right"]'),
    ).toBeVisible();
    await expect(row.locator('[data-icon-name="chevron-down"]')).toHaveCount(0);
    await expect(row.locator('[data-icon-name="more"]')).toHaveCount(1);
    const name = await rowName(row);
    if (name.length > longest.length)
      longest = { name, length: name.length, index };
    await expectClickTarget(
      row.getByRole('button', { name: `Add ${name}`, exact: true }),
    );
    await expectClickTarget(
      row.getByRole('button', { name: `Add options for ${name}`, exact: true }),
    );
    await expectColumnsAligned(page, row);
  }
  const firstRow = rows.first();
  const rowBounds = (await firstRow.boundingBox())!;
  const actionBounds = (await firstRow
    .locator('[data-catalog-column="actions"]')
    .boundingBox())!;
  expect(actionBounds.x + actionBounds.width).toBeLessThanOrEqual(
    rowBounds.x + rowBounds.width,
  );
  // Add and "..." are pinned to the right edge (row padding only), and the
  // spare width is a deliberate gutter after the comparison columns.
  expect(
    rowBounds.x + rowBounds.width - (actionBounds.x + actionBounds.width),
    'actions pinned to the right edge',
  ).toBeLessThanOrEqual(16);
  const firstNameBounds = (await firstRow
    .locator('[data-catalog-column="name"]')
    .boundingBox())!;
  expect(
    firstNameBounds.width,
    'name column remains bounded',
  ).toBeLessThanOrEqual(420);
  await expect(
    catalogHeader(page).locator('[data-catalog-column="minimumRange"]'),
  ).toHaveText('Min');
  await expect(
    firstRow.locator('[data-catalog-column="minimumRange"]'),
  ).toHaveText('6');
  // Pinned Java registry [IS Mech Mortar-1], mortars/innerSphere/ISMekMortar1.java at 48fcb2f6:
  // this addition sorts ahead of the former first row.
  expect(await rowName(firstRow)).toBe("'Mech Mortar 1");
  expect(
    javaWeapons.items.find((item) => item.id === 'is-mech-mortar-1-registry'),
  ).toMatchObject({
    battleValue: 10,
    weight: 2,
    criticalSlots: 1,
    ranges: { minimum: 6 },
  });
  await expect(firstRow.locator('[data-catalog-column="weight"]')).toHaveText(
    '2.0',
  );
  await expect(
    firstRow.locator('[data-catalog-column="criticalSlots"]'),
  ).toHaveText('1');
  const internalGaps = await firstRow.evaluate((row) => {
    const columns = [
      'name',
      'damage',
      'range',
      'minimumRange',
      'heat',
      'weight',
      'criticalSlots',
    ];
    const bounds = columns.map((column) =>
      row
        .querySelector(`[data-catalog-column="${column}"]`)!
        .getBoundingClientRect(),
    );
    return bounds.slice(1).map((box, index) => box.left - bounds[index].right);
  });
  expect(
    Math.max(...internalGaps),
    'largest gap inside the comparison block',
  ).toBeLessThanOrEqual(12);
  // "…" is a bordered button on every width, drawn at Add's 34px height
  // inside its 44px hit area, without a fill.
  const drawnOptions = await firstRow
    .getByRole('button', { name: /^Add options for / })
    .evaluate((button) => {
      const drawn = getComputedStyle(button, '::before');
      return {
        width: drawn.borderTopWidth,
        style: drawn.borderTopStyle,
        transparent: drawn.borderTopColor === 'rgba(0, 0, 0, 0)',
        top: drawn.top,
        bottom: drawn.bottom,
      };
    });
  expect(
    drawnOptions,
    'persistent outline on the more-ways-to-add control',
  ).toEqual({
    width: '1px',
    style: 'solid',
    transparent: false,
    top: '5px',
    bottom: '5px',
  });
  await expect(
    firstRow.getByRole('button', { name: /^Add options for / }),
  ).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // The Atlas is exactly at its limit: a legal state, so the free tonnage
  // stays neutral text, one orange warning note with its icon leads the
  // count line, and no row carries a per-row chip.
  const capacity = page.getByTestId('equipment-catalog-capacity');
  await expect(capacity).toContainText('0.0 t free');
  await expect(capacity).toHaveAttribute('data-capacity-state', 'full');
  await expect(capacity).toHaveCSS('border-top-width', '0px');
  await expect(capacity.locator('[data-icon-name]')).toHaveCount(0);
  const limit = page.getByTestId('equipment-catalog-limit');
  await expect(limit).toHaveText(
    'At tonnage limit — adding equipment will exceed 100.0 t',
  );
  await expect(limit.locator('[data-severity-icon="warning"]')).toBeVisible();
  // Plain warning text on the count line's 20px line: no box or border, so
  // it never looks like the clickable status chip.
  await expect(limit).toHaveCSS('border-top-width', '0px');
  expect((await limit.boundingBox())!.height).toBeLessThanOrEqual(20);
  // The cause reads first: the note starts the line, before the counts.
  const limitBox = (await limit.boundingBox())!;
  expect(limitBox.x).toBeLessThan((await capacity.boundingBox())!.x);
  // Add stays enabled but steps back to an outline, described by the note.
  const firstAdd = firstRow.getByRole('button', { name: /^Add (?!options)/ });
  await expect(firstAdd).toBeEnabled();
  await expect(firstAdd).toHaveAttribute('data-at-limit', 'true');
  await expect(firstAdd).toHaveAccessibleDescription(
    'At tonnage limit — adding equipment will exceed 100.0 t',
  );
  expect(
    await firstAdd.evaluate(
      (element) => getComputedStyle(element, '::before').backgroundColor,
    ),
  ).toBe('rgba(0, 0, 0, 0)');
  await expect(rows.filter({ hasText: /\+\d+(\.\d)? t over/ })).toHaveCount(0);
  // Names sort naturally; orphan AC/15 ammunition has no catalog weapon.
  const visibleNames = await Promise.all(
    (await rows.all()).map((candidate) => rowName(candidate)),
  );
  expect(visibleNames).not.toContain('AC/15 Ammo');
  const acOrder = ['AC/2', 'AC/5', 'AC/10', 'AC/20'].map((name) =>
    visibleNames.indexOf(name),
  );
  expect(acOrder.every((index) => index >= 0)).toBe(true);
  expect(acOrder).toEqual([...acOrder].sort((a, b) => a - b));
  // Secondary metadata is plain text at 13px or larger, not a miniature pill.
  // Desktop puts the count at the end of the subtitle line.
  const mounted = page
    .locator('[data-catalog-column="category"]')
    .getByText(/^×\d+ mounted$/)
    .first();
  await expect(mounted).toBeVisible();
  expect(
    Number.parseFloat(
      await mounted.evaluate((element) => getComputedStyle(element).fontSize),
    ),
  ).toBeGreaterThanOrEqual(13);
  await expect(mounted).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.mouse.move(0, 0);
  const sortButtons = catalogHeader(page).getByRole('button');
  for (const button of await sortButtons.all()) {
    const active = (await button.getAttribute('aria-pressed')) === 'true';
    await expect(button.locator('span[aria-hidden="true"]')).toHaveCSS(
      'opacity',
      active ? '1' : '0',
    );
  }
  const weightSort = catalogHeader(page).locator(
    '[data-catalog-column="weight"]',
  );
  await weightSort.focus();
  await expect(weightSort.locator('span[aria-hidden="true"]')).toHaveCSS(
    'opacity',
    '0.4',
  );
  await weightSort.click();
  await expect(weightSort).toHaveAttribute('aria-pressed', 'true');
  await expect(weightSort).toHaveAccessibleName('Sort by weight, ascending');
  await weightSort.click();
  await expect(weightSort).toHaveAccessibleName('Sort by weight, descending');
  await catalogHeader(page)
    .getByRole('button', { name: 'Sort by name', exact: true })
    .click();
  expect(longest.length).toBeGreaterThan(0);
  await page.screenshot({
    path: testInfo.outputPath('density-desktop-sidebar.png'),
    animations: 'disabled',
  });
  const scroll = page.getByTestId('equipment-catalog-scroll');
  await scroll.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const scrolled = rows.last();
  await expect(scrolled).toBeVisible();
  const lastBounds = (await scrolled.boundingBox())!;
  const footerBounds = (await page
    .getByTestId('equipment-pagination')
    .boundingBox())!;
  expect(lastBounds.y + lastBounds.height).toBeLessThanOrEqual(
    footerBounds.y - 12,
  );
  await expectColumnsAligned(page, scrolled);
  await page.screenshot({
    path: testInfo.outputPath('density-desktop-scrolled.png'),
    animations: 'disabled',
  });
  await scroll.evaluate((element) => {
    element.scrollTop = 0;
  });
  const first = rows.first();
  const name = await rowName(first);
  const before = (await draft(page)).equipment;
  await first.getByRole('button', { name: `Add ${name}`, exact: true }).click();
  const afterAdd = (await draft(page)).equipment;
  expect(afterAdd).toHaveLength(before.length + 1);
  // The add makes the unit overweight; let the tab's error notice settle
  // above the catalog before measuring row positions.
  await expect(page.getByTestId('tab-issue-notice')).toHaveAttribute(
    'data-severity',
    'error',
  );
  await expect(
    page.getByRole('button', { name: /^Add options for / }),
  ).toHaveCount(25);
  const detailsBtn = first.getByRole('button', {
    name: `Details for ${name}`,
    exact: true,
  });
  const rowAdd = first.getByRole('button', {
    name: `Add ${name}`,
    exact: true,
  });
  const readRowFill = () =>
    scroll.evaluate(
      (viewport) =>
        parseFloat(
          getComputedStyle(viewport).getPropertyValue('--catalog-row-fill'),
        ) || 0,
    );
  const collapsedAction = (await rowAdd.boundingBox())!;
  const collapsedFill = await readRowFill();
  await detailsBtn.focus();
  await page.keyboard.press('Enter');
  // Expanding re-divides the whole-row fill, which pads each row by half the
  // fill above it; Add moves by exactly that and nothing else.
  const expandedFill = await readRowFill();
  expect(await rowAdd.boundingBox()).toEqual({
    ...collapsedAction,
    y: collapsedAction.y + (expandedFill - collapsedFill) / 2,
  });
  expect(await first.getByRole('button').count()).toBe(3);
  for (const label of await first.locator('dt').all()) {
    await expect(label).toHaveCSS('font-size', '13px');
  }
  for (const value of await first.locator('dd').all()) {
    await expect(value).toHaveCSS('font-size', '14px');
  }
  await page.keyboard.press('Tab');
  await expect(rowAdd).toBeFocused();
  await page.keyboard.press('Tab');
  const options = first.getByRole('button', {
    name: `Add options for ${name}`,
    exact: true,
  });
  await expect(options).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('menuitem', { name: 'Add to Unassigned', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('ArrowDown');
  const place = page.getByRole('menuitem', {
    name: `Add and place ${name}`,
    exact: true,
  });
  await expect(place).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(options).toBeFocused();
  await expect(place).toBeHidden();
  await detailsBtn.click();
  expect(await rowAdd.boundingBox()).toEqual(collapsedAction);
  const wide = page.getByRole('button', {
    name: 'Hide Loadout Panel',
    exact: true,
  });
  await expect(wide).toBeVisible();
  await wide.click();
  await expect(wide).toHaveAttribute('aria-pressed', 'true');
  await expectColumnsAligned(page, rows.first());
  await page.screenshot({
    path: testInfo.outputPath('density-desktop-wide.png'),
    animations: 'disabled',
  });
  await wide.click();
  await expect(wide).toHaveAttribute('aria-pressed', 'false');
  await expectColumnsAligned(page, rows.first());
  await noDocumentOverflow(page);
  // A shared name carries its technology after a comma in the label.
  await search.fill(
    longest.name.replace(/, (Inner Sphere|Clan|Inner Sphere and Clan)$/, ''),
  );
  const longRow = page.getByTestId('equipment-catalog-row').first();
  await expect(
    longRow.getByRole('button', {
      name: `Details for ${longest.name}`,
      exact: true,
    }),
  ).toBeVisible();
  const longBox = await longRow.boundingBox();
  expect(longBox).not.toBeNull();
  expect(longBox!.height).toBeLessThanOrEqual(48);
  await expectColumnsAligned(page, longRow);
  await search.fill('');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('equipment-catalog-row').first()).toBeVisible();
  await expect(catalogHeader(page)).toBeHidden();
  await expectInitialScrollBoundary(page);
  // The pager is pinned directly above the Loadout bar, with no dead band.
  const pagerBox = (await page
    .getByTestId('equipment-pagination')
    .boundingBox())!;
  const loadoutBar = (await page
    .getByRole('button', { name: 'Expand loadout', exact: true })
    .boundingBox())!;
  expect(loadoutBar.y - (pagerBox.y + pagerBox.height)).toBeLessThanOrEqual(2);
  // Phone density: two 14px stat lines per row leave five full rows visible.
  const phoneScroll = (await scroll.boundingBox())!;
  // The tab's issue notice, when this unit has one, sits above the catalog and
  // may add only its own height to the 290px budget for the catalog controls.
  const notice = page.getByTestId('tab-issue-notice');
  const noticeHeight = (await notice.isVisible())
    ? (await notice.boundingBox())!.height
    : 0;
  expect(
    (await rows.first().boundingBox())!.y,
    'first phone row starts near the top',
  ).toBeLessThanOrEqual(290 + noticeHeight);
  let fullyVisible = 0;
  for (const candidate of await rows.all()) {
    const box = (await candidate.boundingBox())!;
    if (
      box.y >= phoneScroll.y - 1 &&
      box.y + box.height <= phoneScroll.y + phoneScroll.height + 1
    )
      fullyVisible += 1;
  }
  expect(fullyVisible, 'phone rows fully visible').toBeGreaterThanOrEqual(5);
  const firstStats = page.getByTestId('equipment-catalog-stats').first();
  expect(
    (await firstStats.boundingBox())!.height,
    'first row stats fit in two 20px lines',
  ).toBeLessThanOrEqual(40);
  await expect(firstStats).toHaveCSS('font-size', '14px');
  // A weapon row: damage/range/min, then heat/weight/slots.
  await expect(firstStats.locator(':scope > span')).toHaveCount(2);
  await expect(firstStats).toContainText(/Damage .*Range \d+\/\d+\/\d+/);
  // A no-break space keeps each "·" with the field before it when lines wrap.
  await expect(firstStats).toContainText(
    /Heat \d+\u00a0· [\d.]+ t\u00a0· \d+ slots?/,
  );
  for (const field of await firstStats.locator(':scope > span > span').all()) {
    await expect(field).toHaveCSS('white-space', 'nowrap');
    expect((await field.boundingBox())!.height).toBeLessThanOrEqual(20);
  }
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: testInfo.outputPath('catalog-initial-phone.png'),
    animations: 'disabled',
  });
  const categories = page.getByTestId('equipment-category-controls');
  expect(
    await categories.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
  expect(
    await categories.evaluate((element) => getComputedStyle(element).maskImage),
  ).not.toBe('none');
  // The scroll button counts the cut-off categories ("+5 ›").
  const moreCategories = page.getByRole('button', {
    name: /^\d+ more equipment categories$/,
  });
  await expect(moreCategories).toHaveText(/^\+\d+$/);
  await expectClickTarget(moreCategories);
  // Drawn as a full 44px bordered button, like the other phone controls.
  await expect(moreCategories).toHaveCSS('border-top-width', '1px');
  await expect(moreCategories).toHaveCSS('border-top-style', 'solid');
  expect((await moreCategories.boundingBox())!.height).toBe(44);
  await moreCategories.click();
  expect(
    await categories.evaluate((element) => element.scrollLeft),
  ).toBeGreaterThan(0);
  await categories
    .getByRole('button', { name: 'Other', exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    categories.getByRole('button', { name: 'Other', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: /^Add options for / }),
  ).toHaveCount(25);
  const mobileRows = page.getByTestId('equipment-catalog-row');
  const mobileCount = Math.min(await mobileRows.count(), 6);
  for (let index = 0; index < mobileCount; index += 1) {
    const row = mobileRows.nth(index);
    const mobileName = await rowName(row);
    await expectClickTarget(
      row.getByRole('button', { name: `Add ${mobileName}`, exact: true }),
    );
    await expectClickTarget(
      row.getByRole('button', {
        name: `Add options for ${mobileName}`,
        exact: true,
      }),
    );
    await expect(row.getByText(mobileName, { exact: true })).toHaveCSS(
      'font-size',
      '16px',
    );
  }
  const mobileFirst = mobileRows.first();
  const mobileName = await rowName(mobileFirst);
  // Phones draw Add and "…" at their full 44px target, so what is drawn
  // matches what can be tapped.
  for (const name of [`Add ${mobileName}`, `Add options for ${mobileName}`]) {
    const drawn = await mobileFirst
      .getByRole('button', { name, exact: true })
      .evaluate((button) => {
        const box = getComputedStyle(button, '::before');
        return {
          top: box.top,
          bottom: box.bottom,
          transparent: box.borderTopColor === 'rgba(0, 0, 0, 0)',
        };
      });
    expect(drawn, name).toEqual({
      top: '0px',
      bottom: '0px',
      transparent: false,
    });
  }
  await mobileFirst
    .getByRole('button', { name: `Details for ${mobileName}`, exact: true })
    .click();
  await mobileFirst
    .getByRole('button', { name: `Add options for ${mobileName}`, exact: true })
    .click();
  await expect(
    page.getByRole('menuitem', {
      name: `Add and place ${mobileName}`,
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await scroll.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const mobileLast = (await mobileRows.last().boundingBox())!;
  const mobileFooter = (await page
    .getByTestId('equipment-pagination')
    .boundingBox())!;
  expect(mobileLast.y + mobileLast.height).toBeLessThanOrEqual(
    mobileFooter.y - 12,
  );
  await mobileRows
    .last()
    .getByRole('button', { name: /^Add options for / })
    .click();
  await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await noDocumentOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('density-mobile.png'),
    animations: 'disabled',
  });
});
