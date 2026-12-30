/** Compact guided battle controls and viewport checks.
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { expectContentFits, expectTouchTargets } from './compactLayout';
import { expectClearBoard } from './mobileBattle';

export const logButton = (page: Page): Locator =>
  page.getByRole('button', { name: /^Battle Log, step/ });
export const optionsButton = (page: Page): Locator =>
  page.getByRole('button', { name: 'Playback Options', exact: true });

/** Count the header, map controls, caption, playback and any open sheet.
 * The demo-clear-map grid cell alone cannot see tools drawn over it. */
export function expectGuideClear(page: Page, state: string): Promise<number> {
  return expectClearBoard(
    page,
    'Guided battle ' + state,
    page.getByTestId('guided-battle'),
  );
}

export async function closeTool(page: Page): Promise<void> {
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** The map can meet its area budget while a tool covers half a name.
 * Wait for the map's label measurement, including unselected neighbours. */
export async function expectGuidedNamesClear(
  tool: Locator,
  selectedUnit?: string,
): Promise<void> {
  if (selectedUnit) {
    await expect(
      tool
        .page()
        .locator(
          `[data-testid="tabletop-label"][data-unit-id="${selectedUnit}"] text`,
        ),
    ).toBeVisible();
  }
  await expect
    .poll(
      () =>
        tool.evaluate((el) => {
          const panel = el.getBoundingClientRect();
          return Array.from(
            document.querySelectorAll(
              '[data-testid="tabletop-label"] rect:not([role])',
            ),
          ).flatMap((tag) => {
            const name = tag.getBoundingClientRect();
            return Math.min(name.right, panel.right) -
              Math.max(name.left, panel.left) >
              1 &&
              Math.min(name.bottom, panel.bottom) -
                Math.max(name.top, panel.top) >
                1
              ? [tag.closest('[data-unit-id]')?.getAttribute('data-unit-id')]
              : [];
          });
        }),
      { message: 'Unit names clear the open map tool' },
    )
    .toEqual([]);
}

/** All actions occupy one column, even when labels differ and the active
 * row uses heavier type. Check every row, including those scrolled away. */
export async function expectActionColumn(log: Locator): Promise<void> {
  const rows = log.locator('[data-step-index]');
  const weapons = rows.locator('[data-log-weapon]');
  await expect(rows).toHaveCount(68);
  await expect(weapons).toHaveCount(34);
  await expect(rows.nth(15).locator('[data-log-weapon]')).toHaveText('AC/5');
  await expect(rows.nth(16).locator('[data-log-weapon]')).toHaveText('PPC');
  await expect(rows.nth(18).locator('[data-log-weapon]')).toHaveText('ML');
  const salvo = rows.filter({
    has: log.page().locator('[data-log-line] + [data-log-line]'),
  });
  await expect(salvo).toHaveCount(1);
  await expect(salvo.locator('[data-log-weapon]')).toHaveText(['ML', 'PPC']);
  const pair = await salvo.locator('[data-log-line]').evaluateAll((lines) =>
    lines.map((line) => {
      const { top, bottom } = line.getBoundingClientRect();
      return { top, bottom };
    }),
  );
  // Firefox can report the same shared edge 0.00012 CSS px apart when
  // measuring offscreen rows. Require adjacent lines to meet within 0.005 px.
  expect(pair[0].bottom).toBeCloseTo(pair[1].top, 2);
  const clippedWeapons = await weapons.evaluateAll((cells) =>
    cells
      .filter((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        const text = range.getBoundingClientRect();
        const row = cell.closest('[data-log-line]')!.getBoundingClientRect();
        const target =
          cell.previousElementSibling!.lastElementChild!.getBoundingClientRect();
        return (
          range.getClientRects().length !== 1 ||
          text.left < target.right ||
          text.right > row.right ||
          text.bottom > row.bottom ||
          text.top < row.top
        );
      })
      .map((cell) => cell.textContent),
  );
  expect(
    clippedWeapons,
    'one whole right-aligned weapon cell per attack',
  ).toEqual([]);
  const icons = rows.locator('svg[data-step-kind]');
  await expect(icons).toHaveCount(69);
  const layout = await icons.evaluateAll((nodes) => {
    const boxes = nodes.map((node) => node.getBoundingClientRect());
    const centres = boxes.map((box) => box.left + box.width / 2);
    return {
      drift: Math.max(...centres) - Math.min(...centres),
      smallest: Math.min(
        ...boxes.map((box) => Math.min(box.width, box.height)),
      ),
    };
  });
  expect(layout.drift, 'action column alignment').toBeLessThanOrEqual(1);
  expect(
    layout.smallest,
    'a full action icon in each compact row',
  ).toBeGreaterThanOrEqual(22);
  await expectSilverSwords(
    rows.locator('svg[data-icon-name="swords"]').first(),
  );
}

/** Normalize the actual theme color (including oklch) to sRGB, so missing
 * utility classes or default black SVG fills cannot pass the geometry test. */
async function expectSilverSwords(icon: Locator): Promise<void> {
  const blades = icon.locator('[data-silver-blade]');
  await expect(blades).toHaveCount(2);
  const colors = await blades.evaluateAll((paths) => {
    const context = document.createElement('canvas').getContext('2d')!;
    return paths.map((path) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = '#000';
      context.fillStyle = getComputedStyle(path).fill;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data);
    });
  });
  for (const [r, g, b, alpha] of colors) {
    expect(alpha).toBe(255);
    expect(Math.min(r, g, b), 'bright sword blades').toBeGreaterThan(170);
    expect(Math.max(r, g, b) - Math.min(r, g, b), 'silver blades').toBeLessThan(
      40,
    );
  }
}

