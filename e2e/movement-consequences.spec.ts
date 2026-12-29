import { expect, test, type Locator, type Page } from '@playwright/test';

import { showForce } from './helpers/battleRail';
import {
  beginPlayerMovement,
  completePhase,
  plotGroundRoute,
  readBattleDraft,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectNoOverlap } from './helpers/layout';
import {
  confirmFacing,
  compareTargets,
  expectClearBoard,
  showPad,
  showUnitActions,
} from './helpers/mobileBattle';
import {
  closeBattlePanel,
  expectBattleRoot,
  expectMovePrice,
  expectPanelClosed,
  leaveOrders,
  moveStep,
  openMovementKey,
  openOrders,
} from './helpers/sharedBattle';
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

const holdButton = (page: Page) =>
  page.getByTestId('compact-hold').getByRole('button', { name: /^Hold/ });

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
  const forces = page.getByTestId('compact-focus');
  await expect(forces).toHaveAccessibleName('Forces, team roster');
  await expect(forces.locator('[data-icon-name="force"]')).toBeVisible();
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
  const rail = panel.getByRole('region', { name: /phase activation rail/ });
  await expect(rail).toHaveAttribute('data-testid', 'tactical-turn-rail');
  await expect(rail).toBeVisible();
  await expect(rail.locator('button[aria-current="true"]')).toBeInViewport({
    ratio: 1,
  });
  for (const force of ['allied', 'opposing']) {
    await showForce(rail, force);
    const unit = rail
      .getByTestId(`rail-force-${force}-list`)
      .getByRole('button')
      .first();
    await expect(unit, force).toBeInViewport({ ratio: 1 });
    await unit.click({ trial: true, timeout: 2500 });
  }
  expect(await map.boundingBox()).toEqual(field);
  await status.click();
  await expectPanelClosed(page);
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

/** The drafted run keeps one forecast, its heading, both speeds, Undo and a
 * single commit on the board. Each takes the pointer, none covers another and
 * the commit sits in the corner as it does on a phone. */
async function checkEdgeOrder(page: Page) {
  const { width } = page.viewportSize()!;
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
  await expect(lock).toHaveCount(1);
  await expect(lock).toBeEnabled();
  await expect(moveStep(page)).toContainText(/Edit route and facing/i);
  const boxes: IBox[] = [];
  for (const control of [
    lock,
    page.getByTestId('undo-step'),
    page.getByTestId('budget-option-run'),
    page.getByTestId('budget-option-walk'),
    page.getByTestId('facing-picker-trigger'),
  ]) {
    await expect(control).toBeInViewport({ ratio: 1 });
    await control.click({ trial: true, timeout: 2500 });
    boxes.push((await control.boundingBox())!);
  }
  // A fine pointer may use the 40px target. Touch screens keep 44px.
  for (const box of boxes)
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
  for (const [i, own] of boxes.entries())
    for (const other of boxes.slice(i + 1))
      expect(overlaps(own, other), JSON.stringify({ own, other })).toBe(false);
  const [commit, ...edits] = boxes;
  expect(Math.abs(commit.x + commit.width - width)).toBeLessThanOrEqual(12);
  for (const edit of edits.slice(0, 3))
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
  const step = moveStep(page);
  const panel = page.getByTestId('compact-panel');
  await expect(composer).toBeAttached();
  await expect(step).toContainText(/plot or stay/i);
  // The postures stand on the board at once. There is no route to price yet.
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  await expect(page.getByTestId('posture-action-EVADE')).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByTestId('budget-option-walk')).toBeHidden();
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
  await expect(step).toContainText(/choose mode/i);
  await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
  // Atlas AS7-D: walk 3, run 5.
  for (const [gait, name, capacity] of [
    ['walk', 'Walk', 3],
    ['run', 'Run', 5],
  ] as const) {
    const option = page.getByTestId('budget-option-' + gait);
    await expect(option).toHaveAttribute('data-budget-evasion', /^\d+$/);
    await option.click();
    await expect(arrow).toHaveAttribute('data-mode', gait);
    const total = page.getByTestId('waypoint-route-total');
    await expect(total).toHaveAttribute('data-route-total-mode', gait);
    const spent = Number(await total.getAttribute('data-route-total-mp'));
    expect(spent).toBeGreaterThan(0);
    await expectMovePrice(page, name, spent, capacity);
  }
  // Escape cannot take the speeds off a wide board.
  await leaveOrders(page);
  // A wide board keeps the speeds below the open key. Closing the key
  // returns focus to the map button without changing the chosen gait.
  const run = page.getByTestId('budget-option-run');
  const key = await openMovementKey(page);
  await expect(run).toBeInViewport({ ratio: 1 });
  await expectNoOverlap(
    [
      { label: 'Map Key', locator: key },
      { label: 'Run', locator: run },
    ],
    'The map key leaves the selected speed clear',
  );
  await closeBattlePanel(page);
  await expect(page.getByTestId('compact-map')).toBeFocused();
  await expect(page.getByTestId('mp-legend')).toBeHidden();
  await expect(run).toBeVisible();
  await expect(run).toHaveAttribute('aria-pressed', 'true');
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
  await expect(step).toContainText(/plot or stay/i);
  await expect(page.getByTestId('movement-bands')).toBeVisible();
  await page.screenshot({ path: info.outputPath('locked-run.png') });
  // A wide screen keeps Hold on the board, where Lock In stands later.
  await holdButton(page).click();
  await expect(page.getByTestId('sp-advance-phase-button')).toBeEnabled();
  await expect(page.getByTestId('movement-bands')).toHaveCount(0);
  await expect(
    page.locator('[data-testid="movement-arrow"][data-state="locked"]'),
  ).not.toHaveCount(0);
});

