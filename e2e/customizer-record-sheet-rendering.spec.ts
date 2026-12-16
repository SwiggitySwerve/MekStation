import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { readFileSync, statSync, writeFileSync } from 'node:fs';

import {
  blockNextPopup,
  expectPrintedPaper,
  expectPrintWindowClosesAfterPrint,
  expectSinglePagePdf,
  failNextCanvasExport,
  holdNextPrint,
  installPrintHarness,
  printButton,
  printCaptures,
  printCount,
  printOnce,
} from './helpers/recordSheetPrintHarness';
import {
  expectPaintedSquadRings,
  expectQuickSheet,
  expectPreviewControlsFit,
  inspectSmallUnitPaper,
  openCanonicalSheetUnit,
  openPaperView,
  openPrintOptions,
} from './helpers/recordSheetViews';

test.use({ serviceWorkers: 'block' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker');
    const create = URL.createObjectURL.bind(URL);
    const captures: { text: string; pending: Promise<string> }[] = [];
    Object.defineProperty(window, '__recordSheetSvgCaptures', {
      configurable: true,
      get() {
        return captures;
      },
    });
    URL.createObjectURL = (object) => {
      const url = create(object);
      if (object instanceof Blob && /svg/i.test(object.type)) {
        const entry = {
          text: '',
          pending: object.text().then((text) => {
            entry.text = text;
            return text;
          }),
        };
        captures.push(entry);
      }
      return url;
    };
  });
});

const LETTER = {
  width: 612,
  height: 792,
  backingWidth: 2448,
  backingHeight: 3168,
};
const A4 = { width: 595, height: 842, backingWidth: 2380, backingHeight: 3368 };
const LETTER_RATIO = LETTER.width / LETTER.height;
const A4_RATIO = A4.width / A4.height;
/** jsPDF page boxes for the two supported formats, in points. */
const LETTER_PAGE_BOX = { width: 612, height: 792 };
const A4_PAGE_BOX = { width: 595.28, height: 841.89 };
const PAPERS = [
  ['letter', LETTER, LETTER_PAGE_BOX],
  ['a4', A4, A4_PAGE_BOX],
] as const;

async function loadAtlas(page: Page) {
  await loadCanonicalPreview(page, 'Atlas', 'AS7-D');
}

async function loadLocustBesideAtlas(page: Page) {
  await addCanonicalUnit(page, 'Locust', 'LCT-1V');
}

async function addCanonicalUnit(page: Page, chassis: string, variant: string) {
  await page
    .getByRole('button', { name: 'Add Unit (Ctrl+O)', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await dialog.getByRole('combobox').first().selectOption('canonical');
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill(`${chassis} ${variant}`);
  await dialog.getByText(variant, { exact: true }).click();
  await dialog.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect(
    page.getByRole('tab', { name: 'Preview', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Current zoom', { exact: true })).toBeVisible();
}

function previewCanvas(page: Page) {
  return page.getByTestId('battlemech-record-sheet-canvas');
}

function currentZoom(page: Page) {
  return page.getByLabel('Current zoom', { exact: true });
}

async function zoomPercent(page: Page) {
  const text = await currentZoom(page).innerText();
  const percentage = text.match(/(\d+)%$/);
  expect(percentage).not.toBeNull();
  return Number(percentage![1]);
}

async function waitTwoAnimationFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      }),
  );
}

async function afterViewportChange(page: Page) {
  await waitTwoAnimationFrames(page);
}

async function noDocumentOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

async function backingSize(page: Page) {
  return previewCanvas(page).evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    return { width: canvas.width, height: canvas.height };
  });
}

async function waitForBacking(
  page: Page,
  size: { backingWidth: number; backingHeight: number },
) {
  await expect
    .poll(async () => backingSize(page))
    .toEqual({ width: size.backingWidth, height: size.backingHeight });
}

async function paperRatio(page: Page) {
  const box = await previewCanvas(page).boundingBox();
  expect(box).not.toBeNull();
  return box!.width / box!.height;
}

async function fitWidthGeometry(page: Page, paperWidth: number) {
  return previewCanvas(page).evaluate((element, width) => {
    const canvas = element as HTMLCanvasElement;
    const viewport = canvas.parentElement;
    if (!viewport) throw new Error('missing scroll viewport');
    const style = getComputedStyle(viewport);
    const contentWidth =
      viewport.clientWidth -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight);
    // Fit modes cap the drawn sheet at 920px on very wide viewers.
    const expected = Math.min(contentWidth, width * 3, 920);
    return {
      cssWidth: canvas.getBoundingClientRect().width,
      expected,
    };
  }, paperWidth);
}

async function expectFitWidthCanvas(page: Page, paperWidth: number) {
  const { cssWidth, expected } = await fitWidthGeometry(page, paperWidth);
  expect(Math.abs(cssWidth - expected)).toBeLessThanOrEqual(2);
}

