/**
 * Follow a saved design across real pages, files and library revisions.
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-info-banner/spec.md
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import imports from './fixtures/unit-library-import.pinned.json';
import { withBrowserDiagnostics } from './helpers/browserDiagnostics';
import {
  expectContentFits,
  expectNoAxeViolations,
  expectTouchTargets,
} from './helpers/compactLayout';
import {
  CUSTOM_LEFT_ARM,
  editAndSaveAtlas,
  savedRevision,
  STOCK,
} from './helpers/soloCustomJourney';

test.use({ serviceWorkers: 'block' });
test.setTimeout(180_000);

interface IUnitFile {
  name: string;
  buffer: Buffer;
  mimeType: string;
}

async function capture(page: Page, info: TestInfo, name: string) {
  await page.screenshot({
    path: info.outputPath(name + '.png'),
    animations: 'disabled',
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

async function enlargeText(page: Page) {
  const style = await page.addStyleTag({
    content: 'html{font-size:200% !important;}',
  });
  return () => style.evaluate((el) => el.parentNode?.removeChild(el));
}

async function download(page: Page, format: 'MTF' | 'BLK'): Promise<IUnitFile> {
  const card = page.getByTestId('unit-design-downloads');
  const file = page.waitForEvent('download', { timeout: 60_000 });
  const [, downloaded] = await Promise.all([
    (async () => {
      await card
        .getByRole('button', { name: 'Download ' + format, exact: true })
        .click();
      await expect(
        card.locator('[role="alert"], [role="status"]'),
      ).toBeVisible();
      if (await card.getByRole('alert').isVisible()) {
        await expect(card.getByRole('alert')).toContainText('has differences');
        await expect(card.getByRole('listitem').first()).toBeVisible();
        await card.getByRole('button', { name: 'Download anyway' }).click();
      }
      await expect(card.getByRole('status')).toContainText('Downloaded');
    })(),
    file,
  ]);
  const name = downloaded.suggestedFilename();
  expect(name.toLowerCase()).toMatch(
    new RegExp('[.]' + format.toLowerCase() + '$'),
  );
  return {
    name,
    buffer: await readFile(await downloaded.path()),
    mimeType: 'text/plain',
  };
}

async function importDesign(
  page: Page,
  file: IUnitFile,
  ids: string[],
  rename?: string,
) {
  await page.goto('/units');
  await page.getByRole('button', { name: 'Import Unit', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import Unit', exact: true });
  await dialog.getByLabel('Unit file', { exact: true }).setInputFiles(file);
  const submit = async () => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/units/import' &&
          r.request().method() === 'POST',
      ),
      dialog.getByRole('button', { name: 'Import', exact: true }).click(),
    ]);
    if (response.status() === 201)
      ids.push((await response.json()).data.unitId);
    return response.status();
  };
  if (rename) {
    expect(await submit()).toBe(409);
    const variant = dialog.getByLabel('New variant');
    await expect(variant).not.toHaveValue('');
    await variant.fill(rename);
  }
  expect(await submit()).toBe(201);
  await expect(dialog.getByRole('status')).toContainText('Imported');
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  return ids[ids.length - 1];
}

async function verifyAtlasComparison(page: Page) {
  const comparison = page.getByTestId('design-comparison');
  await expect(comparison).toContainText('Recorded original', {
    timeout: 30_000,
  });
  await expect(comparison).toContainText('Atlas AS7-D');
  const armor = comparison.getByRole('table', { name: 'Armor by location' });
  await expect(armor.locator('tbody tr')).toHaveCount(1);
  await expect(armor.getByRole('rowheader')).toHaveAccessibleName(
    'Left Arm Changed',
  );
  const stats = comparison.getByRole('table', { name: 'Design statistics' });
  await expect(stats.locator('tbody tr')).toHaveCount(1);
  await expect(stats.getByRole('cell').last()).toHaveText(
    String(CUSTOM_LEFT_ARM - STOCK.arm),
  );
  const edges = (node: HTMLElement | SVGElement) =>
    Array.from(node.querySelectorAll('th[scope="col"]'), (th) =>
      Math.round(th.getBoundingClientRect().right),
    );
  expect(await stats.evaluate(edges)).toEqual(await armor.evaluate(edges));
  await expect(armor.getByRole('cell')).toHaveText([
    String(CUSTOM_LEFT_ARM),
    String(STOCK.arm),
    String(CUSTOM_LEFT_ARM - STOCK.arm),
  ]);
  await expect(
    comparison.getByRole('list', { name: /^(Added|Removed) equipment$/ }),
  ).toHaveCount(0);
  await expect(comparison).toContainText(/[1-9]\d* mounts? unchanged/);
  await expect(comparison.getByRole('status')).toHaveCount(0);
}

test('stock comparison opens and refreshes cleanly @customizer', async ({
  page,
}, info) => {
  await withBrowserDiagnostics(page, info, async () => {
    const search = page.getByRole('textbox', {
      name: 'Search units to compare',
    });
    const atlas = page.getByRole('button', {
      name: 'Add Atlas AS7-D to comparison',
      exact: true,
    });
    const catalog = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/catalog',
      { timeout: 60_000 },
    );
    await page.goto('/compare');
    await search.fill('Atlas AS7-D');
    const response = await catalog;
    expect(response.ok()).toBe(true);
    expect(new URL(response.url()).searchParams.get('includeBV')).toBe('false');
    await response.finished();
    await info.attach('initial-catalog-timing', {
      body: JSON.stringify(response.request().timing()),
      contentType: 'application/json',
    });
    await expect(atlas).toBeVisible();
    await page.setViewportSize({ width: 320, height: 568 });
    // Stock results can beat the app-wide equipment reads. Finish those
    // requests before discarding the document so WebKit can report real errors.
    await page.waitForLoadState('networkidle');
    await page.reload();
    await search.fill('Atlas AS7-D');
    await expect(atlas).toBeVisible();
    await expectContentFits(atlas);
    await atlas.click();
    const remove = page.getByRole('button', {
      name: /^Remove Atlas.* from comparison$/,
    });
    await expect(remove).toBeVisible();
    await capture(page, info, 'stock-atlas-320');
    const main = page.getByRole('main');
    await expectContentFits(main);
    const restoreText = await enlargeText(page);
    await expectContentFits(main);
    await expectTouchTargets(main);
    // A clipped placeholder does not change the input's scrollWidth.
    const hintFits = await search.evaluate((field: HTMLInputElement) => {
      const style = getComputedStyle(field);
      const font = getComputedStyle(field, '::placeholder');
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = [font.fontWeight, font.fontSize, font.fontFamily].join(' ');
      const available =
        field.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      return ctx.measureText(field.placeholder).width <= available;
    });
    expect(hintFits, 'stock search placeholder fits at 200%').toBe(true);
    await capture(page, info, 'stock-atlas-large-320');
    await restoreText();
    await remove.click();
    await search.fill('NoSuchUnit'.repeat(6));
    const empty = page.getByText(/^No units found/);
    await expect(empty).toBeVisible();
    await expectContentFits(empty);
    await capture(page, info, 'stock-empty-320');
  });
});

test('customize stock, compare one change, download and reimport without overwriting @customizer', async ({
  page,
  request,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const ids: string[] = [];
  const variant = 'AS7-' + randomUUID().slice(0, 8);
  try {
    await page.goto('/compendium/units/atlas-as7-d');
    await expect(
      page.getByRole('link', { name: 'Compare with saved design' }),
    ).toHaveAttribute('href', /base=stock%3Aatlas-as7-d/);
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    await expect(page).toHaveURL(/\/customizer\/[0-9a-f-]+\//, {
      timeout: 60_000,
    });
    const saved = await editAndSaveAtlas(page, variant);
    ids.push(saved.id);
    const original = await savedRevision(page, saved);
    await page.goto('/units/' + saved.id);
    for (const name of ['Combat', 'Solo Campaign']) {
      await expect(
        page
          .getByRole('listitem', { name, exact: true })
          .getByText('Eligible', { exact: true }),
      ).toBeVisible();
    }
    await capture(page, info, 'atlas-saved');
    const file = await download(page, 'MTF');
    const source = file.buffer.toString();
    expect(source).toContain('model:' + variant);
    expect(source).toContain('LA armor:' + CUSTOM_LEFT_ARM);
    expect(source).toContain('RA armor:' + STOCK.arm);
    await page
      .getByRole('link', { name: 'Compare design', exact: true })
      .click();
    await expect(page).toHaveURL(/designVersion=1/);
    await verifyAtlasComparison(page);
    await capture(page, info, 'atlas-comparison');
    // A direct reload starts with a cold equipment registry.
    await page.setViewportSize({ width: 390, height: 844 });
    await withBrowserDiagnostics(page, info, async () => {
      await page.reload();
      await verifyAtlasComparison(page);
    });
    const main = page.getByRole('main');
    const result = page.getByTestId('design-comparison');
    const pickers = page.getByTestId('design-compare-pickers');
    const all = result.getByRole('button', { name: 'Show all' });
    await expect(all).toBeInViewport({ ratio: 1 });
    await capture(page, info, 'atlas-mobile-comparison');
    await expectContentFits(main);
    await expectNoAxeViolations(page, result);
    await all.click();
    const changes = result.getByRole('button', { name: 'Changes only' });
    await expect(result.getByRole('row', { name: /Tonnage/ })).toBeVisible();
    await expect(result.getByRole('row', { name: /Head/ })).toBeVisible();
    for (const width of [390, 360, 320, 412]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await expectContentFits(main);
      await expectTouchTargets(result);
      for (const name of ['Design statistics', 'Armor by location']) {
        const overflow = await page
          .getByRole('table', { name })
          .evaluate(
            (table) => table.scrollWidth - table.parentElement!.clientWidth,
          );
        expect(overflow, name + ' at ' + width).toBeLessThanOrEqual(1);
      }
      await changes.scrollIntoViewIfNeeded();
      const dock = page.getByRole('navigation', { name: 'Mobile navigation' });
      const edge = (await dock.boundingBox())!.y;
      expect(
        await changes.evaluate((el) => el.getBoundingClientRect().bottom),
      ).toBeLessThanOrEqual(edge + 1);
      for (const cell of await result
        .getByRole('cell', { name: 'BattleMech', exact: true })
        .all()) {
        expect
          .soft(
            await cell.evaluate((node) => {
              const range = document.createRange();
              range.selectNodeContents(node);
              return range.getClientRects().length;
            }),
            'unit type stays readable at ' + width,
          )
          .toBe(1);
      }
      if (width === 320) await capture(page, info, 'atlas-320-expanded');
    }
    await changes.click();
    await page.setViewportSize({ width: 320, height: 568 });
    await pickers.locator('summary').press('Enter');
    const stock = pickers.getByRole('button', { name: 'Stock', exact: true });
    await stock.click();
    await expect(stock).toHaveAttribute('aria-pressed', 'false');
    await expect(
      pickers.getByRole('button', { name: 'Original', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(result).toContainText('Recorded original');
    const search = page.waitForResponse(
      (response) =>
        response
          .url()
          .includes(
            '/api/catalog?includeBV=false&search=atlas&family=battlemechs',
          ),
      { timeout: 60_000 },
    );
    await pickers
      .getByRole('textbox', { name: 'Search Stock Units' })
      .fill('atlas');
    expect((await search).ok()).toBe(true);
    await expect(pickers.getByRole('listitem').first()).toBeVisible();
    await expectContentFits(main);
    await expectTouchTargets(pickers);
    await capture(page, info, 'atlas-320-pickers');
    await pickers.locator('summary').click();
    await verifyAtlasComparison(page);
    const restoreText = await enlargeText(page);
    await main.evaluate((el) => (el.scrollTop = 0));
    await capture(page, info, 'atlas-320-large-type');
    const dock = page.getByRole('navigation', { name: 'Mobile navigation' });
    await expectContentFits(dock);
    await expectTouchTargets(dock);
    const crowding = await dock.getByRole('link').evaluateAll((links) =>
      links
        .filter((link) => {
          const icon = link.querySelector('svg')!;
          const label = link.querySelector('span')!;
          return (
            icon.getBoundingClientRect().bottom >
            label.getBoundingClientRect().top
          );
        })
        .map((link) => link.textContent),
    );
    expect(crowding, 'icons stay clear of the navigation labels').toEqual([]);
    await expectContentFits(main);
    await all.click();
    await expectContentFits(main);
    await capture(page, info, 'atlas-large-table');
    await pickers.locator('summary').click();
    await expectContentFits(main);
    await expectTouchTargets(pickers);
    await restoreText();
    await page.setViewportSize({ width: 390, height: 844 });
    const copy = await importDesign(page, file, ids, variant + 'R');
    expect(copy).not.toBe(saved.id);
    expect(await savedRevision(page, saved)).toEqual(original);
    const imported = await request.get('/api/units/custom/' + copy);
    expect(imported.ok()).toBe(true);
    expect(await imported.json()).toMatchObject({
      currentVersion: 1,
      variant: variant + 'R',
      parsedData: {
        armor: {
          allocation: { LEFT_ARM: CUSTOM_LEFT_ARM, RIGHT_ARM: STOCK.arm },
        },
      },
    });
  } finally {
    for (const id of ids) await request.delete('/api/units/custom/' + id);
  }
});

test('a vehicle BLK opens on a phone and remains separate from Solo enrollment @customizer', async ({
  page,
  request,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const ids: string[] = [];
  try {
    const vehicle = imports.rows.find((row) =>
      row.path.endsWith('Scorpion Light Tank.blk'),
    )!;
    const id = await importDesign(
      page,
      {
        name: 'Scorpion.blk',
        buffer: Buffer.from(vehicle.base64, 'base64'),
        mimeType: 'text/plain',
      },
      ids,
    );
    await page.goto('/units/' + id);
    const solo = page.getByRole('listitem', { name: 'Solo Campaign' });
    await expect(
      page
        .getByRole('listitem', { name: 'Combat', exact: true })
        .getByText('Eligible', { exact: true }),
    ).toBeVisible();
    await expect(solo.getByText('Not Eligible', { exact: true })).toBeVisible();
    await expect(solo.locator('[data-next-step]')).not.toBeEmpty();
    await expect(solo).not.toContainText('Quick Game');
    await expect(
      page.getByRole('listitem', { name: 'Combat', exact: true }),
    ).not.toContainText('Quick Game');
    await capture(page, info, 'vehicle-saved');
    await expectContentFits(page.getByTestId('unit-design-downloads'));
    await expectContentFits(solo);
    const file = await download(page, 'BLK');
    expect(file.buffer.toString()).toContain('Scorpion Light Tank');
    const copy = await importDesign(page, file, ids, 'Reimported');
    expect(copy).not.toBe(id);
    const record = await request.get('/api/units/custom/' + copy);
    expect(await record.json()).toMatchObject({
      chassis: 'Scorpion Light Tank',
      variant: 'Reimported',
      currentVersion: 1,
    });
  } finally {
    for (const id of ids) await request.delete('/api/units/custom/' + id);
  }
});

test('a fighter construction issue leads to the armor control and clears after correction @customizer', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/compendium/units/shilone-sl-17?family=aerospace');
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await expect(page).toHaveURL(/\/customizer\/[0-9a-f-]+\//, {
    timeout: 60_000,
  });
  await page.getByRole('tab', { name: /^Armor\b/ }).click();
  const tonnage = page.getByTestId('aerospace-armor-tonnage-input');
  const original = await tonnage.inputValue();
  await tonnage.fill('1');
  await tonnage.press('Tab');
  await page.getByRole('tab', { name: /^Structure\b/ }).click();
  const trigger = page.getByRole('button', {
    name: /Review aerospace checks/i,
  });
  await trigger.click();
  const correction = page.getByRole('button', {
    name: 'Go to Armor: Armor Tonnage',
  });
  await expect(correction).toBeVisible();
  await capture(page, info, 'fighter-correction');
  await correction.click();
  await expect(tonnage).toBeFocused();
  await tonnage.fill(original);
  await tonnage.press('Tab');
  await trigger.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(correction).toHaveCount(0);
});
