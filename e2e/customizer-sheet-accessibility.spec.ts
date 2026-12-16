/**
 * Phone Build Status and Quick Sheet stay usable at 200% text size and from
 * the keyboard. Uses a canonical unit only; nothing is saved.
 * @spec openspec/specs/customizer-responsive-layout/spec.md
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

import { tabTo } from './helpers/keyboardNavigation';
import {
  expectPreviewControlsFit,
  expectQuickSheet,
  openCanonicalSheetUnit,
  openPaperView,
  openPrintOptions,
} from './helpers/recordSheetViews';

test.use({ serviceWorkers: 'block' });
test.setTimeout(120_000);
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
  );
});

const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
];

/** Local axe-core, scoped to one surface so unrelated page chrome is not judged here. */
async function expectNoAxeViolations(page: Page, scope: Locator) {
  if (!(await page.evaluate(() => 'axe' in window)))
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  const violations = await scope.evaluate(async (element, tags) => {
    const axe = (
      window as typeof window & {
        axe: {
          run(
            context: Element,
            options: { runOnly: { type: string; values: string[] } },
          ): Promise<{ violations: { id: string; nodes: unknown[] }[] }>;
        };
      }
    ).axe;
    const result = await axe.run(element, {
      runOnly: { type: 'tag', values: tags },
    });
    return result.violations.map((v) => `${v.id} (${v.nodes.length})`);
  }, WCAG_TAGS);
  expect(violations).toEqual([]);
}

async function fontSize(target: Locator) {
  return target.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
}

/** Browser text-size setting: the root font size doubles and rem text follows. */
async function doubleTextSize(page: Page, probes: Locator[]) {
  const before = await Promise.all(probes.map(fontSize));
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  for (const [index, probe] of probes.entries())
    await expect
      .poll(() => fontSize(probe))
      .toBeGreaterThanOrEqual(before[index] * 1.9);
}

async function expectNoPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

/** Every visible control in the surface is at least 44 px and fully on screen. */
async function expectTouchTargets(surface: Locator) {
  const failures = await surface.evaluate((root) =>
    Array.from(
      root.querySelectorAll<HTMLElement>(
        'button, a[href], select, input, summary',
      ),
    )
      .filter((node) => node.getClientRects().length)
      .flatMap((node) => {
        const box = node.getBoundingClientRect();
        const name = node.getAttribute('aria-label') ?? node.textContent;
        return box.width < 43.5 ||
          box.height < 43.5 ||
          box.left < -0.5 ||
          box.right > innerWidth + 0.5
          ? [`${name}: ${box.width} × ${box.height} at ${box.left}`]
          : [];
      }),
  );
  expect(failures).toEqual([]);
}

async function expectPhoneActions(page: Page) {
  const toolbar = page.locator('.preview-toolbar');
  const pdf = (await toolbar
    .getByRole('button', { name: 'Download PDF' })
    .boundingBox())!;
  const options = (await toolbar
    .getByRole('button', { name: 'Print and paper options' })
    .boundingBox())!;
  expect(
    Math.abs(pdf.y - options.y),
    'PDF and print options share a row',
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(pdf.height - options.height),
    'Export buttons have the same height',
  ).toBeLessThanOrEqual(1);
  expect(pdf.height).toBeLessThanOrEqual(46);
}

async function expectCommandsReachable(page: Page) {
  const commands = page.getByTestId('customizer-command-header');
  const collisions = await commands.evaluate((root) => {
    const controls = Array.from(
      root.querySelectorAll<HTMLElement>('button'),
    ).filter((button) => button.getClientRects().length);
    return controls.flatMap((button, index) => {
      const bounds = button.getBoundingClientRect();
      const name = button.getAttribute('aria-label') ?? button.textContent;
      const badCenter = !button.contains(
        document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        ),
      );
      const overlap = controls.slice(index + 1).some((peer) => {
        const other = peer.getBoundingClientRect();
        return (
          Math.min(bounds.right, other.right) >
            Math.max(bounds.left, other.left) + 0.5 &&
          Math.min(bounds.bottom, other.bottom) >
            Math.max(bounds.top, other.top) + 0.5
        );
      });
      return badCenter || overlap ? [name] : [];
    });
  });
  expect(collisions).toEqual([]);
  await expectTouchTargets(commands);
}

async function openPhonePreview(page: Page) {
  await openCanonicalSheetUnit(page, 'Atlas', 'AS7-D');
  await page.getByRole('button', { name: /^Section:/ }).click();
  await page
    .getByRole('tablist', { name: 'Unit configuration tabs' })
    .getByRole('tab', { name: 'Preview', exact: true })
    .click();
  return expectQuickSheet(page);
}