async function latestSheetSvg(page: Page) {
  return page.evaluate(async () => {
    const captures = (
      window as unknown as {
        __recordSheetSvgCaptures?: {
          text: string;
          pending: Promise<string>;
        }[];
      }
    ).__recordSheetSvgCaptures;
    if (!captures?.length) return '';
    const texts = await Promise.all(
      captures.map((entry) => entry.text || entry.pending),
    );
    for (let index = texts.length - 1; index >= 0; index -= 1) {
      if (/id=["']type["']/.test(texts[index])) return texts[index];
    }
    return texts[texts.length - 1] ?? '';
  });
}

function sheetTypeName(svg: string) {
  return svg.match(/id="type"[^>]*>([^<]*)</)?.[1]?.trim() ?? '';
}

async function expectSheetType(page: Page, name: string) {
  await expect
    .poll(async () => sheetTypeName(await latestSheetSvg(page)))
    .toBe(name);
}

function expectNonemptyPdf(filePath: string) {
  expect(statSync(filePath).size).toBeGreaterThan(0);
  expect(readFileSync(filePath).subarray(0, 4).toString('latin1')).toBe('%PDF');
}

async function downloadPdf(page: Page, dest: string) {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const download = await downloadPromise;
  await download.saveAs(dest);
  expect(await download.failure()).toBeNull();
  expectNonemptyPdf(dest);
  return download;
}

/** @spec openspec/specs/customizer-responsive-layout/spec.md */
test('phone Quick Sheet, Paper and print options fit without overlapping @customizer', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loadAtlas(page);
  for (const [width, height] of [
    [320, 568],
    [360, 740],
    [390, 844],
    [430, 932],
  ]) {
    await page.setViewportSize({ width, height });
    const sheet = await expectQuickSheet(page);
    await expect(sheet).toContainText('Atlas AS7-D');
    expect(
      await page
        .getByText('Unit "Atlas AS7-D" loaded', { exact: true })
        .isVisible(),
    ).toBe(false);
    await expect(sheet).toContainText('304');
    const header = page.getByTestId('customizer-section-bar');
    const review = header.getByRole('button', {
      name: /Review issues.*Runs 11 heat over dissipation/,
    });
    await expect(review).toBeVisible();
    await expect(review).toHaveText(/Runs Hot\s*\+11/);
    await expect(page.locator('[data-build-status]:visible')).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: /Review issues/ }),
    ).toHaveCount(1);
    await expect(
      page.getByRole('region', { name: 'Unit status' }),
    ).toBeHidden();
    await expect(page.getByTestId('unit-edit-status-slot')).toBeHidden();
    const selector = (await header
      .getByRole('button', { name: /^Section: Preview/ })
      .boundingBox())!;
    const button = (await review.boundingBox())!;
    expect(button.x).toBeGreaterThanOrEqual(selector.x + selector.width);
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    expect(
      await review.evaluate((node) =>
        Array.from(node.querySelectorAll('span')).every(
          (span) => span.scrollWidth <= span.clientWidth + 1,
        ),
      ),
    ).toBe(true);
    // Preview reclaims the space normally reserved for the editing tray.
    const box = (await sheet.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(height - 180);
    expect(box.y + box.height).toBeGreaterThanOrEqual(height - 1);
    await page.screenshot({
      path: info.outputPath(`atlas-quick-${width}.png`),
      animations: 'disabled',
    });
    await openPrintOptions(page);
    await openPaperView(page, width === 390);
    await expect(
      page.getByRole('combobox', { name: 'Paper Size' }),
    ).toBeHidden();
    await expect
      .poll(async () =>
        Math.abs(
          (await previewCanvas(page).boundingBox())!.width - (width - 16),
        ),
      )
      .toBeLessThanOrEqual(2);
    expect((await previewCanvas(page).boundingBox())!.y).toBeLessThanOrEqual(
      240,
    );
    await page.screenshot({
      path: info.outputPath(`atlas-paper-${width}.png`),
      animations: 'disabled',
    });
    await openPrintOptions(page);
    await expect(
      page.getByRole('button', { name: 'Print', exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await expectPreviewControlsFit(page);
    await page.getByRole('radio', { name: 'Quick Sheet' }).check();
    await expectQuickSheet(page);
  }
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(previewCanvas(page)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Quick Sheet' })).toHaveCount(0);
  await noDocumentOverflow(page);
});

test('preview zoom increments survive resize and fit width tracks until manual @customizer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadAtlas(page);
  await waitForBacking(page, LETTER);
  const before = await zoomPercent(page);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const afterIn = await zoomPercent(page);
  expect(afterIn).toBe(Math.min(before + 15, 300));
  await page.setViewportSize({ width: 1280, height: 900 });
  await afterViewportChange(page);
  expect(await zoomPercent(page)).toBe(afterIn);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const afterWait = await zoomPercent(page);
  expect(afterWait).toBe(Math.min(afterIn + 15, 300));
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  expect(await zoomPercent(page)).toBe(afterIn);
  await page.getByRole('button', { name: 'Zoom options', exact: true }).click();
  await page
    .getByRole('menuitemradio', { name: 'Fit Width', exact: true })
    .click();
  await waitTwoAnimationFrames(page);
  await expectFitWidthCanvas(page, LETTER.width);
  await page.setViewportSize({ width: 900, height: 800 });
  await afterViewportChange(page);
  await expectFitWidthCanvas(page, LETTER.width);
  const refit = await zoomPercent(page);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const manual = await zoomPercent(page);
  expect(manual).toBe(Math.min(refit + 15, 300));
  await page.setViewportSize({ width: 1200, height: 800 });
  await afterViewportChange(page);
  expect(await zoomPercent(page)).toBe(manual);
  const manualBox = await previewCanvas(page).boundingBox();
  expect(manualBox).not.toBeNull();
  expect(
    Math.abs(manualBox!.width - (LETTER.width * manual) / 100),
  ).toBeLessThanOrEqual(2);
  await expect(page.getByRole('combobox', { name: 'Paper Size' })).toHaveValue(
    'letter',
  );
  expect(await paperRatio(page)).toBeCloseTo(LETTER_RATIO, 2);
  await waitForBacking(page, LETTER);
  await page.getByRole('combobox', { name: 'Paper Size' }).selectOption('a4');
  await expect(page.getByRole('combobox', { name: 'Paper Size' })).toHaveValue(
    'a4',
  );
  await waitForBacking(page, A4);
  expect(await paperRatio(page)).toBeCloseTo(A4_RATIO, 2);
  await page
    .getByRole('combobox', { name: 'Paper Size' })
    .selectOption('letter');
  await waitForBacking(page, LETTER);
  expect(await paperRatio(page)).toBeCloseTo(LETTER_RATIO, 2);
  await noDocumentOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await afterViewportChange(page);
  await openPaperView(page);
  expect(await zoomPercent(page)).toBe(manual);
  await expect(page.getByLabel('Current zoom', { exact: true })).toBeVisible();
  await noDocumentOverflow(page);
});

test('preview shows the last requested unit and downloads nonempty Letter and A4 PDFs @customizer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadAtlas(page);
  await waitForBacking(page, LETTER);
  await expectSheetType(page, 'Atlas AS7-D');
  await page
    .getByRole('combobox', { name: 'Paper Size' })
    .selectOption('letter');
  const letterPath = testInfo.outputPath('atlas-letter.pdf');
  const letter = await downloadPdf(page, letterPath);
  expect(letter.suggestedFilename()).toMatch(/Atlas-AS7-D\.pdf$/i);
  await page.getByRole('combobox', { name: 'Paper Size' }).selectOption('a4');
  await waitForBacking(page, A4);
  expect(await paperRatio(page)).toBeCloseTo(A4_RATIO, 2);
  const a4Path = testInfo.outputPath('atlas-a4.pdf');
  const a4 = await downloadPdf(page, a4Path);
  expect(a4.suggestedFilename()).toMatch(/Atlas-AS7-D\.pdf$/i);
  await expectSheetType(page, 'Atlas AS7-D');
  await page
    .getByRole('combobox', { name: 'Paper Size' })
    .selectOption('letter');
  await waitForBacking(page, LETTER);
  await loadLocustBesideAtlas(page);
  await waitForBacking(page, LETTER);
  await expectSheetType(page, 'Locust LCT-1V');
  const locustPath = testInfo.outputPath('locust-letter.pdf');
  const locust = await downloadPdf(page, locustPath);
  expect(locust.suggestedFilename()).toMatch(/Locust-LCT-1V\.pdf$/i);
  await page.getByRole('tab', { name: 'Atlas AS7-D', exact: true }).click();
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect(page.getByLabel('Current zoom', { exact: true })).toBeVisible();
  await waitForBacking(page, LETTER);
  await expectSheetType(page, 'Atlas AS7-D');
  const atlasAgainPath = testInfo.outputPath('atlas-letter-after-switch.pdf');
  const atlasAgain = await downloadPdf(page, atlasAgainPath);
  expect(atlasAgain.suggestedFilename()).toMatch(/Atlas-AS7-D\.pdf$/i);
});

test('Print writes one current sheet into the reserved window at the selected paper @customizer', async ({
  page,
}) => {
  await installPrintHarness(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadAtlas(page);
  await waitForBacking(page, LETTER);
  await expectSheetType(page, 'Atlas AS7-D');

  const hold = await holdNextPrint(page);
  const popup = page.waitForEvent('popup');
  await printButton(page).click();
  try {
    await hold.waitForDrawing();
    expect((await popup).isClosed()).toBe(false);
    expect(await printCount(page)).toBe(0);
    await loadLocustBesideAtlas(page);
    await waitForBacking(page, LETTER);
    await expectSheetType(page, 'Locust LCT-1V');
  } finally {
    await hold.release();
  }
  await expect.poll(() => printCount(page)).toBe(1);
  const letterPrint = (await printCaptures(page))[0];
  expect(letterPrint.typeName).toBe('Atlas AS7-D');
  expectPrintedPaper(letterPrint, LETTER);
  await expectPrintWindowClosesAfterPrint(page);
  await expect(page.getByRole('combobox', { name: 'Paper Size' })).toHaveValue(
    'letter',
  );
  await expectSheetType(page, 'Locust LCT-1V');
  expect(await paperRatio(page)).toBeCloseTo(LETTER_RATIO, 2);
  await page.getByRole('tab', { name: 'Atlas AS7-D', exact: true }).click();
  await expectSheetType(page, 'Atlas AS7-D');
  await expect(page.getByRole('combobox', { name: 'Paper Size' })).toHaveValue(
    'letter',
  );

  await page.getByRole('combobox', { name: 'Paper Size' }).selectOption('a4');
  await waitForBacking(page, A4);
  const a4Print = await printOnce(page);
  expect(a4Print.typeName).toBe('Atlas AS7-D');
  expectPrintedPaper(a4Print, A4);
  await expectPrintWindowClosesAfterPrint(page);
  await expect(page.getByRole('combobox', { name: 'Paper Size' })).toHaveValue(
    'a4',
  );

  await page
    .getByRole('combobox', { name: 'Paper Size' })
    .selectOption('letter');
  await waitForBacking(page, LETTER);
  await page.getByRole('tab', { name: 'Locust LCT-1V', exact: true }).click();
  await expectSheetType(page, 'Locust LCT-1V');
  await expect(page.getByRole('combobox', { name: 'Paper Size' })).toHaveValue(
    'letter',
  );
  await waitForBacking(page, LETTER);
  const locustPrint = await printOnce(page);
  expect(locustPrint.typeName).toBe('Locust LCT-1V');
  expectPrintedPaper(locustPrint, LETTER);
  await expectPrintWindowClosesAfterPrint(page);
});

/** @spec openspec/specs/record-sheet-export/spec.md */
test('a listed armor pattern that cannot load offers a paper retry without losing the draft @customizer', async ({
  page,
}) => {
  let failed = 0;
  await page.route('**/biped_pips/Armor_CT_47_Humanoid.svg', async (route) => {
    failed++;
    await route.fulfill({ status: 503, body: '' });
  });
  await loadAtlas(page);
  await expect.poll(() => failed).toBeGreaterThan(0);
  const alert = page
    .getByRole('alert')
    .filter({ hasText: 'Could not load the armor diagram' });
  await expect(alert).toBeVisible();
  await expect(previewCanvas(page)).toBeHidden();
  await expect(page.locator('.preview-tab [role="alert"]')).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Download PDF' }),
  ).toBeDisabled();
  await expect(printButton(page)).toBeDisabled();
  await page.unroute('**/biped_pips/Armor_CT_47_Humanoid.svg');
  await alert.getByRole('button', { name: 'Retry paper preview' }).click();
  await waitForBacking(page, LETTER);
  await expect(previewCanvas(page)).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expectSheetType(page, 'Atlas AS7-D');
  expect(await latestSheetSvg(page)).toContain('id="pips_CT"');
  await expect(
    page.getByRole('button', { name: 'Download PDF' }),
  ).toBeEnabled();
  await expect(printButton(page)).toBeEnabled();
});

test('a missing local pattern loads a configured same-origin mirror and caches it for export @customizer', async ({
  page,
}, info) => {
  // The production policy forbids third-party connections. Use an allowed
  // mirror to exercise the asset service without disabling that policy.
  const sources: string[] = [];
  await page.route('**/config/mm-data-assets.json', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), cdnBase: '/test-mirror' },
    });
  });
  const name = 'Armor_CT_47_Humanoid.svg';
  await page.route('**/biped_pips/' + name, async (route) => {
    const { pathname } = new URL(route.request().url());
    sources.push(pathname);
    if (pathname.startsWith('/test-mirror/')) {
      await route.fulfill({
        path: 'public/record-sheets/biped_pips/' + name,
        contentType: 'image/svg+xml',
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    } else await route.fulfill({ status: 404, body: '' });
  });
  await loadAtlas(page);
  await waitForBacking(page, LETTER);
  await expectSheetType(page, 'Atlas AS7-D');
  expect(await latestSheetSvg(page)).toContain('id="pips_CT"');
  expect(sources[0]).toBe('/record-sheets/biped_pips/' + name);
  expect(
    sources.some(
      (path) =>
        path.startsWith('/test-mirror/MegaMek/mm-data@') &&
        path.endsWith('/biped_pips/' + name),
    ),
  ).toBe(true);
  const attempts = sources.length;
  const file = info.outputPath('atlas-backup.pdf');
  await downloadPdf(page, file);
  expectSinglePagePdf(file, LETTER_PAGE_BOX);
  expect(sources).toHaveLength(attempts);
});

