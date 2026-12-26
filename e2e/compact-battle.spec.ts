import { expect, test, type Locator, type Page } from '@playwright/test';

import thunderbolt from '../public/data/units/battlemechs/1-age-of-war/standard/Thunderbolt TDR-5S.json';
import {
  beginPlayerMovement,
  readBattleDraft as draft,
  plotGroundRoute,
  preparePhysicalLayout,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import {
  battleAdvance as advance,
  battlePanel as panel,
  expectBattleRoot,
} from './helpers/sharedBattle';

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

/** Dense single-line choices leave room for the board. The grip and
 * actions retain full thumb squares, and every option has its own hit area. */
async function expectFiringRow(control: Locator) {
  const metrics = await control.evaluate((button) => {
    const b = button.getBoundingClientRect();
    return {
      height: b.height,
      width: b.width,
      overflow: button.scrollWidth > button.clientWidth + 1,
      reachable: [b.top + 5, b.top + b.height / 2, b.bottom - 5].every((y) =>
        [b.left + 10, b.right - 10, b.left + b.width / 2].every((x) =>
          button.contains(document.elementFromPoint(x, y)),
        ),
      ),
    };
  });
  expect.soft(metrics.height).toBeGreaterThanOrEqual(24);
  expect.soft(metrics.height).toBeLessThanOrEqual(32);
  expect.soft(metrics.width).toBeGreaterThanOrEqual(60);
  expect.soft(metrics.overflow).toBe(false);
  expect.soft(metrics.reachable, control.toString()).toBe(true);
}

async function checkPortraitAllies(page: Page) {
  const controls = page.getByTestId('compact-unit-controls');
  const name = controls.getByTestId('compact-focus');
  await expect(
    controls.getByRole('button', { name: 'Team units', exact: true }),
  ).toHaveCount(0);
  await expect(name).toHaveAccessibleName(/team roster/i);
  const previous = controls.getByRole('button', { name: 'Previous ally' });
  const next = controls.getByRole('button', { name: 'Next ally' });
  const measured = await measureEach(
    name,
    previous,
    next,
    page.getByTestId('projection-rotate-left'),
  );
  expectSquares(measured, 'name, both ally arrows and turn left');
  for (const box of measured)
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  const [pill, back, forward, rotate] = measured;
  expect(pill.x).toBeLessThanOrEqual(12);
  expect(pill.width).toBeGreaterThanOrEqual(120);
  expect(pill.x + pill.width).toBeLessThan(page.viewportSize()!.width / 2);
  const padding = await name.evaluate((button) => {
    const label = button.querySelector('strong')!;
    const style = getComputedStyle(label);
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.font = [style.fontWeight, style.fontSize, style.fontFamily].join(
      ' ',
    );
    const width = button.getBoundingClientRect().width;
    return [label.textContent!, 'Thunderbolt', 'BattleMaster'].map(
      (text) => (width - canvas.measureText(text).width) / 2,
    );
  });
  expect(Math.min(...padding)).toBeGreaterThanOrEqual(12);
  expect(back.x).toBeCloseTo(pill.x, 0);
  expect(back.y).toBeGreaterThanOrEqual(pill.y + pill.height);
  expect(forward.y).toBeCloseTo(back.y, 0);
  // A thumb needs 8px between two controls; 320px has no room for it.
  const space = page.viewportSize()!.width < 340 ? 0 : 8;
  expect(forward.x - back.x - back.width).toBeCloseTo(space, 0);
  expect(forward.x + forward.width).toBeLessThan(rotate.x);
  expect(back.y).toBeCloseTo(rotate.y, 0);
  for (const button of [previous, next]) {
    const arrow = (await button.locator('path').boundingBox())!;
    expect(arrow.height).toBeGreaterThan(arrow.width);
  }
  expect(
    await name
      .locator('strong')
      .evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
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
  const stats = left.locator('[data-effect]');
  await expect(stats).toHaveCount(4);
  lastY = 0;
  for (const b of await measure(stats)) {
    expect(b.x + b.width).toBeLessThan(width / 4);
    expect(b.y).toBeGreaterThanOrEqual(lastY);
    lastY = b.y + b.height;
  }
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

async function checkMap(page: Page) {
  await expect(page.getByTestId('compact-battle')).toBeVisible();
  const map = page.getByTestId('hex-map-container');
  await expect
    .poll(async () => {
      const box = await map.boundingBox();
      return (
        box && { width: Math.round(box.width), height: Math.round(box.height) }
      );
    })
    .toEqual(page.viewportSize());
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
  // A phone has no tooltip: the round button says what it does.
  await expect(lock.getByText('Lock In', { exact: true })).toBeVisible();
  await expect(orders(page).locator('[data-route-icon]')).toBeInViewport({
    ratio: 1,
  });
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
    page.getByRole('button', { name: 'Next ally' }),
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
  expect(owner.x).toBeLessThan(name.x + name.width);
  for (const b of [owner, ...(await measure(effects.locator('svg')))]) {
    expect(b.inView).toBe(true);
    expect(b.width).toBeGreaterThanOrEqual(10);
    expect(b.x).toBeGreaterThanOrEqual(owner.x);
    expect(b.x + b.width).toBeLessThanOrEqual(owner.x + owner.width);
  }
}

/** Only the hit areas paint over the board. Verify every button, including
 * the ones at the ends of a flyout, actually receives the tap. */
async function checkToolRow(page: Page, id: string) {
  const [origin] = await measureEach(page.getByTestId(id));
  expectSquares([origin], id);
  const buttons = panel(page).getByRole('button');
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
    expect(b.iconOnly).toBe(true);
  }
}

// On a phone, keep the centre clear and every choice tappable without
// scrolling through a second forecast, the cost breakdown or posture controls.
async function checkMovementStrip(page: Page) {
  const area = panel(page);
  const box = (await area.boundingBox())!;
  const { width } = page.viewportSize()!;
  const height = page.viewportSize()!.height;
  expect(box.y).toBeGreaterThan(height / 2 - box.height / 2);
  expect(box.width * box.height).toBeLessThan((width * height) / 7);
  if (width < height) {
    expect(box.width).toBeLessThanOrEqual(48);
    expect(box.x).toBeGreaterThan(width - 58);
  } else expect(box.height).toBeLessThanOrEqual(120);
  await expect(area.getByRole('heading')).toHaveCount(0);
  await expect(area.getByTestId('movement-cost-ledger')).toBeHidden();
  const choices = area.locator('[data-budget-mode]');
  const more = area.getByRole('button', { name: 'More movement options' });
  await expect(more.getByText('More', { exact: true })).toBeVisible();
  for (const choice of await area.locator('[data-budget-mode]').all())
    await expect(choice.locator('[data-button-word]')).toBeVisible();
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
  await expect(more).toBeInViewport({ ratio: 1 });
  const controls = [
    ...modes,
    ...(await measureEach(more, orders(page))),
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
  const targeting = page.getByRole('button', {
    name: 'Targeting',
    exact: true,
  });
  const area = page.getByTestId('los-area');
  const arc = page.getByTestId('front-arc-edge');
  const camera = page.getByTestId('map-viewport-sizer');
  const before = await draft(page);
  const initialCamera = await camera.getAttribute('viewBox');
  await targeting.tap();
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
  await targeting.tap();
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
    const trigger = page.getByTestId('facing-picker-trigger');
    await trigger.tap();
    await expect(page.getByTestId('budget-option-run')).toBeHidden();
    await page.getByRole('button', { name: 'Turn ' + dir, exact: true }).tap();
    await trigger.tap();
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
  const camera = await sizer.getAttribute('viewBox');
  await phase.tap();
  const turn = panel(page);
  await expect(turn).toHaveAttribute('data-battle-panel', 'roster');
  await page.screenshot({ path: info.outputPath('turn-list-720.png') });
  const strip = (await turn.boundingBox())!;
  const zoom = (await page.getByTestId('zoom-in-btn').boundingBox())!;
  expect.soft(strip.x).toBeGreaterThanOrEqual(zoom.x + zoom.width);
  expect.soft(strip.x + strip.width).toBeLessThanOrEqual(206);
  await expect.soft(turn.getByRole('heading')).toHaveCount(0, { timeout: 300 });
  await expect
    .soft(turn.getByTestId('rail-header-status'))
    .toHaveCount(0, { timeout: 300 });
  const units = turn.locator('button[data-force-tone]');
  await expect(units).toHaveCount(4);
  await expect(
    turn.locator('button[data-force-tone][aria-current="true"]'),
  ).toBeFocused();
  const bounds = await units.evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect();
      return {
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        hit: node.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        ),
      };
    }),
  );
  for (const [i, unit] of bounds.entries()) {
    expect.soft(unit.x).toBeCloseTo(bounds[0].x, 0);
    if (i)
      expect
        .soft(unit.y)
        .toBeGreaterThanOrEqual(bounds[i - 1].y + bounds[i - 1].height);
    expect.soft(unit.height).toBeGreaterThanOrEqual(44);
    expect.soft(unit.hit).toBe(true);
  }
  const morale = turn.getByRole('meter');
  await expect(morale).toHaveCount(2);
  for (const meter of await morale.all())
    await expect(meter).toBeInViewport({ ratio: 1, timeout: 500 });
  await expect(turn.getByText(/Resolve required actions/)).toHaveCount(0);
  expect.soft(await sizer.getAttribute('viewBox')).toBe(camera);
  await phase.tap();
  await expect(turn).toBeHidden();
  const name = (await focus.boundingBox())!;
  const previous = (await page
    .getByRole('button', { name: 'Previous ally' })
    .boundingBox())!;
  const next = (await page
    .getByRole('button', { name: 'Next ally' })
    .boundingBox())!;
  expect.soft(next.x + next.width).toBeLessThanOrEqual(260);
  expect.soft(name.x).toBeLessThanOrEqual(12);
  expect.soft(name.x + name.width).toBeLessThanOrEqual(previous.x);
  expect.soft(next.x - previous.x - previous.width).toBeCloseTo(8, 0);
  for (const sibling of [previous, next]) {
    expect
      .soft(name.y + name.height / 2)
      .toBeCloseTo(sibling.y + sibling.height / 2, 0);
  }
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

