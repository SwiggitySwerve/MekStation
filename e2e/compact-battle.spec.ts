import { expect, test, type Locator, type Page } from '@playwright/test';

import thunderbolt from '../public/data/units/battlemechs/1-age-of-war/standard/Thunderbolt TDR-5S.json';
import {
  armorList,
  expectArmorOverview,
  openArmorList,
} from './helpers/armorLayout';
import { chooseBattleValue } from './helpers/battleChoices';
import { BATTLE_SIZES } from './helpers/battleControls';
import { showForce } from './helpers/battleRail';
import {
  beginPlayerMovement,
  readBattleDraft as draft,
  plotGroundRoute,
  preparePhysicalLayout,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectNoOverlap } from './helpers/layout';
import {
  confirmFacing,
  compareTargets,
  controlOverlaps,
  expectClearBoard,
  expectOpenPadCorners,
  expectUndoClear,
  expectWholeMoveCosts,
  showPad,
  showUnitActions,
} from './helpers/mobileBattle';
import { openBattleObjective } from './helpers/sharedBattle';
import {
  battleAdvance as advance,
  battlePanel as panel,
  expectBattleRoot,
  closeBattlePanel,
  expectPanelClosed,
  mapTools,
} from './helpers/sharedBattle';
import {
  screenAngle,
  waitForStableBoard,
} from './helpers/tabletopPickGeometry';
import { expectReadableWeapons } from './helpers/weaponLayout';

test.use({ hasTouch: true });
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

const orders = (page: Page) => page.getByTestId('compact-orders');
const viewport = (width: number, height: number) => ({ width, height });

/**
 * What each control shows on screen, read in one step, because every step
 * waits for the drawn map. `inView` means all of it is in view, `hits` tells
 * whether a tap on its centre and near the corners of its 44px square lands on
 * it, and `iconOnly` whether it draws an icon and no words.
 */
async function measure(controls: Locator) {
  return controls.evaluateAll(measureNodes);
}

/** Runs in the page, so it may use nothing from this file. */
async function measureNodes(found: Element | Element[]) {
  const nodes = [found].flat();
  const parts = new Map<Element, number>();
  await new Promise<void>((done) => {
    if (nodes.length === 0) done();
    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) parts.set(e.target, e.intersectionRatio);
      if (parts.size < nodes.length) return;
      observer.disconnect();
      done();
    });
    for (const node of nodes) observer.observe(node);
  });
  return nodes.map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const hit = (dx: number, dy: number) => {
      const at = [x + width / 2 + dx, y + height / 2 + dy] as const;
      const top = document.elementFromPoint(...at);
      return (
        node.contains(top) || {
          width: innerWidth,
          height: innerHeight,
          hit: top?.closest('[data-testid]')?.getAttribute('data-testid'),
          at,
        }
      );
    };
    return {
      x,
      y,
      width,
      height,
      // The tolerance of toBeInViewport({ ratio: 1 }).
      inView: parts.get(node)! > 1 - 1e-9,
      hits: [hit(0, 0), hit(-20, -20), hit(20, -20), hit(-20, 20), hit(20, 20)],
      iconOnly:
        !!node.querySelector('svg') &&
        [node, ...node.querySelectorAll('*')].every(
          (el) =>
            el.closest('.sr-only') ||
            !el.checkVisibility() ||
            getComputedStyle(el).fontSize === '0px' ||
            ![...el.childNodes].some(
              (child) =>
                child.nodeType === 3 && /[a-z]/i.test(child.textContent ?? ''),
            ),
        ),
    };
  });
}

/** The measures of the controls in the order given. It waits for each one, and
 * fails when a locator finds two. */
async function measureEach(...controls: Locator[]) {
  return Promise.all(
    controls.map(async (control) => (await control.evaluate(measureNodes))[0]),
  );
}

type Measured = Awaited<ReturnType<typeof measure>>[number];

/** A round face still owns the full 44px touch square. A missed corner
 * can otherwise activate the hex under the map tool. */
function expectSquares(measured: readonly Measured[], name: string) {
  expect
    .soft(
      measured.map(({ hits }) => hits),
      name,
    )
    .toEqual(measured.map(() => [true, true, true, true, true]));
}

async function expectTouchSquare(...controls: Locator[]) {
  const all = controls.reduce((some, control) => some.or(control));
  await expect(all).toHaveCount(controls.length);
  expectSquares(await measure(all), all.toString());
}

/** Keep the same tap target through section changes and scrolling. */
async function trackRecordClose(sheet: Locator) {
  await expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
  await expect(sheet).toHaveAttribute('data-unit-record', 'read-only');
  const close = sheet.getByTestId('compact-panel-close');
  await expect(close).toBeInViewport({ ratio: 1 });
  const initial = await close.boundingBox();
  return async () => {
    await expectTouchSquare(close);
    expect(await close.boundingBox(), 'Pinned record Close').toEqual(initial);
  };
}

/** A row of the shooting menu: no part is smaller than a thumb, cut off or
 * under another control. */
async function expectMenuRow(...buttons: Locator[]) {
  for (const button of buttons) {
    await button.scrollIntoViewIfNeeded();
    const metrics = await button.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return {
        small: Math.min(b.width, b.height) < 44,
        overflow: el.scrollWidth > el.clientWidth + 1,
        reachable: [b.top + 5, b.top + b.height / 2, b.bottom - 5].every((y) =>
          [b.left + 10, b.right - 10, b.left + b.width / 2].every((x) =>
            el.contains(document.elementFromPoint(x, y)),
          ),
        ),
      };
    });
    expect
      .soft(metrics, button.toString())
      .toEqual({ small: false, overflow: false, reachable: true });
  }
}

/** Every weapon that reaches the chosen enemy is ordered. Take the others
 * away until one PPC is left: − takes the last of two equal mounts, so that is
 * the one in the left arm. */
async function keepOnePpc(page: Page) {
  const menu = page.getByTestId('weapon-types');
  const count = async () => (await draft(page)).attack.assignments.length;
  await expect.poll(count).toBeGreaterThan(1);
  const others = menu.locator(
    '[data-aimed-weapons]:not([data-testid="weapon-type-ppc"]) [data-wheel-part="less"]',
  );
  for (let left = await count(); left > 1; left--) {
    if (await others.count()) await others.first().tap();
    else await menu.getByTestId('weapon-less-ppc').tap();
    await expect.poll(count).toBe(left - 1);
  }
  await expect(menu.getByTestId('weapon-count-ppc')).toHaveText(/^1\/2$/);
  await menu.getByTestId('weapon-pick-ppc').tap();
  return (await draft(page)).attack.assignments[0].weaponId;
}

/** A horizontal swipe still cycles the team without two permanent arrow buttons. */
async function swipeAlly(page: Page, next = true) {
  const box = (await page.getByTestId('compact-focus').boundingBox())!;
  const center = box.x + box.width / 2;
  const offset = next ? 20 : -20;
  await page.mouse.move(center + offset, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(center - offset, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(panel(page)).toBeHidden();
}
async function checkPortraitAllies(page: Page) {
  const controls = page.getByTestId('compact-unit-controls');
  const name = controls.getByTestId('compact-focus');
  await expect(controls.getByRole('button')).toHaveCount(1);
  await expect(name).toHaveAccessibleName(/team roster/i);
  const measured = await measureEach(
    name,
    page.getByTestId('projection-rotate-left'),
  );
  expectSquares(measured, 'unit selector and turn left');
  const [selector, rotate] = measured;
  expect(selector.x).toBeLessThanOrEqual(12);
  expect(selector.x + selector.width).toBeLessThan(rotate.x);
  expect(selector.y).toBeCloseTo(rotate.y, 0);
  expect(Math.min(selector.width, selector.height)).toBeGreaterThanOrEqual(44);
  expect(
    await name
      .locator('strong')
      .evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(1);
}
async function checkPortraitEdges(page: Page) {
  const { width, height } = page.viewportSize()!;
  expect(width).toBeLessThan(height);
  const left = page.getByTestId('compact-unit-controls');
  await checkPortraitAllies(page);
  const right = await measureEach(
    page.getByTestId('facing-picker-trigger'),
    orders(page),
    page.getByTestId('movement-lock-in-btn'),
  );
  expectSquares(right, 'turn, orders and Lock In');
  let lastY = 0;
  for (const b of right) {
    expect(b.x).toBeGreaterThan(width - 58);
    expect(b.y).toBeGreaterThanOrEqual(lastY);
    lastY = b.y + b.height;
  }
  await expect(left.locator('[data-effect]')).toHaveCount(0);
  const turns = await measureEach(
    page.getByTestId('projection-rotate-left'),
    page.getByTestId('projection-rotate-right'),
  );
  expectSquares(turns, 'both turn buttons');
  for (const box of turns) {
    expect(box.y).toBeGreaterThan(height - 60);
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(32);
  }
}

async function expectMapFillsViewport(page: Page) {
  const map = page.getByTestId('hex-map-container');
  await expect
    .poll(async () => {
      const box = await map.boundingBox();
      return (
        box && { width: Math.round(box.width), height: Math.round(box.height) }
      );
    })
    .toEqual(page.viewportSize());
}

async function checkMap(page: Page) {
  await expect(page.getByTestId('compact-battle')).toBeVisible();
  await expectMapFillsViewport(page);
  // Side by side, as every question waits for the drawn map.
  await Promise.all([
    expect(page.getByTestId('app-top-bar')).toHaveCount(0),
    expect(page.getByTestId('hotkey-hint-badge')).toBeHidden(),
    expect(page.getByTestId('mp-legend')).toBeHidden(),
    expect(page.getByTestId('tactical-action-dock')).toBeHidden(),
    expect(panel(page)).toBeHidden(),
  ]);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollHeight <= innerHeight &&
        document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page
      .getByTestId('compact-controls')
      .getByRole('button')
      .evaluateAll((controls) =>
        controls.every((control) => {
          const b = control.getBoundingClientRect();
          return (
            b.width >= 44 &&
            b.height >= 44 &&
            b.left >= 0 &&
            b.right <= innerWidth &&
            b.top >= 0 &&
            b.bottom <= innerHeight &&
            control.contains(
              document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2),
            )
          );
        }),
      ),
  ).toBe(true);
}

async function startMobile(
  page: Page,
  beforeLaunch?: (page: Page) => Promise<void>,
) {
  await page.setViewportSize(viewport(320, 720));
  await startInteractiveQuickSkirmish(page, undefined, 987, beforeLaunch);
  await expect(page.getByTestId('compact-battle')).toBeVisible();
  await expect(advance(page)).toContainText('Roll Initiative');
  await advance(page).tap();
  await page.getByRole('button', { name: 'Go first', exact: true }).tap();
  await expect(orders(page)).toContainText(/plot or stay/i);
  await expect(page.getByTestId('movement-bands')).toBeVisible();
}

/**
 * With Orders closed, the drafted mode's single Lock In and its summary sit on
 * the board, fully in view, hit-testable at their centres and clear of the
 * Mech name and ally shortcuts. The forecast opens Orders in one tap.
 */
async function checkBoardLockIn(page: Page) {
  await expect(panel(page)).toBeHidden();
  const lock = page.getByTestId('movement-lock-in-btn');
  const summary = page.getByTestId('movement-lock-in-summary');
  await expect(lock).toHaveCount(1);
  await expect(summary).toHaveCount(1);
  await expect(lock).toBeVisible();
  await expect(lock).toBeEnabled();
  await expect(summary).toBeVisible();
  await expect(lock).toBeInViewport({ ratio: 1 });
  // The gold check is the whole face of the button.
  await expect(lock).toHaveAccessibleName(/Lock In/i);
  // The button for the speeds shows the one that is chosen.
  await expect(orders(page).locator('[data-speed]')).toBeInViewport({
    ratio: 1,
  });
  await expect(orders(page).locator('[data-speed-mark]')).not.toHaveCount(0);
  await expectUndoClear(page, 'Ready to lock in');
  const box = (await lock.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await expectTouchSquare(lock);
  const edit = orders(page);
  await expect(edit).toBeVisible();
  await expect(edit.getByTestId('movement-lock-in-summary')).toHaveCount(1);
  await expect(edit).toHaveAccessibleName(/Edit route and facing/i);
  const editBox = (await edit.boundingBox())!;
  expect(editBox.height).toBeGreaterThanOrEqual(44);
  if (page.viewportSize()!.width < page.viewportSize()!.height) {
    expect(editBox.x).toBeCloseTo(box.x, 0);
    expect(editBox.y + editBox.height).toBeLessThanOrEqual(box.y);
  } else expect(editBox.x + editBox.width).toBeLessThanOrEqual(box.x);
  expect(
    Math.abs(box.x + box.width - page.viewportSize()!.width),
  ).toBeLessThanOrEqual(12);
  await edit.tap({ trial: true });
  const others = [
    page.getByTestId('compact-focus'),
    page.getByTestId('projection-rotate-left'),
    page.getByTestId('projection-rotate-right'),
  ];
  for (const other of others) {
    for (const handle of await other.all()) {
      if (!(await handle.isVisible())) continue;
      const o = (await handle.boundingBox())!;
      for (const own of [box, editBox]) {
        const overlaps =
          own.x < o.x + o.width &&
          o.x < own.x + own.width &&
          own.y < o.y + o.height &&
          o.y < own.y + own.height;
        expect(overlaps, JSON.stringify({ own, other: o })).toBe(false);
      }
    }
  }
}

interface IPickedOrder {
  /** `MovementType` value of the mode picked in Orders. */
  readonly mode: string;
  /** The mode row's route price, e.g. `4 of 5 MP`. */
  readonly price: string;
  /** The mode row's `data-budget-heat`. */
  readonly heat: number;
  readonly fire: number;
  /** The mode row's `data-budget-evasion` (target movement modifier). */
  readonly evasion: number;
  /** `Facing` value of the drafted locomotion item. */
  readonly facing: number;
  /** Compass label shown by the Orders facing picker, e.g. `NE`. */
  readonly facingLabel: string;
}

/** Reads the mode, cost, heat and final heading picked in open Orders. */
async function readPickedOrder(
  page: Page,
  mode: string,
): Promise<IPickedOrder> {
  const option = page.getByTestId(`budget-option-${mode}`);
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  const price = (await option.locator('[data-route-price]').textContent())!;
  const heat = Number(await option.getAttribute('data-budget-heat'));
  const fire = Number(await option.getAttribute('data-budget-to-hit'));
  const evasionAttr = await option.getAttribute('data-budget-evasion');
  expect(evasionAttr).toMatch(/^\d+$/);
  const evasion = Number(evasionAttr);
  const facingLabel = (await page
    .getByTestId('facing-picker-selection')
    .first()
    .textContent())!.trim();
  const { items } = await draft(page);
  const locomotion = items.find((item) => item.kind === 'locomotion');
  expect(locomotion?.kind).toBe('locomotion');
  const facing = (locomotion as { finalFacing: number }).finalFacing;
  expect(facingLabel).not.toBe('');
  return {
    mode,
    price: price.trim(),
    heat,
    fire,
    evasion,
    facing,
    facingLabel,
  };
}

/**
 * The closed-board Lock In summary states the order Orders drafted: the
 * picked mode with its route cost, its heat and the final heading, every
 * visible line unclipped and clear of the Lock In button.
 */
async function checkBoardSummary(page: Page, picked: IPickedOrder) {
  const summary = page.getByTestId('movement-lock-in-summary');
  const heading = page.getByTestId('waypoint-route-total');
  const effects = page.getByTestId('focused-movement-effects');
  const phone = await page.locator('[data-phone-battle]').isVisible();
  if (phone) await showUnitActions(page);
  // Side by side, as every question waits for the drawn map.
  await Promise.all([
    expect(page.getByTestId(`budget-option-${picked.mode}`)).toBeHidden(),
    expect(heading).toHaveAttribute('data-route-total-mode', picked.mode),
    expect(heading).toHaveAttribute(
      'data-route-total-mp',
      picked.price.split(' ')[0],
    ),
    expect(heading.locator('rect, text')).toHaveCount(0),
    expect(
      page.getByTestId('waypoint-layer').locator('[data-route-facing]'),
    ).toHaveAttribute('data-route-facing', String(picked.facing)),
    expect(summary).toHaveAttribute('data-summary-mode', picked.mode),
    expect(summary).toHaveAttribute(
      'data-summary-facing',
      String(picked.facing),
    ),
    expect(summary).toContainText(new RegExp(`\\b${picked.price}\\b`)),
    expect(summary).toContainText(
      `Heat ${picked.heat > 0 ? '+' : ''}${picked.heat}`,
    ),
    expect(summary).toContainText(`Facing ${picked.facingLabel}`),
    expect(summary).toContainText(
      `Fire ${picked.fire >= 0 ? '+' : ''}${picked.fire}`,
    ),
    expect(summary).toContainText('Def +' + picked.evasion),
    expect(effects).toHaveAttribute('data-move-mode', picked.mode),
    expect(effects.locator('[data-effect="route"]')).toHaveText(
      picked.price.replace(' of ', '/').replace(' MP', ''),
    ),
    ...(
      [
        ['heat', picked.heat],
        ['fire', picked.fire],
        ['evasion', picked.evasion],
      ] as const
    ).map(([key, value]) =>
      expect(effects.locator('[data-effect="' + key + '"]')).toHaveText(
        (value < 0 ? '' : '+') + value,
      ),
    ),
    expect(effects.locator('svg')).toHaveCount(4),
    expect(effects).toBeInViewport({ ratio: 1 }),
  ]);
  const [owner, name] = await measureEach(
    effects,
    page.getByTestId('compact-focus'),
  );
  expect(owner.y + owner.height).toBeLessThanOrEqual(name.y);
  if (phone) {
    const box = (await panel(page).boundingBox())!;
    expect(owner.x).toBeGreaterThanOrEqual(box.x);
    expect(owner.x + owner.width).toBeLessThanOrEqual(box.x + box.width);
    await expectClearBoard(page, 'Movement effects');
  } else expect(owner.x).toBeLessThan(name.x + name.width);
  for (const b of [owner, ...(await measure(effects.locator('svg')))]) {
    expect(b.inView).toBe(true);
    expect(b.width).toBeGreaterThanOrEqual(10);
    expect(b.x).toBeGreaterThanOrEqual(owner.x);
    expect(b.x + b.width).toBeLessThanOrEqual(owner.x + owner.width);
  }
  if (phone) await closeBattlePanel(page);
}

/** Only the hit areas paint over the board. Verify every button, including
 * the ones at the ends of a flyout, actually receives the tap. */
/** Enters the game master mode from the battle menu. A phone keeps its map, so
 * there the tools wait behind their button. */
async function openGmTools(page: Page) {
  await page.getByTestId('compact-menu').tap();
  await page.getByRole('link', { name: 'Game Master Tools' }).tap();
  await expect(page).toHaveURL(/[?&]mode=gm/);
  if (await page.locator('[data-phone-battle]').isVisible()) {
    await expect(panel(page)).toBeHidden();
    await page.getByTestId('compact-orders').tap();
  }
  await expect(panel(page)).toHaveAttribute('data-gm-tools', 'true');
}

/** The cross closes the panel alone; the battle menu leaves the mode. */
async function leaveGmTools(page: Page) {
  await page.getByTestId('compact-menu').click();
  await page.getByRole('link', { name: 'Close Game Master Tools' }).click();
  await expect(page).not.toHaveURL(/mode=gm/);
}

async function checkToolRow(page: Page, id: string) {
  const phone = await page.locator('[data-phone-battle]').isVisible();
  const [origin] = await measureEach(
    page.getByTestId(phone ? 'compact-menu' : id),
  );
  expectSquares([origin], id);
  const buttons = panel(page).getByRole('button');
  if (phone) {
    await expectClearBoard(page, id);
    const flyout = (await panel(page).boundingBox())!;
    expect(flyout.y).toBeGreaterThanOrEqual(origin.y + origin.height);
    const size = page.viewportSize()!;
    if (size.height < 400 && size.width > size.height)
      expect(flyout.x + flyout.width).toBeCloseTo(origin.x + origin.width, 0);
    else expect(flyout.x + flyout.width / 2).toBeCloseTo(size.width / 2, 0);
    expect(await buttons.count()).toBeGreaterThan(1);
    for (const button of await buttons.all()) {
      await button.scrollIntoViewIfNeeded();
      await expect(button).toHaveAccessibleName(/.+/);
      const [box] = await measureEach(button);
      expect(box.inView).toBe(true);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expectSquares([box], (await button.getAttribute('aria-label')) ?? id);
    }
    return;
  }
  const row = await measure(buttons);
  expect(row.length).toBeGreaterThan(1);
  expectSquares(row, 'the tools of ' + id);
  await expect(
    panel(page).getByRole('button', { name: /.+/ }),
    'every tool has a name',
  ).toHaveCount(row.length);
  const { width, height } = page.viewportSize()!;
  for (const b of row) {
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    if (width < height) {
      expect(b.x).toBeCloseTo(origin.x, 0);
      expect(b.y).toBeGreaterThanOrEqual(origin.y + origin.height);
    } else {
      expect(b.x + b.width).toBeLessThanOrEqual(origin.x);
      expect(Math.abs(b.y - origin.y)).toBeLessThan(2);
    }
    expect(b.inView).toBe(true);
    expect.soft(b.iconOnly, 'pictures only in ' + id).toBe(true);
  }
}

// On a phone, keep the centre clear and every speed and posture tappable at
// once, without scrolling and without a second forecast.
async function checkMovementStrip(page: Page) {
  const area = panel(page);
  const box = (await area.boundingBox())!;
  const { width } = page.viewportSize()!;
  const height = page.viewportSize()!.height;
  expect(box.y).toBeGreaterThan(height / 2 - box.height / 2);
  expect(box.width * box.height).toBeLessThan((width * height) / 7);
  if (width < height) {
    // The speeds at the edge and the postures in a column beside them.
    expect(box.width).toBeLessThanOrEqual(96);
    expect(box.x).toBeGreaterThan(width - 106);
  } else expect(box.height).toBeLessThanOrEqual(120);
  await expect(area.getByRole('heading')).toHaveCount(0);
  await expect(page.getByTestId('movement-cost-ledger')).toHaveCount(0);
  const choices = area.locator('[data-budget-mode]');
  const postures = area.locator('[data-posture-action]');
  await expect(postures).not.toHaveCount(0);
  let last: Measured | undefined;
  const modes = await measure(choices);
  expect(modes.length).toBeGreaterThan(0);
  for (const rect of modes) {
    if (width < height) {
      expect(rect.x).toBeGreaterThan(width - 58);
      if (last) {
        expect(rect.x).toBeCloseTo(last.x);
        expect(rect.y + rect.height).toBeLessThanOrEqual(last.y);
      }
    } else if (last) {
      expect(rect.y).toBeCloseTo(last.y);
      expect(rect.x).toBeGreaterThanOrEqual(last.x + last.width);
    }
    last = rect;
  }
  await Promise.all(
    (await choices.all()).map(async (choice) => {
      const mode = await choice.getAttribute('data-budget-mode');
      const speed = choice.locator('[data-speed]');
      // The cost list is gone, so each speed gives its price itself.
      await expect(choice).toHaveAttribute('title', /Up to \d+ MP · .*Heat/i);
      await expect(choice.locator('[data-route-price]')).toHaveText(
        /^\d+ of \d+ MP$/,
      );
      await expect(speed).toBeVisible();
      await expect(speed).toHaveText(/^\d+$/);
      await expect(speed.locator('[data-speed-mark]')).toHaveCount(
        mode === 'walk' ? 1 : 2,
      );
      if (mode === 'jump')
        await expect(speed.locator('g')).toHaveAttribute(
          'transform',
          /rotate\(-90/,
        );
    }),
  );
  const stances = await measure(postures);
  for (const [i, rect] of stances.entries()) {
    expect(rect.iconOnly, 'pictures only').toBe(true);
    if (width < height) {
      expect(rect.x + rect.width).toBeLessThanOrEqual(modes[0].x);
      expect(rect.x).toBeCloseTo(stances[0].x);
    } else {
      expect(rect.y + rect.height).toBeLessThanOrEqual(modes[0].y);
      expect(rect.y).toBeCloseTo(stances[0].y);
    }
    if (i) expect(rect.x !== stances[i - 1].x).toBe(width > height);
  }
  for (const posture of await postures.all())
    await expect(posture).toHaveAttribute('title', /^.+ · .+/);
  const controls = [
    ...modes,
    ...stances,
    ...(await measureEach(orders(page))),
    ...(await measure(
      page.getByTestId('facing-picker-overlay').getByRole('button'),
    )),
  ];
  expectSquares(controls, 'the movement strip');
  for (const rect of controls) {
    expect(rect.inView).toBe(true);
    expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
  }
}

/** The dumps, one for each bin, open from one button in the equipment menu. */
async function openAmmoDumps(page: Page) {
  const shelf = panel(page).locator('summary[aria-label="Dump Ammunition"]');
  await shelf.scrollIntoViewIfNeeded();
  await expectTouchSquare(shelf);
  await shelf.tap();
  const dump = panel(page)
    .getByRole('button', { name: /^Dump Ammunition \(/ })
    .first();
  await dump.scrollIntoViewIfNeeded();
  await expect(dump).toBeInViewport({ ratio: 1 });
  await dump.tap({ trial: true });
}

/** The movement key is in the map's View tools, folded into the Map Key. */
async function openMovementKey(page: Page) {
  await mapTools(page, 'View');
  const key = panel(page).getByRole('button', { name: 'Map Key', exact: true });
  if ((await key.getAttribute('aria-expanded')) !== 'true') await key.tap();
  const [button, body] = await measureEach(
    key,
    panel(page).locator('[data-key-body]'),
  );
  expect(button.iconOnly).toBe(true);
  expect(body.y).toBeGreaterThanOrEqual(button.y + button.height);
  // A small phone scrolls the open key: look at each entry by itself.
  for (const id of ['mp-legend-walk', 'mp-legend-run', 'mp-legend-blocked']) {
    const entry = panel(page).getByTestId(id);
    await entry.scrollIntoViewIfNeeded();
    await expect(entry).toBeInViewport({ ratio: 1 });
  }
}

test('plans sight from each leg, turns to aim and commits one run @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(720, 320));
  // No battle modifiers: drawn weather and ground change what a run can reach.
  await startInteractiveQuickSkirmish(
    page,
    [/Wolverine WVR-6R/i, /Marauder MAD-3R/i],
    987,
    undefined,
    0,
  );
  await beginPlayerMovement(page);
  await page.getByTestId('compact-focus').tap();
  await panel(page)
    .getByRole('button', { name: /Focus on Wolverine/ })
    .tap();
  await expect(page.getByTestId('compact-focus')).toHaveAttribute(
    'data-camera-focused',
    'true',
  );
  const area = page.getByTestId('los-area');
  const arc = page.getByTestId('front-arc-edge');
  const camera = page.getByTestId('map-viewport-sizer');
  const before = await draft(page);
  const initialCamera = await camera.getAttribute('viewBox');
  await mapTools(page, 'Targeting');
  const arcs = page.getByTestId('overlay-toggle-arcs');
  if ((await arcs.getAttribute('aria-pressed')) === 'true') await arcs.tap();
  await page.getByTestId('overlay-toggle-los').tap();
  await expect(area).toHaveAttribute('data-origin', '-2,5');
  await expect(arc).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('sight-alone.png') });
  await arcs.tap();
  await expect(area).toHaveAttribute('data-origin', '-2,5');
  await expect(arc).toBeVisible();
  await expect(page.getByTestId('los-line')).toHaveCount(0);
  await expect(
    page.locator('[data-testid^="hex-movement-badge-"]'),
  ).toHaveCount(0);
  const clear = area.locator('[data-sight="clear"]').first();
  await expect(clear).toHaveCSS('animation-name', 'none');
  await expect(clear).toHaveCSS('pointer-events', 'none');
  const yellow = await clear.evaluate((el) => {
    const context = document.createElement('canvas').getContext('2d')!;
    context.fillStyle = getComputedStyle(el).fill;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return red > 190 && green > 160 && blue < 160;
  });
  expect(yellow).toBe(true);
  await page.screenshot({ path: info.outputPath('targeting.png') });
  await closeBattlePanel(page);
  await expect(panel(page)).toBeHidden();
  await expect(camera).toHaveAttribute('viewBox', initialCamera!);
  expect(await draft(page)).toEqual(before);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(clear).toHaveCSS('animation-name', /sightReveal/);
  await page.emulateMedia({ reducedMotion: 'reduce' });

  const tapHex = async (q: number, r: number) => {
    const point = await page
      .getByTestId('hex-' + q + '-' + r)
      .locator(':scope > path[data-terrain]')
      .evaluate((node: SVGGraphicsElement) => {
        const b = node.getBBox(),
          m = node.getScreenCTM()!;
        const p = new DOMPoint(
          b.x + b.width / 2,
          b.y + b.height / 2,
        ).matrixTransform(m);
        return { x: p.x, y: p.y };
      });
    await page.touchscreen.tap(point.x, point.y);
  };
  const turn = async (dir: string) => {
    await showPad(page);
    await expect(page.getByTestId('budget-option-run')).toBeHidden();
    await page.getByRole('button', { name: 'Turn ' + dir, exact: true }).tap();
    await orders(page).tap();
  };
  const run = page.getByTestId('budget-option-run');
  await tapHex(-2, 4);
  await expect(area).toHaveAttribute('data-origin', '-2,4');
  await orders(page).tap();
  await checkMovementStrip(page);
  await page.screenshot({ path: info.outputPath('first-leg.png') });
  const jump = page.getByTestId('budget-option-jump');
  await jump.tap();
  await expect(jump).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('focused-movement-effects')).toHaveAttribute(
    'data-move-mode',
    'jump',
  );
  await page.screenshot({ path: info.outputPath('jump.png') });
  await run.tap();
  await turn('right');
  await orders(page).tap();
  await tapHex(0, 2);
  await expect(area).toHaveAttribute('data-origin', '0,2');
  await expect(page.getByTestId('waypoint-layer')).toHaveAttribute(
    'data-waypoint-count',
    '2',
  );
  await orders(page).tap();
  if ((await run.getAttribute('aria-pressed')) !== 'true') await run.tap();
  await page.screenshot({ path: info.outputPath('before-aim.png') });
  const earlierArc = await arc.innerHTML();
  const sameSight = await area.innerHTML();
  await turn('left');
  await expect.poll(() => arc.innerHTML()).not.toBe(earlierArc);
  expect(await area.innerHTML()).toBe(sameSight);
  await expect(page.getByTestId('movement-lock-in-summary')).toContainText(
    'Run 6 of 8 MP',
  );
  await page.screenshot({ path: info.outputPath('run-and-aim.png') });
  await orders(page).tap();
  const aimed = await draft(page);
  const move = aimed.items.find((i) => i.kind === 'locomotion')!;
  expect(move.legs).toHaveLength(2);
  expect(move.finalFacing).toBe(0);
  expect(aimed.events).toBe(before.events);
  await page.getByTestId('movement-lock-in-btn').tap();
  await expect
    .poll(async () =>
      page.evaluate(({ actor, events }) => {
        const session = window.__ZUSTAND_STORES__!.gameplay.getState().session!;
        return session.events
          .slice(events)
          .filter((e) => String(e.type) === 'movement_declared')
          .map((e) => e.payload)
          .filter((p) => 'unitId' in p && p.unitId === actor);
      }, before),
    )
    .toEqual([expect.objectContaining({ movementType: 'run', facing: 0 })]);
});

