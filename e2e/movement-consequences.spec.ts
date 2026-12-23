import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/show-movement-consequences/specs/tactical-movement-intent/spec.md
 */
import {
  beginPlayerMovement,
  completePhase,
  plotGroundRoute,
  readBattleDraft,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectBattleRoot } from './helpers/sharedBattle';
import { expectWideLayerRail } from './helpers/wideLayerRail';

/** Neither the first framing nor a new order should conceal the starting forces. */
async function expectClearDeployment(page: Page) {
  await expect
    .poll(
      () =>
        page.getByTestId('hex-map-container').evaluate((root) => {
          const controls = Array.from(
            root.querySelectorAll('[data-map-fit-inset]'),
            (node) => node.getBoundingClientRect(),
          ).filter((b) => b.width && b.height);
          const covered: string[] = [];
          const pieces = root.querySelectorAll(
            '[data-testid="tabletop-mech-base"], [data-testid="tabletop-label"] rect',
          );
          for (const piece of pieces) {
            const box = piece.getBoundingClientRect();
            if (
              controls.some(
                (ctrl) =>
                  box.left < ctrl.right &&
                  box.right > ctrl.left &&
                  box.top < ctrl.bottom &&
                  box.bottom > ctrl.top,
              )
            )
              covered.push(
                piece
                  .closest('[data-testid^="unit-token-"]')
                  ?.getAttribute('data-testid') ??
                  piece.parentElement?.getAttribute('aria-label') ??
                  'label',
              );
          }
          return pieces.length ? covered : ['no pieces'];
        }),
      { timeout: 3000 },
    )
    .toEqual([]);
}

const WIDE = { width: 1280, height: 720 };

/** Phone ids that a wide battle keeps. Only the root is named differently. */
const EDGE_CONTROLS = [
  'compact-status',
  'compact-menu',
  'compact-map',
  'compact-terrain',
  'compact-targeting',
  'compact-lens',
  'compact-focus',
];

interface IBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const overlaps = (a: IBox, b: IBox) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

const passButton = (page: Page) =>
  page
    .getByTestId('compact-pass')
    .getByRole('button', { name: 'Pass activation', exact: true });

const activeUnit = (page: Page) =>
  page.evaluate(
    () =>
      window
        .__ZUSTAND_STORES__!.gameplay.getState()
        .interactiveSession?.getActiveUnitId() ?? null,
  );

/** A wide battle differs from a narrow one only in its root id. Every inner
 * control keeps the id it has on a phone and no legacy desktop id remains. */
async function expectWideBattle(page: Page) {
  const root = await expectBattleRoot(page);
  for (const id of EDGE_CONTROLS)
    await expect(root.getByTestId(id), id).toBeVisible();
}

/** Enter at the tested width so a broken first desktop render is caught. */
async function startWideSkirmish(
  page: Page,
  size = WIDE,
  units?: Parameters<typeof startInteractiveQuickSkirmish>[1],
  beforeLaunch?: (page: Page) => Promise<void>,
) {
  await page.setViewportSize(size);
  await startInteractiveQuickSkirmish(page, units, 987, beforeLaunch);
  await expectWideBattle(page);
  await expect(page.getByTestId('compact-focus')).toContainText('Forces');
  await expect(page.getByTestId('compact-unit')).toHaveCount(0);
}

/** Both teams are one click from the phase pill on every width. Each team has
 * a unit button that takes the pointer, the board keeps its size and closing
 * returns focus to the pill. */
async function expectTurnOrder(page: Page) {
  const status = page.getByTestId('compact-status');
  const panel = page.getByTestId('compact-panel');
  const map = page.getByTestId('hex-map-container');
  const field = await map.boundingBox();
  await status.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
  await expect(status).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('region', { name: 'Turn order' })).toBeVisible();
  const rail = panel.getByTestId('tactical-turn-rail');
  await expect(rail).toBeVisible();
  for (const force of ['allied', 'opposing']) {
    const unit = rail
      .getByTestId(`rail-force-${force}-list`)
      .getByRole('button')
      .first();
    await expect(unit, force).toBeInViewport({ ratio: 1 });
    await unit.click({ trial: true, timeout: 2500 });
  }
  await expect(rail.locator('button[aria-current="true"]')).toBeInViewport({
    ratio: 1,
  });
  expect(await map.boundingBox()).toEqual(field);
  await status.click();
  await expect(panel).toBeHidden();
  await expect(status).toBeFocused();
}

/** An edge button shows an icon and carries its name for assistive tech. */
async function expectIconOnly(button: Locator) {
  await expect(button).toHaveAccessibleName(/.+/);
  expect(
    await button.evaluate(
      (node) =>
        !!node.querySelector('svg') &&
        [node, ...node.querySelectorAll('*')].every(
          (el) =>
            el.closest('.sr-only') ||
            !el.checkVisibility() ||
            ![...el.childNodes].some(
              (child) =>
                child.nodeType === 3 && /[a-z]/i.test(child.textContent ?? ''),
            ),
        ),
    ),
    button.toString(),
  ).toBe(true);
}

/** With Orders closed, the drafted run keeps one forecast, its heading, Pass
 * and a single commit on the bottom edge. Each takes the pointer, none covers
 * another and the commit sits in the corner as it does on a phone. */
async function checkEdgeOrder(page: Page) {
  const { width } = page.viewportSize()!;
  await expect(page.getByTestId('compact-panel')).toBeHidden();
  const summary = page.getByTestId('movement-lock-in-summary');
  await expect(summary).toHaveCount(1);
  await expect(summary).toHaveAttribute('data-summary-mode', 'run');
  for (const reading of [/Heat \+2/, /Def \+\d/, /Fire \+2/])
    await expect(summary).toContainText(reading);
  const effects = page.getByTestId('focused-movement-effects');
  await expect(effects).toHaveAttribute('data-move-mode', 'run');
  await expect(effects.locator('[data-effect]')).toHaveCount(4);
  await expect(effects).toBeInViewport({ ratio: 1 });
  const lock = page.getByTestId('movement-lock-in-btn');
  const orders = page.getByTestId('compact-orders');
  await expect(lock).toHaveCount(1);
  await expect(lock).toBeEnabled();
  await expect(orders).toHaveAccessibleName(/Edit route and facing/i);
  const boxes: IBox[] = [];
  for (const control of [
    lock,
    orders,
    page.getByTestId('facing-picker-trigger'),
    passButton(page),
  ]) {
    await expect(control).toBeInViewport({ ratio: 1 });
    await control.click({ trial: true, timeout: 2500 });
    boxes.push((await control.boundingBox())!);
  }
  // A fine pointer may use the 40px target. Touch screens keep 44px.
  for (const box of boxes.slice(0, 3))
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
  for (const [i, own] of boxes.entries())
    for (const other of boxes.slice(i + 1))
      expect(overlaps(own, other), JSON.stringify({ own, other })).toBe(false);
  const [commit, edit] = boxes;
  expect(Math.abs(commit.x + commit.width - width)).toBeLessThanOrEqual(12);
  expect(edit.x + edit.width).toBeLessThanOrEqual(commit.x);
  const total = page.getByTestId('waypoint-route-total');
  await expect(total).toHaveAttribute('data-route-total-mode', 'run');
  await expect(total.locator('rect, text')).toHaveCount(0);
  const heading = page.locator(
    '[data-waypoint-last="true"] [data-route-facing]',
  );
  await expect(heading).toHaveCount(1);
  await expect(heading).toBeInViewport({ ratio: 1 });
}