test('a missing listed pattern can be replaced by drawing the whole sheet locally @customizer', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  await installPrintHarness(page);
  let requests = 0;
  await page.route('**/biped_pips/**', async (route) => {
    requests++;
    await route.fulfill({ status: 404, body: '' });
  });
  await loadAtlas(page);
  const alert = page.locator('.preview-tab [role="alert"]');
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText('Could not load the armor diagram.');
  await expect(printButton(page)).toBeDisabled();
  await alert.getByRole('button', { name: 'Draw dots' }).click();
  await expect(alert).toHaveCount(0);
  await waitForBacking(page, LETTER);
  expect(requests).toBeGreaterThan(0);
  let attempts = requests;
  await expectDrawingOnEveryPaper(
    page,
    info,
    'Atlas AS7-D',
    'Atlas-local',
    (drawing) =>
      expect(drawing).toMatchObject({
        armor: 304,
        structure: 152,
        head: 3,
        listed: 0,
        center: 47,
        rear: 14,
      }),
  );
  expect(requests).toBe(attempts);
  // Drawing is chosen per unit, so Pillager asks again before drawing its
  // stock 34-point arms and 42-point legs as the geometric limb pattern.
  await addCanonicalUnit(page, 'Pillager', 'PLG-3Z');
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText('Could not load the armor diagram.');
  await expect(printButton(page)).toBeDisabled();
  await alert.getByRole('button', { name: 'Draw dots' }).click();
  await expect(alert).toHaveCount(0);
  await expect(previewCanvas(page)).toBeVisible();
  attempts = requests;
  await expectDrawingOnEveryPaper(
    page,
    info,
    'Pillager PLG-3Z',
    'Pillager-local',
    (drawing) =>
      expectLimbPattern(drawing.limbs, {
        arm: 34,
        rails: [8, 9, 9, 8],
        lastRow: [1],
        legColumns: [14, 14, 14],
      }),
  );
  expect(requests).toBe(attempts);
  await page.unroute('**/biped_pips/**');
  await loadLocustBesideAtlas(page);
  await expectSheetType(page, 'Locust LCT-1V');
  expect(
    (await bipedDrawing(page, await latestSheetSvg(page))).listed,
  ).toBeGreaterThan(0);
});