test('a small phone keeps the round, phase and weapon columns aligned @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(320, 568));
  await page.goto('/gameplay/games/demo');
  const status = page.getByTestId('compact-status');
  await expect(status).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const round = status.getByTestId('turn-number');
  const phase = status.getByTestId('phase-name');
  const goal = page.getByTestId('battle-goal-full');
  await expect(round).toHaveText('Round 1');
  await expect(phase).toHaveText('Initiative');
  const [number, title] = await measureEach(round, phase);
  expect.soft(number.x + number.width).toBeLessThan(title.x);
  expect
    .soft(number.y + number.height / 2)
    .toBeCloseTo(title.y + title.height / 2, 0);
  await expect(status.getByTestId('battle-goal')).toHaveCount(0);
  await expectClearBoard(page, 'initiative');
  for (const label of [round, phase])
    expect
      .soft(await label.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1);
  const radius = await status.evaluate((el) =>
    parseFloat(getComputedStyle(el).borderTopLeftRadius),
  );
  expect.soft(radius).toBeGreaterThan(0);
  expect.soft(radius).toBeLessThanOrEqual(12);
  const arrows = page
    .getByTestId('isometric-rotation-controls')
    .getByRole('button');
  await expect(arrows).toHaveCount(2);
  const turns = await measure(arrows);
  expectSquares(turns, 'rotation buttons');
  for (const turn of turns) {
    expect.soft(turn.iconOnly).toBe(true);
    expect.soft(Math.min(turn.width, turn.height)).toBeGreaterThanOrEqual(44);
  }
  // A flyout may displace name tags. It must not change the automatic
  // framing or rotation of the board, or shift the next tap on the bar.
  const frame = () =>
    page.evaluate(() => {
      const bounds = (el: Element) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      };
      const tiles = Array.from(
        document.querySelectorAll('[data-testid^="tabletop-tile-"]'),
      ).filter((el) =>
        /^tabletop-tile--?\d+--?\d+$/.test(el.getAttribute('data-testid')!),
      );
      return {
        tiles: Object.fromEntries(
          tiles.map((el) => [el.getAttribute('data-testid'), bounds(el)]),
        ),
        controls: Array.from(
          document.querySelectorAll(
            '[data-testid="compact-round-bar"], [data-testid="turn-number"], [data-testid="phase-name"], [data-testid="compact-menu"]',
          ),
          bounds,
        ),
      };
    });
  const rest = await frame();
  expect(Object.keys(rest.tiles).length).toBeGreaterThan(0);
  expect(rest.controls).toHaveLength(4);
  await page.getByTestId('compact-menu').tap();
  const objective = page.getByRole('button', {
    name: 'Objective',
    exact: true,
  });
  await expect(objective).toBeVisible();
  expect(await frame()).toEqual(rest);
  await objective.tap();
  await expect(goal).toBeVisible();
  expect(await frame()).toEqual(rest);
  await status.tap();
  await expect(goal).toBeHidden();
  await expect(page.getByTestId('rail-force-opposing')).toBeVisible();
  expect(await frame()).toEqual(rest);
  // Each piece of glass must sample the board. Filtering the parent
  // instead leaves the hex lines sharp through its child.
  const turnList = panel(page);
  await expect(turnList).toHaveCSS('backdrop-filter', /blur/);
  await expect(turnList.locator('..')).toHaveCSS('backdrop-filter', 'none');
  await page.getByTestId('rail-unit-unit-player-1').tap();
  if (!(await page.getByTestId('compact-unit').isVisible()))
    await page.getByTestId('compact-focus').tap();
  await page.getByTestId('compact-unit').tap();
  const sheet = panel(page);
  const weapons = sheet.getByTestId('weapons-section');
  const tabs = sheet.getByRole('tablist', { name: 'Unit sections' });
  const armor = tabs.getByRole('tab', { name: 'Armor' });
  const jump = tabs.getByRole('tab', { name: 'Weapons' });
  const details = tabs.getByRole('tab', { name: 'Details' });
  const close = sheet.getByTestId('compact-panel-close');
  const name = sheet.getByTestId('record-sheet-unit-name');
  await expect(armor).toHaveAttribute('aria-selected', 'true');
  await expectArmorOverview(sheet);
  const expectPinnedClose = await trackRecordClose(sheet);
  const list = armorList(sheet);
  await expect(sheet.getByTestId('location-armor-head')).toBeInViewport({
    ratio: 1,
  });
  await expect(sheet.getByTestId('pilot-name')).toBeHidden();
  await expect(weapons).toBeHidden();
  await expectTouchSquare(list, armor, jump, details, close);
  for (const tab of [armor, jump, details]) {
    await expect(tab.locator('svg')).toBeVisible();
    await expect(tab).toHaveText('');
  }
  await armor.focus();
  await armor.press('ArrowRight');
  await expect(jump).toBeFocused();
  await jump.press('Home');
  await expect(armor).toBeFocused();
  await expectClearBoard(page, 'Armor record');
  await expectNoOverlap(
    [
      { label: 'Title', locator: name },
      { label: 'Armor List', locator: list },
      { label: 'Armor', locator: armor },
      { label: 'Weapons', locator: jump },
      { label: 'Details', locator: details },
      { label: 'Close', locator: close },
    ],
    'Pinned unit navigation',
  );
  await page.screenshot({ path: info.outputPath('phone-armor-320.png') });
  await openArmorList(sheet, 'tap');
  await expectClearBoard(page, 'Armor list');
  await expectPinnedClose();
  await expect(sheet.getByTestId('location-row-head')).toBeInViewport({
    ratio: 1,
  });
  await list.tap();
  await expectArmorOverview(sheet);
  await expectPinnedClose();
  await jump.tap();
  await expect(list).toBeHidden();
  await expect(jump).toHaveAttribute('aria-selected', 'true');
  await expect(sheet.getByRole('tabpanel', { name: 'Weapons' })).toBeVisible();
  await expect(close).toBeInViewport({ ratio: 1 });
  await expectReadableWeapons(sheet);
  await expectPinnedClose();
  await expect(page.getByTestId('compact-focus')).toBeHidden();
  await page.screenshot({ path: info.outputPath('phone-unit-320.png') });
  const rows = weapons.getByTestId(/^weapon-row-/);
  await expect(rows).toHaveCount(7);
  const cannon = rows.filter({ hasText: 'AC/20' });
  const location = cannon.getByTestId(/^weapon-location-/);
  await expect(location).toHaveAttribute('title', 'Right Torso');
  await expect(location.locator('[aria-hidden="true"]')).toHaveText('RT');
  await expect(
    cannon.getByRole('cell', { name: '7', exact: true }),
  ).toHaveCount(1);
  await expect(
    cannon.getByRole('cell', { name: '20', exact: true }),
  ).toHaveCount(1);
  await expect(
    cannon.getByRole('img', { name: 'Ammo 10/10', exact: true }),
  ).toHaveCount(1);
  await expect(cannon.getByTestId(/^weapon-range-/)).toHaveText('3/6/9');
  await expectClearBoard(page, 'Weapon record');
  for (const row of await rows.all())
    await expect(row).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(viewport(390, 844));
  await expectReadableWeapons(sheet);
  await expect(weapons.locator('[data-weapon-headings]')).toBeInViewport({
    ratio: 1,
  });
  for (const row of await rows.all())
    await expect(row).toBeInViewport({ ratio: 1 });
  await expectClearBoard(page, 'All seven mounts with stats');
  await page.setViewportSize(viewport(320, 568));
  await expectReadableWeapons(sheet);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeInViewport({
    ratio: 1,
  });
  const fullNames = sheet.getByRole('button', { name: /^full names$/i });
  await fullNames.tap();
  await expect(fullNames).toHaveAttribute('aria-pressed', 'true');
  await expect(weapons).toHaveAttribute('data-full-names', 'true');
  await expect(location).toHaveText('Right Torso');
  await expectReadableWeapons(sheet);
  await expectPinnedClose();
  await cannon.scrollIntoViewIfNeeded();
  for (const [field, value] of [
    ['heat', '7'],
    ['damage', '20'],
    ['range', '3/6/9'],
    ['ammo', '10/10'],
  ]) {
    const cell = cannon.getByTestId(new RegExp('^weapon-' + field + '-'));
    await expect(cell).toContainText(value);
    await expect(cell).toBeInViewport({ ratio: 1 });
  }
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeInViewport({ ratio: 1, timeout: 1600 });
  await expectPinnedClose();
  await page.screenshot({ path: info.outputPath('phone-unit-full-320.png') });
  await expect(name).toBeInViewport({ ratio: 1 });
  await details.tap();
  await expectClearBoard(page, 'Pilot record');
  await expectPinnedClose();
  await expect(sheet.getByTestId('pilot-name')).toBeInViewport({ ratio: 1 });
  const quirks = sheet.locator('details').filter({ hasText: 'Quirks' });
  await expect(quirks).toHaveCount(1);
  await expect(quirks).not.toHaveAttribute('open', '');
  await quirks.locator('summary').tap();
  await expect(quirks).toHaveAttribute('open', '');
  await expect(quirks.getByText('Battle Fists (LA)')).toBeVisible();
  await armor.tap();
  await expectPinnedClose();
  await expect(sheet.getByTestId('location-armor-head')).toBeInViewport({
    ratio: 1,
  });
  await expect(name).toBeInViewport({ ratio: 1 });
  // Stress only the rendered labels. The tap still opens the actual goal.
  await round.locator('b').evaluate((el) => {
    el.textContent = '12';
  });
  await phase.evaluate((el) => {
    el.textContent = 'Early Melee';
  });
  await openBattleObjective(page);
  await goal.evaluate((el) => {
    el.textContent = 'Hold both objectives until turn 20';
  });
  for (const label of [round, phase])
    expect(
      await label.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  await expectNoOverlap(
    [
      { label: 'Round and phase', locator: status },
      { label: 'Menu', locator: page.getByTestId('compact-menu') },
    ],
    'Long objective',
  );
});

test('an open record leaves the focused unit and camera controls clear @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(320, 568));
  await page.goto('/gameplay/games/demo');
  await page.getByTestId('compact-status').tap();
  await page.getByTestId('rail-unit-unit-player-1').tap();
  await page.getByTestId('compact-focus').tap();
  await page.getByTestId('compact-unit').tap();
  const active = page
    .getByTestId('unit-token-unit-player-1')
    .getByTestId('tabletop-mech-model');
  await expect(active).toBeVisible();
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(async () => {
      await expectNoOverlap(
        [
          { label: 'Unit details', locator: panel(page) },
          { label: 'Round', locator: page.getByTestId('compact-status') },
          {
            label: 'Camera',
            locator: page.getByTestId(
              width === 1440 ? 'compact-lens' : 'isometric-rotation-controls',
            ),
          },
        ],
        'Inspection at ' + width,
      );
    }).toPass({ timeout: 2500 });
    if (width < 1440) await expectClearBoard(page, 'Open record');
    await page.screenshot({ path: info.outputPath('focus-' + width + '.png') });
  }
  // A manual zoom belongs to the player even when the drawer reopens.
  await page.getByTestId('compact-panel-close').tap();
  await expect(active).toBeInViewport({ ratio: 1 });
  await page.getByTestId('zoom-out-btn').tap();
  const map = page.getByTestId('map-viewport-sizer');
  const manual = await map.getAttribute('viewBox');
  const status = page.getByTestId('compact-status');
  await status.tap();
  await expect(panel(page)).toHaveAttribute('data-battle-panel', 'roster');
  await expect(map).toHaveAttribute('viewBox', manual!);
  await page.keyboard.press('Escape');
  await expect(status).toBeFocused();
  await expect(status).toHaveCSS('outline-style', 'solid');
  await status.tap();
  await expect(panel(page)).toBeVisible();
  await expect(page.locator(':focus')).toHaveCSS('outline-style', 'none');
  await status.tap();
  await page.getByTestId('compact-unit').tap();
  await expect(panel(page)).toBeVisible();
  await expect(map).toHaveAttribute('viewBox', manual!);
});

test('phone turn list and unit shortcuts leave the middle of the field clear @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await page.setViewportSize(viewport(720, 320));
  await plotGroundRoute(page, 'touch');
  const before = await draft(page);
  const focus = page.getByTestId('compact-focus');
  await expect(
    page.getByRole('button', { name: 'Team units', exact: true }),
  ).toHaveCount(0);
  const phase = page.getByTestId('compact-status');
  const sizer = page.getByTestId('map-viewport-sizer');
  // A player-set camera must survive every panel, including the round list.
  await page.mouse.move(360, 160);
  const initialCamera = await sizer.getAttribute('viewBox');
  await page.mouse.wheel(0, -100);
  await expect(sizer).not.toHaveAttribute('viewBox', initialCamera!);
  await phase.tap({ trial: true });
  const camera = await sizer.getAttribute('viewBox');
  await phase.tap();
  const turn = panel(page);
  await expect(turn).toHaveAttribute('data-battle-panel', 'roster');
  await page.screenshot({ path: info.outputPath('turn-list-720.png') });
  const strip = (await turn.boundingBox())!;
  await expect(page.getByTestId('zoom-in-btn')).toBeHidden();
  await expectClearBoard(page, 'turn order');
  expect.soft(strip.x).toBeGreaterThanOrEqual(360);
  expect.soft(strip.x + strip.width).toBeLessThanOrEqual(720);
  await expect.soft(turn.getByRole('heading')).toHaveCount(0, { timeout: 300 });
  await expect
    .soft(turn.getByTestId('rail-header-status'))
    .toHaveCount(0, { timeout: 300 });
  const units = turn.locator('button[data-force-tone]');
  await expect(units).toHaveCount(4);
  const current = turn.locator('button[data-force-tone][aria-current="true"]');
  await expect(current).toHaveCount(1);
  // A list opens at the instruction, even when its active unit is below it.
  await expect(
    turn.locator('button:focus').or(turn.and(page.locator(':focus'))),
  ).toHaveCount(1);
  await expect(turn).toHaveJSProperty('scrollTop', 0);
  for (const unit of await units.all()) {
    await unit.scrollIntoViewIfNeeded();
    await expect(unit).toBeInViewport({ ratio: 1 });
    const box = (await unit.boundingBox())!;
    expect.soft(box.height).toBeGreaterThanOrEqual(44);
    expect
      .soft(
        await unit.evaluate((node) => {
          const r = node.getBoundingClientRect();
          return node.contains(
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
          );
        }),
      )
      .toBe(true);
  }
  const rows = await units.evaluateAll((nodes) =>
    nodes.map((node) => {
      const { left, top, bottom } = node.getBoundingClientRect();
      return { left, top, bottom };
    }),
  );
  for (const [i, row] of rows.entries()) {
    expect.soft(row.left).toBeCloseTo(rows[0].left, 0);
    if (i) expect.soft(row.top).toBeGreaterThanOrEqual(rows[i - 1].bottom);
  }
  const morale = turn.getByRole('meter');
  await expect(morale).toHaveCount(0);
  // The menu holds the complete help and per-unit explanation. Opening
  // it must leave the same staged route and camera as the roster.
  await expect(turn.getByText(/Routes stay on the map/)).toHaveCount(0);
  await openBattleObjective(page);
  await expect(turn).toHaveAttribute('data-battle-panel', 'goal');
  await expect(turn.getByText(/Routes stay on the map/)).toBeHidden();
  await turn.getByRole('button', { name: 'Phase instructions' }).tap();
  await expect(
    turn.getByText(/Routes stay on the map until movement locks\.$/),
  ).toBeVisible();
  await expect(
    turn.getByText(/^Resolve required actions before advancing:/),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sizer).toHaveAttribute('viewBox', camera!);
  await expect(turn).toBeHidden();
  const name = (await focus.boundingBox())!;
  await expect(page.locator('[data-ally-cycle]')).toHaveCount(0);
  expect.soft(name.x).toBeLessThanOrEqual(12);
  expect.soft(name.x + name.width).toBeLessThan(150);
  expect.soft(Math.min(name.width, name.height)).toBeGreaterThanOrEqual(44);
  await expect.soft(focus).toHaveText('Atlas', { timeout: 300 });
  await focus.tap();
  await page.screenshot({ path: info.outputPath('team-list-720.png') });
  expect.soft((await turn.boundingBox())!.width).toBeLessThanOrEqual(148);
  await expect(turn.getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(focus).toBeFocused();
  expect(await draft(page)).toEqual(before);
  expect(await sizer.getAttribute('viewBox')).toBe(camera);
});

test('portrait keeps a long Mech name readable while swiping between allies @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(320, 568));
  // The starter list has no Thunderbolt. Launch a saved copy of its stock
  // construction so the name and roster exercise real unit labels.
  const variant = thunderbolt.model + '-' + Date.now().toString(36);
  const saved = await page.request.post('/api/units/custom', {
    data: {
      chassis: thunderbolt.chassis,
      variant,
      data: { ...thunderbolt, variant },
    },
  });
  expect(saved.status()).toBe(201);
  const { data } = await saved.json();
  expect(data.id).toMatch(/^custom-/);
  try {
    await startInteractiveQuickSkirmish(
      page,
      [
        new RegExp('^Add saved design Thunderbolt ' + variant + '$'),
        /Shadow Hawk SHD-2H/i,
      ],
      987,
    );
  } finally {
    const removed = await page.request.delete(
      '/api/units/custom/' + encodeURIComponent(data.id),
    );
    expect(removed.ok()).toBe(true);
  }
  await beginPlayerMovement(page);
  const focus = page.getByTestId('compact-focus');
  const original = await draft(page);
  for (const [width, height] of [
    [320, 568],
    [320, 720],
    [390, 844],
  ]) {
    await page.setViewportSize(viewport(width, height));
    for (const name of ['Thunderbolt', 'Shadow Hawk']) {
      await expect(focus).toHaveText(name);
      await checkPortraitAllies(page);
      await page.screenshot({
        path: info.outputPath(name + '-' + width + 'x' + height + '.png'),
      });
      if (name === 'Thunderbolt' && height === 720) {
        const team = focus;
        await team.tap();
        await page.screenshot({
          path: info.outputPath('thunderbolt-team.png'),
        });
        const member = panel(page)
          .getByRole('button', { name: /Thunderbolt/ })
          .first();
        await expect(member).toBeInViewport({ ratio: 1 });
        expect.soft((await member.boundingBox())!.height).toBe(44);
        await team.tap();
      }
      await swipeAlly(page);
    }
  }
  await page.setViewportSize(viewport(568, 320));
  await expect(focus).toHaveText('Thunderbolt');
  await page.screenshot({ path: info.outputPath('thunderbolt-landscape.png') });
  expect
    .soft(
      await focus
        .locator('strong')
        .evaluate((node) => node.scrollWidth <= node.clientWidth),
    )
    .toBe(true);
  expect(await draft(page)).toEqual(original);
});