test('the active mover sees its range, pending gait and locked route without reselecting it @game', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await startWideSkirmish(page, { width: 1440, height: 900 });
  await beginPlayerMovement(page);
  await expect(page.getByTestId('compact-unit')).toBeVisible();
  const composer = page.getByTestId('movement-intent-composer');
  const orders = page.getByTestId('compact-orders');
  const panel = page.getByTestId('compact-panel');
  await expect(composer).toBeAttached();
  await expect(orders).toContainText(/plot or stay/i);
  await expect(page.getByTestId('mp-legend')).toBeHidden();
  await expect(page.getByTestId('movement-bands')).toBeVisible();
  await page.mouse.move(5, 5);
  await page.screenshot({ path: info.outputPath('active-bands.png') });
  await expectClearDeployment(page);
  await plotGroundRoute(page, 'mouse');
  const arrow = page.locator(
    '[data-testid="movement-arrow"][data-state="pending"]',
  );
  await expect(arrow).toHaveCount(1);
  await expect(arrow).toHaveAttribute('data-mode', 'undecided');
  await expect(arrow).toHaveAttribute('data-motion', 'flow');
  await expect(orders).toContainText(/choose mode/i);
  await orders.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  for (const gait of ['walk', 'run']) {
    const option = page.getByTestId('budget-option-' + gait);
    await expect(option).toHaveAttribute('data-budget-evasion', /^\d+$/);
    await option.click();
    await expect(arrow).toHaveAttribute('data-mode', gait);
    await expect(page.getByTestId('waypoint-route-total')).toHaveAttribute(
      'data-route-total-mode',
      gait,
    );
  }
  // The cost ledger and the map key sit behind the same Orders button.
  await panel.getByRole('button', { name: 'More movement options' }).click();
  await panel
    .getByRole('button', { name: 'Movement cost', exact: true })
    .click();
  await expect(page.getByTestId('ledger-row-0')).toBeVisible();
  await panel.getByRole('button', { name: 'Map key', exact: true }).click();
  await expect(page.getByTestId('mp-legend')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(orders).toBeFocused();
  await expect(arrow).toHaveAttribute('data-mode', 'run');
  await page.screenshot({ path: info.outputPath('pending-run.png') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(arrow).toHaveAttribute('data-motion', 'static');
  await page.getByTestId('movement-lock-in-btn').click();
  await expect(
    page.locator(
      '[data-testid="movement-arrow"][data-mode="run"][data-state="locked"][data-side="ally"]',
    ),
  ).toHaveCount(1);
  await expect(arrow).toHaveCount(0);
  await expect(composer).toBeAttached();
  await expect(orders).toContainText(/plot or stay/i);
  await expect(page.getByTestId('movement-bands')).toBeVisible();
  await page.screenshot({ path: info.outputPath('locked-run.png') });
  // A wide screen keeps Pass on the board next to Orders.
  await passButton(page).click();
  await expect(page.getByTestId('sp-advance-phase-button')).toBeEnabled();
  await expect(page.getByTestId('movement-bands')).toHaveCount(0);
  await expect(
    page.locator('[data-testid="movement-arrow"][data-state="locked"]'),
  ).not.toHaveCount(0);
});

/** The battle's edge tools. Each test looks them up on its own page. */
function edgeTools(page: Page) {
  const panel = page.getByTestId('compact-panel');
  const orders = page.getByTestId('compact-orders');
  const menu = page.getByTestId('compact-menu');
  const terrainTool = page.getByTestId('compact-terrain');
  const run = page.getByTestId('budget-option-run');
  const walk = page.getByTestId('budget-option-walk');
  return {
    panel,
    orders,
    menu,
    terrainTool,
    run,
    walk,
  };
}

/** A wide skirmish with the player's Run drafted and Orders closed. */
async function draftWideRun(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWideSkirmish(page);
  await beginPlayerMovement(page);
  const { panel, orders, run } = edgeTools(page);
  await plotGroundRoute(page, 'mouse');
  await orders.click();
  await run.click();
  await expect(run).toHaveAttribute('aria-pressed', 'true');
  await orders.click();
  await expect(panel).toBeHidden();
}

/** Draft the Run and record what the interface must leave alone: the draft,
 * the full-window board and the mounted board and commit button. */
async function openWideOrder(page: Page) {
  await draftWideRun(page);
  const read = () =>
    page.evaluate(() => {
      const state = window.__ZUSTAND_STORES__!.gameplay.getState();
      return {
        actor: state.ui.selectedUnitId,
        draft: state.movementIntent,
        events: state.session?.events.length,
      };
    });
  const before = await read();
  expect(before.draft.items.length).toBeGreaterThan(0);
  const map = page.getByTestId('hex-map-container');
  await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
  await expect
    .poll(() => map.boundingBox())
    .toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  const normal = await map.boundingBox();
  const mapNode = await map.elementHandle();
  const commitNode = await page
    .getByTestId('movement-lock-in-btn')
    .elementHandle();
  return { read, before, map, normal, mapNode, commitNode };
}

/** Opening, pinning and closing tools changes no order, moves no board,
 * remounts nothing and leaves the starting forces uncovered. */
async function expectOrderUntouched(
  page: Page,
  opening: Awaited<ReturnType<typeof openWideOrder>>,
) {
  const { read, before, map, normal, mapNode, commitNode } = opening;
  expect(await read()).toEqual(before);
  expect(await map.boundingBox()).toEqual(normal);
  await expect(page.getByTestId('hotkey-hint-badge')).toBeHidden();
  await page.mouse.move(5, 5);
  await expectClearDeployment(page);
  expect(await mapNode!.evaluate((n) => n.isConnected)).toBe(true);
  expect(await commitNode!.evaluate((n) => n.isConnected)).toBe(true);
}

/** Layer switches and the rail that Terrain can pin to a wide board's edge. */
function layerTools(page: Page) {
  const { panel, terrainTool } = edgeTools(page);
  const layer = (id: string) => page.getByTestId('overlay-toggle-' + id);
  const movement = layer('movement');
  const cover = layer('cover');
  const elevation = layer('elevation');
  const rail = page.locator(
    '[data-testid="overlay-toggles"][data-map-fit-inset]',
  );
  const pin = panel.getByTestId('map-layers-toggle');
  const pinLayers = async () => {
    await terrainTool.click();
    await expect(
      panel.getByRole('group', { name: 'Map layers' }),
    ).toBeVisible();
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await pin.click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expectWideLayerRail(page, 'compact-lens');
  };
  const pressed = () =>
    rail
      .getByRole('button')
      .evaluateAll((all) => all.map((b) => b.getAttribute('aria-pressed')));
  const sizes = [
    [1024, 768],
    [1440, 900],
    [1280, 720],
  ] as const;
  return {
    layer,
    movement,
    cover,
    elevation,
    rail,
    pin,
    pinLayers,
    pressed,
    sizes,
  };
}

/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
test('compares both ground budgets in Orders and keeps one committable run on the edge of a wide screen @game', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWideSkirmish(page);
  await beginPlayerMovement(page);
  const { panel, orders, run, walk } = edgeTools(page);
  await plotGroundRoute(page, 'mouse');
  await expect(page.getByTestId('ledger-row-0')).toBeHidden();
  await expect(run).toBeHidden();
  await orders.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  for (const [option, cost, forecast] of [
    [walk, '1', /Heat \+1/],
    [run, '2', /Heat \+2/],
  ] as const) {
    await expect(option).toBeVisible();
    await expect(option).toHaveAttribute('data-budget-heat', cost);
    await expect(option).toHaveAttribute('data-budget-to-hit', cost);
    await expect(option).toHaveAttribute('data-budget-evasion', /^\d+$/);
    await expect(option).toHaveAttribute('title', forecast);
  }
  await expect(run).toHaveAccessibleName(/Run budget .*heat.*fire/i);
  await run.click();
  await expect(run).toHaveAttribute('aria-pressed', 'true');
  // Keyboard focus on the other budget reads out its forecast for comparison
  // without changing the selected mode or the order.
  await walk.focus();
  await expect(walk).toBeFocused();
  await expect(walk).toHaveAccessibleName(/Walk budget .*heat \+1.*fire \+1/i);
  await expect(run).toHaveAttribute('aria-pressed', 'true');
  await orders.click();
  await checkEdgeOrder(page);
});

/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
test('keeps every phone edge control and its camera and record panels over a full desktop battlefield @game', async ({
  page,
}, info) => {
  const opening = await openWideOrder(page);
  const { map, normal } = opening;
  const { panel } = edgeTools(page);
  await expectTurnOrder(page);
  await expect(page.getByTestId('record-sheet-panel')).toBeHidden();
  await expect(page.getByRole('button', { name: /Concede/i })).toBeHidden();
  for (const action of [
    ...[
      'movement-lock-in-btn',
      'compact-status',
      'compact-menu',
      'compact-map',
      'compact-terrain',
      'compact-targeting',
      'compact-unit',
      'compact-focus',
      'compact-orders',
      'facing-picker-trigger',
      'zoom-in-btn',
      'zoom-out-btn',
      'reset-view-btn',
      'projection-rotate-left',
      'projection-rotate-right',
    ].map((id) => page.getByTestId(id)),
    page.getByRole('button', { name: 'Previous ally' }),
    page.getByRole('button', { name: 'Next ally' }),
    passButton(page),
  ]) {
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.click({ trial: true, timeout: 2500 });
  }
  // Map opens the same View row as a phone, without moving the board.
  const view = page.getByTestId('compact-map');
  await view.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'map');
  await expect(panel.getByTestId('projection-tabletop')).toBeVisible();
  await expect(panel.getByRole('button', { name: /minimap/i })).toBeInViewport({
    ratio: 1,
  });
  expect(await map.boundingBox()).toEqual(normal);
  await page.screenshot({ path: info.outputPath('desktop-camera.png') });
  await page.keyboard.press('Escape');
  await expect(view).toBeFocused();
  const inspect = page.getByTestId('compact-unit');
  await inspect.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'unit');
  await expect(panel).toContainText('Atlas');
  expect(await map.boundingBox()).toEqual(normal);
  await page.screenshot({ path: info.outputPath('desktop-record.png') });
  await page.keyboard.press('Escape');
  await expect(inspect).toBeFocused();
  await expectOrderUntouched(page, opening);
});