/** The battle's edge tools. Each test looks them up on its own page. */
function edgeTools(page: Page) {
  const panel = page.getByTestId('compact-panel');
  const menu = page.getByTestId('compact-menu');
  const terrainTool = page.getByTestId('compact-terrain');
  const run = page.getByTestId('budget-option-run');
  const walk = page.getByTestId('budget-option-walk');
  return {
    panel,
    menu,
    terrainTool,
    run,
    walk,
  };
}

/** A wide skirmish with the player's Run drafted. */
async function draftWideRun(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWideSkirmish(page);
  await beginPlayerMovement(page);
  const { run } = edgeTools(page);
  await plotGroundRoute(page, 'mouse');
  await run.click();
  await expect(run).toHaveAttribute('aria-pressed', 'true');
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
    await closeBattlePanel(page);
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

test('compares both ground budgets in Orders and keeps one committable run on the edge of a wide screen @game', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWideSkirmish(page);
  await beginPlayerMovement(page);
  const { panel, run, walk } = edgeTools(page);
  await expect(run).toBeHidden();
  await plotGroundRoute(page, 'mouse');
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
  await checkEdgeOrder(page);
});

test('keeps Undo outside the pad under its left arrow and a wide Lock In under the pad @game', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWideSkirmish(page);
  await beginPlayerMovement(page);
  await showPad(page);
  const pad = page.getByTestId('facing-picker-overlay');
  const arrow = (name: string) =>
    pad.getByRole('button', { name, exact: true });
  const undo = page.getByTestId('undo-step');
  const lock = page.getByTestId('movement-lock-in-btn');
  const run = page.getByTestId('budget-option-run');
  const box = async (control: Locator) => (await control.boundingBox())!;
  const middle = ({ x, width }: IBox) => x + width / 2;
  // Nothing is drafted: there is nothing to take back, and Hold has the place
  // and the size of Lock In.
  await expect(undo).toHaveCount(0);
  await expect(holdButton(page)).toBeEnabled();
  const held = await box(lock);
  await arrow('Step forward').click();
  await run.click();
  await expect(lock).toHaveAccessibleName('Lock in movement at Run');
  expect(await box(lock)).toEqual(held);
  for (const [width, height] of [
    [1024, 700],
    [1280, 720],
    [1440, 900],
  ] as const) {
    const at = `at ${width}x${height}`;
    await page.setViewportSize({ width, height });
    await expectWideBattle(page);
    await expect(undo).toHaveAccessibleName('Undo last step');
    await expect(pad.getByTestId('undo-step')).toHaveCount(0);
    const [padBox, undoBox, lockBox, left, center, right] = [
      await box(pad),
      await box(undo),
      await box(lock),
      await box(arrow('Turn left')),
      await box(page.getByTestId('facing-picker-trigger')),
      await box(arrow('Turn right')),
    ];
    expect(undoBox.y, at).toBeGreaterThanOrEqual(padBox.y + padBox.height);
    expect(Math.abs(middle(undoBox) - middle(left)), at).toBeLessThanOrEqual(4);
    expect(lockBox.y, at).toBeGreaterThanOrEqual(padBox.y + padBox.height);
    expect(lockBox.width, at).toBeGreaterThanOrEqual(80);
    // Lock In runs from the middle column to the right one, beside Undo.
    expect(Math.abs(lockBox.x - center.x), at).toBeLessThanOrEqual(4);
    expect(
      Math.abs(lockBox.x + lockBox.width - right.x - right.width),
      at,
    ).toBeLessThanOrEqual(4);
    expect(Math.abs(undoBox.y - lockBox.y), at).toBeLessThanOrEqual(4);
    const parts = [
      { label: 'Directional pad', locator: pad },
      { label: 'Undo', locator: undo },
      { label: 'Lock In', locator: lock },
    ];
    const orders = page
      .getByTestId('compact-panel')
      .locator('[data-budget-mode], [data-posture-action]');
    await expect(orders).not.toHaveCount(0);
    for (const order of await orders.all())
      parts.push({
        label: (await order.getAttribute('data-testid'))!,
        locator: order,
      });
    for (const { locator } of parts.slice(1)) {
      await expect(locator).toBeInViewport({ ratio: 1 });
      if (await locator.isEnabled())
        await locator.click({ trial: true, timeout: 2500 });
    }
    await expectNoOverlap(parts, 'The orders of a move ' + at);
    await page.screenshot({ path: info.outputPath(`orders-${width}.png`) });
  }
  // Undo takes back the turn first and then the step, and then it is gone.
  const items = async () => (await readBattleDraft(page)).items;
  const walked = await items();
  await undo.click();
  expect(await items()).not.toEqual(walked);
  await expect.poll(async () => (await items()).length).toBe(0);
  await expect(undo).toHaveCount(0);
  await expect(holdButton(page)).toBeEnabled();
});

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
      'undo-step',
      'budget-option-walk',
      'budget-option-run',
      'posture-action-EVADE',
      'facing-picker-trigger',
      'zoom-in-btn',
      'zoom-out-btn',
      'reset-view-btn',
      'projection-rotate-left',
      'projection-rotate-right',
    ].map((id) => page.getByTestId(id)),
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
  // The rail and the orders of the move share the narrowest wide board.
  await page.setViewportSize({ width: 1024, height: 700 });
  await expectWideLayerRail(page, 'compact-lens');
  const orders = page
    .getByTestId('compact-panel')
    .locator('[data-budget-mode], [data-posture-action]');
  await expect(orders).not.toHaveCount(0);
  const parts = [{ label: 'Layer rail', locator: rail }];
  for (const id of [
    'facing-picker-overlay',
    'undo-step',
    'movement-lock-in-btn',
  ])
    parts.push({ label: id, locator: page.getByTestId(id) });
  for (const order of await orders.all()) {
    await expect(order).toBeInViewport({ ratio: 1 });
    parts.push({
      label: (await order.getAttribute('data-testid'))!,
      locator: order,
    });
  }
  await expectNoOverlap(parts, 'The pinned rail and the orders of a move');
  await page.screenshot({
    path: info.outputPath('rail-and-orders-1024.png'),
    animations: 'disabled',
  });
});