test('one map and one order survive touch, inspection and rotation @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await checkMap(page);
  await page.screenshot({ path: info.outputPath('portrait.png') });
  await page.setViewportSize(viewport(720, 320));
  await checkMap(page);
  await page.screenshot({ path: info.outputPath('landscape.png') });
  const exposed = await page
    .locator('[data-reachable="true"]')
    .evaluateAll((hexes) =>
      hexes.map((hex) => hex.getBoundingClientRect().width),
    );
  expect(Math.max(...exposed)).toBeGreaterThan(30);
  await expect(page.getByTestId('isometric-rotation-heading')).toHaveAttribute(
    'data-isometric-rotation-step',
    /^[15]$/,
  );
  const board = await page.getByTestId('hex-map-container').elementHandle();
  const composer = await page
    .getByTestId('movement-intent-composer')
    .elementHandle();
  await plotGroundRoute(page, 'touch');
  await expect(orders(page)).toContainText(/choose mode/i);
  await expect(panel(page)).toBeHidden();
  await orders(page).tap();
  await expect(panel(page)).toBeVisible();
  await checkMovementStrip(page);
  await expect(page.getByTestId('budget-option-run')).toHaveAccessibleName(
    /Run budget .*heat.*fire/i,
  );
  await page.screenshot({ path: info.outputPath('choose-mode-720.png') });
  const facing = page.getByTestId('facing-picker-selection');
  await showPad(page);
  await expect(page.getByTestId('budget-option-run')).toBeHidden();
  for (const name of [
    'Step forward',
    'Step backward',
    'Turn left',
    'Turn right',
  ]) {
    const button = page.getByRole('button', { name, exact: true });
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await expectUndoClear(page, 'Turning');
  const originalFacing = await facing.textContent();
  await page.getByRole('button', { name: 'Turn right', exact: true }).tap();
  await expect(facing).not.toHaveText(originalFacing!);
  await orders(page).tap();
  await page.getByTestId('budget-option-run').tap();
  await checkMovementStrip(page);
  await expect(
    orders(page).getByTestId('movement-lock-in-summary'),
  ).toContainText(/Heat.*Def.*Fire/);
  await expect(page.getByTestId('focused-movement-effects')).toBeHidden();
  await showUnitActions(page);
  await expect(page.getByTestId('focused-movement-effects')).toBeVisible();
  await expect(
    page.getByTestId('focused-movement-effects').locator('[data-effect]'),
  ).toHaveCount(4);
  await closeBattlePanel(page);
  await orders(page).tap();
  const tip = page.getByTestId('waypoint-route-total');
  await expect(tip).toHaveAttribute('data-route-total-mode', 'run');
  await expect(tip.locator('rect,text')).toHaveCount(0);
  await expect(
    page.locator('[data-waypoint-last="true"] [data-route-facing]'),
  ).toHaveCount(1);
  await expect(page.getByTestId('budget-option-run')).toContainText(
    /\d+ of 5 MP/,
  );
  await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
  await expect(page.getByTestId('movement-lock-in-btn')).toBeInViewport({
    ratio: 1,
  });
  await page.screenshot({
    path: info.outputPath('landscape-orders.png'),
    animations: 'disabled',
  });
  const before = await draft(page);
  expect(before.items.length).toBeGreaterThan(0);
  const picked = await readPickedOrder(page, 'run');
  expect(picked.facingLabel).not.toBe(originalFacing!.trim());
  await page.setViewportSize(viewport(320, 720));
  await expect(panel(page)).toBeVisible();
  await checkMovementStrip(page);
  await checkPortraitEdges(page);
  await page.screenshot({ path: info.outputPath('portrait-orders.png') });
  const dial = page.getByTestId('facing-picker-trigger');
  await showPad(page);
  // A cross round the facing: turns on its row, steps in its column.
  for (const [name, along] of [
    ['Turn left', 'y'],
    ['Turn right', 'y'],
    ['Step forward', 'x'],
    ['Step backward', 'x'],
  ] as const) {
    const button = page.getByRole('button', { name, exact: true });
    expect((await button.boundingBox())![along]).toBeCloseTo(
      (await dial.boundingBox())![along],
      0,
    );
    await expectTouchSquare(button);
  }
  await page.screenshot({ path: info.outputPath('portrait-turning.png') });
  await orders(page).tap();
  await expect(page.getByTestId('budget-option-run')).toBeVisible();
  // The price of the route is on the speed itself; no list repeats it.
  await expect(page.getByTestId('movement-cost-ledger')).toHaveCount(0);
  await expect(page.getByTestId('budget-option-run')).toContainText(
    picked.price,
  );
  const posture = page.getByTestId('movement-posture-palette');
  await expect(posture).toBeVisible();
  await page.screenshot({ path: info.outputPath('postures-320.png') });
  const small = async () => {
    const bounds = (await panel(page).boundingBox())!;
    expect(bounds.width * bounds.height).toBeLessThan((320 * 720) / 5);
  };
  await small();
  // The orders of the unit itself are in its equipment menu.
  await showUnitActions(page);
  await expect(posture).toBeHidden();
  await expect(
    panel(page).getByRole('button', { name: 'Shut Down', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await closeBattlePanel(page);
  // The keys are in the map's tools.
  await openMovementKey(page);
  await expect(page.getByTestId('budget-option-run')).toBeHidden();
  await page.screenshot({ path: info.outputPath('movement-key-320.png') });
  await closeBattlePanel(page);
  await expect(page.getByTestId('movement-lock-in-btn')).toBeInViewport({
    ratio: 1,
  });
  await orders(page).tap();
  await checkMovementStrip(page);
  expect(await draft(page)).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(orders(page)).toBeFocused();
  await expect(orders(page)).toContainText(/run.*MP/i);
  await checkBoardLockIn(page);
  await checkBoardSummary(page, picked);
  await orders(page).tap();
  await expect(panel(page)).toBeVisible();
  expect(await draft(page)).toEqual(before);
  await orders(page).tap();
  await expect(orders(page)).toBeFocused();
  await page.screenshot({
    path: info.outputPath('portrait-board-lock-in.png'),
    animations: 'disabled',
  });
  expect(await draft(page)).toEqual(before);
  await page.getByTestId('compact-status').tap();
  await expect(page.getByTestId('tactical-turn-rail')).toBeVisible();
  await showForce(panel(page), 'allied');
  const railMarauder = page
    .getByTestId('rail-force-allied-list')
    .getByRole('button', { name: /Marauder/i });
  const teammate = (await railMarauder.getAttribute('data-testid'))!.replace(
    /^rail-unit-/,
    '',
  );
  await railMarauder.tap();
  await expect(panel(page)).toBeHidden();
  await expect(page.getByTestId('compact-battle')).toHaveAttribute(
    'data-focus-unit',
    teammate,
  );
  await page.getByTestId('compact-focus').tap();
  await panel(page)
    .getByRole('button', { name: /Show battlefield from Marauder/ })
    .tap();
  await page.getByTestId('compact-status').tap();
  await page.keyboard.press('Backspace');
  expect(await draft(page)).toEqual(before);
  await page.getByTestId('compact-status').tap();
  await page.getByTestId('compact-focus').tap();
  await page.setViewportSize(viewport(720, 320));
  await page.getByTestId('compact-unit').tap();
  await expect(panel(page)).toContainText('Atlas');
  await page.getByTestId('compact-panel-close').tap();
  expect(await draft(page)).toEqual(before);
  await checkBoardLockIn(page);
  await checkBoardSummary(page, picked);
  await page.screenshot({
    path: info.outputPath('landscape-board-lock-in.png'),
    animations: 'disabled',
  });
  await page.setViewportSize(viewport(844, 390));
  await checkMap(page);
  expect(await board!.evaluate((n) => n.isConnected)).toBe(true);
  expect(await composer!.evaluate((n) => n.isConnected)).toBe(true);
  await checkBoardLockIn(page);
  await checkBoardSummary(page, picked);
  expect(await draft(page)).toEqual(before);
  await page.getByTestId('movement-lock-in-btn').tap();
  await expect(panel(page)).toBeHidden();
  // The committed declaration carries the heading and mode the summary showed.
  await expect
    .poll(() =>
      page.evaluate((actor) => {
        const events =
          window.__ZUSTAND_STORES__!.gameplay.getState().session?.events ?? [];
        const declared = [...events]
          .reverse()
          .find(
            (event) =>
              String(event.type) === 'movement_declared' &&
              (event.payload as { unitId?: string }).unitId === actor,
          );
        const payload = declared?.payload as
          | { facing: number; movementType: string }
          | undefined;
        return (
          payload && { facing: payload.facing, mode: payload.movementType }
        );
      }, before.actor),
    )
    .toEqual({ facing: picked.facing, mode: picked.mode });
  await expect(
    page.locator(
      '[data-testid="movement-arrow"][data-mode="run"][data-state="locked"][data-side="ally"]',
    ),
  ).toHaveCount(1);
  await orders(page).tap();
  // Holding and passing leave the same unit behind, so only Hold is offered.
  await expect(
    page.getByRole('button', { name: 'Pass Activation', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: /^Hold Position/ }).tap();
  await expect(advance(page)).toBeEnabled();
  await expect(advance(page)).toContainText('Lock Movement');
});

// Two tests, so that a slow machine finishes each within its time.
for (const sizes of [
  [
    [900, 720],
    [720, 320],
    [320, 720],
  ],
  [
    [390, 844],
    [1280, 720],
  ],
]) {
  const at = sizes.map(([width]) => width).join(', ');
  test(`Map floats by its trigger without taking a column or a row from the battlefield at ${at} @game`, async ({
    page,
  }, info) => {
    await startMobile(page);
    await plotGroundRoute(page, 'touch');
    const before = await draft(page);
    const field = page.getByTestId('hex-map-container');
    const board = await field.elementHandle();
    for (const [width, height] of sizes) {
      await page.setViewportSize(viewport(width, height));
      const wide = width >= 1024;
      const phone = width < 768 || height < 600;
      await expect(page.locator('[data-phone-battle]')).toHaveCount(
        phone ? 1 : 0,
      );
      await expect(
        page.getByTestId(wide ? 'desktop-battle' : 'compact-battle'),
      ).toBeVisible();
      await expect(
        page.getByTestId(wide ? 'compact-battle' : 'desktop-battle'),
      ).toHaveCount(0);
      const trigger = page.getByTestId('compact-map');
      const tools = panel(page);
      if (phone) {
        await expect(trigger).toBeHidden();
        await page.getByTestId('compact-menu').tap();
      }
      await expect(trigger).toBeVisible();
      const full = { x: 0, y: 0, width, height };
      await expect.poll(() => field.boundingBox()).toEqual(full);
      // A viewport resize may reframe the default camera. Once settled, opening
      // the tools must not change either its world view or its on-screen box.
      await trigger.tap({ trial: true });
      const view = page.getByTestId('map-viewport-sizer');
      const camera = await view.getAttribute('viewBox');
      await trigger.tap();
      await expect(tools).toHaveAttribute('data-battle-panel', 'map');
      await expect(tools).toBeInViewport({ ratio: 1 });
      await page.screenshot({
        path: info.outputPath('map-overlay-' + width + '.png'),
        animations: 'disabled',
      });
      expect(await field.boundingBox()).toEqual(full);
      expect(await board!.evaluate((node) => node.isConnected)).toBe(true);
      expect
        .soft(await view.getAttribute('viewBox'), 'Map opened at ' + width)
        .toBe(camera);
      await expect
        .soft(tools.getByRole('tooltip'))
        .toHaveCount(0, { timeout: 500 });
      const box = (await tools.boundingBox())!;
      expect(box.y + box.height).toBeLessThan(height);
      expect(box.x + box.width).toBeLessThan(width);
      await checkToolRow(page, 'compact-map');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await expect(tools.getByTestId('projection-tabletop')).toBeVisible();
      if (phone) await expect(tools.getByTestId('zoom-in-btn')).toBeVisible();
      else await expect(tools.getByTestId('zoom-in-btn')).toBeHidden();
      await expect(tools.getByTestId('overlay-toggle-cover')).toBeHidden();
      await expect(page.getByTestId('compact-camera')).toHaveCount(0);
      const zooms = await measureEach(
        page.getByTestId('zoom-in-btn'),
        page.getByTestId('zoom-out-btn'),
        page.getByTestId('reset-view-btn'),
      );
      expectSquares(zooms, 'the zoom buttons at ' + width);
      for (const control of zooms) {
        expect(control.inView).toBe(true);
        if (phone) {
          expect(control.x).toBeGreaterThanOrEqual(box.x);
          expect(control.x + control.width).toBeLessThanOrEqual(
            box.x + box.width,
          );
        } else expect(control.x).toBeLessThan(14);
      }
      const turns = await measureEach(
        page.getByTestId('projection-rotate-left'),
        page.getByTestId('projection-rotate-right'),
      );
      expectSquares(turns, 'both turn buttons at ' + width);
      for (const turn of turns) expect(turn.y).toBeGreaterThan(height - 60);
      const [l, r] = turns;
      expect((l.x + r.x + r.width) / 2).toBeCloseTo(width / 2, 0);
      await page.screenshot({
        path: info.outputPath('map-camera-' + width + '.png'),
        animations: 'disabled',
      });
      await mapTools(page, 'Terrain');
      await checkToolRow(page, 'compact-terrain');
      await expect(tools.getByTestId('projection-tabletop')).toBeHidden();
      await expect(tools.getByTestId('zoom-in-btn')).toBeHidden();
      await page.screenshot({
        path: info.outputPath('map-layers-' + width + '.png'),
        animations: 'disabled',
      });
      const layer = tools.getByRole('button', { name: 'Cover', exact: true });
      const wasOn = await layer.getAttribute('aria-pressed');
      await layer.tap();
      await expect(layer).toHaveAttribute(
        'aria-pressed',
        String(wasOn !== 'true'),
      );
      await layer.tap();
      await expect(layer).toHaveAttribute('aria-pressed', wasOn!);
      const target = page.getByTestId('compact-targeting');
      await mapTools(page, 'Targeting');
      await checkToolRow(page, 'compact-targeting');
      await expect(layer).toBeHidden();
      await expect(tools.getByTestId('overlay-toggle-los')).toBeVisible();
      if (phone) await closeBattlePanel(page);
      else await target.tap();
      await expect(
        phone ? page.getByTestId('compact-menu') : target,
      ).toBeFocused();
      await expectPanelClosed(page);
      expect(await field.boundingBox()).toEqual(full);
      expect
        .soft(await view.getAttribute('viewBox'), 'Map closed at ' + width)
        .toBe(camera);
      expect(await draft(page)).toEqual(before);
      // With a route planned neither Hold nor Pass would keep it.
      for (const id of ['compact-hold', 'compact-pass'])
        await expect(page.getByTestId(id)).toHaveCount(0);
    }
  });
}

test('opening the other battle overlays leaves the same playable field and staged move @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await plotGroundRoute(page, 'touch');
  await orders(page).tap();
  await page.getByTestId('budget-option-run').tap();
  await orders(page).tap();
  const staged = await draft(page);
  const map = page.getByTestId('hex-map-container');
  const viewport = page.getByTestId('map-viewport-sizer');
  for (const size of [
    { width: 900, height: 720 },
    { width: 720, height: 320 },
    { width: 320, height: 720 },
  ]) {
    await page.setViewportSize(size);
    // Both tablet and phone use compact-battle. Wait for the new controls
    // and their fit insets before recording the camera for this size.
    await expect(page.getByTestId('compact-round-bar')).toHaveCount(
      size.width === 900 ? 0 : 1,
    );
    await checkMap(page);
    const { width } = size;
    const team = page.getByTestId('compact-focus');
    const buttons = [
      page.getByTestId('compact-status'),
      page.getByTestId('compact-menu'),
      team,
      orders(page),
    ];
    if (width === 900)
      buttons.push(
        page.getByTestId('compact-map'),
        page.getByTestId('compact-unit'),
      );
    // A resize may reframe the camera, so let it settle before reading it. After
    // that each closed overlay must leave it as it was.
    await buttons[0].tap({ trial: true });
    await page.mouse.move(width / 2, size.height / 2);
    const initialCamera = await viewport.getAttribute('viewBox');
    await page.mouse.wheel(0, -100);
    await expect(viewport).not.toHaveAttribute('viewBox', initialCamera!);
    await buttons[0].tap({ trial: true });
    const camera = await viewport.getAttribute('viewBox');
    for (const trigger of buttons) {
      const roundBar = page.locator('[data-battle-window="round"]');
      const folded = (await roundBar.boundingBox())!;
      await trigger.tap();
      await expect(panel(page)).toBeInViewport({ ratio: 1 });
      const key = await panel(page).getAttribute('data-battle-panel');
      const name = key + '-' + width;
      if (width !== 900) await expectClearBoard(page, name);
      await page.screenshot({
        path: info.outputPath('floating-' + name + '.png'),
        animations: 'disabled',
      });
      const [field, view, bounds] = await Promise.all([
        map.boundingBox(),
        viewport.getAttribute('viewBox'),
        panel(page).boundingBox(),
      ]);
      expect(field, name).toEqual({ x: 0, y: 0, ...size });
      expect.soft(view, name).toBe(camera);
      const box = bounds!;
      expect
        .soft(
          box.width * box.height,
          name + ' must leave most of the board exposed',
        )
        .toBeLessThan((size.width * size.height) / 2);
      if (key === 'roster' || key === 'team') {
        if (key === 'roster' && size.height >= 540) {
          const phase = (await trigger.boundingBox())!;
          // The list is centred under the one joined bar at every width.
          expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
          expect(phase.x + phase.width).toBeGreaterThan(box.x);
          expect(box.y).toBeGreaterThanOrEqual(phase.y + phase.height);
          expect(box.y + box.height).toBeLessThan(size.height / 2);
        } else if (key === 'roster') {
          expect(box.x).toBeGreaterThanOrEqual(width / 2);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
        } else {
          expect(box.x + box.width).toBeLessThanOrEqual(
            // Beside the record button, and as wide as the name below it.
            Math.min(width > size.height ? 208 : 164, width / 2),
          );
        }
        await expect(panel(page).getByRole('heading')).toHaveCount(0);
        await trigger.tap();
      } else if (key === 'menu' || key === 'orders' || key === 'map') {
        if (key === 'menu' && width !== 900) {
          expect(box.width).toBeLessThanOrEqual(236);
          // The menu continues straight down from the bar even on a short
          // landscape phone where the bar lives against the right edge.
          const bar = (await roundBar.boundingBox())!;
          expect(bar.x).toBeCloseTo(folded.x, 0);
          expect(bar.width).toBeCloseTo(folded.width, 0);
          if (size.width > size.height)
            expect(box.x + box.width).toBeCloseTo(bar.x + bar.width, 0);
          else
            expect(box.x + box.width / 2).toBeCloseTo(bar.x + bar.width / 2, 0);
          expect(box.y).toBeCloseTo(bar.y + bar.height, 0);
        } else if (size.width < size.height) {
          const columns = key === 'orders' ? 2 : 1;
          expect(box.width).toBeLessThanOrEqual(48 * columns);
          expect(box.x).toBeGreaterThan(size.width - 10 - 48 * columns);
        } else expect(box.height).toBeLessThanOrEqual(120);
        await expect(panel(page).getByRole('heading')).toHaveCount(0);
        await trigger.tap();
      } else {
        await expect(page.getByTestId('compact-panel-close')).toBeInViewport({
          ratio: 1,
        });
        await page.getByTestId('compact-panel-close').tap();
      }
      await expect(panel(page)).toBeHidden();
      await expect(trigger).toBeFocused();
      expect
        .soft(await viewport.getAttribute('viewBox'), 'closed ' + name)
        .toBe(camera);
      expect(await draft(page)).toEqual(staged);
    }
  }

  // Terrain moves into the menu while its layer still owns focus.
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.getByTestId('compact-terrain')).toBeVisible();
  await mapTools(page, 'Terrain');
  const cover = panel(page).getByRole('button', { name: 'Cover', exact: true });
  await cover.focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('compact-round-bar')).toBeVisible();
  await expect(cover).toBeFocused();
  await closeBattlePanel(page);
  await expect(page.getByTestId('compact-menu')).toBeFocused({ timeout: 2000 });
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('compact-terrain')).toBeVisible();
  await closeBattlePanel(page);
  expect(await draft(page)).toEqual(staged);
});

async function expectGmIconRow(page: Page, count: number) {
  const actions = page.getByTestId('command-group-gm').getByRole('button');
  await expect(actions).toHaveCount(count);
  const row = await measure(actions);
  expect(new Set(row.map(({ y }) => y)).size).toBe(1);
  for (const button of row) {
    expect(button.iconOnly && button.inView).toBe(true);
    expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
  }
  expectSquares(row, 'Game Master menu');
}

test('empty Game Master tools show one row of battle orders on short screens @game', async ({
  page,
}) => {
  await page.setViewportSize(viewport(320, 568));
  await page.goto('/gameplay/games/demo?mode=gm');
  await page.getByTestId('compact-orders').click();
  const orders = page.getByTestId('command-group-gm');
  await expect(orders.getByRole('button')).toHaveCount(5);
  await expect(orders.getByText('Select a unit for its orders')).toHaveCount(0);
  await expect(
    orders.locator('[data-gm-scope="battle"] [data-command-id]'),
  ).toHaveCount(5);
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [390, 844],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await expectGmIconRow(page, 5);
    await expectClearBoard(page, 'Game Master without a unit');
  }
  await page.getByTestId('unit-token-unit-player-1').click();
  await expectGmIconRow(page, 4);
  await expect(orders.getByTestId('command-btn-gm.set-objective')).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Show battle orders' }).click();
  for (const [width, height] of [
    [320, 568],
    [568, 320],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await expect(
      orders.getByTestId('command-btn-gm.set-objective'),
    ).toBeInViewport({ ratio: 1 });
    await expectClearBoard(page, 'Game Master battle orders');
  }
  await page.getByRole('button', { name: 'Show unit orders' }).click();
  await page.getByTestId('command-btn-gm.set-damage').click();
  const header = page
    .getByTestId('gm-intervention-confirmation')
    .locator('[data-battle-heading]');
  await expect(header).toContainText('Atlas');
  await expect(header).toContainText('Left Arm');
  await expect(page.getByTestId('gm-intervention-approve')).toBeDisabled();
  await expect(page.getByTestId('order-corner')).not.toContainText('No change');
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [568, 320],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await expect(page.getByTestId('gm-intervention-approve')).toBeInViewport({
      ratio: 1,
    });
    await expectClearBoard(page, 'Game Master before a correction');
    await expect
      .poll(() =>
        header
          .locator('h3, [data-place-choice] strong')
          .evaluateAll((nodes) =>
            nodes.every(
              (el) =>
                el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1,
            ),
          ),
      )
      .toBe(true);
  }
  await page.getByTestId('gm-intervention-cancel').click();
  await page.getByTestId('command-btn-gm.set-heat-ammo').click();
  for (const [width, height] of [
    [568, 320],
    [320, 568],
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize(viewport(width, height));
    const heat = page.getByTestId('gm-value-heat');
    await heat.fill(width === 320 ? '6' : '5');
    await expect(heat).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('gm-value-rounds')).toBeInViewport({
      ratio: 1,
    });
    const bin = page.getByTestId('gm-value-bin');
    await expect(bin.locator('strong')).toHaveText('LRM 20 · LT');
    await expect(bin).toHaveAttribute('title', 'LRM 20 · Left Torso');
    const lines = await bin
      .locator('strong')
      .evaluate(
        (el) =>
          el.getBoundingClientRect().height /
          parseFloat(getComputedStyle(el).lineHeight),
      );
    expect(lines).toBeLessThanOrEqual(1);
    if (width < 1440) await expectClearBoard(page, 'Game Master editing heat');
    await page.screenshot({
      path: test.info().outputPath('gm-heat-' + width + '.png'),
    });
  }
});

test('the battle menu opens the game master tools and they lead back @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await openGmTools(page);
  const gmOrders = page.getByTestId('command-group-gm');
  await expect(gmOrders.getByRole('button')).toHaveCount(4);
  await expect(page.getByTestId('command-btn-gm.set-damage')).toBeInViewport({
    ratio: 1,
  });
  await page.getByRole('button', { name: 'Show battle orders' }).tap();
  await expect(gmOrders.getByRole('button')).toHaveCount(5);
  await expect(page.getByTestId('command-btn-gm.advance-phase')).toBeInViewport(
    { ratio: 1 },
  );
  await page.getByRole('button', { name: 'Show unit orders' }).tap();
  await expect(gmOrders.getByRole('button')).toHaveCount(4);
  await expect(page.getByTestId('movement-lock-in-btn')).toHaveCount(0);
  // The map is clear at once, also of what the unit's own orders draw.
  for (const id of ['movement-bands', 'firing-arc-overlay', 'map-paint-key'])
    await expect(page.getByTestId(id)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('tools-open.png') });
  // One close: the cross. It leaves the map free and the mode on.
  await expect(panel(page).getByRole('link')).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Close panel' }).tap();
  await expect(panel(page)).toBeHidden();
  await expect(page).toHaveURL(/[?&]mode=gm/);
  await page.getByTestId('compact-orders').tap();
  // A tap picks the unit to correct; the tools stay open and name it.
  const enemy = await page.evaluate(
    () =>
      window
        .__ZUSTAND_STORES__!.gameplay.getState()
        .session!.units.find(
          (u) => u.side === 'opponent' && u.ammoConstruction?.length,
        )!,
  );
  await page.getByTestId('unit-token-' + enemy.id).tap();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByRole('heading').locator('..')).toContainText(
    enemy.name.split(' ')[0],
  );
  await page.setViewportSize(viewport(390, 844));
  await page.getByTestId('command-btn-gm.set-damage').tap();
  const confirm = page.getByTestId('gm-intervention-confirmation');
  const armor = confirm.getByLabel('Armor', { exact: true });
  await expect(confirm).toBeFocused();
  await expect(armor).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('set-damage-390.png') });
  const damaged = () =>
    page.evaluate((id) => {
      const { session, ui } = window.__ZUSTAND_STORES__!.gameplay.getState();
      const { armor } = session!.currentState.units[id];
      return { left: armor.left_arm, picked: ui.selectedUnitId === id };
    }, enemy.id);
  await chooseBattleValue(confirm.getByLabel('Location', { exact: true }), {
    label: 'Left Arm',
  });
  await armor.fill('3');
  await page.getByTestId('gm-intervention-approve').tap();
  await expect.poll(damaged).toEqual({ left: 3, picked: false });
  // Choose a destination on the board, then turn the facing arrow.
  const placed = () =>
    page.evaluate((id) => {
      const { position, facing } =
        window.__ZUSTAND_STORES__!.gameplay.getState().session!.currentState
          .units[id];
      return { ...position, facing };
    }, enemy.id);
  const from = await placed();
  const to = { q: from.q, r: from.r + 1, facing: (from.facing + 1) % 6 };
  await page.getByTestId('command-btn-gm.set-position-facing').tap();
  await expect(confirm).toBeFocused();
  await expect(confirm.getByLabel('Hex')).toHaveValue('');
  await page.screenshot({ path: info.outputPath('set-position-390.png') });
  await page.getByTestId('hex-' + to.q + '-' + to.r).tap();
  await expect(confirm.getByLabel('Hex')).toHaveValue(to.q + ',' + to.r);
  await chooseBattleValue(
    confirm.getByLabel('Facing', { exact: true }),
    String(to.facing),
  );
  await page.getByTestId('gm-intervention-approve').tap();
  await expect.poll(placed).toEqual(to);
  // One approval sets the heat and the rounds of a bin.
  await page.getByTestId('command-btn-gm.set-heat-ammo').tap();
  await expect(confirm).toBeFocused();
  await confirm.getByLabel('Heat', { exact: true }).fill('6');
  await confirm.getByLabel('Rounds', { exact: true }).fill('1');
  await expect(page.getByTestId('gm-intervention-public-effect')).toContainText(
    /Heat 6 · Ammo .*: 1 round$/,
  );
  await page.screenshot({ path: info.outputPath('set-heat-ammo-390.png') });
  await page.getByTestId('gm-intervention-approve').tap();
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const { heat, ammoState } =
          window.__ZUSTAND_STORES__!.gameplay.getState().session!.currentState
            .units[id];
        return [
          heat,
          Object.values(ammoState ?? {}).some((b) => b.remainingRounds === 1),
        ];
      }, enemy.id),
    )
    .toEqual([6, true]);
  await leaveGmTools(page);
  // The unit whose turn it is has the player's orders again.
  await expect(page.getByTestId('compact-orders')).toHaveAttribute(
    'data-move-step',
    /./,
  );
  await page.getByTestId('compact-menu').tap();
  await expect(
    page.getByRole('link', { name: 'Game Master Tools' }),
  ).toBeVisible();
});

