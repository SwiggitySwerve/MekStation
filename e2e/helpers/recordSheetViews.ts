/** @spec openspec/specs/record-sheet-export/spec.md */
import { expect, type Locator, type Page } from '@playwright/test';

import { activate, tabTo } from './keyboardNavigation';

/** Include controls that share a row and labels that previously spilled out of the center button. */
export async function expectPreviewControlsFit(page: Page): Promise<void> {
  const toolbar = page.locator('.preview-toolbar');
  await expect(toolbar).toBeVisible();
  const issues = await toolbar.evaluate((bar) => {
    const failures: string[] = [];
    const buttons = Array.from(
      bar.querySelectorAll<HTMLElement>('button, select, input'),
    ).filter((node) => node.getClientRects().length);
    if (!buttons.length || bar.scrollWidth > bar.clientWidth + 1)
      failures.push('toolbar overflow or no controls');
    for (const [index, button] of buttons.entries()) {
      const bounds = button.getBoundingClientRect();
      const name =
        button.getAttribute('aria-label') ?? button.textContent ?? button.id;
      const hit = document.elementFromPoint(
        bounds.left + bounds.width / 2,
        bounds.top + bounds.height / 2,
      );
      if (!button.contains(hit)) failures.push(`${name} is obscured`);
      if (
        bounds.width < 43.5 ||
        bounds.height < 43.5 ||
        bounds.left < -0.5 ||
        bounds.right > innerWidth + 0.5
      )
        failures.push(
          `${name} not reachable at touch size (${bounds.width} × ${bounds.height})`,
        );
      for (const other of buttons.slice(index + 1)) {
        const peer = other.getBoundingClientRect();
        if (
          Math.min(bounds.right, peer.right) >
            Math.max(bounds.left, peer.left) + 0.5 &&
          Math.min(bounds.bottom, peer.bottom) >
            Math.max(bounds.top, peer.top) + 0.5
        )
          failures.push(
            `${name} overlaps ${other.getAttribute('aria-label') ?? other.textContent}`,
          );
      }
      for (const child of button.querySelectorAll('output, svg')) {
        const content = child.getBoundingClientRect();
        if (
          content.width &&
          (content.left < bounds.left - 1 || content.right > bounds.right + 1)
        )
          failures.push(`${name} clips its symbol or value`);
      }
    }
    if (document.documentElement.scrollWidth > innerWidth)
      failures.push('page overflows');
    return failures;
  });
  expect(issues).toEqual([]);
}

export async function expectQuickSheet(page: Page): Promise<Locator> {
  const quick = page.getByRole('region', { name: 'Quick Sheet' });
  await expect(quick).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Mobile navigation' }),
  ).toBeHidden();
  await expect(page.getByRole('main')).toHaveCSS('padding-bottom', '0px');
  await expect(
    page.getByRole('button', { name: 'Expand loadout', exact: true }),
  ).toBeHidden();
  await expect(page.getByRole('radio', { name: 'Quick Sheet' })).toBeChecked();
  await expect(quick.getByRole('heading', { level: 2 })).toBeInViewport({
    ratio: 1,
  });
  await expect(
    quick.locator('input, button, select, textarea, [contenteditable]'),
  ).toHaveCount(0);
  await expect(
    page.locator(
      '.preview-tab canvas, .preview-tab [data-testid="capital-record-sheet-pages"]',
    ),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Download PDF', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  expect(
    await quick.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
  ).toBe(true);
  await expectPreviewControlsFit(page);
  return quick;
}

export async function openPaperView(
  page: Page,
  keyboard = false,
): Promise<void> {
  if ((page.viewportSize()?.width ?? 0) >= 640) return;
  const quick = await expectQuickSheet(page);
  const paper = page.getByRole('radio', { name: 'Paper', exact: true });
  if (keyboard) {
    await tabTo(page, page.getByRole('radio', { name: 'Quick Sheet' }));
    await page.keyboard.press('ArrowRight');
  } else {
    await paper.check();
  }
  await expect(paper).toBeChecked();
  await expect(quick).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Zoom options' }),
  ).toBeVisible();
  await expectPreviewControlsFit(page);
}

export async function openPrintOptions(
  page: Page,
  keyboard = false,
): Promise<void> {
  if ((page.viewportSize()?.width ?? 0) >= 640) return;
  const trigger = page.getByRole('button', { name: 'Print and paper options' });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true')
    await activate(page, trigger, keyboard);
  await expect(
    page.getByRole('combobox', { name: 'Paper Size' }),
  ).toBeVisible();
  await expectPreviewControlsFit(page);
}

interface ISmallUnitPaper {
  readonly clipped: (string | null)[];
  readonly overlap: (string | null)[];
  readonly markers: {
    readonly x: number;
    readonly y: number;
    readonly radius: number;
    readonly trooper: boolean;
  }[];
  readonly rows: (string | null)[];
  readonly armor: string | null | undefined;
  readonly squadFlags: string[];
  readonly soldiers: string[];
  readonly empty: string[];
  readonly damage: string[];
  readonly overlays: number;
}

