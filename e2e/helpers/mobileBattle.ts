import { expect, type Locator, type Page } from '@playwright/test';

/** The real map clipped to the device, less the union of visible controls.
 * Include full tap targets and open panels except the read-only unit record.
 * Exclude map content (units, labels, lines of sight and hex markings). */
export function clearBoardPercent(root: Element): number {
  const map = root
    .querySelector('[data-testid="hex-map-container"]')
    ?.getBoundingClientRect();
  if (!map || !map.width || !map.height) throw new Error('No battle map');
  const left = Math.max(0, map.left),
    right = Math.min(innerWidth, map.right);
  const top = Math.max(0, map.top),
    bottom = Math.min(innerHeight, map.bottom);
  const selectors = [
    '[data-map-fit-inset]',
    '[data-map-label-inset]',
    '[data-camera-view]',
    '[data-battle-panel]',
    '[data-battle-window]:popover-open',
    'dialog[open]',
    '[data-testid="map-mark-key"]',
    '[data-testid="compact-round-bar"]',
    '[data-phone-menu]',
    '[data-testid="compact-panel"] > div',
    '[data-testid="minimap"]',
    '[aria-label="Initiative order"]',
    '[data-testid="facing-picker-overlay"]',
    '[data-testid="movement-budget-resolver-none"]',
    '[data-testid="movement-lock-in-summary"]',
    '[data-testid="compact-shot-results"] [role="region"]',
    '[data-testid="compact-controls"] [role="alert"]',
    '[data-testid="compact-controls"] [role="status"]',
    ':is(button, a[href], select, input, summary):not(svg *)',
  ];
  // A group is a transparent frame around parts that are painted one by one:
  // the map shows and takes taps between them. Count its parts, as the map
  // does when it moves the names (`controlParts` in fitInsets).
  const parts = (el: Element): Element[] =>
    [...el.children].flatMap((child) =>
      getComputedStyle(child).display === 'contents' ? parts(child) : [child],
    );
  const boxes = [
    ...root.querySelectorAll(selectors.join(',')),
    // Air orders, history, pause and rewind sit outside the map root.
    ...root.ownerDocument.querySelectorAll(
      'dialog[open]:has(> [data-air-order]), dialog[open][data-phone-log], [data-pause-window], [data-rewind-window]',
    ),
  ]
    .flatMap((el) =>
      el.getAttribute('data-map-label-inset') === 'group' ? parts(el) : [el],
    )
    .filter((el) => {
      // Exempt only the record itself and its contents. Other controls count
      // even where the record covers them.
      if (
        el.closest('[data-battle-panel="unit"][data-unit-record="read-only"]')
      )
        return false;
      if (
        !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      )
        return false;
      // The open pad is a cross: the map shows and takes taps in its corners
      // (`expectOpenPadCorners`). Its buttons are counted one by one.
      if (
        el.matches(
          '[data-pad], [data-testid="facing-picker-overlay"][data-turning="true"]',
        )
      )
        return false;
      // A modal or adjustment bubble paints above its parent's scrolling panel.
      if (el.matches(':popover-open, :modal')) return true;
      // A group has no covering panel box. Keep its parts and tap targets
      // even when display: contents puts them several levels below it.
      // Ordinary orders can extend a drawer outside the tab rail in portrait.
      const panel = el.closest<HTMLElement>(
        '[data-battle-panel], [data-phone-menu]',
      );
      return (
        !panel ||
        el === panel ||
        panel.dataset.mapLabelInset === 'group' ||
        (el.parentElement === panel && panel.dataset.battlePanel === 'orders')
      );
    })
    .map((el) => {
      const r = el.getBoundingClientRect();
      const box = {
        x: Math.max(left, r.left),
        y: Math.max(top, r.top),
        right: Math.min(right, r.right),
        bottom: Math.min(bottom, r.bottom),
      };
      if (el.matches(':popover-open, :modal')) return box;
      // A row that is scrolled out of its list covers nothing.
      for (
        let up = el.parentElement;
        up && up !== root;
        up = up.parentElement
      ) {
        const style = getComputedStyle(up);
        if (
          style.display === 'contents' ||
          !/auto|scroll/.test(style.overflowY)
        )
          continue;
        const list = up.getBoundingClientRect();
        box.x = Math.max(box.x, list.left);
        box.y = Math.max(box.y, list.top);
        box.right = Math.min(box.right, list.right);
        box.bottom = Math.min(box.bottom, list.bottom);
      }
      return box;
    })
    .filter((b) => b.x < b.right && b.y < b.bottom);
  const cuts = [...new Set(boxes.flatMap((b) => [b.x, b.right]))].sort(
    (a, b) => a - b,
  );
  let covered = 0;
  for (let i = 1; i < cuts.length; i++) {
    let cursor = top;
    const strip = boxes
      .filter((b) => b.x < cuts[i] && b.right > cuts[i - 1])
      .sort((a, b) => a.y - b.y);
    for (const b of strip) {
      covered +=
        (cuts[i] - cuts[i - 1]) * Math.max(0, b.bottom - Math.max(cursor, b.y));
      cursor = Math.max(cursor, b.bottom);
    }
  }
  return (
    (100 * ((right - left) * (bottom - top) - covered)) /
    (innerWidth * innerHeight)
  );
}