test('a damaged listed pattern gives one explanation and no misleading retry @customizer', async ({
  page,
}) => {
  await page.route('**/biped_pips/Armor_CT_47_Humanoid.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1,1"/></svg>',
    }),
  );
  await loadAtlas(page);
  const alert = page.locator('.preview-tab [role="alert"]');
  await expect(alert).toHaveCount(1);
  await expect(alert).toContainText('The armor diagram is incomplete.');
  await expect(alert).not.toContainText(/retry|path|armorPips|HTTP/i);
  await expect(previewCanvas(page)).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Download PDF' }),
  ).toBeDisabled();
  await expect(printButton(page)).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = await expectQuickSheet(page);
  await expect(sheet).toContainText('Atlas AS7-D');
  await expect(alert).toHaveCount(0);
  await page.unroute('**/biped_pips/Armor_CT_47_Humanoid.svg');
  await openPaperView(page);
  await waitForBacking(page, LETTER);
  await expect(previewCanvas(page)).toBeVisible();
});

/** Read the drawing sent to a browser, including which head paths really remain visible. */
async function bipedDrawing(page: Page, markup: string) {
  return page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    if (doc.querySelector('parsererror'))
      throw new Error('Malformed record sheet');
    const visible = (selector: string) =>
      Array.from(doc.querySelectorAll(selector)).filter(
        (node) => !node.closest('[visibility="hidden"], [display="none"]'),
      );
    const count = (selector: string) => visible(selector).length;
    const dots = (location: string) =>
      visible(`#armorPips${location} circle.armor`).map((dot) =>
        ['cx', 'cy', 'r', 'stroke-width'].map((name) =>
          Number(dot.getAttribute(name)),
        ),
      );
    const label = (id: string) =>
      doc.getElementById(id)?.textContent?.replace(/\D/g, '');
    return {
      armor: count('#canonArmorPips path, circle.armor'),
      structure: count(
        '#canonStructurePips path, circle.structure, #isPipsHD path, #isPipsHD_SH path',
      ),
      center: count('#armorPipsCT circle.armor'),
      centerLabel: label('textArmor_CT'),
      rear: count('#pips_CT_R path, #armorPipsCTR circle.armor'),
      rearLabel: label('textArmor_CTR'),
      head: count(
        '#is_pips_HD path,#isPipsHD path,#isPipsHD_SH path,#isPipsHD circle.structure,#isPipsHD_SH circle.structure',
      ),
      alternateHead: count('#armorPipsHD_SH circle.armor'),
      listedRear: count('#pips_CT_R path'),
      listed: count('#canonArmorPips path, #canonStructurePips path'),
      /** Generated limb dots as [cx, cy, r, stroke-width], in document order. */
      limbs: { LA: dots('LA'), RA: dots('RA'), LL: dots('LL'), RL: dots('RL') },
    };
  }, markup);
}