/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
test('pins the desktop layer rail clear of the battlefield and turn order at three wide sizes @game', async ({
  page,
}, info) => {
  const opening = await openWideOrder(page);
  const { rail, pinLayers, pressed, sizes } = layerTools(page);
  // Layers start stowed in Terrain. A wide map can pin them as an edge rail.
  await expect(page.getByTestId('left-tray-toggle')).toHaveCount(0);
  await expect(rail).toBeHidden();
  await pinLayers();
  const original = await pressed();
  await page.mouse.move(5, 5);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expectWideLayerRail(page, 'compact-lens');
    await expectWideBattle(page);
    // The pinned rail gives way to a panel and returns when it closes.
    await expectTurnOrder(page);
    await page.mouse.move(5, 5);
    await expectWideLayerRail(page, 'compact-lens');
    expect(await pressed()).toEqual(original);
    await page.screenshot({
      path: info.outputPath('desktop-clear-' + width + '.png'),
      animations: 'disabled',
    });
  }
  await expectOrderUntouched(page, opening);
});

/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
test('keeps wide desktop terrain layers readable across widths and shares their state with Terrain @game', async ({
  page,
}, info) => {
  const opening = await openWideOrder(page);
  const { map, normal } = opening;
  const { panel, terrainTool } = edgeTools(page);
  const { movement, cover, elevation, rail, pin, pinLayers, pressed, sizes } =
    layerTools(page);
  await pinLayers();
  const original = await pressed();
  const coverWasOn = (await cover.getAttribute('aria-pressed')) === 'true';
  const elevationWasOn =
    (await elevation.getAttribute('aria-pressed')) === 'true';
  await expect(movement).toHaveAttribute('aria-pressed', 'false');
  await movement.click();
  await expect(movement).toHaveAttribute('aria-pressed', 'true');
  for (const button of [cover, elevation]) {
    if ((await button.getAttribute('aria-pressed')) === 'false')
      await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expectIconOnly(button);
  }
  const terrain = await page
    .getByTestId('hex-map-container')
    .evaluate((root) => {
      const covers = [
        ...root.querySelectorAll('[data-testid^="cover-overlay-hex-"]'),
      ];
      let measured = 0;
      const badLayers: string[] = [];
      for (const cover of covers) {
        const id = cover.getAttribute('data-testid')!;
        const [keyline, rim, ...extra] = cover.querySelectorAll('path');
        const partial = cover.getAttribute('data-cover-level') === 'partial';
        const d = rim?.getAttribute('d') ?? '';
        if (
          !keyline ||
          !rim ||
          extra.length ||
          keyline.getAttribute('d') !== d ||
          (d.match(/L/g)?.length ?? 0) !== (partial ? 3 : 5) ||
          d.endsWith('Z') === partial ||
          getComputedStyle(keyline).stroke === getComputedStyle(rim).stroke ||
          [keyline, rim].some((path) => {
            const style = getComputedStyle(path);
            return (
              style.fill !== 'none' ||
              style.stroke === 'none' ||
              style.pointerEvents !== 'none'
            );
          })
        )
          badLayers.push(id);
        const cost = root.querySelector(
          '[data-testid="' + id.replace('cover-', 'movement-cost-') + '"]',
        );
        if (!cost || !rim) continue;
        const disk = cost.querySelector('circle')?.getBoundingClientRect();
        const tile = rim.getBoundingClientRect();
        if (!disk?.width || !tile.width) continue;
        measured++;
        if (
          !(
            cover.compareDocumentPosition(cost) &
            Node.DOCUMENT_POSITION_FOLLOWING
          ) ||
          tile.width <= disk.width ||
          tile.height * (partial ? 2 : 1) <= disk.height
        )
          badLayers.push(id);
      }
      for (const cost of root.querySelectorAll('[data-terrain-extra-mp]')) {
        const extra =
          Number(cost.getAttribute('data-terrain-movement-cost')) - 1;
        if (
          extra <= 0 ||
          cost.querySelector('text')?.textContent !== '+' + extra
        )
          badLayers.push(cost.getAttribute('data-testid')!);
      }
      return { measured, badLayers };
    });
  expect(terrain.measured).toBeGreaterThan(0);
  expect(terrain.badLayers).toEqual([]);
  // Both layers stay on across widths while the icons keep clear of the camera.
  const combined = await pressed();
  await page.mouse.move(5, 5);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await expectWideLayerRail(page, 'compact-lens');
    await expectWideBattle(page);
    await page.screenshot({
      path: info.outputPath('desktop-layers-' + width + '.png'),
      animations: 'disabled',
    });
    expect(await pressed()).toEqual(combined);
  }
  await expect.poll(() => map.boundingBox()).toEqual(normal);
  await page.screenshot({
    path: info.outputPath('desktop-layers-combined.png'),
    animations: 'disabled',
  });
  await cover.click();
  await expect(cover).toHaveAttribute('aria-pressed', 'false');
  await expect(elevation).toHaveAttribute('aria-pressed', 'true');
  await expect(movement).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(5, 5);
  // Active layers look different from an idle one after the pointer leaves,
  // so a state never depends on hover or on the accessible name alone.
  const face = (button: Locator) =>
    button.evaluate((el) => {
      const paint = (style: CSSStyleDeclaration) =>
        [
          style.backgroundColor,
          style.color,
          style.borderTopColor,
          style.boxShadow,
        ].join('|');
      return (
        paint(getComputedStyle(el)) +
        '||' +
        paint(getComputedStyle(el, '::before'))
      );
    });
  const idle = await face(cover);
  for (const button of [movement, elevation])
    await expect
      .configure({ soft: true })
      .poll(() => face(button))
      .not.toBe(idle);
  await page.screenshot({ path: info.outputPath('desktop-layers.png') });
  // Escape stows the rail. Terrain then holds the same layers and states.
  await elevation.press('Escape');
  await expect(rail).toBeHidden();
  await expect(page.getByTestId('compact-map')).toBeFocused();
  await terrainTool.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await expect(elevation).toHaveAttribute('aria-pressed', 'true');
  await expect(movement).toHaveAttribute('aria-pressed', 'true');
  await expect(cover).toHaveAttribute('aria-pressed', 'false');
  await elevation.click();
  await expect(elevation).toHaveAttribute('aria-pressed', 'false');
  await expect(movement).toHaveAttribute('aria-pressed', 'true');
  await movement.click();
  if (coverWasOn) await cover.click();
  if (elevationWasOn) await elevation.click();
  await pin.click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expectWideLayerRail(page, 'compact-lens');
  expect(await pressed()).toEqual(original);
  await expectOrderUntouched(page, opening);
});