/** The compact caption keeps both combatants and their losses on the first
 * line. The expanded attack name occupies the second line by itself. */
export async function expectLandingPair(scope: Locator): Promise<void> {
  const heading = scope.getByRole('heading', { level: 2 });
  const pair = heading.locator('[data-attack-pair]');
  const sword = pair.locator('[data-icon-name="swords"]');
  const names = pair.locator('[data-combatant]');
  const action = scope.getByText('Death From Above', { exact: true });
  await expect(names).toHaveCount(2);
  await expect(names.first()).toContainText('Halyard');
  await expect(names.last()).toContainText('Sorrel');
  await expect(sword).toBeVisible();
  await expectSilverSwords(sword);
  await expect(action).toBeVisible();
  await expect(heading).not.toContainText(/ uses |Death From Above/);
  const [source, icon, target, move] = await Promise.all(
    [names.first(), sword, names.last(), action].map(
      async (el) => (await el.boundingBox())!,
    ),
  );
  expect(source.x + source.width).toBeLessThanOrEqual(icon.x);
  expect(icon.x + icon.width).toBeLessThanOrEqual(target.x);
  for (const name of [source, target]) {
    expect(name.y).toBeLessThan(icon.y + icon.height / 2);
    expect(name.y + name.height).toBeGreaterThan(icon.y + icon.height / 2);
    expect(name.y + name.height).toBeLessThanOrEqual(move.y + 1);
  }
  const lines = await action.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getClientRects().length;
  });
  expect(lines).toBe(1);
}

/** The damage panel is a quick reference. An in-bounds box can still split a
 * name or an abbreviation into several meaningless fragments. */
export async function expectDamageFits(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog');
  const table = dialog.getByRole('table', { name: 'Damage by Location' });
  await expect(table).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole('region', { name: 'Current Action' }),
  ).toBeHidden();
  const map = page.getByTestId('demo-board');
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await expect(play).toBeInViewport({ ratio: 1 });
  const overlaps = await dialog.evaluate((panel) => {
    const rect = panel.getBoundingClientRect();
    return [
      ...document.querySelectorAll(
        '[data-testid=demo-clear-map], [data-testid=tabletop-mech], [data-demo-loss], [aria-label="Demo Playback"]',
      ),
    ].filter((node) => {
      const other = node.getBoundingClientRect();
      return (
        Math.min(other.right, rect.right) - Math.max(other.left, rect.left) >
          1 &&
        Math.min(other.bottom, rect.bottom) - Math.max(other.top, rect.top) > 1
      );
    }).length;
  });
  expect(overlaps, 'damage leaves the board and playback clear').toBe(0);
  await expect(map).toBeInViewport({ ratio: 1 });
  const { width, height } = page.viewportSize()!;
  if (width < 1024 || height < 600) await expectGuideClear(page, 'damage');
  await expectContentFits(dialog);
  expect(
    await splitWords(page),
    'whole words, locations, numbers and weapon names',
  ).toEqual([]);
  const bounds = (await dialog.boundingBox())!;
  if (height >= 460 && (await table.locator('tbody tr').count()) <= 2) {
    expect(
      bounds.height,
      'leave most of the board clear for one attack',
    ).toBeLessThanOrEqual(Math.min(height * 0.36, 190));
  }
}