test('widening the window under the game master tools loses neither the selection nor the drafted move @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await plotGroundRoute(page, 'touch');
  const staged = await draft(page);
  await openGmTools(page);
  await expect(page.getByTestId('command-btn-gm.set-damage')).toBeVisible();
  await page.screenshot({ path: info.outputPath('tools-over-draft.png') });
  const selected = () =>
    page.evaluate(
      () => window.__ZUSTAND_STORES__!.gameplay.getState().ui.selectedUnitId,
    );
  const active = await selected();
  const enemy = await page.evaluate(
    () =>
      window
        .__ZUSTAND_STORES__!.gameplay.getState()
        .session!.units.find((u) => u.side === 'opponent')!,
  );
  await page.getByTestId('unit-token-' + enemy.id).tap();
  const title = panel(page).getByRole('heading');
  await expect(title).toHaveAttribute(
    'title',
    'Game Master Tools · ' + enemy.name,
  );
  // A turned phone goes on with the picked unit.
  await page.setViewportSize({ width: 720, height: 320 });
  await expect(title).toHaveAttribute(
    'title',
    'Game Master Tools · ' + enemy.name,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  // The wide battle keeps its map and shows the same tools for the same unit.
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(title).toHaveAttribute(
    'title',
    'Game Master Tools · ' + enemy.name,
  );
  await expect(page.getByTestId('command-btn-gm.set-damage')).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByTestId('movement-lock-in-btn')).toHaveCount(0);
  await expectGmIconRow(page, 4);
  await page.screenshot({ path: info.outputPath('tools-wide.png') });
  await leaveGmTools(page);
  await expect.poll(selected).toBe(active);
  expect(await draft(page)).toEqual(staged);
  await page.setViewportSize(viewport(320, 720));
  await expect(page.getByTestId('movement-bands')).toBeVisible();
  expect(await selected()).toBe(active);
  expect(await draft(page)).toEqual(staged);
});

test('small phones leave 70% of the field clear while deciding initiative and reviewing movement @game', async ({
  page,
}) => {
  // Ten states at four sizes, each measured after the map has settled.
  test.setTimeout(90_000);
  await page.setViewportSize(viewport(320, 568));
  await startInteractiveQuickSkirmish(page, undefined, 987);
  const check = async (name: string) => {
    for (const [width, height] of [
      [480, 320],
      [320, 480],
      [568, 320],
      [320, 568],
    ]) {
      await page.setViewportSize(viewport(width, height));
      await expect(page.getByTestId('hex-map-container')).toHaveCSS(
        'width',
        width + 'px',
      );
      await expectClearBoard(page, name);
    }
  };
  await advance(page).tap();
  const first = page.getByRole('button', { name: 'Go first', exact: true });
  await expect(first).toBeVisible();
  await check('Initiative decision');
  await expectTouchSquare(
    first,
    page.getByRole('button', { name: 'Let the enemy go first' }),
  );
  await first.tap();
  // The first mover briefly replaces the phase text in the same row.
  // Its appearance and dismissal must not resize the glass behind them.
  await expect(page.getByTestId('phase-change-announcer')).toBeVisible();
  const glass = page.locator('[data-battle-window="round"]');
  const row = page.getByTestId('compact-round-bar');
  const notice = (await page
    .getByTestId('phase-change-announcer')
    .boundingBox())!;
  const bar = (await row.boundingBox())!;
  expect(notice.y + notice.height).toBeLessThanOrEqual(bar.y + bar.height + 1);
  expect((await glass.boundingBox())!.width).toBe(
    (await row.boundingBox())!.width,
  );
  await expect(page.getByTestId('movement-bands')).toBeVisible();
  const mover = (await draft(page)).actor;
  const focus = page.getByTestId('compact-focus');
  await expect(focus).toHaveText('Atlas');
  const activeLabel = page.getByTestId('unit-focus-label-' + mover);
  await expect(activeLabel).toHaveAccessibleName(/Atlas/);
  // A pointer left over the board after rotating replaces the cost at that
  // hex with a path preview. Both occupy the same space and must stay clear.
  const prices = page.locator(
    '[data-testid^="hex-movement-badge-"] > rect, [data-testid^="hex-mp-badge-"] > rect',
  );
  for (const size of [viewport(568, 320), viewport(320, 568)]) {
    await page.setViewportSize(size);
    await expect(page.getByTestId('hex-map-container')).toHaveCSS(
      'width',
      size.width + 'px',
    );
    await expect(activeLabel).toBeInViewport({ ratio: 1 });
    // Folding the directional pad for a round topic must not release
    // its camera space, even before the first manual pan or zoom.
    const board = page.getByTestId('map-viewport-sizer');
    const before = await board.getAttribute('viewBox');
    expect(before).toBeTruthy();
    await openBattleObjective(page);
    await expect(board).toHaveAttribute('viewBox', before!);
    await page.getByTestId('compact-status').tap();
    await expect(panel(page)).toHaveAttribute('data-battle-panel', 'roster');
    await expect(board).toHaveAttribute('viewBox', before!);
    await page.getByTestId('compact-status').tap();
    await expect(board).toHaveAttribute('viewBox', before!);
    const reachable = await page.locator('[data-reachable="true"]').count();
    expect(reachable).toBeGreaterThan(0);
    await expect(prices).toHaveCount(reachable, { timeout: 3000 });
    await expect
      .poll(() => coveredDestinations(page), {
        message:
          'Every reachable hex can be tapped from the movement overview at ' +
          size.width,
        timeout: 3000,
      })
      .toEqual([]);
    await expect
      .poll(
        () =>
          prices.evaluateAll((costs) => {
            const obstacles = [
              ...document.querySelectorAll(
                '[data-testid="tabletop-label"] > g > rect:first-child, [data-testid="projection-rotate-left"], [data-testid="projection-rotate-right"]',
              ),
            ];
            return obstacles.flatMap((plate) => {
              const a = plate.getBoundingClientRect();
              return costs
                .filter((cost) => {
                  const b = cost.getBoundingClientRect();
                  return (
                    a.left < b.right &&
                    a.right > b.left &&
                    a.top < b.bottom &&
                    a.bottom > b.top
                  );
                })
                .map((cost) => [
                  plate.parentElement?.textContent,
                  cost.parentElement?.getAttribute('data-testid'),
                ]);
            });
          }),
        {
          message: 'Names and rotation controls must clear movement costs',
          timeout: 3000,
        },
      )
      .toEqual([]);
  }
  await orders(page).tap();
  await expect(panel(page).locator('[data-posture-action]')).not.toHaveCount(0);
  await check('Movement tools');
  await closeBattlePanel(page);
  await openMovementKey(page);
  await check('Movement Key');
  await closeBattlePanel(page);
  await showUnitActions(page);
  await check('Equipment');
  await openAmmoDumps(page);
  await check('Ammunition dumps');
  await closeBattlePanel(page);
  await plotGroundRoute(page, 'touch');
  await orders(page).tap();
  await page.getByTestId('budget-option-run').tap();
  await page.setViewportSize(viewport(480, 320));
  const dial = page.getByTestId('facing-picker-trigger');
  await showPad(page);
  for (const width of [480, 448, 400, 320, 568]) {
    await page.setViewportSize(viewport(width, 320));
    await expect(page.getByTestId('hex-map-container')).toHaveCSS(
      'width',
      width + 'px',
    );
    // Only the smallest window trades its camera arrows for the open pad.
    const arrows = [
      page.getByTestId('projection-rotate-left'),
      page.getByTestId('projection-rotate-right'),
    ];
    if (width === 320)
      for (const arrow of arrows) await expect(arrow).toBeHidden();
    else await expectTouchSquare(...arrows);
    await expectTouchSquare(
      page.getByRole('button', { name: 'Turn left', exact: true }),
      page.getByRole('button', { name: 'Turn right', exact: true }),
      dial,
    );
    const speed = orders(page).locator('[data-speed="run"]');
    await expect(speed).toBeInViewport({ ratio: 1 });
    await expect(speed).toHaveText(/^\d+$/);
    await expect(page.getByTestId('movement-lock-in-summary')).toContainText(
      /\b\d+ of \d+ MP\b/,
    );
    await expectUndoClear(page, 'Setting the direction of the move');
    await expectOpenPadCorners(page);
    await expectClearBoard(page, 'Setting the direction of the move');
    const facing = {
      label: 'Turn controls',
      locator: page.getByTestId('facing-picker-overlay'),
    };
    await expectNoOverlap(
      [
        facing,
        {
          label: 'Mover',
          locator: page
            .getByTestId('unit-token-' + mover)
            .getByTestId('tabletop-mech-base'),
        },
      ],
      'The unit stays visible while turning at ' + width,
    );
    const markers = await prices.all();
    if (width === 480) expect(markers.length).toBeGreaterThan(0);
    for (const marker of markers) {
      await expectNoOverlap(
        [facing, { label: 'Movement cost', locator: marker }],
        'Movement costs stay visible while turning at ' + width,
      );
    }
  }
  await dial.tap();
  await closeBattlePanel(page);
  const staged = await draft(page);
  for (const id of ['compact-menu', 'compact-status', 'compact-focus']) {
    await page.getByTestId(id).tap();
    await check(id);
    await closeBattlePanel(page);
    expect(await draft(page)).toEqual(staged);
  }
});

test('phone panels keep a drafted move ready to undo or lock in @game', async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await startMobile(page);
  await plotGroundRoute(page, 'touch');
  await orders(page).tap();
  await page.getByTestId('budget-option-run').tap();
  await closeBattlePanel(page);
  const staged = await draft(page);
  const pad = page.getByTestId('facing-picker-trigger');
  const undo = page.getByTestId('undo-step');
  const lock = page.getByTestId('movement-lock-in-btn');
  const focus = page.getByTestId('compact-focus');
  const record = page.getByTestId('compact-unit');
  const camera = page.getByTestId('map-viewport-sizer');
  const mover = page.getByTestId('unit-token-' + staged.actor);
  const waypoint = page.getByTestId(/^waypoint-marker-/).first();

  for (const size of [
    viewport(320, 568),
    viewport(390, 844),
    viewport(568, 320),
  ]) {
    await page.setViewportSize(size);
    await expect(page.getByTestId('hex-map-container')).toHaveCSS(
      'width',
      size.width + 'px',
    );
    const check = async (topic: string, active?: Locator) => {
      await expect(panel(page)).toHaveAttribute('data-battle-panel', topic);
      if (topic === 'unit')
        await expect(panel(page)).toHaveAttribute(
          'data-unit-record',
          'read-only',
        );
      else await expect(panel(page)).not.toHaveAttribute('data-unit-record');
      // A light rim marks the open tool. Gold still means Lock In.
      if (active) {
        await expect(active).toHaveAttribute('aria-expanded', 'true');
        const inBar = topic === 'menu' || topic === 'roster';
        await expectTouchSquare(active);
        await expect
          .poll(() =>
            active.evaluate((button, inBar) => {
              const face = getComputedStyle(button, inBar ? '::after' : null);
              return {
                height: button.getBoundingClientRect().height,
                rimHeight: face.height,
                light: face.boxShadow.includes(getComputedStyle(button).color),
                inset: face.boxShadow.includes('inset'),
              };
            }, inBar),
          )
          .toEqual({
            height: 44,
            rimHeight: inBar ? '28px' : '44px',
            light: true,
            inset: true,
          });
      }
      await expect(pad).toBeHidden();
      await expect(lock).toBeVisible();
      await expect(lock).toBeEnabled();
      await expect(undo).toBeVisible();
      await expectTouchSquare(undo, lock);
      await expectClearBoard(page, 'Draft with ' + topic);
    };
    await page.getByTestId('compact-menu').tap();
    await check('menu', page.getByTestId('compact-menu'));
    await closeBattlePanel(page);
    await openBattleObjective(page);
    await check('goal');
    await page.getByTestId('compact-status').tap();
    await check('roster', page.getByTestId('compact-status'));
    await closeBattlePanel(page);
    const view = await camera.getAttribute('viewBox');
    for (const topic of ['team', 'unit'] as const) {
      await (topic === 'team' ? focus : record).tap();
      await check(topic, topic === 'team' ? focus : undefined);
      await expect(camera).toHaveAttribute('viewBox', view!);
      if (topic === 'team')
        await expectNoOverlap(
          [
            { label: topic, locator: panel(page) },
            { label: 'Mover', locator: mover },
            { label: 'Waypoint', locator: waypoint },
          ],
          `Draft with ${topic} at ${size.width}`,
          { allowedOverlaps: [['Mover', 'Waypoint']] },
        );
      await page.screenshot({
        path: info.outputPath(
          `draft-${topic}-${size.width}x${size.height}.png`,
        ),
      });
    }
    const tab = panel(page).getByRole('tab', { selected: true });
    await expect(tab).toHaveCSS('border-bottom-width', '2px');
    await expect(tab).toHaveCSS(
      'border-bottom-color',
      await tab.evaluate((el) => getComputedStyle(el).color),
    );
    await closeBattlePanel(page);
    await expect(pad).toBeVisible();
    await expect(pad).toHaveAttribute('aria-expanded', 'true');
    await expect(camera).toHaveAttribute('viewBox', view!);
    expect(await draft(page)).toEqual(staged);
  }

  await focus.tap();
  await record.tap();
  await lock.tap();
  await expect(
    page.locator(
      '[data-testid="movement-arrow"][data-mode="run"][data-state="locked"][data-side="ally"]',
    ),
  ).toHaveCount(1);
});

test('a phone on its side shows the movement tools whole beside Hold Position @game', async ({
  page,
}) => {
  await startMobile(page);
  await page.setViewportSize(viewport(844, 390));
  await orders(page).tap();
  const area = panel(page);
  const hold = page.getByRole('button', { name: /^Hold Position/ });
  await expect(hold).toBeInViewport({ ratio: 1 });
  const [stay] = await measureEach(hold);
  const postures = await measure(area.locator('[data-posture-action]'));
  expect(postures.length).toBeGreaterThan(1);
  expectSquares([stay, ...postures], 'Hold and the postures');
  for (const box of postures) {
    expect(box.inView).toBe(true);
    expect(
      stay.x + stay.width <= box.x ||
        box.x + box.width <= stay.x ||
        stay.y + stay.height <= box.y ||
        box.y + box.height <= stay.y,
      'Hold beside ' + JSON.stringify(box),
    ).toBe(true);
  }
  expect(await controlOverlaps(page)).toEqual([]);
  await closeBattlePanel(page);
  await showUnitActions(page);
  await openAmmoDumps(page);
  await expect(
    panel(page).getByRole('button', { name: 'Shut Down', exact: true }),
  ).toBeVisible();
});

test('Undo stands apart from the pad and takes back a hex and a posture @game', async ({
  page,
}, info) => {
  // Four sizes share this deadline, including twelve full-board captures.
  test.setTimeout(60_000);
  await startMobile(page);
  const undo = page.getByTestId('undo-step');
  const kinds = async () => (await draft(page)).items.map(({ kind }) => kind);
  for (const [width, height] of [
    [360, 640],
    [390, 844],
    [844, 390],
    [320, 568],
  ]) {
    const at = `${width} x ${height}`;
    const shot = (name: string) =>
      page.screenshot({
        path: info.outputPath(`undo-${name}-${width}.png`),
        animations: 'disabled',
      });
    await page.setViewportSize(viewport(width, height));
    await checkMap(page);
    expect(await kinds(), at).toEqual([]);
    await expect(undo, 'nothing to take back').toHaveCount(0);
    expect.soft(await controlOverlaps(page), at).toEqual([]);

    await showPad(page);
    await plotGroundRoute(page, 'touch');
    await expect.poll(kinds).toEqual(['locomotion']);
    await expectUndoClear(page, 'A hex with the pad open');
    await shot('pad');
    await orders(page).tap();
    await expect(page.getByTestId('budget-option-run')).toBeVisible();
    await expectUndoClear(page, 'A hex with the speeds open');
    await page.getByTestId('budget-option-run').tap();
    await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
    await expectUndoClear(page, 'A hex with a speed chosen');
    await shot('speeds');
    await closeBattlePanel(page);
    await expectUndoClear(page, 'A hex with the speeds closed');
    await undo.tap();
    await expect.poll(kinds).toEqual([]);
    await expect(undo).toHaveCount(0);

    // A posture alone, taken back with the keyboard.
    await orders(page).tap();
    const posture = panel(page)
      .locator('[data-posture-action]:not([disabled])')
      .first();
    await expect(posture).toHaveAttribute('aria-pressed', 'false');
    await posture.tap();
    await expect.poll(kinds).toEqual(['posture']);
    // The drafted posture is lit, and a second press takes it back too.
    await expect(posture).toHaveAttribute('aria-pressed', 'true');
    await posture.tap();
    await expect.poll(kinds).toEqual([]);
    await expect(posture).toHaveAttribute('aria-pressed', 'false');
    await posture.tap();
    await expect.poll(kinds).toEqual(['posture']);
    await expectUndoClear(page, 'A posture');
    await shot('posture');
    await undo.focus();
    await expect(undo).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(kinds).toEqual([]);
    await expect(undo).toHaveCount(0);

    // The newest order goes first, whatever order the draft keeps them in.
    if (!(await panel(page).isVisible())) await orders(page).tap();
    await posture.tap();
    await expect.poll(kinds).toEqual(['posture']);
    await showPad(page);
    await page.getByRole('button', { name: 'Step forward' }).tap();
    await expect
      .poll(async () => (await kinds()).toSorted())
      .toEqual(['locomotion', 'posture']);
    await expectUndoClear(page, 'A posture and a hex');
    await undo.tap();
    await expect.poll(kinds).toEqual(['posture']);
    await undo.tap();
    await expect.poll(kinds).toEqual([]);
  }
});

test('short viewports retain camera controls, guarded exit and navigation @game', async ({
  page,
}, info) => {
  await startMobile(page);
  for (const [w, h] of [
    [390, 844],
    [320, 568],
    [568, 320],
    [844, 390],
  ]) {
    await page.setViewportSize(viewport(w, h));
    await checkMap(page);
    await page.screenshot({ path: info.outputPath(`phone-${w}.png`) });
  }
  await mapTools(page, 'View');
  await expect(page.getByTestId('mp-legend')).toBeHidden();
  await mapTools(page, 'Terrain');
  const layerGroup = panel(page).getByRole('group', { name: 'Map layers' });
  const movement = layerGroup.getByTestId('overlay-toggle-movement');
  const elevation = layerGroup.getByTestId('overlay-toggle-elevation');
  await expect(movement).toHaveAttribute('aria-pressed', 'false');
  await movement.tap();
  await expect(movement).toHaveAttribute('aria-pressed', 'true');
  await elevation.tap();
  await expect(elevation).toHaveAttribute('aria-pressed', 'true');
  await expect(movement).toHaveAttribute('aria-pressed', 'true');
  await elevation.tap();
  await page.screenshot({ path: info.outputPath('map-controls.png') });
  await closeBattlePanel(page);
  await page.getByTestId('projection-rotate-right').tap();
  await mapTools(page, 'View');
  await page.getByTestId('zoom-in-btn').tap();
  await closeBattlePanel(page);
  const heading = page.getByTestId('isometric-rotation-heading');
  const angle = await heading.getAttribute('data-isometric-rotation-step');
  const manual = await page
    .getByTestId('map-viewport-sizer')
    .getAttribute('viewBox');
  await expect(panel(page)).toBeHidden();
  await page.setViewportSize(viewport(390, 844));
  await checkMap(page);
  await expect(heading).toHaveAttribute('data-isometric-rotation-step', angle!);
  await expect(page.getByTestId('map-viewport-sizer')).toHaveAttribute(
    'viewBox',
    manual!,
  );
  await page.getByTestId('compact-menu').tap();
  await page.screenshot({ path: info.outputPath('battle-menu.png') });
  await page.getByRole('button', { name: 'Back to Games' }).tap();
  await page.getByRole('button', { name: 'Stay in battle' }).tap();
  await page.getByRole('button', { name: 'Back to Games' }).tap();
  await page.getByRole('button', { name: 'Leave battle', exact: true }).tap();
  await expect(page).toHaveURL(/\/gameplay\/games$/, { timeout: 60000 });
  await expect(page.getByTestId('app-top-bar')).toBeVisible();
  await expect(page.locator('[data-battle-viewport]')).toHaveCount(0);
});

interface IFullscreenProbe {
  __fullscreenCalls?: { request: number; exit: number };
}

/** Phones without the Fullscreen API, or which refuse it, must still leave a
 * fitted battle. The browser API is replaced before the app loads; the menu,
 * orders and router stay real. */
async function refuseFullscreen(page: Page, mode: 'unsupported' | 'denied') {
  await page.addInitScript((refusal) => {
    const calls = { request: 0, exit: 0 };
    (window as unknown as IFullscreenProbe).__fullscreenCalls = calls;
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', {
      configurable: true,
      get: () => refusal === 'denied',
    });
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value:
        refusal === 'denied'
          ? () => {
              calls.request++;
              return Promise.reject(new TypeError('Permissions check failed'));
            }
          : undefined,
    });
    const exit = Document.prototype.exitFullscreen;
    Object.defineProperty(Document.prototype, 'exitFullscreen', {
      configurable: true,
      writable: true,
      value(this: Document) {
        calls.exit++;
        return exit.call(this);
      },
    });
  }, mode);
}

const fullscreenCalls = (page: Page) =>
  page.evaluate(() => ({
    ...(window as unknown as IFullscreenProbe).__fullscreenCalls!,
    active: document.fullscreenElement !== null,
  }));

/**
 * A wide window fills the viewport with the same board and the same controls
 * as a phone. Only the root id changes: no site navigation by default, no
 * legacy desktop control and every edge tool ready for a tap.
 */
async function checkWide(page: Page) {
  const battle = await expectBattleRoot(page);
  await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
  await expectMapFillsViewport(page);
  await expectPanelClosed(page);
  for (const id of [
    'compact-status',
    'compact-menu',
    'compact-map',
    'compact-terrain',
    'compact-targeting',
    'compact-unit',
    'compact-focus',
  ]) {
    const control = battle.getByTestId(id);
    await expect(control, id).toBeInViewport({ ratio: 1 });
    await control.tap({ trial: true });
  }
}

/** Both teams are one tap from the phase pill on every width, each with a
 * full-size unit button in view. Closing hands focus back to the pill. */
async function checkTurnOrder(page: Page) {
  const status = page.getByTestId('compact-status');
  await status.tap();
  await expect(panel(page)).toHaveAttribute('data-battle-panel', 'roster');
  await expect(page.getByTestId('tactical-turn-rail')).toBeVisible();
  // Quick Game seeds the dice separately from the size of the opposing force.
  // A small roster should fit without scrolling on a landscape tablet.
  for (const side of ['allied', 'opposing']) {
    const group = await showForce(panel(page), side);
    const buttons = group.getByRole('button');
    const count = await buttons.count();
    expect(count).toBeGreaterThan(0);
    if (count > 3) continue;
    for (const cell of await buttons.all()) {
      await expect(cell).toBeInViewport({ ratio: 1, timeout: 1500 });
      const bounds = await cell.boundingBox();
      expect(bounds?.width).toBeGreaterThanOrEqual(44);
      expect(bounds?.height).toBeGreaterThanOrEqual(44);
    }
  }
  await status.tap();
  await expectPanelClosed(page);
  await expect(status).toBeFocused();
}

/**
 * Resizes the page of a fullscreen window. `setViewportSize` also resizes the
 * window, which Chromium refuses while it is fullscreen. This changes only the
 * page's own size, as a rotated tablet or a moved screen edge does.
 */
async function resizeFullscreen(
  page: Page,
  size: { width: number; height: number },
) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDeviceMetricsOverride', {
    ...size,
    screenWidth: size.width,
    screenHeight: size.height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await expect
    .poll(() =>
      page.evaluate(() => ({ width: innerWidth, height: innerHeight })),
    )
    .toEqual(size);
  // The layout checks read the size from here.
  page.viewportSize = () => size;
}