type IBipedDrawing = Awaited<ReturnType<typeof bipedDrawing>>;

interface ILimbPattern {
  arm: number;
  /** Arm dots on each rail, left to right. */
  rails: number[];
  /** Rails used by the bottom arm row. */
  lastRow: number[];
  /** Dots in each leg column; their sum is the leg armor. */
  legColumns: number[];
}

/**
 * The four- and five-column arms share a continuous stagger through the
 * elbow. Both sides draw the same dots and the legs keep equal columns.
 */
function expectLimbPattern(
  limbs: IBipedDrawing['limbs'],
  expected: ILimbPattern,
) {
  const { LA, RA, LL, RL } = limbs;
  expect(LA).toHaveLength(expected.arm);
  expect(RA).toEqual(LA);
  expect(RL).toEqual(LL);
  const legColumns = [...new Set(LL.map(([x]) => x))];
  expect(legColumns.map((x) => LL.filter(([cx]) => cx === x).length)).toEqual(
    expected.legColumns,
  );
  const rail = (x: number) => Number(x.toFixed(6));
  const rails = [...new Set(LA.map(([x]) => rail(x)))].sort((a, b) => a - b);
  expect(rails.map((x) => LA.filter(([cx]) => rail(cx) === x).length)).toEqual(
    expected.rails,
  );
  const rows = [...new Set(LA.map(([, y]) => y))].map((y) =>
    LA.filter(([, cy]) => cy === y).map(([x]) => rails.indexOf(rail(x))),
  );
  const wide = rails.length === 5;
  expect(rows).toEqual(
    rows.map((_, index) =>
      index === 0
        ? wide
          ? [2, 4]
          : [2]
        : index === rows.length - 1
          ? expected.lastRow
          : index % 2
            ? [1, 3]
            : wide
              ? [0, 2, 4]
              : [0, 2],
    ),
  );
}