/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
test('keeps history, order tools and site navigation in the edge menus of a desktop battle @game', async ({
  page,
}, info) => {
  const opening = await openWideOrder(page);
  const { read, before, map, normal, mapNode, commitNode } = opening;
  const { panel, orders, menu, run } = edgeTools(page);
  await layerTools(page).pinLayers();
  // History sits in the battle menu on every width.
  const log = page.getByTestId('event-log-toggle');
  await expect(log).toBeHidden();
  await menu.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
  await expect(
    panel.getByRole('button', { name: 'Help', exact: true }),
  ).toBeFocused();
  await expect(page.getByRole('button', { name: /Concede/i })).toBeVisible();
  await expect(log).toBeInViewport({ ratio: 1 });
  await expect(log).toHaveText('');
  await page.mouse.move(5, 5);
  await page.screenshot({ path: info.outputPath('desktop-menu.png') });
  // Switching tools closes the old panel, including its keyboard targets.
  await log.click();
  await expect(panel).toBeHidden();
  await expect(log).toHaveAttribute('aria-expanded', 'true');
  const search = page.getByTestId('event-log-search');
  await expect(search).toBeFocused();
  const drawer = page.getByTestId('event-log-drawer');
  await expect(page.getByTestId('event-log-list')).toBeVisible();
  await expect(drawer).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath('desktop-log.png') });
  await search.fill('no event like this');
  await expect(drawer).toContainText(/No Matches/i);
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await log.click();
  await expect(search).toBeFocused();
  // A click on the board beside the drawer closes it. A drawer that fills
  // the window leaves only its own Close.
  const sheet = (await drawer.boundingBox())!;
  if (sheet.x >= 40) await page.mouse.click(sheet.x / 2, 330);
  else await page.getByTestId('event-log-close').click();
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(menu).toBeFocused();
  // Orders keeps posture, the cost ledger and the map key behind More.
  await orders.click();
  await expect(run).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: 'More movement options' }).click();
  for (const [name, id] of [
    ['Movement cost', 'movement-cost-ledger'],
    ['Posture', 'movement-posture-palette'],
    ['Map key', 'mp-legend'],
  ]) {
    const tool = panel.getByRole('button', { name, exact: true });
    await tool.click();
    await expect(tool).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId(id)).toBeVisible();
    if (name === 'Movement cost')
      await expect(page.getByTestId('ledger-row-0')).toBeVisible();
  }
  await page.screenshot({ path: info.outputPath('desktop-orders.png') });
  await panel.getByRole('button', { name: 'Back to movement' }).click();
  await expect(run).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(orders).toBeFocused();
  await expectOrderUntouched(page, opening);
  await page.screenshot({ path: info.outputPath('desktop.png') });
  // Only a wide screen offers site navigation, from the same battle menu.
  await menu.click();
  const navigation = panel.getByTestId('battle-layout-toggle');
  await expect(navigation).toHaveAccessibleName('Show site navigation');
  await expect(navigation).toHaveAttribute('aria-pressed', 'false');
  await navigation.press('Enter');
  await expect(navigation).toBeFocused();
  await expect(navigation).toHaveAccessibleName('Hide site navigation');
  await expect(navigation).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('app-top-bar')).toBeVisible();
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect
    .poll(async () => (await map.boundingBox())?.height)
    .toBeLessThan(720);
  await navigation.press('Enter');
  await expect(navigation).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
  await expect.poll(() => map.boundingBox()).toEqual(normal);
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  expect(await mapNode!.evaluate((n) => n.isConnected)).toBe(true);
  expect(await commitNode!.evaluate((n) => n.isConnected)).toBe(true);
});