test('browser fullscreen survives wide and narrow layout changes until the player exits @game', async ({
  page,
}) => {
  await startMobile(page);
  await plotGroundRoute(page, 'touch');
  const staged = await draft(page);
  expect(staged.items.length).toBeGreaterThan(0);
  const menu = page.getByTestId('compact-menu');
  await menu.tap();
  // Site navigation is offered only where there is room for it.
  await expect(page.getByTestId('battle-layout-toggle')).toHaveCount(0);
  await mapTools(page, 'View');
  await page.getByRole('button', { name: 'Enter fullscreen' }).tap();
  const fullscreen = () =>
    page.evaluate(
      () => document.fullscreenElement === document.documentElement,
    );
  await expect.poll(fullscreen).toBe(true);

  // A windowed computer can cross the wide breakpoint as it fills the screen.
  const board = await page.getByTestId('hex-map-container').elementHandle();
  const windowSize = page.viewportSize;
  await resizeFullscreen(page, viewport(1440, 900));
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(panel(page)).toHaveAttribute('data-battle-panel', 'map');
  await expect(page.getByTestId('compact-map')).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await closeBattlePanel(page);
  await checkWide(page);
  await checkTurnOrder(page);
  expect(await board!.evaluate((node) => node.isConnected)).toBe(true);
  expect(await fullscreen()).toBe(true);
  expect(await draft(page)).toEqual(staged);
  await menu.tap();
  const widePanel = panel(page);
  await expect(widePanel).toHaveAttribute('data-battle-panel', 'menu');
  await expect(
    page
      .getByRole('group', { name: 'Camera', exact: true })
      .getByRole('button', { name: 'Exit fullscreen' }),
  ).toHaveAttribute('aria-pressed', 'true', { timeout: 3000 });
  expect(await fullscreen()).toBe(true);

  // Site navigation is the only thing the menu toggle changes: the panel,
  // the live map and the staged draft all stay put, and wide stays wide.
  const navToggle = widePanel.getByTestId('battle-layout-toggle');
  const battle = await page.getByTestId('desktop-battle').elementHandle();
  for (const [label, next, topBar] of [
    ['Show site navigation', 'Hide site navigation', 1],
    ['Hide site navigation', 'Show site navigation', 0],
  ] as const) {
    await expect(navToggle).toHaveAccessibleName(label);
    await expect(navToggle).toHaveAttribute('aria-pressed', String(!topBar));
    await expectTouchSquare(navToggle);
    await navToggle.tap();
    await expect(navToggle).toHaveAccessibleName(next);
    await expect(navToggle).toHaveAttribute('aria-pressed', String(!!topBar));
    if (topBar) await expect(page.getByTestId('app-top-bar')).toBeVisible();
    else await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
    await expect(widePanel).toBeVisible();
    await expect(page.getByTestId('desktop-battle')).toBeVisible();
    await expect(page.getByTestId('compact-battle')).toHaveCount(0);
    await expect(page.getByTestId('compact-status')).toBeVisible();
    expect(await board!.evaluate((n) => n.isConnected)).toBe(true);
    expect(await battle!.evaluate((n) => n.isConnected)).toBe(true);
    expect(await fullscreen()).toBe(true);
    expect(await draft(page)).toEqual(staged);
  }
  await menu.tap();
  await expectPanelClosed(page);
  await expect(menu).toBeFocused();
  await checkWide(page);
  expect(await board!.evaluate((n) => n.isConnected)).toBe(true);

  // Only a resize leaves the wide root; fullscreen and the draft carry across.
  await resizeFullscreen(page, viewport(390, 844));
  await checkMap(page);
  await expect(page.getByTestId('desktop-battle')).toHaveCount(0);
  expect(await board!.evaluate((node) => node.isConnected)).toBe(true);
  expect(await fullscreen()).toBe(true);
  expect(await draft(page)).toEqual(staged);

  // The browser can end fullscreen without the menu initiating it.
  await page.evaluate(() => document.exitFullscreen());
  await expect.poll(fullscreen).toBe(false);
  await mapTools(page, 'View');
  await expect(
    page.getByRole('button', { name: 'Enter fullscreen' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('battle-layout-toggle')).toHaveCount(0);
  await page.getByTestId('compact-menu').tap();
  await checkMap(page);
  expect(await draft(page)).toEqual(staged);
  page.viewportSize = windowSize;
  await page.setViewportSize(viewport(1440, 900));
  await checkWide(page);
  expect(await fullscreen()).toBe(false);
  expect(await draft(page)).toEqual(staged);
});

const REFUSED =
  'Fullscreen is not available here. The battle still fits this screen.';

for (const [mode, title] of [
  [
    'unsupported',
    'without the Fullscreen API the menu offers no toggle, orders survive and Back to Games restores the app @game',
  ],
  [
    'denied',
    'a refused fullscreen request is reported, the fitted battle keeps its orders and Back to Games restores the app @game',
  ],
] as const) {
  test(title, async ({ page }, info) => {
    await refuseFullscreen(page, mode);
    await startMobile(page);
    await plotGroundRoute(page, 'touch');
    await orders(page).tap();
    await page.getByTestId('budget-option-run').tap();
    await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
    const staged = await draft(page);
    expect(staged.items.length).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(orders(page)).toBeFocused();

    const trigger = page.getByTestId('compact-menu');
    const menu = panel(page).getByRole('group', { name: 'Battle menu' });
    const camera = page.getByRole('group', { name: 'Camera', exact: true });
    const toggle = camera.getByRole('button', { name: /fullscreen/i });
    await trigger.tap();
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole('button', { name: 'Help', exact: true }),
    ).toBeVisible();
    await expect(
      menu.getByRole('button', { name: 'Back to Games' }),
    ).toBeVisible();
    await mapTools(page, 'View');
    if (mode === 'unsupported') {
      await expect(toggle).toHaveCount(0);
    } else {
      await expect(toggle).toHaveAccessibleName('Enter fullscreen');
      await toggle.tap();
      await expect(camera.getByRole('status')).toHaveText(REFUSED);
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await expect(toggle).toHaveAccessibleName('Enter fullscreen');
    }
    expect(await fullscreenCalls(page)).toEqual({
      request: mode === 'denied' ? 1 : 0,
      exit: 0,
      active: false,
    });
    await page.screenshot({ path: info.outputPath(`fullscreen-${mode}.png`) });

    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await checkMap(page);
    await page.setViewportSize(viewport(720, 320));
    await checkMap(page);
    await expect(orders(page)).toContainText(/run.*MP/i);
    expect(await draft(page)).toEqual(staged);

    await trigger.tap();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('status')).toHaveCount(0);
    if (mode === 'denied') {
      await mapTools(page, 'View');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    }
    await trigger.tap();
    await expect(panel(page)).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(await draft(page)).toEqual(staged);

    await orders(page).tap();
    await expect(page.getByTestId('budget-option-run')).toBeVisible();
    await page.getByTestId('movement-lock-in-btn').tap();
    await expect(panel(page)).toBeHidden();
    await expect(
      page.locator(
        '[data-testid="movement-arrow"][data-mode="run"][data-state="locked"][data-side="ally"]',
      ),
    ).toHaveCount(1);

    await page.setViewportSize(viewport(390, 844));
    await trigger.tap();
    await menu.getByRole('button', { name: 'Back to Games' }).tap();
    await menu.getByRole('button', { name: 'Leave battle', exact: true }).tap();
    await expect(page).toHaveURL(/\/gameplay\/games$/, { timeout: 60000 });
    await expect(page.getByTestId('app-top-bar')).toBeVisible();
    await expect(page.getByTestId('compact-battle')).toHaveCount(0);
    await expect(page.locator('[data-battle-viewport]')).toHaveCount(0);
    expect(await fullscreenCalls(page)).toEqual({
      request: mode === 'denied' ? 1 : 0,
      exit: 0,
      active: false,
    });
  });
}

/** In this seeded quick game the first player fires along column -2.
 * Add one short building in this tab, before movement or LOS is planned. */
async function withLowBuilding(page: Page) {
  await page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__!.gameplay;
    const stop = gameplay.subscribe(({ interactiveSession: host }) => {
      if (!host) return;
      stop();
      const { hexes } = host.getGrid();
      const key = '-2,-2';
      const hex = hexes.get(key)!;
      hexes.set(key, {
        ...hex,
        terrain: JSON.stringify([
          {
            type: 'building',
            level: 1,
            constructionFactor: 20,
            buildingId: 'bldg-cover',
          },
        ]),
      });
    });
  });
}

/** Every player unit still to act stands still, holds fire or passes through the
 * store functions behind those buttons. A press redraws the whole battle, so
 * pressing for each unit takes most of a test's time. */
async function finishTurns(page: Page, order: 'stand' | 'hold' | 'pass') {
  await page.waitForFunction((order) => {
    const store = window.__ZUSTAND_STORES__!.gameplay;
    const host = store.getState().interactiveSession!;
    const side = (id: string) =>
      host.getSession().units.find((unit) => unit.id === id)?.side;
    for (;;) {
      const id = host.getActiveUnitId();
      if (!id) return true;
      if (side(id) !== 'player') return false;
      store.getState().selectUnit(id);
      if (order === 'pass')
        store.getState().handleAction('pass-activation', { unitId: id });
      else if (order === 'hold') store.getState().holdFire();
      else {
        const { movementIntent, lockIn, commitComposedMovement } =
          store.getState();
        const still = 'stationary' as Parameters<typeof lockIn>[0];
        lockIn(still);
        commitComposedMovement(movementIntent, still);
      }
      if (host.getActiveUnitId() === id) throw new Error(order + ' refused');
    }
  }, order);
}

/** The enemy closes in: an Awesome ends its move behind the low building, a
 * Thunderbolt inside it and a Warhammer beside it. No battle modifiers, so the
 * drawn weather and light do not change the odds. */
async function readyToFire(page: Page, beforeShooting?: () => Promise<void>) {
  await startInteractiveQuickSkirmish(
    page,
    [
      /Marauder MAD-3R/i,
      /Atlas AS7-D/i,
      /Wolverine WVR-6R/i,
      /Hunchback HBK-4G/i,
    ],
    987,
    withLowBuilding,
    0,
  );
  await advance(page).tap();
  const choice = page.getByRole('button', { name: 'Go first', exact: true });
  await expect(choice.or(orders(page))).toBeVisible();
  if (await choice.isVisible()) await choice.tap();
  await expect(orders(page)).toBeEnabled();
  await finishTurns(page, 'stand');
  await beforeShooting?.();
  await advance(page).tap();
  await expect(page.getByTestId('attack-intent-composer')).toBeVisible();
  await expect(orders(page)).toBeHidden();
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function checkEligibleTargets(page: Page) {
  const rings = page.locator(
    '[data-testid^="eligible-target-"] circle[stroke-dasharray]',
  );
  await expect(rings.first()).toBeVisible();
  await expect(
    page.locator('[data-testid^="compact-target-odds-"]'),
  ).toHaveCount(0);
  await expect(page.getByTestId('cover-shot-preview')).toHaveCount(0);
}

/** A focused roll may cover terrain, but leaves units identifiable. */
async function checkAimLabels(page: Page) {
  const badges = page.getByTestId('cover-shot-preview').locator('rect');
  await expect(badges.first()).toBeVisible();
  // The map key is with the map's tools, so no roll can lie under it.
  await expect(page.getByTestId('map-paint-key')).toBeHidden();
  const hits = await badges.evaluateAll((chips) => {
    const nearby = Array.from(
      document.querySelectorAll(
        '[data-testid="tabletop-label"] text, [data-testid="tabletop-mech-model"]',
      ),
    );
    return chips.flatMap((chip) => {
      const a = chip.getBoundingClientRect();
      return nearby.flatMap((node) => {
        const b = node.getBoundingClientRect();
        const name =
          node.tagName === 'text' || node instanceof HTMLButtonElement;
        const overlaps = name
          ? a.left < b.right &&
            a.right > b.left &&
            a.top < b.bottom &&
            a.bottom > b.top
          : a.left < b.x + b.width / 2 &&
            a.right > b.x + b.width / 2 &&
            a.top < b.y + b.height / 2 &&
            a.bottom > b.y + b.height / 2;
        return overlaps
          ? [
              chip.parentElement?.textContent +
                ' overlaps ' +
                (name
                  ? node.textContent
                  : node
                      .closest('[data-testid^="unit-token-"]')
                      ?.getAttribute('data-testid')),
            ]
          : [];
      });
    });
  });
  expect.soft(hits, 'Keep the odds and nearby units legible').toEqual([]);
}

/** ResizeObserver updates the map's reserved space after the rails change. */
async function checkFiringRails(page: Page) {
  await expect
    .configure({ soft: true })
    .poll(
      () =>
        page.evaluate(() => {
          const rails = Array.from(
            document.querySelectorAll(
              '[data-battle-panel="volley"], [data-testid="compact-shot-modifiers"], [data-testid="shot-details"], [data-testid="attack-weapon-palette"] button',
            ),
          ).map((e) => e.getBoundingClientRect());
          return Array.from(
            document.querySelectorAll(
              '[data-testid="tabletop-label"] text, [data-testid="tabletop-mech-model"]',
            ),
          )
            .filter((label) => {
              const a = label.getBoundingClientRect();
              if (label.tagName !== 'text') {
                const x = a.x + a.width / 2,
                  y = a.y + a.height / 2;
                return rails.some(
                  (b) => x > b.left && x < b.right && y > b.top && y < b.bottom,
                );
              }
              return rails.some(
                (b) =>
                  a.left < b.right &&
                  a.right > b.left &&
                  a.top < b.bottom &&
                  a.bottom > b.top,
              );
            })
            .map(
              (label) =>
                label.textContent ||
                label
                  .closest('[data-testid^="unit-token-"]')
                  ?.getAttribute('data-testid'),
            );
        }),
      {
        message:
          'Firing controls should leave names readable and miniatures reachable at ' +
          page.viewportSize()?.width +
          ' × ' +
          page.viewportSize()?.height,
        timeout: 2000,
      },
    )
    .toEqual([]);
}

test('phone battle keeps a one-line bar and clear corners, then locks facing before aiming @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(720, 320));
  await readyToFire(page);
  const hud = page.getByTestId('compact-controls');
  const menu = page.getByTestId('compact-menu');
  const facing = page.getByRole('button', { name: 'Lock Facing', exact: true });
  const weapon = page.getByTestId('attack-weapon-palette');
  const aim = page.getByTestId('attack-focused-target');
  const units = page.getByTestId('compact-unit-controls');
  const bar = page.getByTestId('compact-round-bar');
  const record = async (state: string) => {
    const clear = await expectClearBoard(page, state);
    info.annotations.push({
      type: state,
      description: clear.toFixed(2) + '% of screen clear',
    });
    await page.screenshot({ path: info.outputPath(state + '.png') });
  };
  await record('start-shooting');
  await expectTouchSquare(
    page.getByTestId('twist-option-left'),
    page.getByTestId('twist-option-none'),
    page.getByTestId('twist-option-right'),
    facing,
  );
  await expect(page.getByTestId('compact-lens')).toBeHidden({ timeout: 1500 });
  for (const id of [
    'compact-map',
    'compact-terrain',
    'compact-targeting',
    'map-paint-key',
    'compact-system-orders',
  ]) {
    await expect(page.getByTestId(id)).toBeHidden();
  }
  await expect(units.getByRole('button')).toHaveCount(1);
  await expect(units.getByTestId('compact-focus')).toBeVisible();
  await expect(bar).toContainText(/Round\s*1\s*Shooting\s*8\s*Left/i);
  const box = await bar.boundingBox();
  // One flat line, the same height at every size.
  expect(box!.height).toBeLessThanOrEqual(28);
  // On short landscape phones the bar and all its topics stay at the right.
  expect(box!.x).toBeGreaterThanOrEqual(360);
  expect(box!.x + box!.width).toBeCloseTo(720 - 8, 0);
  await expectTouchSquare(
    hud.getByTestId('compact-status'),
    hud.getByTestId('compact-pending'),
    menu,
  );
  await expect(facing).toBeVisible();
  await expect(weapon).toBeHidden();
  await expect(aim).toBeHidden();
  await expect(page.getByTestId('volley-fire-button')).toBeHidden();
  const enemy = await page
    .getByTestId('tabletop-label')
    .filter({ hasText: 'Awesome' })
    .getAttribute('data-unit-id');
  const uncommitted = await draft(page);
  await page
    .getByTestId('unit-token-' + enemy)
    .getByTestId('tabletop-mech-model')
    .tap();
  await expect(facing).toBeVisible();
  expect(await draft(page)).toEqual(uncommitted);
  await menu.tap();
  await record('menu');
  await page.getByTestId('compact-map').tap();
  await expect(page.getByTestId('zoom-in-btn')).toBeVisible();
  await record('map');
  // Rotate with Map open. The aiming column must still be reserved when
  // it comes back, before tapping a target (which may cause another fit).
  for (const frame of [viewport(390, 844), viewport(720, 320)]) {
    await page.setViewportSize(frame);
    await expect(page.getByTestId('hex-map-container')).toHaveCSS(
      'width',
      frame.width + 'px',
    );
    await expect(page.getByTestId('zoom-in-btn')).toBeInViewport({ ratio: 1 });
  }
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await confirmFacing(page);
  await expect(page.getByTestId('attack-twist-control')).toBeHidden();
  await expect(weapon).toBeVisible();
  await expect(aim).toBeHidden();
  await checkFiringRails(page);
  await compareTargets(page);
  await record('targets');
  await page.setViewportSize(viewport(480, 320));
  await record('targets-compact');
  const targets = page.getByTestId('compact-targets');
  const candidates = targets.getByRole('button', {
    name: /, \d+ weapons? can reach/,
  });
  const excluded = targets.getByRole('button', { name: '1 without a shot' });
  await expect(candidates).toHaveCount(3);
  await expect(excluded).toHaveAttribute('aria-expanded', 'false');
  await expectMenuRow(...(await candidates.all()), excluded);
  await page
    .getByTestId('compact-targets')
    .getByRole('button', { name: /Awesome/i })
    .tap();
  await expect(aim).toContainText('Awesome');
  await expect(page.getByTestId('weapon-chance-ppc')).toHaveText('42%');
  for (const [width, height] of [
    [480, 320],
    [320, 480],
    [720, 320],
    [568, 320],
    [320, 568],
    [390, 844],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await expect(aim).toBeVisible();
    await expect
      .poll(async () => (await aim.boundingBox())!.x)
      .toBeGreaterThanOrEqual(width / 3);
    const targetBox = (await aim.boundingBox())!;
    const wheelBox = (await weapon
      .locator('[data-weapon-type]')
      .first()
      .boundingBox())!;
    expect(
      Math.abs(targetBox.x + targetBox.width - wheelBox.x - wheelBox.width),
    ).toBeLessThan(10);
    await expect(page.getByTestId('compact-shot-modifiers')).toBeHidden();
    await record(`aim-${width}x${height}`);
    await page.getByTestId('shot-details').tap();
    await expect(page.getByTestId('compact-shot-modifiers')).toBeVisible();
    const roll = page.getByTestId('cover-shot-preview-need');
    await expect(roll).toBeInViewport({ ratio: 1 });
    await expectNoOverlap(
      [
        { label: 'Shot details', locator: panel(page) },
        {
          label: 'Chosen unit',
          locator: page
            .getByTestId('unit-token-' + enemy)
            .getByTestId('tabletop-mech-base'),
        },
      ],
      'Shot details leave the chosen unit visible at ' + width,
    );
    await expectNoOverlap(
      [
        { label: 'Shot details', locator: panel(page) },
        { label: 'Target roll', locator: roll },
        {
          label: 'Cover',
          locator: page.getByTestId('cover-shot-preview-cover'),
        },
      ],
      'Shot details keep the roll and cover visible at ' + width,
    );
    await record(`details-${width}x${height}`);
    await page.getByTestId('compact-panel-close').tap();
    await expect(panel(page)).toBeHidden();
  }
  const queued = await draft(page);
  const shots = queued.attack.assignments.length;
  expect(shots).toBeGreaterThan(1);
  await record('queued');
  const edit = async () => {
    await menu.tap();
    await page.getByRole('button', { name: 'Edit facing' }).tap();
    await expect(facing).toBeVisible();
  };
  await edit();
  await facing.tap();
  expect((await draft(page)).attack).toEqual(queued.attack);
  await edit();
  await page.getByTestId('twist-option-left').tap();
  await facing.tap();
  await expect(hud.getByRole('alert')).toContainText(`clears ${shots} shots`);
  await record('change-facing');
  await page.getByRole('button', { name: 'Back', exact: true }).tap();
  // Resizing during a preview must not silently accept the new direction.
  await page.setViewportSize(viewport(1440, 900));
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await page.setViewportSize(viewport(390, 844));
  await expect(facing).toBeVisible();
  await page.getByRole('button', { name: 'Cancel facing change' }).tap();
  expect((await draft(page)).attack).toEqual(queued.attack);
  await edit();
  await page.getByTestId('twist-option-right').tap();
  await facing.tap();
  await page.getByRole('button', { name: 'Clear and Lock', exact: true }).tap();
  await expect(weapon).toBeVisible();
  const changed = await draft(page);
  expect(changed.attack.assignments).toHaveLength(0);
  expect(changed.attack.composedTwist).not.toBe(queued.attack.composedTwist);
  expect(changed.events).toEqual(queued.events);
});

test('the camera buttons stay where they are when shooting starts @game', async ({
  page,
}, info) => {
  const phone = viewport(390, 844);
  await page.setViewportSize(phone);
  const places = async (phase: string) => {
    const found: Record<string, unknown> = {};
    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
      [1024, 570],
      [390, 844],
    ] as const) {
      await page.setViewportSize(viewport(width, height));
      const phoneView = height < 600 || width < 768;
      await expect(page.locator('[data-phone-battle]')).toHaveCount(
        phoneView ? 1 : 0,
      );
      if (phoneView) await mapTools(page, 'View');
      await expect(page.getByTestId('zoom-in-btn')).toBeVisible();
      const buttons = await measure(
        page.getByTestId('compact-lens').getByRole('button'),
      );
      expectSquares(buttons, `${phase} at ${width} × ${height}`);
      found[`${width} × ${height}`] = buttons.map(({ x, y }) => [x, y]);
      await page.screenshot({ path: info.outputPath(`${phase}-${width}.png`) });
      if (phoneView) await closeBattlePanel(page);
    }
    await page.setViewportSize(phone);
    return found;
  };
  // A phone on its side needs both edges for targets and weapons instead.
  let moving: unknown;
  await readyToFire(page, async () => {
    moving = await places('movement');
  });
  expect(await places('shooting')).toEqual(moving);
});