for (const viewport of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
]) {
  test.describe(`phone sheet accessibility ${viewport.width}px`, () => {
    test.use({ viewport });

    test('Quick Sheet, Paper and Build Status hold at 200% text @customizer', async ({
      page,
    }, info) => {
      const quick = await openPhonePreview(page);
      const header = page.getByTestId('customizer-section-bar');
      const review = header.getByRole('button', { name: /Review issues/ });
      await expect(review).toBeVisible();

      await doubleTextSize(page, [
        quick.getByRole('heading', { level: 2 }),
        page.getByRole('radio', { name: 'Quick Sheet' }).locator('..'),
      ]);
      await expectCommandsReachable(page);
      await expect.poll(() => fontSize(review)).toBeGreaterThanOrEqual(24.7);
      await expectQuickSheet(page);
      await expectTouchTargets(header);
      const selector = header.getByRole('button', {
        name: /^Section: Preview,/,
      });
      const label = selector.getByText('Preview', { exact: true });
      await expect(label).toBeVisible();
      expect(
        await label.evaluate(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
        'Preview is readable in full',
      ).toBe(true);
      expect(
        await review.evaluate((node) =>
          [...node.querySelectorAll('span')].every(
            (span) => span.scrollWidth <= span.clientWidth + 1,
          ),
        ),
        'Whole status words or amount',
      ).toBe(true);
      await expectPhoneActions(page);
      const firstStats = await quick
        .locator(':scope > dl:first-of-type > div')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect().top),
        );
      expect(firstStats.length).toBeGreaterThan(1);
      expect(firstStats[1]).toBe(firstStats[0]);
      await expectNoPageOverflow(page);
      await expectNoAxeViolations(page, quick);
      await page.screenshot({
        path: info.outputPath(`quick-200-${viewport.width}.png`),
        animations: 'disabled',
      });

      // A cell can fit its column while still splitting a word across lines.
      // Inspect the actual text fragments in both the armor and equipment tables.
      const headings = quick.getByRole('columnheader');
      await expect(headings).toHaveCount(6);
      await quick
        .getByRole('heading', { name: 'Armor & Structure' })
        .evaluate((node) => node.scrollIntoView({ block: 'start' }));
      await page.screenshot({
        path: info.outputPath(`armor-200-${viewport.width}.png`),
        animations: 'disabled',
      });
      const splitWords = await headings.evaluateAll((cells) =>
        cells.flatMap((cell) => {
          const range = document.createRange();
          range.selectNodeContents(cell);
          const lines = new Set(
            Array.from(range.getClientRects(), (box) => Math.round(box.top)),
          );
          return lines.size > 1 ? [cell.textContent] : [];
        }),
      );
      expect(splitWords).toEqual([]);
      await quick.evaluate((node) => (node.scrollTop = 0));

      await openPaperView(page);
      await expectPreviewControlsFit(page);
      await expectPhoneActions(page);
      await expect(
        page.locator('.preview-toolbar').getByText('1 page'),
      ).toBeHidden();
      await expect(
        page.getByTestId('battlemech-record-sheet-canvas'),
      ).toBeInViewport({ ratio: 0.25 });
      await expectNoPageOverflow(page);
      await expectNoAxeViolations(page, page.locator('.preview-toolbar'));
      await page.screenshot({
        path: info.outputPath(`paper-200-${viewport.width}.png`),
        animations: 'disabled',
      });

      await openPrintOptions(page);
      const toolbar = page.locator('.preview-toolbar');
      await expect(
        toolbar.getByRole('combobox', { name: 'Paper Size' }),
      ).toBeInViewport({ ratio: 1 });
      await expect(toolbar.locator('label[for]')).toHaveText('Size');
      const size = toolbar.getByRole('combobox', { name: 'Paper Size' });
      await expect(size.locator('option:checked')).toHaveText('Letter');
      expect((await size.boundingBox())!.height).toBeLessThanOrEqual(46);
      await expectNoAxeViolations(page, toolbar);
      await page.screenshot({
        path: info.outputPath(`options-200-${viewport.width}.png`),
        animations: 'disabled',
      });
      await page.keyboard.press('Escape');
      await expect(toolbar.getByRole('combobox')).toBeHidden();

      await review.click();
      const dialog = page.getByRole('dialog', { name: /Build Status/ });
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(-0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5);
      expect(
        await dialog.evaluate(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ).toBe(true);
      await expectTouchTargets(dialog);
      const saveExplanation = dialog
        .getByTestId('unit-save-details')
        .getByText(/^Your changes are kept/);
      expect(await fontSize(saveExplanation)).toBeGreaterThanOrEqual(24.7);
      await expect
        .poll(() => fontSize(dialog.locator('[data-validation-fix]').first()))
        .toBeGreaterThanOrEqual(24.7);
      await expect(
        dialog.getByRole('button', { name: 'Go to Structure' }),
      ).toBeInViewport({ ratio: 1 });
      await expect(
        dialog.getByText('1 warning', { exact: true }),
      ).toBeVisible();
      await expect(dialog.getByText('31 heat, 20 dissipation')).toBeInViewport({
        ratio: 1,
      });
      const breakdown = dialog.locator('summary', {
        hasText: 'Heat breakdown',
      });
      await expect(breakdown).toBeInViewport({ ratio: 1 });
      const sources = dialog.getByText(/29 from weapons/);
      await expect(sources).toBeHidden();
      await expectNoPageOverflow(page);
      await expectNoAxeViolations(page, dialog);
      await page.screenshot({
        path: info.outputPath(`build-status-200-${viewport.width}.png`),
        animations: 'disabled',
      });
      await breakdown.focus();
      await page.keyboard.press('Enter');
      await expect(sources).toBeVisible();
      await expectNoPageOverflow(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    test('keyboard reaches and follows a Build Status correction @customizer', async ({
      page,
    }) => {
      await openPhonePreview(page);
      const review = page
        .getByTestId('customizer-section-bar')
        .getByRole('button', { name: /Review issues/ });
      await tabTo(page, review);
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: /Build Status/ });
      await expect(dialog).toBeVisible();
      const fix = dialog.locator('[data-validation-fix]').first();
      await expect(fix).toBeFocused();
      await expect(fix).toHaveAccessibleName(/^Go to /);
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden();
      // The phone picker closes when a section opens. Atlas's heat note
      // leads directly to the panel where heat sinks can be changed.
      await expect(
        page.getByRole('button', { name: /^Section: Structure,/ }),
      ).toBeVisible();
      await expect(
        page.getByRole('tabpanel', { name: 'Structure', exact: true }),
      ).toBeFocused();
      await expectNoPageOverflow(page);
    });
  });
}