test('portrait keeps a long Mech name above both ally arrows @game', async ({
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
  const next = page.getByRole('button', { name: 'Next ally' });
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
      await next.tap();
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
  await page.getByTestId('facing-picker-trigger').tap();
  await expect(page.getByTestId('budget-option-run')).toBeHidden();
  for (const name of ['Turn left', 'Turn right']) {
    const button = page.getByRole('button', { name, exact: true });
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  const originalFacing = await facing.textContent();
  await page.getByRole('button', { name: 'Turn right', exact: true }).tap();
  await expect(facing).not.toHaveText(originalFacing!);
  await page.getByTestId('facing-picker-trigger').tap();
  await page.getByTestId('budget-option-run').tap();
  await checkMovementStrip(page);
  await expect(
    orders(page).getByTestId('movement-lock-in-summary'),
  ).toContainText(/Heat.*Def.*Fire/);
  await expect(page.getByTestId('focused-movement-effects')).toBeVisible();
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
  await dial.tap();
  for (const direction of ['left', 'right']) {
    const turn = page.getByRole('button', {
      name: 'Turn ' + direction,
      exact: true,
    });
    expect((await turn.boundingBox())!.x).toBeCloseTo(
      (await dial.boundingBox())!.x,
      0,
    );
    await expectTouchSquare(turn);
  }
  await page.screenshot({ path: info.outputPath('portrait-turning.png') });
  await dial.tap();
  await expect(page.getByTestId('budget-option-run')).toBeVisible();
  const more = panel(page).getByRole('button', {
    name: 'More movement options',
  });
  await more.tap();
  const ledger = page.getByTestId('movement-cost-ledger');
  const posture = page.getByTestId('movement-posture-palette');
  await expect(ledger).toBeHidden();
  await expect(posture).toBeHidden();
  const tool = async (name: string) => {
    const action = panel(page).getByRole('button', { name, exact: true });
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.tap();
    await expect(action).toHaveAttribute('aria-expanded', 'true');
    const bounds = (await panel(page).boundingBox())!;
    expect(bounds.width * bounds.height).toBeLessThan((320 * 720) / 5);
  };
  await tool('Movement Cost');
  await expect(ledger).toBeVisible();
  await expect(posture).toBeHidden();
  await page.screenshot({ path: info.outputPath('cost-320.png') });
  await tool('Posture');
  await expect(ledger).toBeHidden();
  await expect(posture).toBeVisible();
  await tool('Unit Actions');
  await expect(posture).toBeHidden();
  await expect(
    panel(page).getByRole('button', { name: 'Cancel', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await tool('Movement Key');
  await expect(page.getByTestId('mp-legend')).toBeVisible();
  await expect(page.getByTestId('budget-option-run')).toBeHidden();
  await expect(page.getByTestId('movement-lock-in-btn')).toBeInViewport({
    ratio: 1,
  });
  await page.screenshot({ path: info.outputPath('movement-options-320.png') });
  await panel(page).getByRole('button', { name: 'Back to movement' }).tap();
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
      // A wide window renames only the battle root. Its tools keep the ids,
      // positions and touch targets they have on a phone.
      const wide = width >= 1024;
      await expect(
        page.getByTestId(wide ? 'desktop-battle' : 'compact-battle'),
      ).toBeVisible();
      await expect(
        page.getByTestId(wide ? 'compact-battle' : 'desktop-battle'),
      ).toHaveCount(0);
      const trigger = page.getByTestId('compact-map');
      const tools = panel(page);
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
      await expect(tools.getByTestId('zoom-in-btn')).toBeHidden();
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
        expect(control.x).toBeLessThan(14);
      }
      const turns = await measureEach(
        page.getByTestId('projection-rotate-left'),
        page.getByTestId('projection-rotate-right'),
      );
      expectSquares(turns, 'both turn buttons at ' + width);
      for (const turn of turns) expect(turn.y).toBeGreaterThan(height - 60);
      const [l, r] = turns;
      expect((l.x + r.x + r.width) / 2).toBeCloseTo(width / 2, 0);
      await expect(tools.getByTestId('overlay-toggle-cover')).toBeHidden();
      await page.screenshot({
        path: info.outputPath('map-camera-' + width + '.png'),
        animations: 'disabled',
      });
      await page.getByTestId('compact-terrain').tap();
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
      await target.tap();
      await checkToolRow(page, 'compact-targeting');
      await expect(layer).toBeHidden();
      await expect(tools.getByTestId('overlay-toggle-los')).toBeVisible();
      await target.tap();
      await expect(target).toBeFocused();
      await expect(tools).toBeHidden();
      expect(await field.boundingBox()).toEqual(full);
      expect
        .soft(await view.getAttribute('viewBox'), 'Map closed at ' + width)
        .toBe(camera);
      expect(await draft(page)).toEqual(before);
      // Only a wide window keeps Pass on the board beside Orders.
      const pass = page
        .getByTestId('compact-pass')
        .getByRole('button', { name: 'Pass Activation', exact: true });
      if (wide) {
        await expect(pass).toBeInViewport({ ratio: 1 });
        await pass.tap({ trial: true });
      } else await expect(pass).toHaveCount(0);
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
    await checkMap(page);
    const { width } = size;
    const team = page.getByTestId('compact-focus');
    const buttons = [
      page.getByTestId('compact-status'),
      page.getByTestId('compact-menu'),
      page.getByTestId('compact-map'),
      team,
      orders(page),
    ];
    if (width === 900) buttons.push(page.getByTestId('compact-unit'));
    // A resize may reframe the camera, so let it settle before reading it. After
    // that each closed overlay must leave it as it was.
    await buttons[0].tap({ trial: true });
    const camera = await viewport.getAttribute('viewBox');
    for (const trigger of buttons) {
      await trigger.tap();
      await expect(panel(page)).toBeInViewport({ ratio: 1 });
      const key = await panel(page).getAttribute('data-battle-panel');
      const name = key + '-' + width;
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
          expect(box.x).toBeLessThanOrEqual(phase.x);
          expect(box.x + box.width).toBeGreaterThanOrEqual(
            phase.x + phase.width,
          );
          expect(box.y).toBeGreaterThanOrEqual(phase.y + phase.height);
          expect(box.y + box.height).toBeLessThan(size.height / 2);
        } else {
          expect(box.x + box.width).toBeLessThanOrEqual(
            Math.min(width > size.height ? 206 : 164, width / 2),
          );
        }
        await expect(panel(page).getByRole('heading')).toHaveCount(0);
        await trigger.tap();
      } else if (key === 'menu' || key === 'orders' || key === 'map') {
        if (size.width < size.height) {
          expect(box.width).toBeLessThanOrEqual(48);
          expect(box.x).toBeGreaterThan(size.width - 58);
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
});

test('the battle menu opens the game master tools and they lead back @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await page.getByTestId('compact-menu').tap();
  await page.getByRole('link', { name: 'Game Master Tools' }).tap();
  await expect(page).toHaveURL(/[?&]mode=gm/);
  // In view at once, and no order of the unit among them.
  for (const id of ['advance-phase', 'set-damage'])
    await expect(page.getByTestId('command-btn-gm.' + id)).toBeInViewport({
      ratio: 1,
    });
  await expect(page.getByTestId('movement-lock-in-btn')).toHaveCount(0);
  // The map is clear at once, also of what the unit's own orders draw.
  for (const id of ['movement-bands', 'firing-arc-overlay', 'map-paint-key'])
    await expect(page.getByTestId(id)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('tools-open.png') });
  const close = page.getByRole('link', { name: 'Close Game Master Tools' });
  await expect(close).toBeInViewport({ ratio: 1 });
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
    enemy.name,
  );
  await page.setViewportSize(viewport(390, 844));
  await page.getByTestId('command-btn-gm.set-damage').tap();
  const confirm = page.getByTestId('gm-intervention-confirmation');
  const armor = confirm.getByLabel('Armor');
  await expect(confirm).toBeFocused();
  await expect(armor).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('set-damage-390.png') });
  const damaged = () =>
    page.evaluate((id) => {
      const { session, ui } = window.__ZUSTAND_STORES__!.gameplay.getState();
      const { armor } = session!.currentState.units[id];
      return { left: armor.left_arm, picked: ui.selectedUnitId === id };
    }, enemy.id);
  await confirm.getByLabel('Location').selectOption({ label: 'Left Arm' });
  await armor.fill('3');
  await page.getByTestId('gm-intervention-approve').tap();
  await expect.poll(damaged).toEqual({ left: 3, picked: false });
  // The position takes numbers and needs no tap on the map.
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
  await expect(confirm.getByLabel('Hex r')).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('set-position-390.png') });
  await confirm.getByLabel('Hex r').fill(String(to.r));
  await confirm.getByLabel('Facing').selectOption(String(to.facing));
  await page.getByTestId('gm-intervention-approve').tap();
  await expect.poll(placed).toEqual(to);
  // One approval sets the heat and the rounds of a bin.
  await page.getByTestId('command-btn-gm.set-heat-ammo').tap();
  await expect(confirm).toBeFocused();
  await confirm.getByLabel('Heat').fill('6');
  await confirm.getByLabel('Rounds').fill('1');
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
  await close.tap();
  await expect(page).not.toHaveURL(/mode=gm/);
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
  await page.getByTestId('compact-menu').tap();
  await page.getByRole('link', { name: 'Game Master Tools' }).tap();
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
  const title = panel(page).getByRole('heading').locator('..');
  await expect(title).toContainText(enemy.name);
  const close = page.getByRole('link', { name: 'Close Game Master Tools' });
  // A turned phone goes on with the picked unit.
  await page.setViewportSize({ width: 720, height: 320 });
  await expect(title).toContainText(enemy.name);
  await page.setViewportSize({ width: 1440, height: 900 });
  // The wide battle keeps its map and shows the same tools for the same unit.
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(title).toContainText(enemy.name);
  await expect(page.getByTestId('command-btn-gm.set-damage')).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByTestId('movement-lock-in-btn')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('tools-wide.png') });
  await close.click();
  await expect(page).not.toHaveURL(/mode=gm/);
  await expect.poll(selected).toBe(active);
  expect(await draft(page)).toEqual(staged);
  await page.setViewportSize(viewport(320, 720));
  await expect(page.getByTestId('movement-bands')).toBeVisible();
  expect(await selected()).toBe(active);
  expect(await draft(page)).toEqual(staged);
});