/** The empty corners of the open pad belong to the map. */
export async function expectOpenPadCorners(page: Page): Promise<void> {
  const blocked = await page
    .getByTestId('facing-picker-overlay')
    .evaluate((pad) => {
      const { left, top, right, bottom } = pad.getBoundingClientRect();
      const corners = [
        [left + 20, top + 20],
        [left + 20, bottom - 20],
        [right - 20, bottom - 20],
      ];
      return corners.filter(
        ([x, y]) =>
          !document
            .elementFromPoint(x, y)
            ?.closest('[data-testid="hex-map-container"]'),
      );
    });
  expect(blocked, 'Pad corners that keep a tap from the map').toEqual([]);
}

/** Opens or folds the directional pad. It starts open. On a phone it makes
 * room for an open panel, and opening it closes that panel. */
export async function showPad(page: Page, open = true): Promise<void> {
  const trigger = page.getByTestId('facing-picker-trigger');
  if ((await trigger.getAttribute('aria-expanded')) !== String(open))
    await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', String(open));
}

export async function expectClearBoard(
  page: Page,
  state: string,
  battle: Locator = page.locator('[data-phone-battle]'),
): Promise<number> {
  await expect(battle).toBeVisible();
  const percent = await battle.evaluate(clearBoardPercent);
  const { width, height } = page.viewportSize()!;
  // Soft, so one run names every size that falls short.
  expect
    .soft(percent, `${state} at ${width} × ${height}`)
    .toBeGreaterThanOrEqual(70);
  return percent;
}

/** The short landscape board cannot show every cost at once. A price at
 * the edge of the withdrawal menu must still be readable in full. */
export async function expectWholeMoveCosts(menu: Locator, crowded = false) {
  const prices = await menu.evaluate((panel) => {
    const box = panel.getBoundingClientRect();
    return [
      ...document.querySelectorAll('[data-movement-badge-mp-cost] > rect'),
    ]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .map((el) => {
        const r = el.getBoundingClientRect();
        const width = Math.min(r.right, box.right) - Math.max(r.left, box.left);
        const height =
          Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
        if (width <= 1 || height <= 1) return 'clear';
        if (width >= r.width - 1 && height >= r.height - 1) return 'covered';
        return 'cut';
      });
  });
  expect(prices).toContain('clear');
  expect(prices).not.toContain('cut');
  if (!crowded) expect(prices).not.toContain('covered');
}

/** The compositor opens at aiming for units with a fixed firing direction. */
export async function confirmFacing(page: Page): Promise<void> {
  const lock = page.getByTestId('lock-facing');
  const wheel = page.getByTestId('attack-weapon-palette');
  await expect(lock.or(wheel)).toBeVisible();
  if (await lock.isVisible()) await lock.click();
  await expect(wheel).toBeVisible();
}

export async function compareTargets(page: Page): Promise<Locator> {
  const rows = page.getByTestId('compact-targets');
  const target = page.getByTestId('attack-focused-target');
  const line = page.getByTestId('target-list-toggle');
  if (!(await rows.isVisible())) await line.or(target).click();
  await expect(rows).toBeVisible();
  return rows;
}