test('keeps wide desktop terrain layers readable across widths and shares their state with Terrain @game', async ({
  page,
}, info) => {
  const opening = await openWideOrder(page);
  const { map, normal } = opening;
  const { terrainTool } = edgeTools(page);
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
  await closeBattlePanel(page);
  await expectWideLayerRail(page, 'compact-lens');
  expect(await pressed()).toEqual(original);
  await expectOrderUntouched(page, opening);
});

test('keeps history, order tools and site navigation in the edge menus of a desktop battle @game', async ({
  page,
}, info) => {
  const opening = await openWideOrder(page);
  const { map, normal, mapNode, commitNode } = opening;
  const { panel, menu, run } = edgeTools(page);
  await layerTools(page).pinLayers();
  // History sits in the battle menu on every width.
  const log = page.getByTestId('event-log-toggle');
  await expect(log).toBeHidden();
  await menu.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
  await expect(
    panel.getByRole('button', { name: 'Objective', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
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
  await expectPanelClosed(page);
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
  await closeBattlePanel(page);
  await expect(menu).toBeFocused();
  // The speeds, their price and the postures are back with nothing to open.
  await expect(run).toHaveAttribute('aria-pressed', 'true');
  const spent = Number(
    await page
      .getByTestId('waypoint-route-total')
      .getAttribute('data-route-total-mp'),
  );
  await expectMovePrice(page, 'Run', spent, 5);
  const postures = panel
    .getByTestId('movement-posture-palette')
    .getByRole('button');
  await expect(postures).not.toHaveCount(0);
  for (const posture of await postures.all())
    await expect(posture).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('compact-orders')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('desktop-orders.png') });
  // The key to the map is with the other map tools.
  await openMovementKey(page);
  await closeBattlePanel(page);
  await expect(page.getByTestId('compact-map')).toBeFocused();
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
  // The phone folds all three map groups into a single visible menu.
  const menu = page.getByTestId('compact-menu');
  await expect(page.locator('[data-phone-battle]')).toBeVisible();
  await expect(page.getByTestId('compact-map')).toBeHidden();
  await expect(menu).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('compact-map')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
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
  await expectPanelClosed(page);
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
 */
test('a mouse moves, turns, passes, scrolls the weapon wheel, twists, aims on the map and fires once on a wide screen @game', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startWideSkirmish(page, WIDE, FIRING_LANCE);
  await beginPlayerMovement(page);
  const panel = page.getByTestId('compact-panel');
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
  await expect(moveStep(page)).toContainText(/choose mode/i);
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
  // A wide screen has room for the pad beside the speeds.
  await showPad(page);
  await expect(walk).toBeVisible();
  await page.getByRole('button', { name: 'Turn right', exact: true }).click();
  await expect(marker).not.toHaveAttribute('data-route-facing', facing);
  await expect(trigger).not.toHaveAccessibleName(headingName);
  await page.screenshot({ path: info.outputPath('wide-turning.png') });
  await page.getByRole('button', { name: 'Turn left', exact: true }).click();
  await expect(marker).toHaveAttribute('data-route-facing', facing);
  await expect(trigger).toHaveAccessibleName(headingName);
  await showPad(page, false);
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
  await expectPanelClosed(page);
  expect(
    await page.evaluate(
      (id) =>
        window.__ZUSTAND_STORES__!.gameplay.getState().session!.currentState
          .units[id].position,
      mover,
    ),
  ).toEqual({ q, r: r - 1 });
  // A wide screen holds each remaining unit from the board.
  await expect.poll(() => activeUnit(page)).not.toBe(mover);
  const hold = holdButton(page);
  for (let activation = 0; activation < 3; activation++) {
    await expect(hold).toBeEnabled();
    const actor = await activeUnit(page);
    await hold.click();
    await expect.poll(() => activeUnit(page)).not.toBe(actor);
  }
  await completePhase(page, 'Lock Movement');
  await expect(page.getByTestId('attack-intent-composer')).toBeVisible();
  await expectWideBattle(page);
  await expect(page.getByTestId('compact-orders')).toBeHidden();
  await expect(moveStep(page)).toHaveCount(0);
  await expect(panel).toBeHidden();
  await expect
    .poll(async () => (await readBattleDraft(page)).actor)
    .toBeTruthy();
  const shooter = await readBattleDraft(page);
  const palette = page.getByTestId('attack-weapon-palette');
  const fire = page.getByTestId('volley-fire-button');
  // Torso twist is a draft: left and back to straight leaves no trace.
  const twist = page.getByTestId('attack-twist-control');
  const left = page.getByTestId('twist-option-left');
  const straight = page.getByTestId('twist-option-none');
  await expect(twist.getByRole('radio')).toHaveCount(3);
  await page.screenshot({ path: info.outputPath('wide-shooting.png') });
  await expect(hold).toHaveCount(0);
  await expect(page.getByTestId('compact-pass')).toHaveCount(0);
  const holdFire = page.getByRole('button', { name: 'Hold Fire' });
  await holdFire.click({ trial: true });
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
  await confirmFacing(page);
  await expect(twist).toHaveCount(0);
  await expect(palette).toHaveAttribute('data-wheel-side', 'enemies');
  await expect(fire).toBeDisabled();
  const ranked = (await compareTargets(page)).locator('[data-target-unit]');
  await expect(ranked.first()).toHaveAccessibleName(
    /\d+ weapons? can reach \d+\+ \d+%$/,
  );
  const target = (await ranked.first().getAttribute('data-target-unit'))!;
  const skip = await holdFire.boundingBox();
  const commit = await fire.boundingBox();
  expect(skip).not.toBeNull();
  expect(commit).not.toBeNull();
  expect(overlaps(skip!, commit!)).toBe(false);
  await holdFire.click({ trial: true });
  // A mouse wheel over the menu never reaches the map underneath.
  const framing = await camera.getAttribute('viewBox');
  await ranked.first().hover();
  await page.mouse.wheel(0, 100);
  await page.mouse.wheel(0, -100);
  expect(await camera.getAttribute('viewBox')).toBe(framing);
  expect(await readBattleDraft(page)).toEqual(shooter);
  await page.screenshot({ path: info.outputPath('wide-wheel.png') });
  // Clicking the enemy miniature orders every weapon that reaches it.
  const reach = Number(await ranked.first().getAttribute('data-reach'));
  await page
    .getByTestId('unit-token-' + target)
    .getByTestId('tabletop-mech-model')
    .click();
  await expect
    .poll(async () =>
      (await readBattleDraft(page)).attack.assignments.map((a) => a.targetId),
    )
    .toEqual(Array.from({ length: reach }, () => target));
  await expect(page.getByTestId('attack-focused-target')).toHaveAttribute(
    'data-target-id',
    target,
  );
  await expect(fire).toHaveText(String(reach));
  await expect(hold).toHaveCount(0);
  await expect(holdFire).toHaveCount(0);
  await expect(page.getByTestId('compact-pass')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Undo last order' }),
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
    await openOrders(page);
    await page.getByTestId('budget-option-run').tap();
    await leaveOrders(page);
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
    await showPad(page);
    const left = page.getByRole('button', { name: 'Turn left', exact: true });
    const right = page.getByRole('button', { name: 'Turn right', exact: true });
    for (const control of [trigger, left, right, lock]) {
      const target = (await control.boundingBox())!;
      expect(Math.min(target.height, target.width)).toBeGreaterThanOrEqual(44);
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.tap({ trial: true });
    }
    await expectNoOverlap(
      [
        { label: 'Directional pad', locator: bubble },
        { label: 'Lock In', locator: lock },
      ],
      'The pad stays clear of the commit',
    );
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
        const aside = hex.coord.q - from.q;
        // Two hexes ahead, and the one beside the last.
        if (
          (aside === 0 && step >= 0 && step <= 2) ||
          (aside === 1 && step === 2)
        ) {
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
        `hex-${q + 1}-${r - 2}`,
      );
      if (phone) await press(page.getByTestId('compact-orders'));
      await openOrders(page);
      const run = page.getByTestId('budget-option-run');
      const warning = page.getByTestId('budget-check-run-0');
      await expect(run).toBeVisible();
      // The route turns once on pavement and then leaves that hex.
      await expect(warning).toHaveCount(1);
      if (!phone) {
        // Turning in the last hex, paved as well, adds no roll, and the
        // keyboard turns there and back from the same heading bubble.
        const heading = page.getByTestId('facing-picker-trigger');
        const arrival = (await heading.getAttribute('aria-label')) ?? '';
        await heading.focus();
        if ((await heading.getAttribute('aria-expanded')) !== 'true')
          await page.keyboard.press('Enter');
        await expect(heading).toHaveAttribute('aria-expanded', 'true');
        await page
          .getByRole('button', { name: 'Turn right', exact: true })
          .press('Enter');
        await expect(heading).not.toHaveAccessibleName(arrival);
        await expect(warning).toHaveCount(1);
        await expect(page.getByTestId('budget-check-run-1')).toHaveCount(0);
        await page
          .getByRole('button', { name: 'Turn left', exact: true })
          .press('Space');
        await expect(heading).toHaveAccessibleName(arrival);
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
      const [, turnHex] =
        /hex (-?\d+,-?\d+)/.exec(await warning.innerText()) ?? [];
      // The first hex or the one ahead, never the last.
      expect([`${q},${r}`, `${q},${r - 1}`]).toContain(turnHex);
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
      await press(run);
      await expect(run).toHaveAttribute('data-budget-selected', 'true');
      const marker = page.getByTestId('movement-check-marker');
      await expect(marker).toHaveAttribute('data-hex', turnHex);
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
      expect(overlaps(rollIcon, menu)).toBe(false);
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
      await expect(risk).toBeInViewport({ ratio: 1, timeout: 1800 });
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
        await expectClearBoard(page, 'Piloting roll required');
        await showUnitActions(page);
        const forecast = page
          .getByTestId('focused-movement-effects')
          .locator('[data-effect]:not([data-effect="route"]) svg');
        const sizes = await forecast.evaluateAll((icons) =>
          icons.map((icon) => icon.getBoundingClientRect().height),
        );
        expect(sizes).toHaveLength(3);
        expect.soft(new Set(sizes).size).toBe(1);
        expect.soft(Math.max(...sizes)).toBeLessThanOrEqual(16);
        expect(Math.min(...sizes)).toBeGreaterThan(0);
        await closeBattlePanel(page);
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
      if (phone) await expectClearBoard(page, 'Piloting roll open');
      await expect(warning).toBeInViewport({ ratio: 1, timeout: 3000 });
      await expect(lock).toBeInViewport({ ratio: 1 });
      const text = await warning.innerText();
      await press(lock);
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