export async function splitWords(page: Page): Promise<string[]> {
  return page.getByRole('dialog').evaluate((root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const words: string[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement?.closest('.sr-only')) continue;
      for (const token of (node.textContent ?? '').matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, token.index);
        range.setEnd(node, token.index + token[0].length);
        const lines = [...range.getClientRects()].filter((line) => line.width);
        if (lines.some((line) => line.top > lines[0].bottom - 1))
          words.push(token[0]);
      }
    }
    return words;
  });
}

export async function expectBoardFits(page: Page): Promise<void> {
  const surface = page.getByTestId('guided-battle');
  const board = page.getByTestId('demo-clear-map');
  const map = (await page.getByTestId('demo-board').boundingBox())!;
  expect(map.height).toBeGreaterThanOrEqual(page.viewportSize()!.height - 1);
  expect(map.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 1);
  await expect(board).toBeInViewport({ ratio: 1 });
  await expect(surface).toBeInViewport({ ratio: 1 });
  await expectGuideClear(page, 'with tools closed');
  const size = page.viewportSize()!;
  const area = (await board.boundingBox())!;
  if (size.width >= 560 && size.height < 600) {
    expect(area.width).toBeGreaterThanOrEqual(size.width * 0.56);
    expect(area.height).toBeGreaterThanOrEqual(size.height * 0.8);
  } else expect(area.height).toBeGreaterThanOrEqual(size.height * 0.45);
  const main = page.getByRole('main');
  await expectContentFits(main);
  expect(
    await main.evaluate((el) => el.scrollHeight - el.clientHeight),
    'board surface does not scroll',
  ).toBeLessThanOrEqual(1);
  await expectTouchTargets(surface);
  const covered = await surface.evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>('button,a,select'))
      .filter((el) => {
        if (!el.getClientRects().length) return false;
        const { x, y, width, height } = el.getBoundingClientRect();
        return (
          y < -0.5 ||
          y + height > innerHeight + 0.5 ||
          !el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
        );
      })
      .map((el) => el.getAttribute('aria-label') ?? el.textContent),
  );
  expect(covered, 'every visible control can be used').toEqual([]);
}

export async function expectContactLabels(page: Page): Promise<void> {
  const board = page.getByTestId('demo-board');
  const tags = board.locator('[data-demo-loss]');
  await expect(tags).toHaveCount(2);
  expect(await tags.allTextContents()).toEqual(
    expect.arrayContaining(['−11', '−17']),
  );
  const collisions = await board.evaluate((root) => {
    const boardBox = root.getBoundingClientRect();
    const obstacles = [
      ...root.querySelectorAll(
        '[data-testid=tabletop-label] rect,[data-testid=map-view-toggle]',
      ),
    ];
    const labels = [...root.querySelectorAll('[data-demo-loss]')];
    const issues: string[] = [];
    for (const label of labels) {
      const box = label.getBoundingClientRect();
      if (
        box.left < boardBox.left ||
        box.top < boardBox.top ||
        box.right > boardBox.right ||
        box.bottom > boardBox.bottom
      )
        issues.push(label.textContent + ' outside board');
      if (label.querySelector('text')!.getBoundingClientRect().height < 11)
        issues.push(label.textContent + ' too small');
      for (const other of [...obstacles, ...labels]) {
        if (other === label) continue;
        const b = other.getBoundingClientRect();
        if (
          Math.min(box.right, b.right) - Math.max(box.left, b.left) > 1 &&
          Math.min(box.bottom, b.bottom) - Math.max(box.top, b.top) > 1
        )
          issues.push(
            [
              label.textContent,
              other.parentElement?.textContent?.slice(0, 60),
              JSON.stringify(box),
              JSON.stringify(b),
            ].join(' / '),
          );
      }
    }
    return issues;
  });
  expect(collisions).toEqual([]);
}