test('assigns a real volley with touch, rotates and submits it once @game', async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  const menu = page.getByTestId('compact-menu');
  await menu.tap();
  const danger = page.locator(
    '[data-testid="command-btn-utility.eject"], [data-testid="withdraw-disclosure-toggle"], [data-testid="concede-button"]',
  );
  await expect(danger).toHaveCount(3);
  expect(
    await danger.evaluateAll((buttons) =>
      buttons.map((b) => b.getAttribute('data-testid')),
    ),
  ).toEqual([
    'command-btn-utility.eject',
    'withdraw-disclosure-toggle',
    'concede-button',
  ]);
  const colors = await danger.evaluateAll((buttons) =>
    buttons.map((b) => getComputedStyle(b).color),
  );
  expect(new Set(colors).size).toBe(1);
  await menu.tap();
  await confirmFacing(page);
  const palette = page.getByTestId('attack-intent-composer');
  const candidates = await compareTargets(page);
  const covered = candidates.getByRole('button', { name: /Awesome/i });
  const fire = page.getByTestId('volley-fire-button');
  await expectMenuRow(...(await candidates.getByRole('button').all()));
  await checkEligibleTargets(page);
  await page.setViewportSize(viewport(844, 390));
  await expect(
    candidates.getByRole('button', { name: /Warhammer/ }),
  ).toHaveAccessibleName(/, 7 hexes, \d+ weapons can reach/);
  await expect(covered).toHaveAccessibleName(
    /, 8 hexes, \d+ weapons can reach/,
  );
  const target = (await covered.getAttribute('data-target-unit'))!;
  await expect(covered).not.toHaveAttribute('data-target-number');
  await expect(page.locator('[data-split-target]')).toHaveCount(0);
  await expect(page.getByTestId('eligible-target-' + target)).toBeVisible();
  await expect(page.getByTestId('compact-target-odds-' + target)).toHaveCount(
    0,
  );
  await expect(covered).toContainText(/\d+\+ \d+%/);
  await expect(fire).toBeDisabled();
  const shooter = await draft(page);
  // One touch on the board chooses the target and orders every weapon in reach.
  await page
    .getByTestId('unit-token-' + target)
    .getByTestId('tabletop-mech-model')
    .tap();
  await expect(page.getByTestId('attack-focused-target')).toHaveAttribute(
    'data-target-id',
    target,
  );
  const roll = page.getByTestId('cover-shot-preview-need');
  await expect(page.getByTestId('compact-target-reticle')).toHaveAttribute(
    'data-hex',
    '-2,-3',
  );
  await expect(roll).toHaveAttribute('data-target-number', '8');
  await expect(roll).toHaveAttribute('data-open-target-number', '7');
  await expect(page.getByTestId('cover-shot-preview-cover')).toHaveAttribute(
    'data-hex',
    '-2,-2',
  );
  await expect(page.getByTestId('cover-shot-preview')).toHaveAttribute(
    'pointer-events',
    'none',
  );
  await expect(page.getByTestId('cover-shot-aim-line')).toBeVisible();
  await page.getByTestId('shot-details').tap();
  const math = page.getByTestId('compact-shot-modifiers');
  const readings = [
    ['pilot', '4'],
    ['range', '+2'],
    ['cover', '+1'],
    ['obstruction', '+1'],
    ['roll', '7+ → 8+'],
    ['expected', '4.2'],
  ] as const;
  for (const [symbol, value] of readings) {
    const chip = math.locator('[data-shot-symbol="' + symbol + '"]');
    await expect(chip).toHaveText(value);
    await expect(chip.locator('svg')).toBeVisible();
    await expect(chip).toHaveAccessibleName(/\w+/);
  }
  await expect(math).toContainText('S/M/L 6/12/18');
  await closeBattlePanel(page);
  await expect(fire).toBeEnabled();
  expect((await draft(page)).events).toEqual(shooter.events);
  const weapon = await keepOnePpc(page);
  await expect(page.getByTestId('weapon-pick-ppc')).toHaveAccessibleName(
    /PPC, 1 of 2 at Awesome.*Left Arm 42%/i,
  );
  await expect(page.getByTestId('weapon-chance-ppc')).toHaveText('42%');
  await expect(fire).toHaveText('1');
  const node = await palette.elementHandle();
  const before = await draft(page);
  expect(before.events).toEqual(shooter.events);
  expect(before.attack.assignments).toEqual([
    { weaponId: weapon, targetId: target },
  ]);
  for (const [width, height] of [
    [720, 320],
    [320, 568],
    [320, 720],
    [390, 844],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await expect(page.getByTestId('hex-map-container')).toHaveCSS(
      'width',
      width + 'px',
    );
    await expect(roll).toHaveAttribute('data-target-number', '8');
    await checkFiringRails(page);
    await page.getByTestId('shot-details').tap();
    await expectClearBoard(page, 'Queued shot details');
    await expect(page.getByTestId('compact-panel-close')).toBeInViewport({
      ratio: 1,
    });
    await expect(page.getByTestId('compact-menu')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    for (const [symbol] of readings) {
      await expect(
        math.locator('[data-shot-symbol="' + symbol + '"]'),
      ).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByTestId('attack-focused-target')).toHaveAttribute(
      'data-target-id',
      target,
    );
    await expect(math.getByText('S/M/L', { exact: false })).toBeInViewport({
      ratio: 1,
    });
    await expect(
      math.locator('[data-shot-symbol="minimum_range"]'),
    ).toBeInViewport({ ratio: 1 });
    await checkFiringRails(page);
    if (height === 568 || width === 390) {
      await page.screenshot({
        path: info.outputPath(`queued-shot-details-${width}.png`),
      });
    }
    if (width === 720) {
      await page.setViewportSize(viewport(320, 568));
      await expect(panel(page)).toBeInViewport({ ratio: 1 });
      await checkFiringRails(page);
      await expect(roll).toBeInViewport({ ratio: 1 });
      await page.setViewportSize(viewport(width, height));
    }
    await closeBattlePanel(page);
    await checkAimLabels(page);
    await expect(roll).toBeInViewport({ ratio: 1 });
    const chip = (await roll.locator('rect').boundingBox())!;
    expect.soft(chip.height).toBeGreaterThanOrEqual(17);
    expect
      .soft((await roll.locator('text').boundingBox())!.height)
      .toBeGreaterThanOrEqual(11);
    await expect(fire).toBeInViewport({ ratio: 1 });
    await expect(fire).toBeEnabled();
    await expectTouchSquare(
      fire,
      page.getByTestId('shot-details'),
      page.getByTestId('projection-rotate-left'),
      page.getByTestId('projection-rotate-right'),
      page.getByRole('button', { name: 'Undo last order' }),
    );
    await expect(panel(page)).toBeHidden();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await draft(page)).toEqual(before);
  }
  expect(await node!.evaluate((n) => n.isConnected)).toBe(true);
  // The explicit Fire action alone submits the queued volley.
  await fire.tap();
  await expect(panel(page)).toBeHidden();
  const result = await page.evaluate(
    (id) =>
      window
        .__ZUSTAND_STORES__!.gameplay.getState()
        .session!.events.filter(
          (e) => e.type === 'attack_locked' && e.actorId === id,
        ).length,
    before.actor,
  );
  expect(result).toBe(1);
  await expect(roll).toBeHidden();
  await expect(page.getByTestId('lock-facing')).toBeVisible();
  await confirmFacing(page);
  await page.getByTestId('volley-hold-fire-button').tap();
  await expect(panel(page)).toBeHidden();
  await finishTurns(page, 'hold');
  await expect(advance(page)).toContainText('Lock Shooting');
  await advance(page).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const review = page.getByRole('button', {
    name: /^(Review \d+ shots?|Close Shots)$/,
  });
  await expect(review).toHaveAccessibleName(/^Review \d+ shots?$/);
  // The live shot count must still open review over the shooter's record.
  const focus = page.getByTestId('compact-focus');
  await focus.tap();
  await panel(page)
    .getByRole('button', { name: /^Focus on Marauder/i })
    .tap();
  await focus.tap();
  await panel(page)
    .getByRole('button', { name: /^Inspect Marauder/i })
    .tap();
  await panel(page).getByRole('tab', { name: 'Weapons' }).tap();
  for (const size of [viewport(320, 568), viewport(390, 844)]) {
    await page.setViewportSize(size);
    await expect(panel(page).getByTestId('weapons-section')).toBeVisible();
    await expect(review).toHaveText(/^[1-9]\d*$/);
    await expectTouchSquare(review);
  }
  await review.tap();
  await expect(review).toHaveAccessibleName('Close Shots');
  await expect(review).toHaveText('');
  const outcome = page.getByTestId('shot-outcome');
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectTouchSquare(review);
  await expect(outcome).toBeVisible();
  // The dice fall as they may; what the review says has to follow from them.
  const rolled = await page.evaluate(
    (id) =>
      (
        window
          .__ZUSTAND_STORES__!.gameplay.getState()
          .session!.events.find(
            (e) => e.type === 'attack_resolved' && e.actorId === id,
          )!.payload as { roll: number }
      ).roll,
    before.actor,
  );
  const kind = rolled >= 8 ? 'hit' : rolled === 7 ? 'near-miss' : 'miss';
  await expect(outcome).toHaveAttribute('data-shot-outcome', kind);
  if (kind === 'near-miss')
    await expect(page.getByTestId('shot-summary')).toHaveAccessibleDescription(
      /Partial cover \+1 raised 7\+ to 8\+/,
    );
  const mark = page.getByTestId('reviewed-shot-marker');
  await expect(mark).toHaveAttribute('data-outcome', kind);
  const seq = await mark.getAttribute('data-sequence');
  await expect(mark.locator('text')).toContainText(`${rolled} / 8+`);
  expect
    .soft((await mark.locator('text').boundingBox())!.height)
    .toBeGreaterThanOrEqual(11);
  const next = page.getByRole('button', { name: 'Next Shot', exact: true });
  await page.setViewportSize(viewport(720, 320));
  if (await next.isVisible()) {
    const avoid = await next.boundingBox();
    const marker = await mark.boundingBox();
    expect
      .soft(
        avoid!.x + avoid!.width <= marker!.x ||
          avoid!.x >= marker!.x + marker!.width ||
          avoid!.y >= marker!.y + marker!.height ||
          avoid!.y + avoid!.height <= marker!.y,
        'Shot marker stays clear of paging controls',
      )
      .toBe(true);
    await expectTouchSquare(next);
    await next.tap();
    await expect(mark).not.toHaveAttribute('data-sequence', seq!);
    await expect(mark).toHaveAttribute(
      'data-outcome',
      (await outcome.getAttribute('data-shot-outcome'))!,
    );
  }
  await review.tap();
  await expect(mark).toBeHidden();
  await expect(review).toBeFocused();

  // With melee orders complete, pan the reviewed roll into the lower left.
  // The strip must switch sides without taking the shot toggle's tap area.
  await finishTurns(page, 'pass');
  await page.setViewportSize(viewport(568, 320));
  await expect(advance(page)).toBeEnabled();
  await review.tap();
  await expect(mark).toBeVisible();
  const badge = (await mark.locator('[data-shot-badge]').boundingBox())!;
  const start = { x: 380, y: 150 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(start.x + 100 - badge.x, start.y + 230 - badge.y, {
    steps: 8,
  });
  await page.mouse.up({ button: 'middle' });
  const strip = page.getByRole('region', { name: 'Shooting Results' });
  await expect(strip).toHaveCSS('right', '0px');
  await expectTouchSquare(review, advance(page));
  await expectClearBoard(page, 'Right-docked shots');
  await page.screenshot({ path: info.outputPath('shots-right-568.png') });
  await strip.getByTestId('shot-summary').tap();
  await expect(strip.getByTestId('shot-description')).toBeInViewport({
    ratio: 1,
  });
  await expectTouchSquare(review, advance(page));
  await expectClearBoard(page, 'Expanded landscape shot');
  await review.tap();
  await expect(strip).toBeHidden();
});

test('the game master corrects a shot on a phone and a wide screen @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  await confirmFacing(page);
  await compareTargets(page);
  const covered = page
    .getByTestId('compact-targets')
    .getByRole('button', { name: /Awesome/i });
  const target = (await covered.getAttribute('data-target-unit'))!;
  await page
    .getByTestId('unit-token-' + target)
    .getByTestId('tabletop-mech-model')
    .tap();
  const weapon = await keepOnePpc(page);
  const { actor } = await draft(page);
  await page.getByTestId('volley-fire-button').tap();
  await expect(page.getByTestId('lock-facing')).toBeVisible();
  await confirmFacing(page);
  await page.getByTestId('volley-hold-fire-button').tap();
  await finishTurns(page, 'hold');
  await expect(advance(page)).toContainText('Lock Shooting');
  await advance(page).tap();
  await expect(
    page.getByRole('button', { name: /Review \d+ shots?/i }),
  ).toBeVisible();
  // The game master rules the shot the other way on a phone and, on a wide
  // screen, back to what the dice gave.
  const shot = () =>
    page.evaluate(
      ({ actor, weapon, target }) => {
        const { events, currentState } =
          window.__ZUSTAND_STORES__!.gameplay.getState().session!;
        const { armor, structure } = currentState.units[target];
        return {
          rolled: events.find(
            (e) =>
              e.type === 'attack_resolved' &&
              (e.payload as { weaponId?: string }).weaponId === weapon &&
              e.actorId === actor,
          ) as unknown as {
            sequence: number;
            payload: { hit: boolean; location?: string; damage?: number };
          },
          rulings: events
            .filter((e) => e.type === 'gm_correction_applied')
            .map((e) => (e.payload as { hit?: boolean }).hit),
          // A rear torso shares the structure of its front.
          left: [
            ...Object.values(armor),
            ...Object.entries(structure)
              .filter(([at]) => !at.endsWith('_rear'))
              .map(([, value]) => value),
          ].reduce((sum, value) => sum + value, 0),
        };
      },
      { actor, weapon, target },
    );
  const { rolled: volley, left } = await shot();
  const { hit, damage = 10 } = volley.payload;
  const location = volley.payload.location ?? 'center_torso';
  const confirm = page.getByTestId('gm-intervention-confirmation');
  const ruleShot = async (landed: boolean, picture: string) => {
    const battleOrders = page.getByRole('button', {
      name: 'Show battle orders',
    });
    if (await battleOrders.isVisible()) await battleOrders.click();
    await page.getByTestId('command-btn-gm.correct-attack').click();
    await expect(confirm).toBeFocused();
    await expect(confirm.getByLabel('Attack', { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({ path: info.outputPath(picture + '-opened.png') });
    await chooseBattleValue(
      confirm.getByLabel('Attack', { exact: true }),
      String(volley.sequence),
    );
    await chooseBattleValue(
      confirm.getByLabel('Result', { exact: true }),
      landed ? 'hit' : 'miss',
    );
    if (landed) {
      await chooseBattleValue(
        confirm.getByLabel('Location', { exact: true }),
        location,
      );
      await confirm
        .getByLabel('Points Lost', { exact: true })
        .fill(String(damage));
    }
    const changes = page.getByTestId('gm-attack-changes');
    await expect(changes).toContainText(/(?:armor|structure) \d+/);
    await expect(changes).not.toContainText('→');
    const approve = page.getByTestId('gm-intervention-approve');
    await approve.scrollIntoViewIfNeeded();
    await expect(approve).toBeInViewport({ ratio: 1 });
    expect
      .soft(
        await confirm.evaluate((form) => form.scrollWidth - form.clientWidth),
        'the form fits its width',
      )
      .toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath(picture + '.png') });
    await approve.click();
  };
  await page.setViewportSize(viewport(390, 844));
  await openGmTools(page);
  await ruleShot(!hit, 'correct-attack-390');
  await expect.poll(shot).toMatchObject({
    rulings: [!hit],
    left: hit ? left + damage : left - damage,
  });
  await page.setViewportSize(viewport(1440, 900));
  await ruleShot(hit, 'correct-attack-1440');
  // The roll itself stays in the log, and the unit is as the dice left it.
  await expect
    .poll(shot)
    .toEqual({ rolled: volley, rulings: [!hit, hit], left });
  // The shallow route change dismisses the menu before it can open again.
  await leaveGmTools(page);
  await expect(panel(page)).toBeHidden();
  // The log tells both rulings on either screen, each with its icon.
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await page.getByTestId('compact-menu').click();
    await expect(page.getByTestId('compact-menu')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await page.getByTestId('event-log-toggle').click();
    const rows = page
      .getByTestId('event-log-drawer')
      .getByRole('listitem')
      .filter({ hasText: '(GM)' });
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all())
      await expect(row.locator('svg').first()).toBeVisible();
    await rows.first().scrollIntoViewIfNeeded();
    await page.screenshot({
      path: info.outputPath(`correct-attack-log-${width}.png`),
    });
    await page.keyboard.press('Escape');
  }
});

test('orders weapons from the enemy list, locks the torso and edits split fire on the board @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(320, 568));
  await readyToFire(page);
  const capture = (name: string) =>
    page.screenshot({
      path: info.outputPath(name + '.png'),
      animations: 'disabled',
    });
  const aim = page.getByTestId('attack-focused-target');
  const choices = page.getByTestId('compact-targets');
  const mount = page.getByTestId('attack-weapon-palette');
  const ppc = mount.getByTestId('weapon-count-ppc');
  const more = mount.getByTestId('weapon-more-ppc');
  const turn = page.getByTestId('attack-twist-control');
  const left = page.getByTestId('twist-option-left');
  const straight = page.getByTestId('twist-option-none');
  const right = page.getByTestId('twist-option-right');
  const undo = page.getByRole('button', { name: 'Undo last order' });
  const fire = page.getByTestId('volley-fire-button');
  await capture('facing-320');
  await expect(page.getByTestId('compact-target-reticle')).toBeHidden();
  await expect(turn.getByRole('radio')).toHaveCount(3);
  const before = await draft(page);
  await left.tap();
  await expect(left).toHaveAttribute('aria-checked', 'true');
  const glyph = page.getByTestId('torso-glyph-left');
  const locked = await draft(page);
  const heading = await glyph.getAttribute('data-heading');
  expect(locked.attack.composedTwist).not.toBeNull();
  await page.getByTestId('projection-rotate-right').tap();
  await expect(glyph).not.toHaveAttribute('data-heading', heading!);
  expect(await draft(page)).toEqual(locked);
  await capture('left-turn-320');
  await page.getByTestId('projection-rotate-left').tap();
  await expect(glyph).toHaveAttribute('data-heading', heading!);
  await right.tap();
  await expect(right).toHaveAttribute('aria-checked', 'true');
  expect((await draft(page)).attack.composedTwist).not.toBe(
    locked.attack.composedTwist,
  );
  await straight.tap();
  await expect(straight).toHaveAttribute('aria-checked', 'true');
  expect(await draft(page)).toEqual(before);
  await confirmFacing(page);
  await capture('choose-320');
  await checkEligibleTargets(page);
  await expect(fire).toBeDisabled();
  await compareTargets(page);
  await expectMenuRow(...(await choices.getByRole('button').all()));
  await choices.getByRole('button', { name: /Awesome/ }).tap();
  const primary = await aim.getAttribute('data-target-id');
  const pair = await draft(page);
  const shots = pair.attack.assignments.length;
  expect(shots).toBeGreaterThan(2);
  expect(new Set(pair.attack.assignments.map((a) => a.targetId))).toEqual(
    new Set([primary]),
  );
  await expect(ppc).toHaveText('2/2');
  await expect(fire).toHaveText(String(shots));
  await expect(choices).toBeHidden();
  await expect(undo).toBeEnabled();
  const numbered = page.locator('[data-split-target]');
  await expect(numbered).toHaveCount(0);
  await expect(aim).not.toHaveAttribute('data-target-number');
  // While aiming, use the field above the wheel instead of the narrow strip
  // beside it. Neither the shooter nor the enemy should need a manual zoom.
  const wheelTop = (await aim.boundingBox())!.y;
  for (const id of [pair.actor, primary]) {
    const piece = (await page.getByTestId('unit-token-' + id).boundingBox())!;
    expect(piece.height).toBeGreaterThan(20);
    expect(piece.y).toBeGreaterThan(44);
    expect(piece.y + piece.height).toBeLessThan(wheelTop);
  }
  await capture('pair-320');
  await page.setViewportSize(viewport(390, 844));
  await capture('pair-390');
  await checkAimLabels(page);
  await aim.tap();
  const thunderbolt = choices.getByRole('button', { name: /Thunderbolt/i });
  const second = await thunderbolt.getAttribute('data-target-unit');
  await expect(
    choices.locator(`[data-target-unit="${primary}"]`),
  ).toHaveAttribute('data-aimed', String(shots));
  // Going back lets go of the enemy and keeps every order.
  expect((await draft(page)).attack.assignments).toEqual(
    pair.attack.assignments,
  );
  await capture('compare-390');
  const camera = page.getByTestId('map-viewport-sizer');
  const framing = await camera.getAttribute('viewBox');
  await thunderbolt.tap();
  await expect(aim).toHaveAttribute('data-target-id', second!);
  expect((await draft(page)).attack.assignments).toEqual(
    pair.attack.assignments,
  );
  await expect(numbered).toHaveCount(0);
  await expect(aim).not.toHaveAttribute('data-target-number');
  // + takes a PPC from the first enemy: nothing else is free.
  await expect(ppc).toHaveText('0/2');
  await more.tap();
  await expect(ppc).toHaveText('1/2');
  const split = await draft(page);
  await expect(numbered).toHaveCount(2);
  const badge = (id: string) =>
    page.locator('[data-split-target="' + id + '"]');
  const ordinal = await aim.getAttribute('data-target-number');
  expect(ordinal).toMatch(/^\d+$/);
  await expect(badge(second!)).toHaveText(ordinal!);
  await expect(badge(primary!)).toHaveText(/^\d+$/);
  await expect(badge(primary!)).not.toHaveText(ordinal!);
  const moved = split.attack.assignments.find((a) => a.targetId === second)!;
  const kept = pair.attack.assignments.filter(
    (a) => a.weaponId !== moved.weaponId,
  );
  expect(split.attack.assignments).toHaveLength(shots);
  expect(split.attack.assignments).toEqual(
    expect.arrayContaining([...kept, moved]),
  );
  await expect(aim.locator('[data-shot-symbol="secondary_target"]')).toHaveText(
    /^\+[12]$/,
  );
  const shotDetails = page.getByTestId('shot-details');
  await shotDetails.tap();
  const splitPenalty = page
    .getByTestId('compact-shot-modifiers')
    .getByRole('img', { name: /Secondary Target \+[12]/i });
  await expect(splitPenalty).toHaveAttribute(
    'data-shot-symbol',
    'secondary_target',
  );
  await expect(splitPenalty).toHaveText(/^\+[12]$/);
  await expect(splitPenalty.locator('svg')).toBeVisible();
  await closeBattlePanel(page);
  await expect(fire).toHaveText(String(shots));
  await checkFiringRails(page);
  await capture('split-390');
  expect
    .soft(
      await camera.getAttribute('viewBox'),
      'Prices and the target list should not move the camera',
    )
    .toEqual(framing);
  // All four Marauder orders belong in the unit strip, clear of map rotation.
  for (const [width, height] of [
    [900, 720],
    [1440, 900],
  ]) {
    await page.setViewportSize(viewport(width, height));
    const systems = page.getByTestId('compact-system-orders');
    await expect(systems).toBeVisible();
    const [rotation, ...strip] = await measureEach(
      page.getByTestId('projection-rotate-left'),
      page.getByTestId('compact-unit'),
      page.getByTestId('compact-focus'),
      systems.getByRole('button', { name: /Turn Mount Rear/ }),
      systems.getByRole('button', { name: /Flip Arms/ }),
      systems.getByRole('button', { name: 'Request Spot' }),
      systems.locator('summary'),
    );
    expectSquares(strip, 'Marauder orders at ' + width);
    for (const [i, button] of strip.entries()) {
      expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
      expect(button.y).toBe(strip[0].y);
      if (i) expect(button.x).toBeCloseTo(strip[i - 1].x + strip[i - 1].width);
    }
    const ammo = strip.at(-1)!;
    expect(ammo.x + ammo.width).toBeLessThan(rotation.x);
    await capture('split-' + width);
  }
  // On desktop, Shot Details replaces the wheel above the firing corner.
  const beforeDetails = await fire.boundingBox();
  await shotDetails.tap();
  await expect(mount).toBeHidden();
  await expectTouchSquare(undo, fire);
  expect(await fire.boundingBox()).toEqual(beforeDetails);
  const [details, heat] = await measureEach(
    panel(page),
    page.getByTestId('attack-heat-ledger'),
  );
  expect(details.y + details.height).toBeLessThanOrEqual(heat.y);
  await capture('split-details-1440');
  await closeBattlePanel(page);
  await page.setViewportSize(viewport(568, 320));
  await checkFiringRails(page);
  await capture('split-568');
  await checkAimLabels(page);
  await expectTouchSquare(page.getByTestId('projection-rotate-left'));
  await expectTouchSquare(page.getByTestId('projection-rotate-right'));
  await expect(straight).toBeHidden();
  await expectTouchSquare(page.getByTestId('compact-focus'));
  await expectTouchSquare(shotDetails);
  await expectTouchSquare(undo);
  await expectTouchSquare(fire);
  await undo.tap();
  expect((await draft(page)).attack.assignments).toEqual(
    pair.attack.assignments,
  );
  await expect(aim).toHaveAttribute('data-target-id', second!);
  await expect(aim).not.toHaveAttribute('data-target-number');
  await expect(numbered).toHaveCount(0);
  await more.tap();
  await expect(aim).toHaveAttribute('data-target-number', ordinal!);
  expect((await draft(page)).attack.assignments).toEqual(
    split.attack.assignments,
  );
  await page.getByTestId('compact-menu').tap();
  await page.getByRole('button', { name: 'Edit facing' }).tap();
  await left.tap();
  expect((await draft(page)).attack.assignments).toEqual(
    split.attack.assignments,
  );
  await straight.tap();
  await confirmFacing(page);
  await mapTools(page, 'View');
  await expect(mount).toBeHidden();
  await closeBattlePanel(page);
  await expect(mount).toBeVisible();
  await expect(panel(page)).toBeHidden();
  expect(await draft(page)).toEqual(split);
  expect(split.events).toEqual(before.events);
});

const SHOOTING_SIZES = [
  ...BATTLE_SIZES,
  { width: 320, height: 568 },
  { width: 568, height: 320 },
  { width: 320, height: 480 },
  { width: 480, height: 320 },
  { width: 1440, height: 900 },
];

/** The units that a tap cannot reach, because a control takes it. */
const coveredUnits = (page: Page) =>
  page.evaluate(() => {
    const controls = Array.from(
      document.querySelectorAll(
        '[data-testid="attack-intent-composer"] :is(button, [data-testid="weapon-types"] > *), [data-battle-panel="volley"]',
      ),
    )
      .filter((e) => e.checkVisibility({ visibilityProperty: true }))
      .map((e) => {
        const box = e.getBoundingClientRect();
        const list = e
          .closest('[data-testid="weapon-types"]')
          ?.getBoundingClientRect();
        return {
          left: box.left,
          right: box.right,
          top: Math.max(box.top, list?.top ?? 0),
          bottom: Math.min(box.bottom, list?.bottom ?? innerHeight),
        };
      });
    const units = Array.from(
      document.querySelectorAll('[data-testid="tabletop-mech-model"]'),
    );
    if (units.length !== 8 || !controls.length) return ['not drawn'];
    return units.flatMap((unit) => {
      const box = unit.getBoundingClientRect();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const under = controls.some(
        (c) => x > c.left && x < c.right && y > c.top && y < c.bottom,
      );
      const id = unit
        .closest('[data-testid^="unit-token-"]')
        ?.getAttribute('data-testid');
      return under ? [`${id} at ${Math.round(x)}, ${Math.round(y)}`] : [];
    });
  });

function expectUnitsFree(page: Page, stage: string) {
  const { width, height } = page.viewportSize()!;
  return expect
    .configure({ soft: true })
    .poll(() => coveredUnits(page), {
      message: `${stage} at ${width} × ${height}`,
      timeout: 2000,
    })
    .toEqual([]);
}

async function resizeShooting(
  page: Page,
  { width, height }: { width: number; height: number },
) {
  await page.setViewportSize({ width, height });
  await expect(page.getByTestId('hex-map-container')).toHaveCSS(
    'width',
    width + 'px',
  );
}

async function expectUnitsFreeAtAnySize(
  page: Page,
  stage: string,
  sizes: readonly { width: number; height: number }[] = SHOOTING_SIZES,
) {
  for (const size of sizes) {
    await resizeShooting(page, size);
    await expectUnitsFree(page, stage);
  }
}

// Every resize draws the whole map again, so a shot is checked in two halves.
test('no unit lies under the shooting controls before a target is chosen at any size @game', async ({
  page,
}) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  await expectUnitsFreeAtAnySize(page, 'Torso');
  await confirmFacing(page);
  await expectUnitsFreeAtAnySize(page, 'Target picker');
});

test('no unit lies under the enemies, the weapons or Shot Details at any size @game', async ({
  page,
}) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  const [wide, ...smaller] = [...SHOOTING_SIZES].reverse();
  await resizeShooting(page, wide);
  await confirmFacing(page);
  await compareTargets(page);
  await expectUnitsFreeAtAnySize(page, 'Enemies', [wide, ...smaller]);
  await page.setViewportSize(viewport(390, 844));
  await page
    .getByTestId('compact-targets')
    .getByRole('button', { name: /Awesome/i })
    .tap();
  await expect(page.getByTestId('weapon-types')).toBeVisible();
  for (const size of SHOOTING_SIZES) {
    await resizeShooting(page, size);
    await expectUnitsFree(page, 'Weapons');
    if (Math.min(size.width, size.height) >= 400) continue;
    // On a phone the details open over the same corner.
    await page.getByTestId('shot-details').tap();
    await expect(page.getByTestId('compact-shot-modifiers')).toBeVisible();
    await expectUnitsFree(page, 'Shot details');
    await closeBattlePanel(page);
    await expectUnitsFree(page, 'Weapons after Shot Details');
  }
});

