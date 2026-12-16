import { test, expect, type Page } from '@playwright/test';

import {
  expectQuickSheet,
  expectPreviewControlsFit,
  openPaperView,
  openPrintOptions,
} from './helpers/recordSheetViews';

async function loadAtlas(page: Page) {
  await page.goto('/customizer');
  await page.getByRole('button', { name: 'Load from Library' }).click();
  await page
    .getByPlaceholder('Search by chassis or variant...')
    .fill('Atlas AS7-D');
  await page.getByText('AS7-D', { exact: true }).click();
  await page.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page
    .getByText('Unit "Atlas AS7-D" loaded', { exact: true })
    .waitFor({ state: 'hidden' });
}

async function expectFittedPreview(page: Page) {
  const phone = page.viewportSize()!.width < 640;
  if (phone) {
    const quick = await expectQuickSheet(page);
    await expect(quick.getByRole('heading', { level: 2 })).toHaveText(
      'Atlas AS7-D',
    );
    await expect(quick).toContainText('304');
    await expect(quick).toContainText('152');
    await openPaperView(page);
  }
  await expect(
    page.getByRole('button', { name: 'Download PDF', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  if (!phone)
    await expect(
      page.getByRole('button', { name: 'Print', exact: true }),
    ).toBeInViewport({ ratio: 1 });
  const canvas = page.locator('.record-sheet-preview canvas');
  await expect
    .poll(
      () =>
        canvas.evaluate((element) => {
          const sheet = element as HTMLCanvasElement;
          const ctx = sheet.getContext('2d');
          if (!ctx) return 0;
          const { data } = ctx.getImageData(0, 0, sheet.width, sheet.height);
          let ink = 0;
          for (let i = 0; i < data.length; i += 64) {
            if (
              data[i + 3] > 0 &&
              data[i] < 100 &&
              data[i + 1] < 100 &&
              data[i + 2] < 100
            )
              ink++;
          }
          return ink;
        }),
      { timeout: 20000 },
    )
    .toBeGreaterThan(100);
  const controls = page.getByRole('group', {
    name: 'Record sheet zoom controls',
  });
  await expect(controls).toBeInViewport({ ratio: 1 });
  // Paper opens fitted to the available width, with the mode announced at all sizes.
  const zoomButton = controls.getByRole('button', {
    name: 'Zoom options',
    exact: true,
  });
  await expect(zoomButton).toHaveAccessibleDescription(/^Fit Width, \d+%$/);
  if (phone) await expect(zoomButton.getByTestId('zoom-mode-tag')).toBeHidden();
  else
    await expect(zoomButton.getByTestId('zoom-mode-tag')).toHaveText('Fit ·');
  await expect(page.getByLabel('Current zoom', { exact: true })).toHaveText(
    /^\d+%$/,
  );
  const pageCount = page
    .locator('.preview-toolbar')
    .getByText('1 page', { exact: true });
  if (phone) await expect(pageCount).toBeHidden();
  else await expect(pageCount).toBeVisible();
  const paper = (await canvas.boundingBox())!;
  const toolbar = (await controls.boundingBox())!;
  const viewport = page.viewportSize()!;
  // Every screen opens fit-width: the sheet is as wide as the viewer allows
  // (capped at 920px), fully inside the viewport horizontally, and starts
  // below the toolbar that holds the zoom controls.
  expect(paper.x).toBeGreaterThanOrEqual(0);
  expect(paper.x + paper.width).toBeLessThanOrEqual(viewport.width);
  expect(paper.width).toBeLessThanOrEqual(921);
  expect(paper.y).toBeGreaterThanOrEqual(toolbar.y + toolbar.height);
  if (viewport.width < 640) {
    await expect(
      page.getByRole('region', { name: 'Unit status' }),
    ).toBeHidden();
    const statusRegion = page.getByTestId('customizer-section-bar');
    const selector = (await statusRegion
      .getByRole('button', { name: /^Section:/ })
      .boundingBox())!;
    const buildStatus = statusRegion.locator('[data-build-status]');
    const statusBox = (await buildStatus.boundingBox())!;
    expect(statusBox.x).toBeGreaterThanOrEqual(selector.x + selector.width - 1);
    expect(statusBox.height).toBe(44);
    expect(statusBox.x + statusBox.width).toBeLessThanOrEqual(viewport.width);
    expect((await statusRegion.boundingBox())!.height).toBe(48);
    await expect(buildStatus).toHaveCSS('font-size', '13px');
    expect(paper.width).toBeGreaterThanOrEqual(viewport.width - 24);
    await expect(page.getByTestId('preview-sheet-footer')).toHaveCount(0);
    await expect(
      page.getByText('Scroll for the rest of the sheet'),
    ).toHaveCount(0);
    await openPrintOptions(page);
    await expect(
      page.getByRole('button', { name: 'Print', exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Print and paper options' }),
    ).toBeFocused();
    await expectPreviewControlsFit(page);
    // Download keeps a short visible "PDF" beside its icon.
    await expect(
      page
        .getByRole('button', { name: 'Download PDF', exact: true })
        .getByText('PDF', { exact: true }),
    ).toBeVisible();
  }
  if (viewport.width >= 640) {
    // Readable on desktop, not a 600px sheet between wide gutters.
    expect(paper.width).toBeGreaterThan(800);
    const toolbarRow = page.locator('.preview-toolbar');
    // The toolbar panel is centred on the sheet's axis at its width.
    const panel = (await toolbarRow.boundingBox())!;
    expect(Math.abs(panel.x - paper.x)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(panel.x + panel.width - (paper.x + paper.width)),
    ).toBeLessThanOrEqual(2);
    await expect(
      toolbarRow.getByLabel('Paper Size', { exact: true }),
    ).toBeVisible();
    await expect(controls).toBeInViewport({ ratio: 1 });
    expect(
      await toolbarRow
        .getByRole('group', { name: 'Record sheet zoom controls' })
        .count(),
    ).toBe(1);
  }
}

const tabs = [
  'Overview',
  'Structure',
  'Armor',
  'Equipment',
  'Critical Slots',
  'Fluff',
  'Preview',
];

test('all workbench surfaces retain a stable sidebar and explicit wide mode @customizer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadAtlas(page);
  const loadout = page.getByLabel('Unit loadout', { exact: true });
  for (const label of tabs) {
    const tab = page.getByRole('tab', { name: label, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toBeVisible();
    await expect(loadout).toBeVisible();
    expect(Math.round((await loadout.boundingBox())!.width)).toBe(240);
    await page.waitForTimeout(200);
    if (label === 'Preview') await expectFittedPreview(page);
    await page.screenshot({
      path: testInfo.outputPath(
        `${label.toLowerCase().replaceAll(' ', '-')}-desktop.png`,
      ),
    });
  }
  const wide = page.getByRole('button', {
    name: 'Hide Loadout Panel',
    exact: true,
  });
  await wide.click();
  await expect(wide).toHaveAttribute('aria-pressed', 'true');
  await expect(loadout).not.toBeVisible();
  await page.getByRole('tab', { name: 'Structure', exact: true }).click();
  await expect(wide).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(wide).toHaveAttribute('aria-pressed', 'true');
  await wide.click();
  await expect(loadout).toBeVisible();
  await page
    .getByRole('button', { name: 'Collapse loadout', exact: true })
    .click();
  await page.getByRole('tab', { name: 'Armor', exact: true }).click();
  await expect(
    page.getByRole('button', { name: /^Expand loadout with/ }),
  ).toBeVisible();
});

test('mobile keeps identity and tab navigation available across all surfaces @customizer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    localStorage.setItem('mekstation:customizer-wide-workspace', 'true'),
  );
  await loadAtlas(page);
  const mobileLoadout = page.getByRole('button', {
    name: 'Expand loadout',
    exact: true,
  });
  await expect(mobileLoadout).toBeInViewport({ ratio: 1 });
  await mobileLoadout.click({ timeout: 5000 });
  await page
    .getByRole('button', { name: 'Close loadout', exact: true })
    .click();
  for (const label of tabs) {
    const selector = page.getByRole('button', { name: /^Section:/ });
    await selector.click();
    const tab = page.getByRole('tab', { name: label, exact: true });
    await tab.click();
    await expect(selector).toHaveAccessibleName(
      `Section: ${label}, ${tabs.indexOf(label) + 1} of 7`,
    );
    await expect(selector).toHaveAttribute('aria-expanded', 'false');
    await expect(selector).toBeFocused();
    for (const readout of [
      page.getByRole('region', { name: 'Unit status', exact: true }),
      page.getByRole('group', { name: 'Capacity', exact: true }),
    ])
      await expect(readout).toBeVisible({ visible: label !== 'Preview' });
    await expect(
      page.getByRole('button', {
        name: 'Save active unit to library',
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.waitForTimeout(200);
    if (label === 'Preview') await expectFittedPreview(page);
    await page.screenshot({
      path: testInfo.outputPath(
        `${label.toLowerCase().replaceAll(' ', '-')}-mobile.png`,
      ),
    });
  }
});