export async function showUnitActions(page: Page): Promise<Locator> {
  if (await page.locator('[data-phone-battle]').isVisible()) {
    if (!(await page.locator('[data-battle-panel="equipment"]').isVisible())) {
      const menu = page.getByTestId('compact-menu');
      if (
        (await menu.getAttribute('aria-expanded')) === 'true' &&
        !(await page.getByTestId('battle-equipment').isVisible())
      )
        await menu.click();
      if (!(await page.getByTestId('battle-equipment').isVisible()))
        await menu.click();
      await page.getByTestId('battle-equipment').click();
      await expect(
        page.locator('[data-battle-panel="equipment"]'),
      ).toBeVisible();
    }
  }
  return page.getByTestId('compact-system-orders');
}

/** Each pair of controls, or of the map key and a control, that share a spot. */
export const controlOverlaps = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    // Measure the settled controls after the board and any panel have moved.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const root = document.querySelector('[data-battle-root]')!;
    // A tap in Match Details never reaches the map underneath.
    const sheet = root.querySelector('[data-battle-panel="details"]');
    const parts = [
      ...document.querySelectorAll<HTMLElement>(
        'button, a[href], summary, [data-testid="map-mark-key"]',
      ),
    ]
      .filter((part) =>
        part.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        }),
      )
      .map((part) => {
        // Only what a scrolling panel shows of its buttons can be tapped.
        let { left, top, right, bottom } = part.getBoundingClientRect();
        for (
          let box = part.parentElement;
          box && root.contains(box);
          box = box.parentElement
        ) {
          if (getComputedStyle(box).overflowY === 'visible') continue;
          const clip = box.getBoundingClientRect();
          left = Math.max(left, clip.left);
          top = Math.max(top, clip.top);
          right = Math.min(right, clip.right);
          bottom = Math.min(bottom, clip.bottom);
        }
        const name =
          part.dataset.testid ??
          part.getAttribute('aria-label') ??
          part.textContent!.trim();
        return {
          name,
          sheet: !!sheet?.contains(part),
          left,
          top,
          right,
          bottom,
        };
      })
      .filter((part) => part.right > part.left && part.bottom > part.top);
    return parts.flatMap((a, index) =>
      parts.slice(index + 1).flatMap((b) => {
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return across > 0.5 && down > 0.5 && a.sheet === b.sheet
          ? [
              `${a.name} and ${b.name}: ${Math.round(across)} x ${Math.round(down)}`,
            ]
          : [];
      }),
    );
  });

/** Undo stands in the bottom row while something is drafted, never on the pad
 * it would be mistaken for. On an upright phone it is left of the speeds. */
export async function expectUndoClear(
  page: Page,
  state: string,
): Promise<void> {
  const { width, height } = page.viewportSize()!;
  const at = `${state} at ${width} x ${height}`;
  const undo = page.getByRole('button', { name: 'Undo last step' });
  await expect(undo, at).toHaveCount(1);
  await expect(undo, at).toBeInViewport({ ratio: 1 });
  await expect(undo, at).toHaveAttribute('title', 'Undo last step');
  await expect(
    page.getByTestId('facing-picker-overlay').getByTestId('undo-step'),
    at,
  ).toHaveCount(0);
  expect.soft(await controlOverlaps(page), at).toEqual([]);
  const box = (await undo.boundingBox())!;
  expect.soft(Math.min(box.width, box.height), at).toBeGreaterThanOrEqual(44);
  // All of the thumb's square is Undo, not the map or a neighbour.
  expect
    .soft(
      await undo.evaluate((button) => {
        const { x, y, width: w, height: h } = button.getBoundingClientRect();
        return [
          [0, 0],
          [-20, -20],
          [20, -20],
          [-20, 20],
          [20, 20],
        ].filter(
          ([dx, dy]) =>
            !button.contains(
              document.elementFromPoint(x + w / 2 + dx, y + h / 2 + dy),
            ),
        );
      }),
      at + ': covered parts of Undo',
    )
    .toEqual([]);
  // In the bottom row at every size, left of Lock In.
  const lock = page.getByTestId('movement-lock-in-btn');
  if (await lock.isVisible()) {
    const commit = (await lock.boundingBox())!;
    expect.soft(box.x + box.width, at).toBeLessThanOrEqual(commit.x);
    expect
      .soft(Math.abs(box.y + box.height - commit.y - commit.height), at)
      .toBeLessThanOrEqual(1);
  }
}