test('a phone on its side shows the movement tools whole beside Hold Position @game', async ({
  page,
}) => {
  await startMobile(page);
  await page.setViewportSize(viewport(844, 390));
  await orders(page).tap();
  const area = panel(page);
  await area.getByRole('button', { name: 'More movement options' }).tap();
  const tool = (name: string) =>
    area.getByRole('button', { name, exact: true }).tap();
  await tool('Movement Cost');
  const ledger = page.getByTestId('movement-cost-ledger');
  const total = ledger.getByText('Total', { exact: true });
  await expect(total).toBeInViewport({ ratio: 1 });
  const hold = (await page.getByTestId('movement-lock-in-btn').boundingBox())!;
  const cost = (await area
    .getByRole('button', { name: 'Movement Cost' })
    .boundingBox())!;
  expect(hold.x + hold.width).toBeLessThanOrEqual(cost.x);
  await tool('Unit Actions');
  await expect(
    area.getByRole('button', { name: 'Cancel', exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expect(
    area.getByRole('button', { name: /^Dump Ammunition/ }).first(),
  ).toBeInViewport({ ratio: 1 });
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
  await page.getByTestId('compact-map').tap();
  await expect(page.getByTestId('mp-legend')).toBeHidden();
  await page.getByTestId('compact-terrain').tap();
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
  await page.getByTestId('compact-terrain').tap();
  await page.getByTestId('projection-rotate-right').tap();
  await page.getByTestId('zoom-in-btn').tap();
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
  const map = page.getByTestId('hex-map-container');
  await expect
    .poll(async () => {
      const box = await map.boundingBox();
      return (
        box && { width: Math.round(box.width), height: Math.round(box.height) }
      );
    })
    .toEqual(page.viewportSize());
  await expect(panel(page)).toBeHidden();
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
    const group = page.getByTestId('rail-force-' + side + '-list');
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
  await expect(panel(page)).toBeHidden();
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
  await expect(panel(page)).toHaveAttribute('data-battle-panel', 'menu');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await menu.tap();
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
  await expect(widePanel).toBeHidden();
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
  await page.getByTestId('compact-menu').tap();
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
    if (mode === 'denied')
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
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

/** Every player unit still to act stands still or holds its fire, through the
 * store functions behind those buttons. A press redraws the whole battle, so
 * pressing for each unit takes most of a test's time. */
async function finishTurns(page: Page, order: 'stand' | 'hold') {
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
      if (order === 'hold') store.getState().holdFire();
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

/** Both sets of readouts are screen-sized even when their hexes are tiny.
 * A roll may sit over terrain, but it must leave other units identifiable. */
async function checkAimLabels(page: Page) {
  const badges = page.locator(
    '[data-testid="cover-shot-preview"] rect, [data-testid^="compact-target-odds-"] rect',
  );
  await expect(badges.first()).toBeVisible();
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
        const name = node.tagName === 'text';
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
              '[data-testid="compact-shot-modifiers"], [data-testid="attack-weapon-palette"] button, [data-testid="compact-add-shot"], [data-testid="compact-shot-stats"], [data-testid="compact-targets"]',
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
      await expect(page.getByTestId('zoom-in-btn')).toBeVisible();
      const buttons = await measure(
        page.getByTestId('compact-lens').getByRole('button'),
      );
      expectSquares(buttons, `${phase} at ${width} × ${height}`);
      found[`${width} × ${height}`] = buttons.map(({ x, y }) => [x, y]);
      await page.screenshot({ path: info.outputPath(`${phase}-${width}.png`) });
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
}) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  const palette = page.getByTestId('attack-intent-composer');
  const candidates = page.getByTestId('compact-targets');
  const covered = candidates.getByRole('button', { name: /Awesome/i });
  const fire = page.getByTestId('volley-fire-button');
  await expectFiringRow(covered);
  await checkAimLabels(page);
  await page.setViewportSize(viewport(844, 390));
  await expect(candidates.getByRole('button').first()).toHaveAccessibleName(
    /Warhammer.*7 hexes, 8\+, 42%/i,
  );
  await expect(covered).toHaveAccessibleName(/8 hexes, 8\+, 42%/);
  const target = (await covered.getAttribute('data-target-unit'))!;
  const contact = await covered.getAttribute('data-target-number');
  expect(contact).toMatch(/^\d+$/);
  await expect(page.getByTestId('compact-target-odds-' + target)).toHaveText(
    '#' + contact + ' 42%',
  );
  await expect(fire).toBeDisabled();
  const shooter = await draft(page);
  // One touch on the board chooses the target and immediately prices every mount.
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
  expect((await draft(page)).attack.assignments).toEqual([]);
  const toggle = palette.locator(
    '[data-testid^="weapon-toggle-"][data-current]',
  );
  const weapon = (await toggle.getAttribute('data-testid'))!.slice(
    'weapon-toggle-'.length,
  );
  await expect(toggle).toHaveAccessibleName(/PPC.*Left Arm.*8\+.*42%/i);
  await expectTouchSquare(toggle);
  // The second touch queues this PPC without declaring an attack.
  await toggle.tap();
  await expect(fire).toBeEnabled();
  await expect(page.getByTestId('weapon-assignment-' + weapon)).toHaveText(
    '#' + contact,
  );
  await expect(page.getByTestId('weapon-forecast-' + weapon)).toContainText(
    'TN 8+ 42%',
  );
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
    for (const [symbol] of readings) {
      await expect(
        math.locator('[data-shot-symbol="' + symbol + '"]'),
      ).toBeInViewport({ ratio: 1 });
    }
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
      page.getByTestId('twist-option-left'),
      page.getByTestId('twist-option-none'),
      page.getByTestId('twist-option-right'),
      page.getByTestId('projection-rotate-left'),
      page.getByTestId('projection-rotate-right'),
      page.getByTestId('compact-add-shot'),
    );
    await expect(panel(page)).toBeHidden();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await draft(page)).toEqual(before);
  }
  expect(await node!.evaluate((n) => n.isConnected)).toBe(true);
  await expect(page.getByTestId('volley-group-' + target)).toBeVisible();
  // Only the final, third touch sends the volley.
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
  await page.getByTestId('volley-hold-fire-button').tap();
  await expect(panel(page)).toBeHidden();
  await finishTurns(page, 'hold');
  await expect(advance(page)).toContainText('Lock Shooting');
  await advance(page).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const review = page.getByRole('button', { name: /Review \d+ shots?/i });
  await review.tap();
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
    await expect(outcome).toContainText('Partial cover +1 raised 7+ to 8+');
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
});