/**
 * Measure the actual print document after the browser has laid out its fonts.
 * Page sizes are in points, while rectangles here are CSS pixels.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
export async function inspectSmallUnitPaper(
  popup: Page,
): Promise<ISmallUnitPaper> {
  const root = popup.locator('body > svg');
  await expect(root).toHaveCount(1);
  const result = await root.evaluate(async (svg) => {
    await document.fonts.ready;
    const bounds = svg.getBoundingClientRect();
    const visible = (element: Element) =>
      getComputedStyle(element).visibility === 'visible' &&
      element.getBoundingClientRect().width > 0;
    const clipped = [...svg.querySelectorAll('text')]
      .filter((element) => {
        if (!element.textContent?.trim() || !visible(element)) return false;
        const box = element.getBoundingClientRect();
        return (
          box.left < bounds.left - 0.5 ||
          box.right > bounds.right + 0.5 ||
          box.top < bounds.top - 0.5 ||
          box.bottom > bounds.bottom + 0.5
        );
      })
      .map((element) => element.textContent);
    const rows = [...svg.querySelectorAll('#equipment-rows > g')];
    const overlap = rows
      .filter((row) => {
        const cells = [...row.querySelectorAll('text')]
          .filter(visible)
          .map((cell) => cell.getBoundingClientRect());
        return cells.some(
          (cell, index) =>
            index > 0 && cells[index - 1].right > cell.left + 0.5,
        );
      })
      .map((row) => row.textContent);
    const markers = [...svg.querySelectorAll('circle.ba-armor')]
      .filter(visible)
      .map((mark) => {
        const box = mark.getBoundingClientRect();
        return {
          x: (box.x + box.width / 2 - bounds.x) / bounds.width,
          y: (box.y + box.height / 2 - bounds.y) / bounds.height,
          radius: box.width / 2 / bounds.width,
          trooper:
            mark.parentElement?.querySelector('circle.ba-armor') === mark,
        };
      });
    const visibleIds = (selector: string) =>
      [...svg.querySelectorAll(selector)]
        .filter(visible)
        .map((element) => element.id)
        .sort();
    return {
      clipped,
      overlap,
      markers,
      rows: rows.map((row) => row.textContent),
      armor: svg.querySelector('#armorType')?.textContent,
      squadFlags: visibleIds(
        '#checkAP,#checkSwarm,#checkLeg,#checkMechanized,#movement_mode_2,#mp_2',
      ),
      soldiers: visibleIds('[id^="soldier_"]'),
      empty: visibleIds('[id^="no_soldier_"]'),
      damage: visibleIds('[id^="damage_"]'),
      overlays: svg.querySelectorAll('circle.platoon-trooper').length,
    };
  });
  expect(result.clipped).toEqual([]);
  expect(result.overlap).toEqual([]);
  return result;
}

/** Count the painted rims, including marks with white interiors on white paper. */
export async function expectPaintedSquadRings(
  page: Page,
  markers: ISmallUnitPaper['markers'],
): Promise<void> {
  const problems = await page
    .getByTestId('battlearmor-record-sheet-canvas')
    .evaluate((el, positions) => {
      const canvas = el as HTMLCanvasElement;
      const { width, height } = canvas;
      const pixels = canvas
        .getContext('2d')!
        .getImageData(0, 0, width, height).data;
      const light = (x: number, y: number) =>
        pixels[(Math.floor(y) * width + Math.floor(x)) * 4];
      const failures: number[] = [];
      positions.forEach((pos, i) => {
        const x = pos.x * width,
          y = pos.y * height,
          r = pos.radius * width;
        const darkCenter = light(x, y) < 128;
        const painted = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2].every(
          (angle) =>
            [-1, 0, 1].some(
              (d) =>
                light(
                  x + (r + d) * Math.cos(angle),
                  y + (r + d) * Math.sin(angle),
                ) < 128,
            ),
        );
        if (darkCenter !== pos.trooper || !painted) failures.push(i);
      });
      return failures;
    }, markers);
  expect(problems).toEqual([]);
}

export async function openCanonicalSheetUnit(
  page: Page,
  chassis: string,
  variant: string,
): Promise<void> {
  await page.goto('/customizer');
  await page.getByRole('button', { name: 'Load from Library' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await dialog.getByRole('combobox').first().selectOption('canonical');
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill(`${chassis} ${variant}`);
  // Match both cells exactly. The library also has named AS7-D variants.
  await dialog
    .getByRole('row')
    .filter({ has: page.getByText(chassis, { exact: true }) })
    .filter({ has: page.getByText(variant, { exact: true }) })
    .click();
  await dialog.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await expect(dialog).toBeHidden();
}