test('orders weapons on the map without moving the camera or changing an earlier shot @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  await confirmFacing(page);
  await compareTargets(page);
  const capture = (name: string) =>
    page.screenshot({
      path: info.outputPath(name + '.png'),
      animations: 'disabled',
    });
  const aim = page.getByTestId('attack-focused-target');
  const choices = page.getByTestId('compact-targets');
  const types = page.getByTestId('weapon-types');
  const fire = page.getByTestId('volley-fire-button');
  const enemy = (name: RegExp) => choices.getByRole('button', { name });
  const before = await draft(page);
  const primary = (await enemy(/Awesome/).getAttribute('data-target-unit'))!;
  const second = (await enemy(/Thunderbolt/).getAttribute('data-target-unit'))!;
  await expect(enemy(/Thunderbolt/)).not.toHaveAttribute('data-target-number');
  const aimAt = (id: string) =>
    page
      .getByTestId('unit-token-' + id)
      .getByTestId('tabletop-mech-model')
      .tap();
  const camera = page.getByTestId('map-viewport-sizer');
  const framing = await camera.getAttribute('viewBox');
  await expect(page.getByTestId('eligible-target-' + primary)).toBeVisible();
  await expect(enemy(/Awesome/)).toContainText(/\d+\+ \d+%/);
  await aimAt(primary);
  await expect(aim).toHaveAttribute('data-target-id', primary);
  await expect(types.getByTestId('weapon-count-ppc')).toHaveText('2/2');
  expect(await camera.getAttribute('viewBox')).toEqual(framing);
  const first = (await draft(page)).attack.assignments;
  expect(new Set(first.map((a) => a.targetId))).toEqual(new Set([primary]));
  await expect(fire).toHaveText(String(first.length));
  for (const [w, h] of [
    [390, 844],
    [320, 568],
    [720, 320],
    [568, 320],
  ]) {
    await page.setViewportSize(viewport(w, h));
    // Two PPCs, two medium lasers and an autocannon: a row for each type.
    await expect(types.getByRole('group')).toHaveCount(3);
    await checkFiringRails(page);
    await capture('weapons-' + w + 'x' + h);
    // The wheel turns over at the right rim. Only complete rows may
    // come to rest between the target and the firing controls.
    const wheel = page.getByTestId('attack-weapon-palette');
    await expect(wheel).toHaveAttribute('data-wheel-side', 'weapons');
    const arc = wheel.locator('[data-wheel-rim]');
    await expect(arc).toBeVisible();
    await expect
      .poll(() =>
        types.evaluate((list) => {
          const frame = list.getBoundingClientRect();
          const groups = [...list.querySelectorAll('[data-weapon-type]')];
          const visible = groups
            .map((row) => row.getBoundingClientRect())
            .filter(
              (b) => b.bottom > frame.top + 1 && b.top < frame.bottom - 1,
            );
          return (
            visible.length >= 2 &&
            visible.every(
              (b) =>
                b.top >= frame.top - 1 &&
                b.bottom <= frame.bottom + 1 &&
                b.height >= 44,
            ) &&
            ['less', 'more'].every((part) => {
              const xs = groups.map(
                (row) =>
                  row
                    .querySelector('[data-wheel-part="' + part + '"]')!
                    .getBoundingClientRect().x,
              );
              return Math.max(...xs) - Math.min(...xs) <= 1;
            }) &&
            innerWidth - frame.right <= 16
          );
        }),
      )
      .toBe(true);
    await expectClearBoard(page, 'Weapon wheel');
    await checkAimLabels(page);
    await expect
      .soft(page.getByTestId('cover-shot-preview-need'))
      .toBeVisible({ timeout: 1500 });
    await expect
      .soft(page.getByTestId('cover-shot-preview-cover'))
      .toBeVisible({ timeout: 1500 });
    await expectMenuRow(aim, ...(await types.getByRole('button').all()));
  }
  await page.setViewportSize(viewport(390, 844));
  // A second enemy on the map keeps the orders of the first.
  await aimAt(second);
  await expect(aim).toHaveAttribute('data-target-id', second);
  await expect(aim).not.toHaveAttribute('data-target-number');
  expect((await draft(page)).attack.assignments).toEqual(first);
  await capture('second-390');
  await types.getByTestId('weapon-more-medium-laser').tap();
  await expect(types.getByTestId('weapon-count-medium-laser')).toHaveText(
    /^1\//,
  );
  const split = (await draft(page)).attack.assignments;
  expect(split).toHaveLength(first.length);
  const moved = split.filter((a) => a.targetId === second);
  expect(moved).toHaveLength(1);
  expect(split.filter((a) => a.targetId === primary)).toEqual(
    first.filter((a) => a.weaponId !== moved[0].weaponId),
  );
  await expect(fire).toHaveText(String(first.length));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await capture('split-390');
  const number = await aim.getAttribute('data-target-number');
  expect(number).toMatch(/^\d+$/);
  const laser = types.getByTestId('weapon-pick-medium-laser');
  for (const width of [320, 360, 380, 390]) {
    await page.setViewportSize(viewport(width, width === 320 ? 568 : 844));
    await expect(aim).toHaveAttribute('data-target-number', number!);
    await expect(aim.getByText(number!, { exact: true })).toBeVisible();
    const countBox = (await types
      .getByTestId('weapon-count-medium-laser')
      .boundingBox())!;
    const chanceBox = (await types
      .getByTestId('weapon-chance-medium-laser')
      .boundingBox())!;
    expect(
      countBox.x + countBox.width + 4 <= chanceBox.x ||
        countBox.y + countBox.height <= chanceBox.y,
      'Split count and hit chance read separately at ' + width,
    ).toBe(true);
    for (const label of [
      laser.getByText('M Laser', { exact: true }),
      aim.getByText('Thunderbolt'),
    ]) {
      await expect(label).toBeVisible();
      const fits = await label.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      );
      expect.soft(fits, 'Complete shot labels at ' + width + 'px').toBe(true);
    }
    await checkAimLabels(page);
    await expect(page.getByTestId('cover-shot-preview-cover')).toHaveText('+1');
    await expect(page.getByRole('button', { name: 'Map Key' })).toBeHidden();
    await expectClearBoard(page, 'Split fire');
    if (width === 320) {
      // The selected Thunderbolt stands directly in front of the Awesome.
      // Its price should stay beside its sights instead of above both.
      // Centre to centre that is within 48 px over a bare marker. Where the
      // model pack draws the Awesome's body, the price moves up to clear it,
      // to 49.5 px, and the limit is 52.
      const need = page.getByTestId('cover-shot-preview-need');
      const sights = page.getByTestId('compact-target-reticle');
      const drawnBody = page.locator(
        '[data-miniature-asset="awesome-original"]',
      );
      await expect(need).toHaveText('11+ → 12+');
      await expect
        .poll(async () => {
          const a = (await need.boundingBox())!;
          const b = (await sights.boundingBox())!;
          const distance = Math.hypot(
            a.x + a.width / 2 - b.x - b.width / 2,
            a.y + a.height / 2 - b.y - b.height / 2,
          );
          return distance - ((await drawnBody.count()) ? 52 : 48);
        })
        .toBeLessThan(0);
      await capture('split-320');
    }
  }
  // The keyboard turns the wheel, walks along it and turns it back.
  await aim.press('Enter');
  const thunderbolt = choices.locator(`[data-target-unit="${second}"]`);
  await expect(thunderbolt).toBeFocused();
  await thunderbolt.press('ArrowDown');
  await expect(thunderbolt).not.toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(thunderbolt).toBeFocused();
  await thunderbolt.press('Enter');
  await expect(aim).toBeFocused();
  expect((await draft(page)).attack.assignments).toEqual(split);
  expect((await draft(page)).events).toEqual(before.events);
});

const coveredDestinations = (page: Page) =>
  page.locator('[data-reachable="true"]').evaluateAll((cells) =>
    cells.flatMap((cell) => {
      const b = cell.getBoundingClientRect();
      const x = b.left + b.width / 2,
        y = b.top + b.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit && cell.contains(hit)) return [];
      return [
        {
          x: Math.round(x),
          y: Math.round(y),
          hit:
            hit?.closest('[data-testid]')?.getAttribute('data-testid') ??
            'outside',
        },
      ];
    }),
  );

/** A flat approach leaves no terrain gaps for the name next to the unit.
 * The live movement planner still determines the legal destinations. */
test('keeps the focused name and every reachable centre tappable on open ground @game', async ({
  page,
}, info) => {
  await startMobile(page, async (tab) => {
    await tab.evaluate(() => {
      const stop = window.__ZUSTAND_STORES__!.gameplay.subscribe(
        ({ interactiveSession: host }) => {
          if (!host) return;
          stop();
          const { hexes } = host.getGrid();
          for (const [key, hex] of hexes)
            hexes.set(key, { ...hex, terrain: 'clear', elevation: 0 });
        },
      );
    });
  });
  await page.setViewportSize(viewport(720, 320));
  await page.getByRole('button', { name: /Focus on Atlas.*allied/i }).tap();
  const toggle = page.getByRole('button', {
    name: /Show battlefield.*Atlas.*allied/i,
  });
  const before = await draft(page);
  expect(await page.locator('[data-reachable="true"]').count()).toBeGreaterThan(
    10,
  );
  for (const size of [
    viewport(720, 320),
    viewport(320, 720),
    viewport(568, 320),
    viewport(720, 320),
  ]) {
    await page.setViewportSize(size);
    await expect(toggle).toBeInViewport({ ratio: 1 });
    await expect.poll(() => coveredDestinations(page)).toEqual([]);
    await toggle.tap({ trial: true });
  }
  await page.screenshot({
    path: info.outputPath('focus-open-ground.png'),
    animations: 'disabled',
  });
  await toggle.tap();
  await expect(page.getByTestId('compact-focus')).toHaveAttribute(
    'data-camera-focused',
    'false',
  );
  expect(await draft(page)).toEqual(before);
});

test('focuses the floating label and another team unit without changing the draft @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await page.setViewportSize(viewport(720, 320));
  const label = page.getByRole('button', { name: /Focus on Atlas.*allied/i });
  const view = page.getByTestId('map-viewport-sizer');
  const unit = page.getByTestId('compact-focus');
  const reach = page.locator('[data-reachable="true"]');
  const width = () =>
    reach.first().evaluate((cell) => cell.getBoundingClientRect().width);
  await expect(label).toBeVisible({ timeout: 9000 });
  const overview = await width();
  const before = await draft(page);
  await label.tap();
  await expect(unit).toHaveAttribute('data-camera-focused', 'true');
  await expect.poll(width).toBeGreaterThan(Math.max(overview * 1.35, 54));
  await page.screenshot({
    path: info.outputPath('focus-atlas.png'),
    animations: 'disabled',
  });
  expect(await coveredDestinations(page)).toEqual([]);
  for (const size of [
    viewport(320, 720),
    viewport(568, 320),
    viewport(768, 1024),
    viewport(720, 320),
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() => coveredDestinations(page), {
        message: JSON.stringify(size),
        timeout: 4500,
      })
      .toEqual([]);
  }
  expect(await draft(page)).toEqual(before);
  await page
    .getByRole('button', { name: /Show battlefield.*Atlas.*allied/i })
    .tap();
  await expect.poll(width).toBeCloseTo(overview, 0);
  await unit.tap();
  await panel(page)
    .getByRole('button', { name: /Focus on Atlas/ })
    .tap();
  await expect.poll(width).toBeGreaterThan(overview * 1.35);
  await plotGroundRoute(page, 'touch');
  const staged = await draft(page);
  expect(staged.items.length).toBeGreaterThan(0);
  const actorView = await view.getAttribute('viewBox');
  await unit.tap();
  await page.screenshot({
    path: info.outputPath('focus-team.png'),
    animations: 'disabled',
  });
  const team = page.getByRole('region', { name: 'Team units', exact: true });
  await expect(team).toBeVisible();
  const allies = team.getByRole('listitem');
  await expect(allies).toHaveCount(2);
  await expect(
    team.getByRole('button', { name: /Thunderbolt|Phoenix Hawk|Wasp/i }),
  ).toHaveCount(0);
  await expect(view).toHaveAttribute('viewBox', actorView!);
  for (const option of await allies.all()) {
    await expect(option).toBeInViewport({ ratio: 1 });
    await expect(option.locator('button[data-unit-id]')).toHaveCount(1);
    for (const action of await option.getByRole('button').all()) {
      const box = (await action.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
  }
  const marauder = team.getByRole('button', { name: /Focus on Marauder/i });
  const teammate = await marauder.getAttribute('data-unit-id');
  expect(teammate).toBeTruthy();
  expect(teammate).not.toEqual(staged.actor);
  await marauder.tap();
  await expect(team).toBeHidden();
  await expect(page.getByTestId('compact-battle')).toHaveAttribute(
    'data-focus-unit',
    teammate!,
  );
  await expect(view).not.toHaveAttribute('viewBox', actorView!);
  await expect(page.getByTestId('unit-token-' + teammate)).toBeInViewport();
  expect(await draft(page)).toEqual(staged);
  await page.screenshot({
    path: info.outputPath('focus-team-unit.png'),
    animations: 'disabled',
  });
  const teamTrigger = unit;
  await teamTrigger.tap();
  await expect(
    team.getByRole('button', { name: /Show battlefield from Marauder/i }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(teamTrigger).toBeFocused();
  await expect(team).toBeHidden();
  await page.setViewportSize(viewport(320, 720));
  await expect(unit).toContainText('Marauder');
  await checkPortraitAllies(page);
  await page.screenshot({ path: info.outputPath('marauder-portrait.png') });
  await swipeAlly(page, false);
  await expect(page.getByTestId('compact-battle')).toHaveAttribute(
    'data-focus-unit',
    staged.actor!,
  );
  await page.screenshot({
    path: info.outputPath('focus-portrait.png'),
    animations: 'disabled',
  });
  await swipeAlly(page);
  await expect(unit).toContainText('Marauder');
  await swipeAlly(page, false);
  await expect(unit).toContainText('Atlas');
  await teamTrigger.tap();
  const list = (await team.boundingBox())!;
  const triggerBox = (await teamTrigger.boundingBox())!;
  expect(list.x).toBeCloseTo(triggerBox.x, 0);
  expect(list.y + list.height).toBeLessThanOrEqual(triggerBox.y);
  expect(triggerBox.y - list.y - list.height).toBeLessThanOrEqual(10);
  await expect(teamTrigger).toHaveAttribute('aria-expanded', 'true');
  await expectTouchSquare(teamTrigger);
  await page.screenshot({ path: info.outputPath('team-portrait.png') });
  await expect(
    team.getByRole('button', { name: /Focus on Marauder/i }),
  ).toBeInViewport({
    ratio: 1,
  });
  await team.getByRole('button', { name: /Focus on Marauder/i }).tap();
  await teamTrigger.tap();
  // The record action names the same unit, but only Focus changes the camera.
  await expect(
    team.getByRole('button', { name: /^Inspect Marauder/i }),
  ).toBeVisible();
  await team.getByRole('button', { name: /^Focus on Atlas/i }).tap();
  await expect(page.getByTestId('compact-battle')).toHaveAttribute(
    'data-focus-unit',
    staged.actor!,
  );
  expect(await draft(page)).toEqual(staged);
  await orders(page).tap();
  await expect(page.getByTestId('budget-option-run')).toBeVisible();
  await page.setViewportSize(viewport(720, 320));
  await expect(panel(page)).toBeVisible();
  await page.screenshot({
    path: info.outputPath('focus-orders.png'),
    animations: 'disabled',
  });
  expect(await draft(page)).toEqual(staged);
});

test('a pending choice replaces Map and the minimap shortcut matches its button @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(720, 320));
  await startInteractiveQuickSkirmish(page, undefined, 987);
  await mapTools(page, 'View');
  await advance(page).tap();
  await expect(panel(page)).toBeHidden();
  await page.getByRole('button', { name: 'Go first', exact: true }).tap();
  await expect(orders(page)).toContainText(/plot or stay/i);
  await page.keyboard.press('m');
  await expect(page.getByTestId('minimap')).toBeVisible();
  await mapTools(page, 'View');
  await page.getByRole('button', { name: 'Hide minimap' }).tap();
  await closeBattlePanel(page);
  await expect(page.getByTestId('minimap')).toBeHidden();
  await page.getByTestId('compact-menu').tap();
  const log = page.getByTestId('event-log-toggle');
  await log.tap();
  await expect(panel(page)).toBeHidden();
  await expect(log).toHaveAttribute('aria-expanded', 'true');
  const search = page.getByTestId('event-log-search');
  const openSearch = page.getByTestId('event-log-search-open');
  // The keyboard would cover the log somebody opened to read.
  await expect(page.getByTestId('event-log-close')).toBeFocused();
  await expect(search).toHaveCount(0);
  await expect(openSearch).toBeInViewport({ ratio: 1 });
  await expectClearBoard(page, 'Landscape history');
  await page.screenshot({ path: info.outputPath('phone-log-wide.png') });
  await page.getByTestId('event-log-close').tap();
  await expect(log).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize(viewport(320, 568));
  await page.getByTestId('compact-menu').tap();
  await expect(log).toBeInViewport({ ratio: 1 });
  await log.tap();
  await expect(page.getByTestId('event-log-close')).toBeFocused();
  await expect(page.getByTestId('event-log-list')).toBeVisible();
  await expectClearBoard(page, 'Portrait history');
  await expect(openSearch).toBeInViewport({ ratio: 1 });
  const trigger = (await openSearch.boundingBox())!;
  expect(Math.min(trigger.width, trigger.height)).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: info.outputPath('phone-log.png') });
  await openSearch.tap();
  await expect(search).toBeFocused();
  expect((await search.boundingBox())!.width).toBeGreaterThan(240);
  await search.fill('initiative');
  await expect(page.getByTestId('event-log-search-count')).toHaveText(
    /1 of [1-9]/,
  );
  await expect(page.getByTestId('event-log-search-next')).toBeInViewport({
    ratio: 1,
  });
  await expectClearBoard(page, 'Portrait history search');
  await page.screenshot({ path: info.outputPath('phone-log-search.png') });
  await search.fill('impossible query');
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('compact-menu')).toBeFocused();
});

test('Help owns touches and keys while a route is open, then restores the opener @game', async ({
  page,
}, info) => {
  await startMobile(page);
  const trigger = page.getByTestId('compact-menu');
  const close = page.getByTestId('hotkey-help-close');
  await plotGroundRoute(page, 'touch');
  await page.getByTestId('compact-status').tap();
  await trigger.tap();
  const help = panel(page).getByRole('button', { name: 'Help', exact: true });
  await expect(panel(page).getByRole('button').first()).toBeFocused();
  await expect(help).toBeVisible();
  await help.tap();
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await orders(page).tap();
  await page.getByTestId('budget-option-run').tap();
  const lock = page.getByTestId('movement-lock-in-btn');
  await lock.focus();
  const before = await draft(page);
  await page.keyboard.press('?');
  await expect(close).toBeFocused();
  await expect(page.getByTestId('hotkey-help-overlay-backdrop')).toBeVisible();
  const backdrop = await page
    .getByTestId('hotkey-help-overlay-backdrop')
    .boundingBox();
  expect(backdrop?.height).toBeCloseTo(720, 0);
  for (const key of ['Tab', 'Shift+Tab', 'Backspace', 'p'])
    await page.keyboard.press(key);
  await expect(close).toBeFocused();
  await page.setViewportSize(viewport(720, 320));
  await page.screenshot({ path: info.outputPath('help.png') });
  await page.keyboard.press('Enter');
  await expect(lock).toBeFocused();
  await page.keyboard.press('?');
  await expect(close).toBeFocused();
  await page.keyboard.press('Space');
  await expect(lock).toBeFocused();
  expect(await draft(page)).toEqual(before);
});

/** Use the board's ground plane, ignoring the elevation of individual cells.
 * On a flat-top grid (0,-1) is due north and (2,-1) is due east.
 * What a key chooses depends only on the quarter the compass stands on, so
 * `keyed` skips the keys on a quarter that has had them. */
async function expectWithdrawalPad(page: Page, keyed = new Set<number>()) {
  const picker = page.getByTestId('withdraw-edge-picker');
  await expect(picker.getByRole('radio')).toHaveCount(4);
  await expect(picker.locator('svg')).toHaveCount(0);
  const axes = await page
    .getByTestId('map-projection-layer')
    .evaluate((board: SVGGElement) => {
      const matrix = board.getScreenCTM()!;
      function ground(q: number, r: number) {
        const tile = board.querySelector<SVGPathElement>(
          `[data-testid="hex-${q}-${r}"] > path[data-terrain]`,
        )!;
        const box = tile.getBBox();
        return new DOMPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        ).matrixTransform(matrix);
      }
      const centre = ground(0, 0);
      const fromCentre = (point: DOMPoint) => ({
        x: point.x - centre.x,
        y: point.y - centre.y,
      });
      return {
        north: fromCentre(ground(0, -1)),
        east: fromCentre(ground(2, -1)),
      };
    });
  // Clockwise from the top, snapping the projected compass to the cross.
  const north = Math.round(screenAngle(axes.north) / 90) % 4;
  expect(Math.round(screenAngle(axes.east) / 90) % 4).toBe((north + 1) % 4);
  const compass = ['North', 'East', 'South', 'West'];
  const arms = compass.map((_, slot) => {
    const name = compass[(slot + 4 - north) % 4];
    const edge = name.toLowerCase();
    return { name, edge, option: picker.getByTestId('withdraw-edge-' + edge) };
  });
  const centres = await Promise.all(
    arms.map(async ({ name, option }) => {
      await expect(option).toHaveAccessibleName(name);
      await expect(option).toHaveText(name[0], { useInnerText: true });
      await expect(option).toBeInViewport({ ratio: 1 });
      const box = await option.evaluate((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        // A rotated container can move the letters into the right places
        // while leaving the text sideways or upside down.
        const label = button.querySelector('*') ?? button;
        let upright = true;
        for (let el: Element | null = label; el; el = el.parentElement) {
          const style = getComputedStyle(el);
          const m = new DOMMatrix(
            style.transform === 'none' ? undefined : style.transform,
          );
          if (m.a <= 0 || m.d <= 0 || m.b || m.c || parseFloat(style.rotate))
            upright = false;
          if (el.getAttribute('role') === 'radiogroup') break;
        }
        const face = getComputedStyle(button, '::after');
        const matrix = new DOMMatrix(face.transform);
        const pad = button.parentElement!.getBoundingClientRect();
        return {
          x: x + width / 2 - pad.left,
          y: y + height / 2 - pad.top,
          side: [face.width, face.height],
          corner: face.borderRadius,
          angle: Math.round((Math.atan2(matrix.b, matrix.a) * 180) / Math.PI),
          upright,
        };
      });
      expect(box, name).toMatchObject({
        side: ['28px', '28px'],
        corner: '4px',
        angle: 45,
        upright: true,
      });
      return [box.x, box.y];
    }),
  );
  expect(centres).toEqual([
    [44, 20],
    [68, 44],
    [44, 68],
    [20, 44],
  ]);

  // Sample both sides of every diagonal, the open middle and the outer
  // margin. Only one arm may receive a tap, even between visible diamonds.
  const misses = await picker.evaluate((pad) => {
    const box = pad.getBoundingClientRect();
    const misses = [];
    for (const radius of [2, 18, 32, 47]) {
      for (const offset of [1 - radius, 0, radius - 1]) {
        for (const [arm, dx, dy] of [
          ['up', offset, -radius],
          ['down', offset, radius],
          ['left', -radius, offset],
          ['right', radius, offset],
        ] as const) {
          const hit = document
            .elementFromPoint(box.left + 44 + dx, box.top + 44 + dy)
            ?.closest('[role="radio"]')
            ?.getAttribute('data-arm');
          if (hit !== arm) misses.push({ arm, dx, dy, hit });
        }
      }
    }
    return misses;
  });
  expect(misses).toEqual([]);
  if (keyed.has(north)) return;
  keyed.add(north);

  const tabStop = picker.locator('[role="radio"][tabindex="0"]');
  await expect(tabStop).toHaveCount(1);
  await tabStop.focus();
  for (const [key, slot] of [
    ['Home', 0],
    ['End', 2],
    ['ArrowUp', 0],
    ['ArrowDown', 2],
    ['ArrowRight', 1],
    ['ArrowLeft', 3],
  ] as const) {
    await page.keyboard.press(key);
    const { option, edge } = arms[slot];
    // A fading rim on the previous edge would show two choices for an
    // irreversible order. Check the next paint, without waiting for a fade.
    const framed = await picker
      .getByRole('radio')
      .evaluateAll((buttons) =>
        buttons
          .filter(
            (button) =>
              getComputedStyle(button, '::after').boxShadow !== 'none',
          )
          .map((button) => button.getAttribute('aria-label')),
      );
    expect(framed).toEqual([arms[slot].name]);
    await Promise.all([
      expect(option).toBeFocused(),
      expect(option).toBeChecked(),
      expect(page.getByTestId('withdraw-declare-button')).toHaveAccessibleName(
        `Withdraw unit toward ${edge} edge`,
      ),
    ]);
  }
}

async function expectWithdrawalClear(
  page: Page,
  actor: Locator,
  viewBox: string,
) {
  await expect(page.getByTestId('map-viewport-sizer')).toHaveAttribute(
    'viewBox',
    viewBox,
  );
  await expectNoOverlap(
    [
      { label: 'Withdrawal', locator: panel(page) },
      { label: 'Withdrawing unit', locator: actor },
    ],
    'Choose an exit without hiding the unit or moving the map',
  );
}

/** Starts a battle whose first unit can withdraw. */
async function startWithdrawal(page: Page) {
  await startMobile(page);
  const board = page.getByTestId('map-projection-layer');
  const heading = 'data-isometric-rotation-step';
  return {
    menu: page.getByTestId('compact-menu'),
    toggle: page.getByTestId('withdraw-disclosure-toggle'),
    confirm: page.getByTestId('withdraw-declare-button'),
    board,
    heading,
    before: await draft(page),
    /** Resizes the screen and returns the map's turn once it stands still. */
    async settleView(width: number, height: number) {
      await page.setViewportSize(viewport(width, height));
      await expectMapFillsViewport(page);
      await waitForStableBoard(page, { q: 0, r: 0 });
      return (await board.getAttribute(heading))!;
    },
  };
}