test('the game master corrects a shot on a phone and a wide screen @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  const covered = page
    .getByTestId('compact-targets')
    .getByRole('button', { name: /Awesome/i });
  const target = (await covered.getAttribute('data-target-unit'))!;
  await page
    .getByTestId('unit-token-' + target)
    .getByTestId('tabletop-mech-model')
    .tap();
  const toggle = page
    .getByTestId('attack-intent-composer')
    .locator('[data-testid^="weapon-toggle-"][data-current]');
  const weapon = (await toggle.getAttribute('data-testid'))!.slice(
    'weapon-toggle-'.length,
  );
  await toggle.tap();
  const { actor } = await draft(page);
  await page.getByTestId('volley-fire-button').tap();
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
    await page.getByTestId('command-btn-gm.correct-attack').click();
    await expect(confirm).toBeFocused();
    await expect(confirm.getByLabel('Attack', { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({ path: info.outputPath(picture + '-opened.png') });
    await confirm
      .getByLabel('Attack', { exact: true })
      .selectOption(String(volley.sequence));
    await confirm.getByLabel('Result').selectOption(landed ? 'hit' : 'miss');
    if (landed) {
      await confirm.getByLabel('Location').selectOption(location);
      await confirm.getByLabel('Points Lost').fill(String(damage));
    }
    await expect(page.getByTestId('gm-attack-changes')).toContainText('→');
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
  await page.getByTestId('compact-menu').tap();
  await page.getByRole('link', { name: 'Game Master Tools' }).tap();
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
  await page.getByRole('link', { name: 'Close Game Master Tools' }).click();
  // The log tells both rulings on either screen, each with its icon.
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize(viewport(width, height));
    await page.getByTestId('compact-menu').click();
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

test('aims a staged weapon from the ranked list, locks its torso and edits split fire on the board @game', async ({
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
  const first = mount.getByRole('button', { name: /^PPC.*Left Arm/i });
  const other = mount.getByRole('button', { name: /^PPC.*Right Arm/i });
  const turn = page.getByTestId('attack-twist-control');
  const left = page.getByTestId('twist-option-left');
  const straight = page.getByTestId('twist-option-none');
  const right = page.getByTestId('twist-option-right');
  const add = page.getByTestId('compact-add-shot');
  const undo = page.getByRole('button', { name: 'Undo last shot' });
  const fire = page.getByTestId('volley-fire-button');
  await capture('choose-320');
  await checkAimLabels(page);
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
  await first.tap();
  const grip = page.getByTestId('weapon-wheel-grip');
  await expectTouchSquare(grip);
  await grip.tap();
  await expect(grip).toHaveAttribute('aria-expanded', 'true');
  await capture('wheel-320');
  await expectFiringRow(other);
  await other.tap();
  await expect(grip).toHaveAttribute('aria-expanded', 'true');
  await expect(fire).toBeDisabled();
  await expect(other).toHaveAttribute('aria-pressed', 'true');
  expect((await draft(page)).attack.assignments).toEqual([]);
  await choices.getByRole('button', { name: /Awesome/ }).tap();
  const primary = await aim.getAttribute('data-target-id');
  await expect(fire).toHaveText('Fire 2');
  await grip.tap();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(other).toHaveAttribute('aria-pressed', 'true');
  await grip.tap();
  const pair = await draft(page);
  expect(pair.attack.assignments.map((a) => a.targetId)).toEqual([
    primary,
    primary,
  ]);
  await expect(choices).toBeHidden();
  await expect(undo).toBeEnabled();
  await capture('pair-320');
  await page.setViewportSize(viewport(390, 844));
  await capture('pair-390');
  await checkAimLabels(page);
  // Route a real horizontal swipe through Chromium, including its generated
  // pointer events. A swipe must never also activate the comparison button.
  const box = (await aim.boundingBox())!;
  const input = await page.context().newCDPSession(page);
  try {
    for (const dx of [-35, -10, 12, 35]) {
      await input.send('Input.dispatchTouchEvent', {
        type: dx === -35 ? 'touchStart' : 'touchMove',
        touchPoints: [
          { id: 1, x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 },
        ],
      });
    }
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } finally {
    await input.detach();
  }
  await expect(aim).toHaveAccessibleName(/Thunderbolt/);
  await expect(choices).toBeHidden();
  expect((await draft(page)).attack.assignments).toEqual(
    pair.attack.assignments,
  );
  await capture('swipe-390');
  await checkAimLabels(page);
  await aim.press('ArrowRight');
  await expect(aim).toHaveAttribute('data-target-id', primary!);
  await expect(aim).toBeFocused();
  await aim.tap();
  const thunderbolt = choices.getByRole('button', { name: /Thunderbolt/i });
  const second = await thunderbolt.getAttribute('data-target-unit');
  await capture('compare-390');
  const camera = page.getByTestId('map-viewport-sizer');
  const framing = await camera.getAttribute('viewBox');
  await thunderbolt.tap();
  await expect(aim).toHaveAttribute('data-target-id', second!);
  expect((await draft(page)).attack.assignments).toEqual(
    pair.attack.assignments,
  );
  const addNext = await add.getAttribute('data-weapon-id');
  await add.tap();
  await expect(fire).toHaveText('Fire 3');
  const split = await draft(page);
  expect(split.attack.assignments).toEqual([
    ...pair.attack.assignments,
    { weaponId: addNext, targetId: second },
  ]);
  const splitPenalty = page
    .getByTestId('compact-shot-modifiers')
    .getByRole('img', { name: /Secondary Target \+[12]/i });
  await expect(splitPenalty).toHaveAttribute(
    'data-shot-symbol',
    'secondary_target',
  );
  await expect(splitPenalty).toHaveText(/^\+[12]$/);
  await expect(splitPenalty.locator('svg')).toBeVisible();
  await checkFiringRails(page);
  await capture('split-390');
  expect
    .soft(
      await camera.getAttribute('viewBox'),
      'Prices and the target list should not move the camera',
    )
    .toEqual(framing);
  await page.setViewportSize(viewport(568, 320));
  await checkFiringRails(page);
  await capture('split-568');
  await checkAimLabels(page);
  await expectTouchSquare(page.getByTestId('projection-rotate-left'));
  await expectTouchSquare(page.getByTestId('projection-rotate-right'));
  await expectTouchSquare(straight);
  await expectTouchSquare(page.getByTestId('compact-focus'));
  await expectTouchSquare(page.getByRole('button', { name: 'Next ally' }));
  await expectTouchSquare(undo);
  await expectTouchSquare(fire);
  await expectTouchSquare(add);
  await undo.tap();
  expect((await draft(page)).attack.assignments).toEqual(
    pair.attack.assignments,
  );
  await expect(aim).toHaveAttribute('data-target-id', second!);
  await expect(add).toHaveAttribute('data-weapon-id', addNext!);
  await add.tap();
  expect((await draft(page)).attack.assignments).toEqual(
    split.attack.assignments,
  );
  await left.tap();
  expect((await draft(page)).attack.assignments).toEqual(
    split.attack.assignments,
  );
  await straight.tap();
  await page.getByTestId('compact-map').tap();
  await expect(mount).toBeHidden();
  await page.getByTestId('compact-map').tap();
  await expect(mount).toBeVisible();
  await expect(panel(page)).toBeHidden();
  expect(await draft(page)).toEqual(split);
  expect(split.events).toEqual(before.events);
});

test('drags the weapon wheel and aims on the map without moving the camera or changing an earlier shot @game', async ({
  page,
}, info) => {
  await page.setViewportSize(viewport(390, 844));
  await readyToFire(page);
  const capture = (name: string) =>
    page.screenshot({
      path: info.outputPath(name + '.png'),
      animations: 'disabled',
    });
  const palette = page.getByTestId('attack-weapon-palette');
  const grip = page.getByTestId('weapon-wheel-grip');
  const current = palette.locator('[data-current]');
  const choices = page.getByTestId('compact-targets');
  const enemy = (name: RegExp) => choices.getByRole('button', { name });
  const before = await draft(page);
  const primary = (await enemy(/Awesome/).getAttribute('data-target-unit'))!;
  const second = (await enemy(/Thunderbolt/).getAttribute('data-target-unit'))!;
  const number = await enemy(/Thunderbolt/).getAttribute('data-target-number');
  const aimAt = (id: string) =>
    page
      .getByTestId('unit-token-' + id)
      .getByTestId('tabletop-mech-model')
      .tap();
  const box = (await grip.boundingBox())!;
  expect(box.x).toBeGreaterThan(330);
  expect(Math.abs(box.y + box.height / 2 - 422)).toBeLessThan(10);
  await expectTouchSquare(grip);
  await expect(current).toHaveAccessibleName(/PPC.*Left Arm/);
  const camera = page.getByTestId('map-viewport-sizer');
  const framing = await camera.getAttribute('viewBox');
  const input = await page.context().newCDPSession(page);
  const readout = page.getByTestId('compact-shot-stats');
  const odds = page.getByTestId('compact-target-odds-' + primary);
  await expect(odds).toHaveText(/42%/);
  // A second touch can start on the very first frame after cancellation.
  // Measure each layout change before an animated grip has time to settle.
  const gripPositions = await grip.evaluateHandle((button) => {
    const positions: number[][] = [];
    const observer = new MutationObserver(() => {
      const { x, y } = button.getBoundingClientRect();
      positions.push([x, y]);
      if (button.getAttribute('aria-expanded') === 'false')
        observer.disconnect();
    });
    observer.observe(button, { attributeFilter: ['aria-expanded'] });
    return positions;
  });
  const drag = async (cancel: boolean) => {
    for (const dy of [0, -16, -38, -72]) {
      await input.send('Input.dispatchTouchEvent', {
        type: dy === 0 ? 'touchStart' : 'touchMove',
        touchPoints: [
          { id: 2, x: box.x + box.width / 2, y: box.y + box.height / 2 + dy },
        ],
      });
      if (dy === -38) {
        await expect(current).toHaveAccessibleName(/Medium Laser.*Left Arm/);
        await expect(readout).toContainText('M Laser · LA');
        await expect(odds).toHaveText(/17%/);
        await expect(enemy(/Awesome/)).toHaveAccessibleName(/17%/);
        expect(await draft(page)).toEqual(before);
      }
    }
    await expect(grip).toHaveAttribute('aria-expanded', 'true');
    await expect(current).toHaveAccessibleName(/PPC.*Right Arm/i);
    await expect(readout).toContainText('PPC · RA');
    await expect(odds).toHaveText(/42%/);
    if (!cancel) await capture('drag-390');
    await input.send('Input.dispatchTouchEvent', {
      type: cancel ? 'touchCancel' : 'touchEnd',
      touchPoints: [],
    });
    await expect(grip).toHaveAttribute('aria-expanded', 'false');
  };
  try {
    await drag(true);
    expect(
      await gripPositions.jsonValue(),
      'grip on opening and cancelling',
    ).toEqual([
      [box.x, box.y],
      [box.x, box.y],
    ]);
    await expect(current).toHaveAccessibleName(/PPC.*Left Arm/);
    expect(await draft(page)).toEqual(before);
    await drag(false);
  } finally {
    await input.detach();
  }
  await expect(current).toHaveAccessibleName(/PPC.*Right Arm/);
  const weapon = (await current.getAttribute('data-testid'))!.slice(
    'weapon-toggle-'.length,
  );
  await expect(current).toHaveAttribute('data-staged', 'true');
  expect((await draft(page)).attack.assignments).toEqual([]);
  expect(await camera.getAttribute('viewBox')).toEqual(framing);
  await aimAt(primary);
  const first = [{ weaponId: weapon, targetId: primary }];
  await expect
    .poll(async () => (await draft(page)).attack.assignments)
    .toEqual(first);
  await grip.tap();
  for (const [w, h] of [
    [390, 844],
    [320, 568],
    [720, 320],
    [568, 320],
  ]) {
    await page.setViewportSize(viewport(w, h));
    await expect(grip).toHaveAttribute('aria-expanded', 'true');
    await expectTouchSquare(grip);
    const mounts = palette.locator('[data-wheel-offset] button');
    await expect(mounts).toHaveCount(5);
    for (const b of await mounts.all()) await expectFiringRow(b);
    await checkFiringRails(page);
    await capture('wheel-' + w + 'x' + h);
    await checkAimLabels(page);
    await expect
      .soft(page.getByTestId('cover-shot-preview-need'))
      .toBeVisible({ timeout: 1500 });
    await expect
      .soft(page.getByTestId('cover-shot-preview-cover'))
      .toBeVisible({ timeout: 1500 });
  }
  await page.setViewportSize(viewport(390, 844));
  const laser = palette.getByRole('button', {
    name: /Medium Laser.*Right Arm/,
  });
  const other = (await laser.getAttribute('data-testid'))!.slice(
    'weapon-toggle-'.length,
  );
  await laser.tap();
  await expect(grip).toHaveAttribute('aria-expanded', 'true');
  await expect(enemy(/Thunderbolt/)).toHaveAttribute(
    'data-target-number',
    number!,
  );
  expect((await draft(page)).attack.assignments).toEqual(first);
  await capture('armed-390');
  await aimAt(second);
  const split = [...first, { weaponId: other, targetId: second }];
  await expect
    .poll(async () => (await draft(page)).attack.assignments)
    .toEqual(split);
  await expect(page.getByTestId('volley-fire-button')).toHaveText('Fire 2');
  await expect(page.getByTestId('weapon-assignment-' + other)).toHaveText(
    '#' + number,
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await capture('aimed-390');
  await grip.tap();
  await capture('wheel-split-390');
  for (const width of [320, 360, 380, 390]) {
    await page.setViewportSize(viewport(width, width === 320 ? 568 : 844));
    await expect(current).toHaveAccessibleName(/Medium Laser.*Right Arm.*#2/);
    for (const label of [
      current.getByText('M Laser', { exact: true }),
      page.getByTestId('attack-focused-target').getByText('Thunderbolt'),
    ]) {
      await expect(label).toBeVisible();
      const fits = await label.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      );
      expect.soft(fits, 'Complete shot labels at ' + width + 'px').toBe(true);
    }
    if (width === 320) {
      await checkAimLabels(page);
      // The selected Thunderbolt stands directly in front of the Awesome.
      // Its price should stay beside its sights instead of above both.
      const need = page.getByTestId('cover-shot-preview-need');
      const sights = page.getByTestId('compact-target-reticle');
      await expect(need).toHaveText('11+ → 12+');
      await expect
        .poll(async () => {
          const a = (await need.boundingBox())!;
          const b = (await sights.boundingBox())!;
          return Math.hypot(
            a.x + a.width / 2 - b.x - b.width / 2,
            a.y + a.height / 2 - b.y - b.height / 2,
          );
        })
        .toBeLessThan(48);
      await capture('wheel-split-320');
    }
  }
  await grip.press('ArrowDown');
  await grip.press('Escape');
  await expect(grip).toBeFocused();
  await expect(grip).toHaveAttribute('aria-expanded', 'false');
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
    expect(
      (await option.getByRole('button').boundingBox())!.height,
    ).toBeGreaterThanOrEqual(44);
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
  await page.getByRole('button', { name: 'Previous ally' }).tap();
  await expect(page.getByTestId('compact-battle')).toHaveAttribute(
    'data-focus-unit',
    staged.actor!,
  );
  await page.screenshot({
    path: info.outputPath('focus-portrait.png'),
    animations: 'disabled',
  });
  await page.getByRole('button', { name: 'Next ally' }).tap();
  await expect(unit).toContainText('Marauder');
  await page.getByRole('button', { name: 'Previous ally' }).tap();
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
  await page.getByTestId('compact-map').tap();
  await advance(page).tap();
  await expect(panel(page)).toBeHidden();
  await page.getByRole('button', { name: 'Go first', exact: true }).tap();
  await expect(orders(page)).toContainText(/plot or stay/i);
  await page.keyboard.press('m');
  await expect(page.getByTestId('minimap')).toBeVisible();
  await page.getByTestId('compact-map').tap();
  await page.getByRole('button', { name: 'Hide minimap' }).tap();
  await expect(page.getByTestId('minimap')).toBeHidden();
  await page.getByTestId('compact-menu').tap();
  const log = page.getByTestId('event-log-toggle');
  await log.tap();
  await expect(panel(page)).toBeHidden();
  await expect(log).toHaveAttribute('aria-expanded', 'true');
  const search = page.getByTestId('event-log-search');
  // The keyboard would cover the log somebody opened to read.
  await expect(page.getByTestId('event-log-close')).toBeFocused();
  await expect(search).not.toBeFocused();
  await page.screenshot({ path: info.outputPath('phone-log-wide.png') });
  await page.getByTestId('event-log-close').tap();
  await expect(log).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize(viewport(320, 568));
  await page.getByTestId('compact-menu').tap();
  await expect(log).toBeInViewport({ ratio: 1 });
  await log.tap();
  await expect(page.getByTestId('event-log-close')).toBeFocused();
  await expect(page.getByTestId('event-log-list')).toBeVisible();
  expect((await search.boundingBox())!.width).toBeGreaterThan(240);
  await page.screenshot({ path: info.outputPath('phone-log.png') });
  await search.fill('initiative');
  await expect(page.getByTestId('event-log-search-count')).toHaveText(
    /1 of [1-9]/,
  );
  await expect(page.getByTestId('event-log-search-next')).toBeInViewport({
    ratio: 1,
  });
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
  await expect(help).toBeFocused();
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

test('all withdrawal edges are reachable and a declaration appears immediately @game', async ({
  page,
}, info) => {
  await startMobile(page);
  await page.setViewportSize(viewport(568, 320));
  const menu = page.getByTestId('compact-menu');
  await menu.tap();
  await page.getByTestId('withdraw-disclosure-toggle').tap();
  for (const edge of ['north', 'south', 'west', 'east']) {
    const option = page.getByTestId('withdraw-edge-' + edge);
    await option.scrollIntoViewIfNeeded();
    await expect(option).toBeInViewport({ ratio: 1 });
    const bounds = await option.boundingBox();
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
    expect(
      await option.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2),
        );
      }),
    ).toBe(true);
    await option.tap();
    await expect(option).toHaveAttribute('aria-checked', 'true');
  }
  await page.screenshot({ path: info.outputPath('withdrawal.png') });
  const before = await draft(page);
  await page.getByTestId('withdraw-declare-button').tap();
  await expect(page.getByTestId('withdraw-status')).toBeVisible();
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
  const playerSheet = sheet.getByTestId('record-sheet');
  await expect(playerSheet.getByTestId('record-sheet-unit-name')).toContainText(
    'Atlas',
  );
  await expect(playerSheet).not.toContainText(enemy.name);
  await expect(inspection).toHaveCount(0);
  expect(await draft(page)).toEqual(staged);
  await page.screenshot({ path: info.outputPath('tablet-record.png') });
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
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
  // Pass stays on the board at this width and leaves it on the tablet.
  const pass = page
    .getByTestId('compact-pass')
    .getByRole('button', { name: 'Pass Activation', exact: true });
  await expect(pass).toBeInViewport({ ratio: 1 });
  await pass.tap({ trial: true });
  expect(await draft(page)).toEqual(staged);
  await page.setViewportSize(viewport(768, 1024));
  await checkMap(page);
  await expect(pass).toHaveCount(0);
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
  await preparePhysicalLayout(page);
  await orders(page).tap();
  const target = page
    .getByTestId('physical-attack-target-list')
    .getByRole('radio')
    .first();
  await target.tap();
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
  const description = await preview.innerText();
  const staged = await draft(page);
  await page.getByTestId('physical-forecast-back-button').tap();
  await tapEmptyHex(page);
  await expect(target).toBeChecked();
  await page.getByTestId('compact-panel-close').tap();
  await tapEmptyHex(page);
  await orders(page).tap();
  await expect(target).toBeChecked();
  expect(await draft(page)).toEqual(staged);
  await option.tap();
  const handle = await preview.elementHandle();
  for (const frame of [viewport(320, 720), viewport(720, 320)]) {
    await page.setViewportSize(frame);
    await expect(preview).toBeVisible();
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
        ).length,
    staged.actor,
  );
  expect(declarations).toBe(1);
});