/** One drawing reaches Paper, the print window and the PDF on Letter and A4. */
async function expectDrawingOnEveryPaper(
  page: Page,
  info: TestInfo,
  name: string,
  key: string,
  check: (drawing: IBipedDrawing) => void,
) {
  for (const [format, paper, box] of PAPERS) {
    const file = `${key}-${format}`;
    await page
      .getByRole('combobox', { name: 'Paper Size' })
      .selectOption(format);
    await waitForBacking(page, paper);
    await expectSheetType(page, name);
    const svg = await latestSheetSvg(page);
    const preview = await bipedDrawing(page, svg);
    check(preview);
    writeFileSync(info.outputPath(`${file}.svg`), svg);
    const png = await previewCanvas(page).evaluate((el) =>
      (el as HTMLCanvasElement).toDataURL('image/png'),
    );
    writeFileSync(
      info.outputPath(`${file}.png`),
      Buffer.from(png.split(',')[1], 'base64'),
    );
    const popupReady = page.waitForEvent('popup');
    const printed = await printOnce(page);
    const popup = await popupReady;
    expectPrintedPaper(printed, paper);
    expect(printed.typeName).toBe(name);
    const printedSvg = await popup
      .locator('body > svg')
      .evaluate((el) => new XMLSerializer().serializeToString(el));
    expect(await bipedDrawing(page, printedSvg)).toEqual(preview);
    await expectPrintWindowClosesAfterPrint(page);
    await downloadPdf(page, info.outputPath(`${file}.pdf`));
    expectSinglePagePdf(info.outputPath(`${file}.pdf`), box);
    expect(await bipedDrawing(page, await latestSheetSvg(page))).toEqual(
      preview,
    );
  }
}

/** Set both arms' front armor through the Armor tab's location plates. */
async function editArmArmor(page: Page, from: number, to: number) {
  await page.getByRole('tab', { name: /^Armor\b/ }).click();
  for (const side of ['Left', 'Right']) {
    const plate = page.getByRole('button', {
      name: new RegExp(`^${side} Arm armor:`),
    });
    await plate.click();
    const editor = page.getByTestId('location-armor-editor');
    const input = editor.getByRole('spinbutton', { name: /front armor/i });
    await expect(input).toHaveValue(String(from));
    await input.fill(String(to));
    await expect(input).toHaveValue(String(to));
    await editor.getByRole('button', { name: 'Close editor' }).click();
    await expect(plate).toHaveAttribute(
      'aria-label',
      new RegExp(`^${side} Arm armor: ${to} of`),
    );
  }
}

// Armor allocations come from the two named stock files. Structure totals use
// MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 Mek.java:3202-3330.
for (const model of [
  {
    chassis: 'Pillager',
    variant: 'PLG-3Z',
    armor: 307,
    structure: 152,
    center: 52,
    rear: 10,
    head: 3,
  },
  {
    chassis: 'Orca',
    variant: 'OC-1X',
    armor: 576,
    structure: 298,
    center: 90,
    rear: 30,
    head: 4,
    limbs: {
      arm: 61,
      rails: [12, 12, 13, 12, 12],
      lastRow: [0, 2],
      legColumns: [20, 20, 20, 20],
    },
    // Editing both 61-point arms to 35 leaves 524 points and the odd-count
    // arm pattern beside the stock 80-point legs.
    edit: {
      from: 61,
      to: 35,
      armor: 524,
      limbs: {
        arm: 35,
        rails: [8, 9, 9, 9],
        lastRow: [1, 3],
        legColumns: [20, 20, 20, 20],
      },
    },
  },
]) {
  /** @spec openspec/specs/record-sheet-export/spec.md */
  test(`${model.chassis} generated dots agree on Paper, print and PDF on Letter and A4 @customizer`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await installPrintHarness(page);
    const patterns: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/record-sheets/biped_pips/'))
        patterns.push(request.url());
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loadCanonicalPreview(page, model.chassis, model.variant);
    const name = `${model.chassis} ${model.variant}`;
    const currentArmor = async () =>
      (await bipedDrawing(page, await latestSheetSvg(page))).armor;
    const checkDrawing = (key: string, armor: number, limbs?: ILimbPattern) =>
      expectDrawingOnEveryPaper(page, info, name, key, (preview) => {
        expect(preview).toMatchObject({
          armor,
          structure: model.structure,
          center: model.center,
          centerLabel: String(model.center),
          rear: model.rear,
          rearLabel: String(model.rear),
          head: model.head,
          alternateHead: model.head === 4 ? 12 : 0,
          listedRear: model.head === 4 ? 0 : model.rear,
        });
        if (model.head === 4) expect(preview.listed).toBe(0);
        if (limbs) expectLimbPattern(preview.limbs, limbs);
      });
    await checkDrawing(model.chassis, model.armor, model.limbs);
    if (model.edit) {
      await editArmArmor(page, model.edit.from, model.edit.to);
      await page.getByRole('tab', { name: 'Preview', exact: true }).click();
      // The earlier capture has the same type line, so wait for the edit.
      await expect.poll(currentArmor).toBe(model.edit.armor);
      await checkDrawing(
        `${model.chassis}-edit`,
        model.edit.armor,
        model.edit.limbs,
      );
    }
    if (model.head === 4) expect(patterns).toEqual([]);
    else {
      expect(
        patterns.some((path) => path.endsWith('Armor_CT_R_10_Humanoid.svg')),
      ).toBe(true);
      expect(
        patterns.some((path) => path.endsWith('Armor_CT_52_Humanoid.svg')),
      ).toBe(false);
    }
  });
}