/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
test('carries the camera, layers, focused ally and drafted order across the tablet breakpoint to the commit @game', async ({
  page,
}, info) => {
  const { read, before, mapNode } = await openWideOrder(page);
  const { panel, terrainTool } = edgeTools(page);
  const { cover, pinLayers } = layerTools(page);
  await pinLayers();
  const coverWasOn = (await cover.getAttribute('aria-pressed')) === 'true';
  // The rail and Terrain are one owner: a change on one shows in the other,
  // and the camera keeps a single set of buttons.
  await expectWideLayerRail(page, 'compact-lens');
  await cover.click();
  await expect(cover).toHaveAttribute('aria-pressed', String(!coverWasOn));
  await terrainTool.click();
  await expect(
    panel.getByRole('button', { name: 'Cover', exact: true }),
  ).toHaveAttribute('aria-pressed', String(!coverWasOn));
  await expect(page.getByTestId('compact-lens')).toHaveCount(1);
  await expect(page.getByTestId('zoom-in-btn')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(terrainTool).toBeFocused();
  await expectWideLayerRail(page, 'compact-lens');
  await page.screenshot({
    path: info.outputPath('expanded-layer-rail.png'),
    animations: 'disabled',
  });
  // Automatic framing can change direction to fit a different aspect ratio.
  // Make the camera choice explicit before crossing the breakpoint.
  const heading = page.getByTestId('isometric-rotation-heading');
  const automatic = await heading.getAttribute('data-isometric-rotation-step');
  await page.getByTestId('projection-rotate-right').click();
  await expect(heading).not.toHaveAttribute(
    'data-isometric-rotation-step',
    automatic!,
  );
  const step = await heading.getAttribute('data-isometric-rotation-step');
  expect(step).toMatch(/^\d+$/);
  // A tablet crosses the wide cutoff with the same controls. Only the root
  // id and the width of the unit name change.
  await page.setViewportSize({ width: 900, height: 720 });
  await expect(page.getByTestId('compact-battle')).toBeVisible();
  await expect(page.getByTestId('desktop-battle')).toHaveCount(0);
  await expectWideLayerRail(page, 'compact-lens');
  const expandedCover = page.getByRole('button', {
    name: 'Cover',
    exact: true,
  });
  const mapPanel = page.getByRole('region', { name: 'Map', exact: true });
  expect(await mapNode!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(expandedCover).toHaveAttribute(
    'aria-pressed',
    String(!coverWasOn),
  );
  await expandedCover.focus();
  await page.setViewportSize({ width: 760, height: 720 });
  await expect(page.getByTestId('compact-map')).toBeFocused();
  await page.setViewportSize({ width: 900, height: 720 });
  await expectWideLayerRail(page, 'compact-lens');
  await expect(expandedCover).toHaveAttribute(
    'aria-pressed',
    String(!coverWasOn),
  );
  await expandedCover.press('Escape');
  await expect(page.getByTestId('compact-map')).toBeFocused();
  await expect(expandedCover).toBeHidden();
  await page.getByRole('button', { name: 'Terrain', exact: true }).click();
  const restoreLayers = mapPanel.getByRole('button', {
    name: 'Show layer buttons on wide maps',
  });
  await expect(restoreLayers).toHaveAttribute('aria-pressed', 'false');
  await restoreLayers.click();
  await page.keyboard.press('Escape');
  await expectWideLayerRail(page, 'compact-lens');
  await expect(expandedCover).toHaveAttribute(
    'aria-pressed',
    String(!coverWasOn),
  );
  await expandedCover.click();
  await expect(expandedCover).toHaveAttribute(
    'aria-pressed',
    String(coverWasOn),
  );
  expect(await read()).toEqual(before);
  const focus = page.getByTestId('compact-focus');
  const team = page.getByRole('region', { name: 'Team units' });
  await focus.click();
  await team.getByRole('button', { name: /Focus on Atlas/ }).click();
  await expect(focus).toHaveAttribute('data-camera-focused', 'true');
  await focus.click();
  await page.screenshot({ path: info.outputPath('desktop-expanded.png') });
  await team.getByRole('button', { name: /Focus on Marauder/ }).click();
  await expect(focus).toContainText('Marauder');
  expect(await read()).toEqual(before);
  // Widening keeps the board, camera, layers, focused ally and order.
  await page.setViewportSize(WIDE);
  await expectWideBattle(page);
  await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
  expect(await mapNode!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(heading).toHaveAttribute('data-isometric-rotation-step', step!);
  await expectWideLayerRail(page, 'compact-lens');
  await expect(cover).toHaveAttribute('aria-pressed', String(coverWasOn));
  await expect(focus).toHaveAttribute('data-camera-focused', 'true');
  await expect(focus).toContainText('Marauder');
  await expect(
    page.locator('[data-unit-chip="wide"]').getByTestId('compact-focus'),
  ).toBeVisible();
  await expectTurnOrder(page);
  // The name opens the same team roster, which hands the camera back.
  await focus.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'team');
  await team
    .getByRole('button', { name: /Show battlefield from Marauder/ })
    .click();
  await expect(panel).toBeHidden();
  await expect(focus).toHaveAttribute('data-camera-focused', 'false');
  await expect(focus).toContainText('Atlas');
  await expect(page.getByTestId('record-sheet-panel')).toBeHidden();
  await expect(page.getByTestId('movement-lock-in-btn')).toBeEnabled();
  expect(await read()).toEqual(before);
  await page.getByTestId('movement-lock-in-btn').click();
  await expect(
    page.locator(
      '[data-testid="movement-arrow"][data-state="locked"][data-side="ally"]',
    ),
  ).toHaveCount(1);
});

const FIRING_LANCE = [
  /Marauder MAD-3R/i,
  /Atlas AS7-D/i,
  /Wolverine WVR-6R/i,
  /Hunchback HBK-4G/i,
];

/**
 * One real mouse plays a wide battle through the phone controls: camera,
 * route, mode, facing, Lock In, Pass, the weapon wheel, torso twist, aiming
 * at a miniature and Fire. Nothing is declared before its explicit commit.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
test('a mouse moves, turns, passes, scrolls the weapon wheel, twists, aims on the map and fires once on a wide screen @game', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWideSkirmish(page, WIDE, FIRING_LANCE);
  await beginPlayerMovement(page);
  const panel = page.getByTestId('compact-panel');
  const orders = page.getByTestId('compact-orders');
  const lock = page.getByTestId('movement-lock-in-btn');
  const camera = page.getByTestId('map-viewport-sizer');
  const {
    id: mover,
    q,
    r,
  } = await page.evaluate(() => {
    const state = window.__ZUSTAND_STORES__!.gameplay.getState();
    const id = state.ui.selectedUnitId!;
    return { id, ...state.session!.currentState.units[id].position };
  });
  const start = await readBattleDraft(page);
  // The edge camera turns the board and back without touching the order.
  const rotation = page.getByTestId('isometric-rotation-heading');
  const step = await rotation.getAttribute('data-isometric-rotation-step');
  await page.getByTestId('projection-rotate-right').click();
  await expect(rotation).not.toHaveAttribute(
    'data-isometric-rotation-step',
    step!,
  );
  await page.getByTestId('projection-rotate-left').click();
  await expect(rotation).toHaveAttribute('data-isometric-rotation-step', step!);
  expect(await readBattleDraft(page)).toEqual(start);
  await plotGroundRoute(page, 'mouse', `hex-${q}-${r - 1}`);
  await expect(panel).toBeHidden();
  await expect(orders).toContainText(/choose mode/i);
  await orders.click();
  const walk = page.getByTestId('budget-option-walk');
  await walk.click();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');
  // The heading control turns the drafted move there and back.
  const trigger = page.getByTestId('facing-picker-trigger');
  const marker = page.locator(
    '[data-waypoint-last="true"] [data-route-facing]',
  );
  const facing = (await marker.getAttribute('data-route-facing'))!;
  const headingName = (await trigger.getAttribute('aria-label'))!;
  expect(headingName).toMatch(/^Final facing \w+$/);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(walk).toBeHidden();
  await page.getByRole('button', { name: 'Turn right', exact: true }).click();
  await expect(marker).not.toHaveAttribute('data-route-facing', facing);
  await expect(trigger).not.toHaveAccessibleName(headingName);
  await page.screenshot({ path: info.outputPath('wide-turning.png') });
  await page.getByRole('button', { name: 'Turn left', exact: true }).click();
  await expect(marker).toHaveAttribute('data-route-facing', facing);
  await expect(trigger).toHaveAccessibleName(headingName);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(walk).toBeVisible();
  await expect(walk).toHaveAttribute('aria-pressed', 'true');
  const drafted = await readBattleDraft(page);
  expect(drafted.actor).toBe(mover);
  expect(drafted.events).toBe(start.events);
  await expect(lock).toBeEnabled();
  await lock.click();
  await expect
    .poll(() =>
      page.evaluate(
        ({ actor, events }) =>
          window
            .__ZUSTAND_STORES__!.gameplay.getState()
            .session!.events.slice(events)
            .filter((e) => String(e.type) === 'movement_declared')
            .map((e) => e.payload)
            .filter((p) => 'unitId' in p && p.unitId === actor),
        { actor: mover, events: start.events },
      ),
    )
    .toEqual([
      expect.objectContaining({ movementType: 'walk', facing: Number(facing) }),
    ]);
  await expect(panel).toBeHidden();
  expect(
    await page.evaluate(
      (id) =>
        window.__ZUSTAND_STORES__!.gameplay.getState().session!.currentState
          .units[id].position,
      mover,
    ),
  ).toEqual({ q, r: r - 1 });
  // A wide screen passes each remaining activation from the board.
  await expect.poll(() => activeUnit(page)).not.toBe(mover);
  const pass = passButton(page);
  for (let activation = 0; activation < 3; activation++) {
    await expect(pass).toBeEnabled();
    const actor = await activeUnit(page);
    await pass.click();
    await expect.poll(() => activeUnit(page)).not.toBe(actor);
  }
  await completePhase(page, 'Lock movement');
  await expect(page.getByTestId('attack-intent-composer')).toBeVisible();
  await expectWideBattle(page);
  await expect(orders).toBeHidden();
  await expect(panel).toBeHidden();
  await expect
    .poll(async () => (await readBattleDraft(page)).actor)
    .toBeTruthy();
  const shooter = await readBattleDraft(page);
  const palette = page.getByTestId('attack-weapon-palette');
  const grip = page.getByTestId('weapon-wheel-grip');
  const current = palette.locator('button[data-current]');
  const fire = page.getByTestId('volley-fire-button');
  await expect(palette).toHaveAttribute('data-desktop', 'true');
  await expect(fire).toBeDisabled();
  const ranked = page.getByTestId('compact-targets').getByRole('button');
  await expect(ranked.first()).toHaveAccessibleName(/\d+\+.*\d+%/);
  const target = (await ranked.first().getAttribute('data-target-unit'))!;
  // Torso twist is a draft: left and back to straight leaves no trace.
  const twist = page.getByTestId('attack-twist-control');
  const left = page.getByTestId('twist-option-left');
  const straight = page.getByTestId('twist-option-none');
  await expect(twist.getByRole('radio')).toHaveCount(3);
  await page.screenshot({ path: info.outputPath('wide-shooting.png') });
  await expect(pass).toHaveCount(0);
  const hold = page.getByRole('button', { name: 'Hold Fire' });
  const skip = await hold.boundingBox();
  const commit = await fire.boundingBox();
  expect(skip).not.toBeNull();
  expect(commit).not.toBeNull();
  expect(overlaps(skip!, commit!)).toBe(false);
  await hold.click({ trial: true });
  await left.click();
  await expect(left).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('torso-glyph-left')).toHaveAttribute(
    'data-heading',
    /\d/,
  );
  expect((await readBattleDraft(page)).attack.composedTwist).not.toBeNull();
  await straight.click();
  await expect(straight).toHaveAttribute('aria-checked', 'true');
  expect(await readBattleDraft(page)).toEqual(shooter);
  // One mouse notch turns the wheel one mount. The same scroll must not
  // reach the map underneath or stage a shot.
  const firstMount = (await current.getAttribute('data-testid'))!;
  const framing = await camera.getAttribute('viewBox');
  await grip.hover();
  await page.mouse.wheel(0, 100);
  await expect(palette).toHaveAttribute('data-expanded', 'true');
  await expect(current).not.toHaveAttribute('data-testid', firstMount);
  await page.screenshot({ path: info.outputPath('wide-wheel.png') });
  await page.mouse.wheel(0, -100);
  await expect(current).toHaveAttribute('data-testid', firstMount);
  expect(await camera.getAttribute('viewBox')).toBe(framing);
  expect(await readBattleDraft(page)).toEqual(shooter);
  // A click on the open wheel stages that mount without a target.
  const weapon = firstMount.slice('weapon-toggle-'.length);
  await page.getByTestId(firstMount).click();
  await expect(palette).toHaveAttribute('data-expanded', 'false');
  await expect(current).toHaveAttribute('data-testid', firstMount);
  await expect(current).toHaveAttribute('data-staged', 'true');
  expect((await readBattleDraft(page)).attack.assignments).toEqual([]);
  await expect(fire).toBeDisabled();
  // Clicking the enemy miniature aims the staged mount at it.
  await page
    .getByTestId('unit-token-' + target)
    .getByTestId('tabletop-mech-model')
    .click();
  await expect
    .poll(async () => (await readBattleDraft(page)).attack.assignments)
    .toEqual([{ weaponId: weapon, targetId: target }]);
  await expect(page.getByTestId('attack-focused-target')).toHaveAttribute(
    'data-target-id',
    target,
  );
  await expect(page.getByTestId('weapon-assignment-' + weapon)).toHaveText(
    /^#\d+$/,
  );
  await expect(fire).toHaveText('Fire 1');
  await expect(hold).toHaveCount(0);
  await expect(pass).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Undo last shot' }),
  ).toBeEnabled();
  await expect(fire).toBeEnabled();
  await expect(fire).toBeInViewport({ ratio: 1 });
  await expect(panel).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await readBattleDraft(page)).events).toBe(shooter.events);
  await page.screenshot({
    path: info.outputPath('wide-aimed.png'),
    animations: 'disabled',
  });
  // Only Fire declares the attack, and only once.
  const locked = () =>
    page.evaluate(
      (id) =>
        window
          .__ZUSTAND_STORES__!.gameplay.getState()
          .session!.events.filter(
            (e) => e.type === 'attack_locked' && e.actorId === id,
          ).length,
      shooter.actor,
    );
  expect(await locked()).toBe(0);
  await fire.click();
  await expect.poll(locked).toBe(1);
  await expectWideBattle(page);
});

test.describe('touchscreen desktop', () => {
  test.use({ hasTouch: true, viewport: WIDE });
  test('turns through all six facings from the edge control and edits only the draft @game', async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Keep enough of the Atlas's run budget for a full about-face. Taking
    // the first exposed cell can exhaust it and correctly clear the pick.
    await startWideSkirmish(page, WIDE, undefined, withShortStreet);
    await beginPlayerMovement(page);
    const { q, r } = await page.evaluate(() => {
      const state = window.__ZUSTAND_STORES__!.gameplay.getState();
      return state.session!.currentState.units[state.ui.selectedUnitId!]
        .position;
    });
    await plotGroundRoute(page, 'touch', `hex-${q}-${r - 1}`);
    const orders = page.getByTestId('compact-orders');
    await orders.tap();
    await page.getByTestId('budget-option-run').tap();
    await orders.tap();
    await expect(page.getByTestId('compact-panel')).toBeHidden();
    // Every width uses the phone's heading bubble next to Lock In.
    const bubble = page.getByTestId('facing-picker-overlay');
    await expect(bubble).toHaveAttribute('data-layout', 'compact-bubble');
    await expect(page.getByTestId('facing-picker')).toHaveCount(0);
    const trigger = page.getByTestId('facing-picker-trigger');
    const glyph = page.getByTestId('facing-picker-glyph');
    const lock = page.getByTestId('movement-lock-in-btn');
    const marker = page.locator(
      '[data-waypoint-last="true"] [data-route-facing]',
    );
    const read = () =>
      page.evaluate(() => {
        const state = window.__ZUSTAND_STORES__!.gameplay.getState();
        return {
          actor: state.ui.selectedUnitId,
          events: state.session!.events.length,
          route: state.movementIntent.items.map((item) =>
            item.kind === 'locomotion' ? item.legs : item,
          ),
        };
      });
    const before = await read();
    expect(before.route.length).toBeGreaterThan(0);
    const origin = Number(await marker.getAttribute('data-route-facing'));
    await trigger.tap();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const left = page.getByRole('button', { name: 'Turn left', exact: true });
    const right = page.getByRole('button', { name: 'Turn right', exact: true });
    const commit = (await lock.boundingBox())!;
    for (const control of [trigger, left, right, lock]) {
      const target = (await control.boundingBox())!;
      expect(Math.min(target.height, target.width)).toBeGreaterThanOrEqual(44);
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.tap({ trial: true });
      if (control !== lock)
        expect(target.x + target.width).toBeLessThanOrEqual(commit.x);
    }
    await page.screenshot({ path: info.outputPath('desktop-touch.png') });
    /** One full turn in the given direction, one hexside per tap. */
    const turnAround = async (turn: Locator, direction: 1 | -1) => {
      const names = new Set<string>();
      for (let taps = 1; taps <= 6; taps++) {
        const facing = (((origin + direction * taps) % 6) + 6) % 6;
        await turn.tap();
        await expect(glyph).toHaveAttribute('data-facing', String(facing));
        // A quoted order shows its final facing at the destination itself.
        await expect(lock).toBeEnabled();
        await expect(marker).toHaveAttribute(
          'data-route-facing',
          String(facing),
        );
        await expect(marker).toBeInViewport({ ratio: 1 });
        names.add((await trigger.getAttribute('aria-label'))!);
        // The arrow painted at the destination points the same screen
        // direction as the arrow in the heading bubble.
        const offset = await page.evaluate(() => {
          const arrow = document.querySelector<SVGPolygonElement>(
            '[data-waypoint-last="true"] [data-route-facing]',
          )!;
          const m = arrow.getScreenCTM()!;
          const at = (i: number) => {
            const p = arrow.points.getItem(i);
            return {
              x: m.a * p.x + m.c * p.y + m.e,
              y: m.b * p.x + m.d * p.y + m.f,
            };
          };
          // headingArrowPoints: 0 is the tip, 3 and 4 close the tail.
          const tip = at(0);
          const tailA = at(3);
          const tailB = at(4);
          const painted =
            (Math.atan2(
              tip.x - (tailA.x + tailB.x) / 2,
              -(tip.y - (tailA.y + tailB.y) / 2),
            ) *
              180) /
            Math.PI;
          const shown = Number(
            document
              .querySelector('[data-testid="facing-picker-glyph"]')!
              .getAttribute('data-heading'),
          );
          return ((((painted - shown) % 360) + 540) % 360) - 180;
        });
        expect(Math.abs(offset)).toBeLessThanOrEqual(6);
        expect(await read()).toEqual(before);
      }
      expect(names.size).toBe(6);
    };
    await turnAround(right, 1);
    await expect(marker).toHaveAttribute('data-route-facing', String(origin));
    // In a turned camera the bubble follows the board, so both arrows still
    // agree for every facing.
    const unturned = await glyph.getAttribute('data-heading');
    await page.getByTestId('projection-rotate-right').tap();
    await expect(glyph).not.toHaveAttribute('data-heading', unturned!);
    await expect(glyph).toHaveAttribute('data-facing', String(origin));
    await turnAround(left, -1);
    await trigger.tap();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toBeFocused();
    expect(await read()).toEqual(before);
  });
});