// Two sizes a test: the first retry records a trace, which more than doubles
// the time, and four sizes then pass the time limit.
for (const sizes of [
  [
    [320, 568],
    [1440, 900],
  ],
  [
    [390, 844],
    [568, 320],
  ],
])
  test(`all withdrawal edges are reachable at ${sizes.map(([width]) => width).join(', ')} without giving the order @game`, async ({
    page,
  }, info) => {
    const { menu, toggle, confirm, board, heading, before, settleView } =
      await startWithdrawal(page);
    const cancel = page.getByTestId('withdraw-cancel');
    const camera = page.getByTestId('map-viewport-sizer');
    const actor = page.getByTestId('unit-token-' + before.actor);
    const note = page.getByTestId('withdraw-irreversible-note');
    // Both layouts open the same menu. Reads with no action between them share
    // one wait, as every question waits for the drawn map.
    const keyed = new Set<number>();
    for (const [width, height] of sizes) {
      const step = await settleView(width, height);
      const viewBox = (await camera.getAttribute('viewBox'))!;
      await menu.tap();
      await expectMenuRow(toggle);
      const opener = await toggle.boundingBox();
      await toggle.tap();
      await Promise.all([
        expect(cancel).toBeFocused(),
        expect(confirm).toBeDisabled(),
        expect(confirm).not.toHaveAttribute('data-danger-confirm'),
      ]);
      await expectWithdrawalClear(page, actor, viewBox);
      const pad = page.getByTestId('withdraw-edge-picker');
      const pick = page.getByText('Pick an exit edge', { exact: true });
      const [panelBox, padBox] = await Promise.all([
        panel(page).boundingBox(),
        pad.boundingBox(),
        expect(pad.getByRole('radio', { checked: true })).toHaveCount(0),
        expect(page.getByTestId('withdraw-disclosure')).toHaveAccessibleName(
          'Declare withdrawal for Atlas',
        ),
        expect(page.getByTestId('withdraw-control')).not.toContainText(
          /Atlas|Leaves at the edge/,
        ),
        expect(pick).toHaveCSS('font-size', '12px'),
        expect(note).toHaveCSS('font-size', '12px'),
      ]);
      expect(panelBox).toMatchObject({ width: 180, height: 96 });
      expect(padBox).toMatchObject({ width: 88, height: 88 });
      await page.screenshot({
        path: info.outputPath(`withdrawal-open-${width}.png`),
      });
      // Check the complete decision before a tap or test helper can scroll
      // a clipped control into view.
      await Promise.all([
        expect(page.getByTestId('concede-button')).toBeHidden(),
        ...[pad, note, pick, cancel, confirm].map((part) =>
          expect(part, `Open withdrawal at ${width}`).toBeInViewport({
            ratio: 1,
          }),
        ),
      ]);
      // A second tap in the same spot must never commit a withdrawal.
      const [answer, cancelBox, ...icons] = await Promise.all([
        confirm.boundingBox(),
        cancel.boundingBox(),
        cancel.locator('svg').boundingBox(),
        confirm.locator('svg').boundingBox(),
      ]);
      expect(
        Math.abs(
          opener!.x + opener!.width / 2 - answer!.x - answer!.width / 2,
        ) >=
          answer!.width / 2 ||
          Math.abs(
            opener!.y + opener!.height / 2 - answer!.y - answer!.height / 2,
          ) >=
            answer!.height / 2,
        `Withdraw opens over the final check at ${width}`,
      ).toBe(true);
      for (const box of [cancelBox, answer])
        expect(box).toMatchObject({ width: 32, height: 32 });
      for (const icon of icons)
        expect(icon).toMatchObject({ width: 18, height: 18 });
      expect(answer!.x - cancelBox!.x - cancelBox!.width).toBe(8);
      const hitAreas = await panel(page).evaluate((menu) => {
        const box = menu.getBoundingClientRect();
        return [27, 48, 69].map((y) =>
          [97, 139, 141, 179].map((x) =>
            document
              .elementFromPoint(box.left + x, box.top + y)
              ?.closest('button')
              ?.getAttribute('data-testid'),
          ),
        );
      });
      for (const row of hitAreas)
        expect(row).toEqual([
          'withdraw-cancel',
          'withdraw-cancel',
          'withdraw-declare-button',
          'withdraw-declare-button',
        ]);
      if (width !== 1440)
        await expectClearBoard(page, 'Choose withdrawal edge');
      if (width === 1440) await page.keyboard.press('Escape');
      else await cancel.tap();
      await Promise.all([
        expect(toggle).toBeFocused(),
        // The resize observer docks the restored, wider menu before paint.
        expect.poll(() => toggle.boundingBox()).toEqual(opener),
        expect(camera).toHaveAttribute('viewBox', viewBox),
        expect(confirm).toBeHidden(),
      ]);
      await toggle.tap();
      // A repeat at the opener's old position is never a choice.
      await page.touchscreen.tap(
        opener!.x + opener!.width / 2,
        opener!.y + opener!.height / 2,
      );
      await Promise.all([
        expect(confirm).toBeDisabled(),
        expect(pad.getByRole('radio', { checked: true })).toHaveCount(0),
      ]);
      await page.keyboard.press('Tab');
      await expect(pad.getByRole('radio', { name: 'North' })).toBeFocused();
      await expectWithdrawalPad(page, keyed);
      for (const name of ['North', 'South', 'West', 'East']) {
        const edge = name.toLowerCase();
        const option = page.getByTestId('withdraw-edge-' + edge);
        const prompt = page.getByText(`Withdraw ${edge}?`, { exact: true });
        // The pad check above has read each arm's name and place.
        await option.tap();
        await Promise.all([
          expect(option).toHaveAttribute('aria-checked', 'true'),
          expect(option).toHaveAttribute('title', name),
          expect(confirm).toBeEnabled(),
          expect(confirm).toHaveAccessibleName(
            `Withdraw unit toward ${edge} edge`,
          ),
          expect(prompt).toBeVisible(),
        ]);
        // Touch browsers may leave hover on the most recently pressed arm.
        // The selected letter must still stand out from its three neighbours.
        await option.hover();
        const [letters, compass, answerBox, ...lines] = await Promise.all([
          pad.getByRole('radio').evaluateAll((arms) =>
            arms.map((arm) => {
              const { color, fontSize, fontWeight } = getComputedStyle(arm);
              const { boxShadow } = getComputedStyle(arm, '::after');
              return {
                name: arm.getAttribute('aria-label'),
                color,
                rim: boxShadow.includes(color),
                size: fontSize,
                weight: fontWeight,
              };
            }),
          ),
          pad.boundingBox(),
          confirm.boundingBox(),
          ...[prompt, note].map((line) =>
            line.evaluate((text) => {
              const range = document.createRange();
              range.selectNodeContents(text);
              return {
                x: text.getBoundingClientRect().x,
                fits:
                  range.getClientRects().length === 1 &&
                  text.scrollWidth <= text.clientWidth,
              };
            }),
          ),
        ]);
        expect(letters).toHaveLength(4);
        for (const letter of letters) {
          expect(letter.rim).toBe(letter.name === name);
          expect(letter.size).toBe(letter.name === name ? '16px' : '14px');
          expect(letter.weight).toBe(letter.name === name ? '600' : '400');
        }
        for (const { x, fits } of lines) {
          // A rotated 28px square reaches 14 sqrt(2) from its centre.
          expect(x - (compass!.x + compass!.width / 2)).toBeGreaterThan(
            14 * Math.SQRT2,
          );
          expect(
            fits,
            `Withdrawal text fits one line at ${width}: ${edge}`,
          ).toBe(true);
        }
        expect(answerBox).toEqual(answer);
        await expect(prompt).not.toHaveCSS(
          'color',
          letters.find((letter) => letter.name === name)!.color,
        );
      }
      // Keep a landscape view for the owner guide.
      await expect(board).toHaveAttribute(heading, step);
      await expectWithdrawalClear(page, actor, viewBox);
      info.annotations.push({ type: `withdrawal-${width}`, description: step });
      if (width === 568)
        await page.screenshot({ path: info.outputPath('withdrawal.png') });
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await confirm.tap({ trial: true });
      const question = page.getByText('Withdraw east?', { exact: true });
      const [questionBox, noteBox] = await Promise.all([
        question.boundingBox(),
        note.boundingBox(),
        expect(question).toBeInViewport({ ratio: 1 }),
        expect(note).toBeInViewport({ ratio: 1 }),
        expect(confirm).toHaveAttribute('data-danger-confirm', 'true'),
      ]);
      for (const box of [questionBox!, noteBox!])
        expect(box.x + box.width).toBeCloseTo(answer!.x + answer!.width, 1);
      // Resolve the actual fill, including OKLCH themes, to an opaque red pixel.
      const [red, green, blue, alpha] = await confirm.evaluate((button) => {
        const ctx = document.createElement('canvas').getContext('2d')!;
        ctx.fillStyle = getComputedStyle(button).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      });
      expect(alpha).toBe(255);
      expect(red).toBeGreaterThan(2 * Math.max(green, blue));
      expect
        .soft(await controlOverlaps(page), `Withdrawal at ${width}`)
        .toEqual([]);
      if (width !== 1440) await expectClearBoard(page, 'Confirm withdrawal');
      await expect(board).toHaveAttribute(heading, step);
      await page.screenshot({
        path: info.outputPath(`withdrawal-${width}.png`),
      });
      if (width === 568) {
        // Turning the phone must move the letters without changing the order.
        expect(await settleView(320, 568)).not.toBe(step);
        await Promise.all([
          expect(question).toBeVisible(),
          expect(page.getByTestId('withdraw-edge-east')).toBeChecked(),
        ]);
        // Press the keys again: the pad turned while it was open.
        await expectWithdrawalPad(page);
      }
      await menu.tap();
      await expect(toggle).toBeHidden();
    }
    // Only the check gives the order, however many edges were chosen.
    expect((await draft(page)).events).toBe(before.events);
  });

test('a withdrawal ordered after turning the map appears immediately and keeps the units in view @game', async ({
  page,
}, info) => {
  const { menu, toggle, confirm, board, heading, before, settleView } =
    await startWithdrawal(page);
  const step = await settleView(568, 320);
  // One 60° turn can leave the compass on the same quarter. Two cannot.
  const turn = page.getByTestId(
    step === '5' ? 'projection-rotate-left' : 'projection-rotate-right',
  );
  let turned = step;
  for (let i = 0; i < 2; i++) {
    await turn.tap();
    await expect(board).not.toHaveAttribute(heading, turned);
    await waitForStableBoard(page, { q: 0, r: 0 });
    turned = (await board.getAttribute(heading))!;
  }
  await menu.tap();
  await toggle.tap();
  await expectWithdrawalPad(page);
  await expect(board).toHaveAttribute(heading, turned);
  await page.getByTestId('withdraw-edge-east').tap();
  await expect(confirm).toHaveAccessibleName('Withdraw unit toward east edge');
  expect((await draft(page)).events).toBe(before.events);
  await page.screenshot({ path: info.outputPath('withdrawal-turned-568.png') });
  await confirm.tap();
  const status = page.getByTestId('withdraw-status');
  await expect(status).toHaveText('Atlas Withdrawing east');
  await expect(page.getByTestId('withdraw-disclosure-toggle')).toBeHidden();
  const after = await draft(page);
  expect(after.events).toEqual(before.events! + 1);
  expect(
    await page.evaluate(
      (id) =>
        window.__ZUSTAND_STORES__!.gameplay.getState().session!.currentState
          .units[id].retreatTargetEdge,
      before.actor!,
    ),
  ).toBe('east');
  const friend = await page.evaluate((actorId) => {
    const units = window.__ZUSTAND_STORES__!.gameplay.getState().session!.units;
    const side = units.find((unit) => unit.id === actorId)!.side;
    return units.find((unit) => unit.side === side && unit.id !== actorId)!.id;
  }, before.actor!);
  // A status below the menu's scroll edge still passes toBeVisible().
  // The order was given at 568 × 320. The panels below start at 480 × 320.
  for (const [width, height] of [
    [568, 320],
    [320, 568],
    [390, 844],
    [1440, 900],
    [320, 480],
    [480, 320],
  ]) {
    await settleView(width, height);
    await Promise.all([
      expect(status).toBeInViewport({ ratio: 1 }),
      expect(page.getByTestId('concede-button')).toBeInViewport({ ratio: 1 }),
    ]);
    if (width !== 1440) await expectClearBoard(page, 'Withdrawing unit');
    else await expectWholeMoveCosts(panel(page));
    await expectNoOverlap(
      [
        { label: 'Withdrawal status', locator: panel(page) },
        {
          label: 'Teammate',
          locator: page.getByTestId('unit-token-' + friend),
        },
        ...(width === 1440
          ? [
              {
                label: 'Teammate name',
                locator: page.locator(
                  `[data-testid="tabletop-label"][data-unit-id="${friend}"] > g > rect:first-child`,
                ),
              },
            ]
          : []),
      ],
      'The status keeps the friendly unit visible after confirmation',
    );
    await page.screenshot({
      path: info.outputPath(`withdrawing-${width}.png`),
    });
  }
  // Other panels stand where the menu was. The order must not widen them.
  await closeBattlePanel(page);
  for (const name of ['Map Key', 'Ammunition dumps']) {
    if (name === 'Map Key') await openMovementKey(page);
    else {
      await showUnitActions(page);
      await openAmmoDumps(page);
    }
    for (const [width, height] of [
      [480, 320],
      [320, 480],
    ]) {
      await settleView(width, height);
      await expect(panel(page)).toBeVisible();
      await expectClearBoard(page, `${name} of a withdrawing unit`);
    }
    await closeBattlePanel(page);
  }
});

test('Shot Details of a withdrawing unit leaves 70% of a small phone clear @game', async ({
  page,
}) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  await page.getByTestId('compact-menu').tap();
  await page.getByTestId('withdraw-disclosure-toggle').tap();
  // A tap this soon counts as a repeat of the one that opened the menu.
  await page.getByTestId('withdraw-edge-south').press('Space');
  await page.getByTestId('withdraw-declare-button').tap();
  await expect(page.getByTestId('withdraw-status')).toContainText('south');
  await closeBattlePanel(page);
  await confirmFacing(page);
  const targets = await compareTargets(page);
  await targets.getByRole('button', { name: /Awesome/i }).tap();
  await page.getByTestId('shot-details').tap();
  for (const [width, height] of [
    [480, 320],
    [320, 480],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await expectMapFillsViewport(page);
    await expect(page.getByTestId('compact-shot-modifiers')).toBeVisible();
    await expectClearBoard(page, 'Shot Details of a withdrawing unit');
  }
});

test('the withdrawal pad stays clear of visible units on a wide board @game', async ({
  page,
}) => {
  await startMobile(page);
  await page.setViewportSize(viewport(1440, 900));
  await waitForStableBoard(page, { q: 0, r: 0 });
  // Looking north puts two opponents directly under the round bar.
  const board = page.getByTestId('map-projection-layer');
  await page.getByTestId('projection-rotate-left').tap();
  await expect(board).toHaveAttribute('data-isometric-rotation-step', '0');
  await waitForStableBoard(page, { q: 0, r: 0 });
  const units = page.locator('[data-token-map-position]:visible');
  await expect(units).toHaveCount(4);
  await page.getByTestId('compact-menu').tap();
  await page.getByTestId('withdraw-disclosure-toggle').tap();
  await expect(page.getByTestId('withdraw-edge-west')).toBeVisible();
  for (const unit of await units.all()) {
    await expectNoOverlap(
      [
        { label: 'Withdrawal', locator: panel(page) },
        { label: 'Visible unit', locator: unit },
      ],
      'A unit under the glass can tint an unselected direction',
    );
  }
});

test('the withdrawal menu clears the unit at every short landscape heading @game', async ({
  page,
}) => {
  await startMobile(page);
  await page.setViewportSize(viewport(568, 320));
  const menu = page.getByTestId('compact-menu');
  const actor = page.getByTestId('unit-token-' + (await draft(page)).actor);
  const camera = page.getByTestId('map-viewport-sizer');
  const board = page.getByTestId('map-projection-layer');
  const heading = 'data-isometric-rotation-step';
  const seen = new Set<string>();
  const costs = page.locator('[data-movement-badge-mp-cost] > rect:visible');
  for (let turn = 0; turn < 6; turn++) {
    await waitForStableBoard(page, { q: 0, r: 0 });
    const step = (await board.getAttribute(heading))!;
    seen.add(step);
    // At the widest fit some headings have no room for prices on the hexes.
    const count = await costs.count();
    const viewBox = (await camera.getAttribute('viewBox'))!;
    await menu.tap();
    await page.getByTestId('withdraw-disclosure-toggle').tap();
    await expect(page.getByTestId('withdraw-declare-button')).toBeDisabled();
    await expectWithdrawalClear(page, actor, viewBox);
    await expect(board).toHaveAttribute(heading, step);
    await expect(costs).toHaveCount(count);
    const crowded = step === '4' || step === '5';
    if (count || crowded) await expectWholeMoveCosts(panel(page), crowded);
    await menu.tap();
    if (turn < 5) {
      await page.getByTestId('projection-rotate-right').tap();
      await expect(board).not.toHaveAttribute(heading, step);
    }
  }
  expect(seen.size).toBe(6);
});

test('a short phone shows the southern exit order beside Eject and Concede @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await page.setViewportSize(viewport(375, 548));
  await waitForStableBoard(page, { q: 0, r: 0 });
  await page.getByTestId('compact-menu').tap();
  const toggle = page.getByTestId('withdraw-disclosure-toggle');
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await toggle.tap();
  // A key is a deliberate second input even just after the opening tap.
  await page.getByTestId('withdraw-edge-south').press('Space');
  await page.getByTestId('withdraw-declare-button').tap();
  const status = page.getByTestId('withdraw-status');
  await expect(status).toHaveText('Atlas Withdrawing south');
  await page.screenshot({ path: info.outputPath('withdrawing-south-375.png') });
  for (const item of [
    page.getByTestId('command-btn-utility.eject'),
    status,
    page.getByTestId('concede-button'),
  ]) {
    await expect(item).toBeInViewport({ ratio: 1 });
  }
  await expectClearBoard(page, 'Withdrawing south');
});

test('a tablet inspection stays open across the breakpoint without changing the actor @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await page.setViewportSize(viewport(768, 1024));
  await checkMap(page);
  await plotGroundRoute(page, 'touch');
  const staged = await draft(page);
  expect(staged.items.length).toBeGreaterThan(0);
  const enemy = await page.evaluate(
    () =>
      window
        .__ZUSTAND_STORES__!.gameplay.getState()
        .session!.units.find((u) => u.side === 'opponent')!,
  );
  await page
    .getByTestId('unit-token-' + enemy.id)
    .getByTestId('tabletop-mech-model')
    .tap();
  const inspection = panel(page).getByTestId('tactical-unit-inspector');
  await expect(inspection).toContainText(enemy.name.split(' ')[0]);
  await page.screenshot({ path: info.outputPath('tablet-inspection.png') });
  await page.setViewportSize(viewport(1024, 768));
  const sheet = panel(page);
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
  await expect(sheet).not.toHaveAttribute('data-unit-record');
  await expect(inspection).toContainText(enemy.name.split(' ')[0]);
  expect(await draft(page)).toEqual(staged);
  await sheet.getByTestId('compact-panel-close').tap();
  await checkWide(page);
  const name = page.getByTestId('compact-focus');
  const record = page.getByTestId('compact-unit');
  // A wide name pill has room for the full designation.
  await expect(name).toContainText('Atlas');
  await expect(
    page.locator('[data-unit-chip="wide"]').getByTestId('compact-focus'),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('tablet-desktop.png') });
  await record.tap();
  await expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
  await expect(sheet).toHaveAttribute('data-unit-record', 'read-only');
  const playerSheet = sheet.getByTestId('record-sheet');
  await expect(sheet.getByTestId('record-sheet-unit-name')).toContainText(
    'Atlas',
  );
  await expect(playerSheet).not.toContainText(enemy.name);
  await expect(inspection).toHaveCount(0);
  expect(await draft(page)).toEqual(staged);
  await page.screenshot({ path: info.outputPath('tablet-record.png') });
  await page.keyboard.press('Escape');
  await expectPanelClosed(page);
  // The speeds of the drafted move stand there again by themselves.
  await expect(page.getByTestId('budget-option-run')).toBeInViewport({
    ratio: 1,
  });
  await expect(record).toBeFocused();
  await checkTurnOrder(page);
  // The name opens the team roster here as it does on a phone.
  await name.tap();
  await expect(sheet).toHaveAttribute('data-battle-panel', 'team');
  await expect(
    page
      .getByRole('region', { name: 'Team units', exact: true })
      .getByRole('listitem'),
  ).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(name).toBeFocused();
  expect(await draft(page)).toEqual(staged);
  await page.setViewportSize(viewport(768, 1024));
  await checkMap(page);
  expect(await draft(page)).toEqual(staged);
});

async function tapEmptyHex(page: Page) {
  const point = await page.evaluate(() => {
    const occupied = new Set(
      Object.values(
        window.__ZUSTAND_STORES__!.gameplay.getState().session!.currentState
          .units,
      ).map((u) => 'hex-' + u.position.q + '-' + u.position.r),
    );
    for (const el of document.querySelectorAll('[data-testid^="hex-"]')) {
      const id = el.getAttribute('data-testid')!;
      if (!/^hex--?\d+--?\d+$/.test(id) || occupied.has(id)) continue;
      const b = el.getBoundingClientRect();
      const x = b.left + b.width / 2,
        y = b.top + b.height / 2;
      if (el.contains(document.elementFromPoint(x, y))) return { x, y };
    }
    throw new Error('No exposed empty hex');
  });
  await page.touchscreen.tap(point.x, point.y);
}

test('empty hex taps and rotation preserve the melee target and a single confirmation @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(720, 320));
  const { enemy } = await preparePhysicalLayout(page);
  await orders(page).tap();
  // The only enemy's attacks open without first tapping its name.
  const targets = page.getByTestId('physical-attack-target-list');
  await expect(targets.getByRole('radio')).toHaveCount(1);
  const target = targets.getByTestId('physical-attack-target-' + enemy);
  await expect(target).toBeChecked();
  const option = panel(page)
    .locator(
      '[data-testid^="physical-attack-preview-toggle-"]:enabled:not([data-testid$="-bothArms"])',
    )
    .first();
  await option.tap();
  const preview = panel(page).getByTestId('physical-attack-preview');
  await expect(preview).toBeVisible();
  await expect(
    page.getByRole('dialog', { name: /physical attack/i }),
  ).toHaveCount(0);
  const rolls = preview.getByText('Roll Details', { exact: true });
  await page.setViewportSize(viewport(320, 568));
  await expect(rolls).toBeInViewport({ ratio: 1, timeout: 2500 });
  await rolls.tap();
  for (const size of [
    viewport(390, 844),
    viewport(320, 568),
    viewport(720, 320),
  ]) {
    await page.setViewportSize(size);
    const table = preview.getByTestId('physical-forecast-hit-table');
    await table.scrollIntoViewIfNeeded();
    await expect(table).toBeInViewport({ ratio: 1 });
    await expect(panel(page).locator('[data-forecast-heading]')).toBeInViewport(
      {
        ratio: 1,
        timeout: 2500,
      },
    );
    await expect(
      panel(page).getByTestId('physical-forecast-back-button'),
    ).toBeInViewport({ ratio: 1 });
    if (size.width === 390) {
      await expect(
        preview.getByTestId('physical-forecast-tn-section'),
      ).toBeInViewport({ ratio: 1 });
    }
    await expectClearBoard(page, 'Melee roll details');
  }
  await rolls.tap();
  const description = await preview.innerText();
  const staged = await draft(page);
  await page.getByTestId('physical-forecast-back-button').tap();
  await tapEmptyHex(page);
  await expect(target).toBeChecked();
  await expect(orders(page)).toHaveAccessibleName('Close orders');
  await orders(page).tap();
  await expect(panel(page)).toBeHidden();
  await tapEmptyHex(page);
  await orders(page).tap();
  await expect(target).toBeChecked();
  expect(await draft(page)).toEqual(staged);
  await option.tap();
  const handle = await preview.elementHandle();
  for (const frame of [viewport(320, 720), viewport(720, 320)]) {
    await page.setViewportSize(frame);
    await expect(preview).toBeVisible();
    await expectClearBoard(page, 'Melee preview');
    expect(await handle!.evaluate((el) => el.isConnected)).toBe(true);
    expect(await preview.innerText()).toBe(description);
    expect(await draft(page)).toEqual(staged);
  }
  const confirm = page.getByTestId('physical-forecast-confirm-button');
  await confirm.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('melee.png') });
  await confirm.tap();
  await expect(panel(page)).toBeHidden();
  await expect(advance(page)).toContainText(/resolve melee/i);
  const declarations = await page.evaluate(
    (actor) =>
      window
        .__ZUSTAND_STORES__!.gameplay.getState()
        .session!.events.filter(
          (e) =>
            e.type === 'physical_attack_declared' &&
            'attackerId' in e.payload &&
            e.payload.attackerId === actor,
        )
        .map((e) => 'targetId' in e.payload && e.payload.targetId),
    staged.actor,
  );
  expect(declarations).toEqual([enemy]);
});

for (const [device, width, height] of [
  ['desktop', 1440, 900],
  ['phone', 390, 844],
] as const) {
  test(`${device} movement records leave the actor and first waypoint on the same map @game`, async ({
    page,
  }, info) => {
    await page.setViewportSize(viewport(width, height));
    await page.goto('/gameplay/games/demo');
    await beginPlayerMovement(page);
    const actor = page.getByTestId('unit-token-unit-player-1');
    const enemy = page.getByTestId('unit-token-unit-opponent-1');
    const enemyName = page.locator(
      '[data-testid="tabletop-label"][data-unit-id="unit-opponent-1"] text',
    );
    const marker = page.getByTestId(/^waypoint-marker-/).first();
    const camera = page.getByTestId('map-viewport-sizer');
    const sheet = panel(page);
    await expect(actor).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => document.fonts.ready);

    for (const plotted of [false, true]) {
      if (plotted) {
        await page.getByTestId('step-forward').click();
        if (device === 'phone') await orders(page).tap();
        await page.getByTestId('budget-option-walk').click();
        if (device === 'phone') await closeBattlePanel(page);
        await expect(marker).toBeInViewport({ ratio: 1 });
      }
      const before = await draft(page);
      expect(before.actor).toBe('unit-player-1');
      if (plotted) expect(before.items.length).toBeGreaterThan(0);
      const view = await camera.getAttribute('viewBox');
      if (device === 'phone') await page.getByTestId('compact-focus').tap();
      await page.getByTestId('compact-unit').click();
      const expectPinnedClose = await trackRecordClose(sheet);
      for (const name of ['Armor', 'Weapons', 'Details']) {
        const tab = sheet.getByRole('tab', { name });
        await tab.click();
        await expect(tab).toHaveAttribute('aria-selected', 'true');
        await expect(sheet).toBeInViewport({ ratio: 1 });
        await expectPinnedClose();
        if (name !== 'Details') {
          const body = sheet.locator(':scope > [data-battle-scroll]');
          await expect
            .poll(
              () => body.evaluate((el) => el.scrollHeight - el.clientHeight),
              { message: `${device} ${name} fits without scrolling` },
            )
            .toBeLessThanOrEqual(1);
        }
        await expect(camera).toHaveAttribute('viewBox', view!);
        await page.screenshot({
          path: info.outputPath(
            `movement-${plotted ? 'step' : 'rest'}-${name}.png`,
          ),
        });
      }
      await sheet.getByTestId('compact-panel-close').click();
      await expectPanelClosed(page);
      await expect(camera).toHaveAttribute('viewBox', view!);
      expect(await draft(page)).toEqual(before);
      await expect(actor).toBeInViewport({ ratio: 1 });
      await expect(enemy).toBeVisible();
      await expect(enemyName).toHaveText('Hunchback');
      if (plotted) await expect(marker).toBeInViewport({ ratio: 1 });
    }
  });
}