test('a blocked print popup surfaces a recoverable error and Retry prints @customizer', async ({
  page,
}) => {
  await installPrintHarness(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadAtlas(page);
  await waitForBacking(page, LETTER);
  await expectSheetType(page, 'Atlas AS7-D');

  const before = await printCount(page);
  await blockNextPopup(page);
  await printButton(page).click();
  const alert = page
    .getByRole('alert')
    .filter({ hasText: 'Could not open print window' });
  await expect(alert).toBeVisible();
  expect(await printCount(page)).toBe(before);
  await expect(printButton(page)).toBeEnabled();

  const retry = page.getByRole('button', { name: 'Retry print', exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect.poll(async () => printCount(page)).toBe(before + 1);
  const captures = await printCaptures(page);
  const recovered = captures[captures.length - 1];
  expect(recovered.typeName).toBe('Atlas AS7-D');
  expectPrintedPaper(recovered, LETTER);
  await expect(alert).toBeHidden();
  await expectPrintWindowClosesAfterPrint(page);
});

test('a failed canvas export surfaces Retry and recovers to a one-page PDF @customizer', async ({
  page,
}, testInfo) => {
  await installPrintHarness(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await loadAtlas(page);
  await waitForBacking(page, LETTER);
  await expectSheetType(page, 'Atlas AS7-D');

  await failNextCanvasExport(page);
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const alert = page
    .getByRole('alert')
    .filter({ hasText: 'Could not create the PDF.' });
  await expect(alert).toBeVisible();

  await expect(alert).not.toContainText(/Tainted|SecurityError/);
  const retry = page.getByRole('button', {
    name: 'Retry PDF export',
    exact: true,
  });
  await expect(retry).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await retry.click();
  const download = await downloadPromise;
  const letterPath = testInfo.outputPath('atlas-letter-after-retry.pdf');
  await download.saveAs(letterPath);
  expect(await download.failure()).toBeNull();
  expect(download.suggestedFilename()).toMatch(/Atlas-AS7-D\.pdf$/i);
  expectNonemptyPdf(letterPath);
  expectSinglePagePdf(letterPath, LETTER_PAGE_BOX);
  await expect(alert).toBeHidden();

  await page.getByRole('combobox', { name: 'Paper Size' }).selectOption('a4');
  await waitForBacking(page, A4);
  const a4Path = testInfo.outputPath('atlas-a4-page-box.pdf');
  await downloadPdf(page, a4Path);
  expectSinglePagePdf(a4Path, A4_PAGE_BOX);
});

// Counts come from the named canonical squad and platoon, independent of the renderer.
// MegaMekLab 62bf1936, PrintBattleArmor.java:112-115,135-177 and PrintInfantry.java:102-109.
for (const model of [
  {
    chassis: 'Shedu Assault Battle Armor',
    variant: '(Capture Team)(Sqd6)',
    kind: 'battlearmor',
  },
  {
    chassis: 'AA Jump Infantry',
    variant: '292nd League Regulars',
    kind: 'infantry',
  },
]) {
  /** @spec openspec/specs/record-sheet-export/spec.md */
  test(`${model.chassis} prints visible positions and matches the phone on both papers @customizer`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await installPrintHarness(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await loadCanonicalPreview(page, model.chassis, model.variant);
    await page.setViewportSize({ width: 390, height: 844 });
    const quick = await expectQuickSheet(page);
    await expect(quick).toContainText(model.chassis);
    if (model.kind === 'battlearmor') {
      await expect(quick).toContainText('Type · Advanced');
      await expect(quick).toContainText('12 × Detachable Weapon Pack');
      await expect(quick).toContainText('Troopers 1–6 · Body · 2 each');
      await expect(quick).toContainText('CapabilitiesNone');
    } else {
      await expect(quick).toContainText('Troopers21');
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const canvas = page.getByTestId(model.kind + '-record-sheet-canvas');
    for (const [format, paper, box] of PAPERS) {
      const key = model.kind + '-' + format;
      await page
        .getByRole('combobox', { name: 'Paper Size' })
        .selectOption(format);
      await expect
        .poll(() =>
          canvas.evaluate((node: HTMLCanvasElement) => [
            node.width,
            node.height,
          ]),
        )
        .toEqual([paper.backingWidth, paper.backingHeight]);
      const markup = await latestSheetSvg(page);
      writeFileSync(info.outputPath(key + '.svg'), markup);
      const png = await canvas.evaluate((node: HTMLCanvasElement) =>
        node.toDataURL('image/png'),
      );
      writeFileSync(
        info.outputPath(key + '.png'),
        Buffer.from(png.split(',')[1], 'base64'),
      );
      const opened = page.waitForEvent('popup');
      expectPrintedPaper(await printOnce(page), paper);
      const popup = await opened;
      const ink = await inspectSmallUnitPaper(popup);
      if (model.kind === 'battlearmor') {
        expect(ink.armor).toBe('Advanced');
        expect(ink.squadFlags).toEqual([]);
        expect(ink.rows).toHaveLength(4);
        expect(ink.rows[2]).toContain('12Detachable Weapon PackT1–6 Body ×2');
        expect(ink.rows[3]).toContain('12Battle Armor TaserT1–6 DWP ×2');
        expect(ink.markers).toHaveLength(96);
        expect(ink.markers.filter((m) => m.trooper)).toHaveLength(6);
        await expectPaintedSquadRings(page, ink.markers);
      } else {
        const ids = (prefix: string, first: number, last: number) =>
          Array.from(
            { length: last - first + 1 },
            (_, i) => prefix + (i + first),
          ).sort();
        expect(ink.soldiers).toEqual(ids('soldier_', 1, 21));
        expect(ink.empty).toEqual(ids('no_soldier_', 22, 30));
        expect(ink.damage).toEqual(ids('damage_', 1, 21));
        expect(ink.overlays).toBe(0);
      }
      await expectPrintWindowClosesAfterPrint(page);
      const file = info.outputPath(key + '.pdf');
      await downloadPdf(page, file);
      expectSinglePagePdf(file, box);
    }
  });
}

test('Infantry preview shares zoom, fit modes, paper geometry and export @customizer', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/customizer');
  await page.getByRole('radio', { name: 'Infantry', exact: true }).check();
  await page.getByRole('button', { name: 'Create Unit', exact: true }).click();
  await page.getByRole('tab', { name: 'Overview', exact: true }).click();
  await page.locator('#nonMechChassis').fill('Roadmap Infantry');
  await page.locator('#nonMechModel').fill('Proof');
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect(page.getByTestId('infantry-preview-tab')).toBeVisible();
  await expect(currentZoom(page)).toBeVisible();
  const canvas = page.getByTestId('infantry-record-sheet-canvas');
  await expect(canvas).toBeVisible();
  await expectSheetType(page, 'Roadmap Infantry Proof');
  const before = await zoomPercent(page);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const manual = await zoomPercent(page);
  expect(manual).toBe(Math.min(before + 15, 300));
  await page.setViewportSize({ width: 1100, height: 850 });
  await afterViewportChange(page);
  expect(await zoomPercent(page)).toBe(manual);
  const paper = page.getByRole('combobox', {
    name: 'Paper Size',
    exact: true,
  });
  await paper.selectOption('a4');
  await expect
    .poll(() =>
      canvas.evaluate((node) => ({
        width: (node as HTMLCanvasElement).width,
        height: (node as HTMLCanvasElement).height,
      })),
    )
    .toEqual({ width: A4.backingWidth, height: A4.backingHeight });
  expect(await zoomPercent(page)).toBe(manual);
  const a4Box = await canvas.boundingBox();
  expect(a4Box!.width / a4Box!.height).toBeCloseTo(A4_RATIO, 2);
  await page.getByRole('button', { name: 'Zoom options', exact: true }).click();
  await page
    .getByRole('menuitemradio', { name: 'Fit Width', exact: true })
    .click();
  await waitTwoAnimationFrames(page);
  const fit = await zoomPercent(page);
  await page.setViewportSize({ width: 800, height: 850 });
  await expect.poll(() => zoomPercent(page)).toBeLessThan(fit);
  await page.getByRole('button', { name: 'Zoom options', exact: true }).click();
  await page
    .getByRole('menuitemradio', { name: 'Fit Page', exact: true })
    .click();
  await waitTwoAnimationFrames(page);
  await expect(canvas).toBeInViewport({ ratio: 0.95 });
  await expectSheetType(page, 'Roadmap Infantry Proof');
  const pdfPath = testInfo.outputPath('infantry-a4.pdf');
  const infantryPdf = await downloadPdf(page, pdfPath);
  expect(infantryPdf.suggestedFilename()).toBe('Roadmap-Infantry-Proof.pdf');
  expectSinglePagePdf(pdfPath, A4_PAGE_BOX);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const mobileManual = await zoomPercent(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await afterViewportChange(page);
  await openPaperView(page);
  expect(await zoomPercent(page)).toBe(mobileManual);
  await noDocumentOverflow(page);
});

/** The BV text as bound onto the rendered sheet SVG (`id="bv"`), not a store or projection value. */
async function renderedSheetBV(page: Page) {
  const svg = await latestSheetSvg(page);
  return page.evaluate(
    (text) =>
      new DOMParser()
        .parseFromString(text, 'image/svg+xml')
        .getElementById('bv')
        ?.textContent?.trim() ?? '',
    svg,
  );
}

async function loadCanonicalPreview(
  page: Page,
  chassis: string,
  variant: string,
) {
  await openCanonicalSheetUnit(page, chassis, variant);
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect(
    page.getByRole('tab', { name: 'Preview', exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Current zoom', { exact: true })).toBeVisible();
}

/** The BV the editor's status bar shows on this page (the "Battle Value" group of the unit status banner). */
async function statusBarBV(page: Page) {
  const text = await page
    .getByRole('group', { name: 'Battle Value' })
    .first()
    .innerText();
  return text.match(/([\d,]+)\s*$/)?.[1] ?? '';
}

// Masakari L printed 2,467 on the sheet (PreviewTab dropped bvContext) while the status bar and the
// Java reference say 3,695. The sheet reads the same projection input as the status bar now.
// Two assertions, both reported: (i) the invariant, the sheet prints what the status bar shows on the same
// page (it survives any future correct BV change); (ii) the oracle value, 3,695.
test('the rendered sheet prints the status-bar BV for Masakari L @customizer', async ({
  page,
}) => {
  await loadCanonicalPreview(page, 'Masakari', 'L');
  await expectSheetType(page, 'Masakari L');
  await expect.poll(() => renderedSheetBV(page)).toMatch(/^[1-9][\d,]*$/);
  await expect.poll(() => statusBarBV(page)).toMatch(/^[1-9][\d,]*$/);
  const sheet = await renderedSheetBV(page);
  const status = await statusBarBV(page);
  expect.soft(sheet, 'the sheet BV equals the status-bar BV').toBe(status);
  expect.soft(sheet, 'the sheet BV is the oracle value').toBe('3,695');
});