/** The procedural quick map has no street at the first player's deployment.
 * Supply just the road in this tab, before the board's first render. Both the
 * planner and the real engine then read the same three tiles.
 */
async function withShortStreet(page: Page) {
  await page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__!.gameplay;
    const stop = gameplay.subscribe(({ interactiveSession: host }) => {
      if (!host) return;
      stop();
      const actor = host.getSession().units.find((u) => u.side === 'player')!;
      const from = host.getState().units[actor.id].position;
      const { hexes } = host.getGrid();
      for (const [key, hex] of hexes) {
        const step = from.r - hex.coord.r;
        if (hex.coord.q === from.q && step >= 0 && step <= 2) {
          hexes.set(key, { ...hex, terrain: 'pavement', elevation: 0 });
        }
      }
    });
  });
}

for (const phone of [false, true]) {
  const size = phone ? 'landscape phone' : 'desktop';
  test.describe(size, () => {
    test.use({
      hasTouch: phone,
      viewport: phone ? { width: 720, height: 320 } : WIDE,
    });
    test('shows a paved turn warning before Lock In and records the same check once @game', async ({
      page,
    }, info) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      if (phone)
        await startInteractiveQuickSkirmish(
          page,
          undefined,
          987,
          withShortStreet,
        );
      else await startWideSkirmish(page, WIDE, undefined, withShortStreet);
      await beginPlayerMovement(page);
      // Both sizes use the same controls. Only the pointer differs.
      const press = (control: Locator) =>
        phone ? control.tap() : control.click();
      const { id, q, r } = await page.evaluate(() => {
        const state = window.__ZUSTAND_STORES__!.gameplay.getState();
        const id = state.ui.selectedUnitId!;
        return { id, ...state.session!.currentState.units[id].position };
      });
      if (phone) {
        await page.getByTestId('compact-focus').tap();
        await page
          .getByRole('region', { name: 'Team units' })
          .getByRole('button', { name: /Focus on Atlas/ })
          .tap();
      }
      await plotGroundRoute(
        page,
        phone ? 'touch' : 'mouse',
        `hex-${q}-${r - 2}`,
      );
      await press(page.getByTestId('compact-orders'));
      const run = page.getByTestId('budget-option-run');
      const warning = page.getByTestId('budget-check-run-0');
      await expect(run).toBeVisible();
      await expect(warning).toHaveCount(0);
      const heading = page.getByTestId('facing-picker-trigger');
      const turnRight = page.getByRole('button', {
        name: 'Turn right',
        exact: true,
      });
      if (phone) {
        await heading.tap();
        await turnRight.tap();
        await heading.tap();
      } else {
        // The keyboard turns there and back from the same heading bubble,
        // and the warning follows the heading both ways.
        await heading.focus();
        await page.keyboard.press('Enter');
        await expect(heading).toHaveAttribute('aria-expanded', 'true');
        await expect(heading).toHaveAccessibleName(/ N$/);
        await turnRight.press('Enter');
        await expect(heading).toHaveAccessibleName(/ NE$/);
        await expect(warning).toHaveCount(1);
        await page
          .getByRole('button', { name: 'Turn left', exact: true })
          .press('Space');
        await expect(heading).toHaveAccessibleName(/ N$/);
        await expect(warning).toHaveCount(0);
        await turnRight.click();
        await expect(heading).toHaveAccessibleName(/ NE$/);
        await heading.click();
        await expect(heading).toHaveAttribute('aria-expanded', 'false');
      }
      await expect(page.getByTestId('budget-option-walk')).toBeVisible();
      await expect(page.getByTestId('budget-checks-walk')).toHaveCount(0);
      await expect(warning).toHaveAttribute(
        'data-check-reason-code',
        'skidding',
      );
      const reasonCode = await warning.getAttribute('data-check-reason-code');
      await expect(warning).toContainText(`hex ${q},${r - 2}`);
      const tn = Number(await warning.getAttribute('data-check-target-number'));
      expect(tn).toBeGreaterThan(0);
      const triggered = () =>
        page.evaluate(
          (actor) =>
            window
              .__ZUSTAND_STORES__!.gameplay.getState()
              .session!.events.filter((event) => event.type === 'psr_triggered')
              .map((event) => event.payload)
              .filter((payload) => 'additionalModifier' in payload)
              .filter((payload) => payload.unitId === actor),
          id,
        );
      expect(await triggered()).toEqual([]);
      if (phone) await run.tap();
      else await run.click();
      await expect(run).toHaveAttribute('data-budget-selected', 'true');
      const marker = page.getByTestId('movement-check-marker');
      await expect(marker).toHaveAttribute('data-hex', `${q},${r - 2}`);
      await expect(marker).toHaveAccessibleName(
        await warning.locator('span:not([aria-hidden])').innerText(),
      );
      const total = page.getByTestId('waypoint-route-total');
      await expect(total).toHaveAttribute('data-route-total-mp', '3');
      await expect(total).toHaveAttribute('data-route-total-mode', 'run');
      const rollIcon = (await marker.locator('path').boundingBox())!;
      await expect(total.locator('rect,text')).toHaveCount(0);
      await expect(page.getByTestId('movement-lock-in-summary')).toContainText(
        'Run 3 of 5 MP',
      );
      await expect(
        page.locator('[data-waypoint-last="true"] [data-route-facing]'),
      ).toHaveCount(1);
      // Neither the marker nor its hex can be hidden behind the editor.
      const menu = (await page.getByTestId('compact-panel').boundingBox())!;
      if (phone) expect(rollIcon.x + rollIcon.width).toBeLessThan(menu.x);
      else expect(overlaps(rollIcon, menu)).toBe(false);
      await expect(marker).toBeInViewport({ ratio: 1 });
      const lock = page.getByTestId('movement-lock-in-btn');
      await expect(lock).toBeEnabled();
      // The first enabled frame must already look actionable. A global button
      // transition used to leave the disabled colours in place after a tap.
      const paint = await lock.evaluate((button) => {
        const style = getComputedStyle(button);
        const chip = document.createElement('span');
        chip.style.backgroundColor = 'var(--tactical-primary)';
        chip.style.color = 'var(--tactical-surface)';
        button.append(chip);
        const ref = getComputedStyle(chip);
        const result = {
          background: style.backgroundColor,
          expectedBackground: ref.backgroundColor,
          foreground: style.color,
          expectedForeground: ref.color,
          opacity: style.opacity,
          transition: style.transitionProperty,
        };
        chip.remove();
        return result;
      });
      expect.soft(paint.background).toBe(paint.expectedBackground);
      expect.soft(paint.foreground).toBe(paint.expectedForeground);
      expect.soft(paint.opacity).toBe('1');
      expect
        .soft(paint.transition)
        .not.toMatch(/(?:^|, )(?:all|opacity|color|background-color)(?:,|$)/);
      await page.screenshot({
        path: info.outputPath(phone ? 'paved-phone.png' : 'paved-desktop.png'),
      });
      if (phone) {
        // Foreground figures cover rear bases, including a selected rear unit.
        // The on-map controls must leave both friendly bases visible.
        const units = await page.evaluate(() => {
          const player = window
            .__ZUSTAND_STORES__!.gameplay.getState()
            .session!.units.filter((u) => u.side === 'player');
          const button = document
            .querySelector('[data-testid="compact-focus"]')!
            .parentElement!.getBoundingClientRect();
          return [
            ...document.querySelectorAll('[data-testid^="unit-token-"]'),
          ].flatMap((el) => {
            const unit = player.find(
              (u) => el.getAttribute('data-testid') === 'unit-token-' + u.id,
            );
            const box = el
              .querySelector('[data-testid="tabletop-mech-base"]')
              ?.getBoundingClientRect();
            if (!unit || !box) return [];
            return [
              {
                id: unit.id,
                y: box.top + box.height / 2,
                covered:
                  box.bottom > button.top &&
                  box.left < button.right &&
                  box.right > button.left,
              },
            ];
          });
        });
        expect(units).toHaveLength(2);
        expect(units.map((u) => u.covered)).toEqual([false, false]);
        expect(units[0].y).toBeLessThan(units[1].y);
      }
      // The roll stays one press away from the board until it is reviewed.
      const risk = page.getByTestId('movement-risk');
      await expect(risk).toHaveAttribute('aria-expanded', 'false');
      await expect(risk).toHaveAccessibleName('Review 1 piloting roll');
      if (phone) {
        const tint = await warning.evaluate((el) => getComputedStyle(el).color);
        const badge = await run.evaluate(
          (el) => getComputedStyle(el, '::after').backgroundColor,
        );
        expect.soft(badge).toBe(tint);
        expect
          .soft(await risk.evaluate((el) => getComputedStyle(el).color))
          .toBe(tint);
        const forecast = page
          .getByTestId('focused-movement-effects')
          .locator('[data-effect]:not([data-effect="route"]) svg');
        const sizes = await forecast.evaluateAll((icons) =>
          icons.map((icon) => icon.getBoundingClientRect().height),
        );
        expect(sizes).toHaveLength(3);
        expect.soft(new Set(sizes).size).toBe(1);
        expect.soft(Math.max(...sizes)).toBeLessThanOrEqual(16);
      }
      await expect(warning).toBeHidden();
      await press(risk);
      await expect(risk).toHaveAttribute('aria-expanded', 'true');
      await expect(warning).toBeVisible();
      await expect(lock).toBeEnabled();
      expect(await triggered()).toEqual([]);
      await page.screenshot({
        path: info.outputPath(
          phone ? 'paved-warning.png' : 'paved-desktop-warning.png',
        ),
      });
      await expect(warning).toBeInViewport({ ratio: 1, timeout: 3000 });
      await expect(lock).toBeInViewport({ ratio: 1 });
      const text = await warning.innerText();
      if (phone) await lock.tap();
      else await lock.click();
      await expect.poll(triggered).toHaveLength(1);
      const [actual] = await triggered();
      expect(actual.reasonCode).toBe(reasonCode);
      expect(text).toContain(actual.reason);
      expect(tn).toBe(actual.basePilotingSkill! + actual.additionalModifier);
      await expect(
        page.locator(
          '[data-testid="movement-arrow"][data-mode="run"][data-state="locked"][data-side="ally"]',
        ),
      ).toHaveCount(1);
    });
  });
}
