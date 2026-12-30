import { expect, test, type Locator, type Page } from '@playwright/test';

import {
  closeBattleRoster,
  showForce,
  expectReadableRoster,
  openBattleRoster,
} from './helpers/battleRail';
import { expectContentFits } from './helpers/compactLayout';
import { expectClearBoard } from './helpers/mobileBattle';
import {
  battleAdvance,
  battleMenu,
  battlePanel,
  battlePhase,
  closeBattlePanel,
  mapTools,
} from './helpers/sharedBattle';

const MOBILE_VIEWPORT = { width: 390, height: 844 } as const;
const SHORT_MOBILE_VIEWPORT = { width: 375, height: 667 } as const;
const ADVERSARIAL_MOBILE_VIEWPORT = { width: 320, height: 844 } as const;
/** The demo's stock Atlas, the only real allied unit on the board. */
const DEMO_PLAYER_UNIT = 'unit-player-1';
/** The demo's stock Hunchback. */
const DEMO_OPPONENT_UNIT = 'unit-opponent-1';
/** Edge controls every live battle shows before initiative is rolled. */
const EDGE_CONTROLS = [
  'compact-status',
  'compact-menu',
  'compact-focus',
] as const;

/**
 * The demo is a live battle at round 1 initiative. One board fills the
 * window; the turn order and the orders dock wait behind their triggers
 * instead of taking rows above and below the map.
 */
async function waitForGame(page: Page): Promise<void> {
  await page.goto('/gameplay/games/demo', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator('[data-battle-root]')).toBeVisible();
  await expect(battleAdvance(page)).toContainText('Roll Initiative');
  await expect(page.getByTestId('tactical-turn-rail')).toBeHidden();
  await expect(page.getByTestId('tactical-action-dock')).toBeHidden();
}

async function expectDistinctSideCounts(
  groups: readonly Locator[],
): Promise<void> {
  const boxes = await Promise.all(groups.map((g) => g.boundingBox()));
  for (const [index, box] of boxes.entries()) {
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    for (const other of boxes.slice(0, index)) {
      expect(
        box!.x >= other!.x + other!.width || box!.y >= other!.y + other!.height,
      ).toBe(true);
    }
    await groups[index].getByRole('button').scrollIntoViewIfNeeded();
    await expectCenterUnoccluded(groups[index].getByRole('button'));
  }
}

/**
 * The board is the whole window. No hint badge, dock or navigation row takes
 * space from it, the middle of the field is bare map, and nothing scrolls.
 */
async function expectReadableMapSurface(page: Page): Promise<void> {
  const map = page.getByTestId('hex-map-container');
  await expect
    .poll(async () => {
      const box = await map.boundingBox();
      return (
        box && { width: Math.round(box.width), height: Math.round(box.height) }
      );
    })
    .toEqual(page.viewportSize());
  await expect(page.getByTestId('hotkey-hint-badge')).toBeHidden();
  await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Mobile navigation' }),
  ).toBeHidden();
  await expect(battlePanel(page)).toBeHidden();
  const centre = await page.evaluate(() => {
    const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return {
      onMap: !!hit?.closest('[data-testid="hex-map-container"]'),
      onControl: !!hit?.closest('[data-testid="compact-controls"] button'),
    };
  });
  expect(centre).toEqual({ onMap: true, onControl: false });
}

async function seedBattleMorale(page: Page, longest = false): Promise<void> {
  await page.evaluate((full) => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay;
    const session = gameplay?.getState().session;
    if (!gameplay || !session) throw new Error('Expected gameplay session');
    gameplay.setState({
      session: {
        ...session,
        currentState: {
          ...session.currentState,
          battleMorale: {
            player: 'STEADY',
            opponent: full ? 'OVERWHELMING' : 'STEADY',
          },
        },
      },
    });
  }, longest);
}

/**
 * Every floating control is wholly on screen: the edge controls keep a 44px
 * touch target, take the pointer at their centre and never overlap, and the
 * camera buttons stay available from View. The page itself never scrolls.
 */
async function expectMobileChromeContained(page: Page): Promise<void> {
  const controls = page.getByTestId('compact-controls');
  await expect(controls).toBeVisible();
  for (const id of EDGE_CONTROLS) {
    const control = controls.getByTestId(id);
    await expect(control, id).toBeInViewport({ ratio: 1 });
    const box = await control.boundingBox();
    expect(
      Math.min(box?.width ?? 0, box?.height ?? 0),
      id,
    ).toBeGreaterThanOrEqual(44);
    await expectCenterUnoccluded(control);
  }
  const overlaps = await page.evaluate((ids) => {
    const found: string[] = [];
    const boxes = ids.map((id) => ({
      id,
      r: document
        .querySelector(`[data-testid="${id}"]`)!
        .getBoundingClientRect(),
    }));
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        if (
          a.r.left < b.r.right - 0.5 &&
          b.r.left < a.r.right - 0.5 &&
          a.r.top < b.r.bottom - 0.5 &&
          b.r.top < a.r.bottom - 0.5
        )
          found.push(a.id + ' overlaps ' + b.id);
    return found;
  }, EDGE_CONTROLS);
  expect(overlaps).toEqual([]);
  const lens = page.getByTestId('compact-lens');
  await expect(lens).toBeHidden();
  await expectClearBoard(page, 'Battle controls');
  await mapTools(page, 'View');
  await expectClearBoard(page, 'Camera');
  for (const id of ['zoom-in-btn', 'zoom-out-btn', 'reset-view-btn']) {
    const button = lens.getByTestId(id);
    await expect(button, id).toBeInViewport({ ratio: 1 });
    await expectCenterUnoccluded(button);
  }
  await closeBattlePanel(page);
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));
  expect(overflow.x).toBeLessThanOrEqual(1);
  expect(overflow.y).toBeLessThanOrEqual(1);
}

/**
 * The view switch and every overlay layer live in the three map tool groups.
 * Each group opens beside its trigger with its buttons fully on screen.
 */
async function expectOverlayControlsReachable(page: Page): Promise<void> {
  const groups = [
    ['View', ['projection-tabletop', 'projection-toggle']],
    [
      'Terrain',
      [
        'overlay-toggle-movement',
        'overlay-toggle-elevation',
        'overlay-toggle-cover',
      ],
    ],
    ['Targeting', ['overlay-toggle-arcs', 'overlay-toggle-los']],
  ] as const;
  for (const [section, ids] of groups) {
    const tools = await mapTools(page, section);
    for (const testId of ids) {
      const control = tools.getByTestId(testId);
      await expect(control, testId).toBeInViewport({ ratio: 1 });
      await expectCenterUnoccluded(control);
      await expect(control).toHaveAccessibleName(/.+/);
    }
    // A group shows only its own tools.
    const others = groups.flatMap(([name, list]) =>
      name === section ? [] : [...list],
    );
    for (const testId of others)
      await expect(tools.getByTestId(testId), testId).toBeHidden();
  }
  await closeBattlePanel(page);
}

/**
 * The phase bar carries the round and the stage without clipping either.
 * The camera turns stay on the map, and the optional
 * overview stays small and clear of every unit label.
 */
async function expectNarrowRailAndOverview(page: Page): Promise<void> {
  const pill = battlePhase(page);
  await expect(pill.getByTestId('turn-number')).toHaveText('Round 1');
  await expect(pill.getByTestId('phase-name')).toHaveText('Initiative');
  for (const id of ['turn-number', 'phase-name']) {
    const label = pill.getByTestId(id);
    await expect(label).toBeInViewport({ ratio: 1 });
    await expectCenterUnoccluded(label);
    expect(
      await label.evaluate((el) => el.scrollWidth - el.clientWidth),
      id,
    ).toBeLessThanOrEqual(1);
  }
  expect(
    await pill.evaluate((el) => el.scrollWidth - el.clientWidth),
    'phase bar',
  ).toBeLessThanOrEqual(1);
  // The pill and the tool column share the top edge without touching.
  const left = await pill.boundingBox();
  const right = await battleMenu(page).boundingBox();
  if (!left || !right) throw new Error('Expected a measured phase bar');
  expect(left.x + left.width).toBeLessThanOrEqual(right.x + 1);
  for (const id of ['projection-rotate-left', 'projection-rotate-right']) {
    const button = page.getByTestId(id);
    await expect(button).toBeInViewport({ ratio: 1 });
    await expectCenterUnoccluded(button);
  }

  // The overview is off until asked for. Turn it on from the View tools.
  const viewport = page.getByTestId('map-viewport-sizer');
  const before = await viewport.getAttribute('viewBox');
  expect(before).toBeTruthy();
  const minimap = page.getByTestId('minimap-svg');
  await expect(minimap).toBeHidden();
  const tools = await mapTools(page, 'View');
  const show = tools.getByRole('button', { name: 'Show minimap', exact: true });
  await expect(show).toHaveAttribute('aria-pressed', 'false');
  await show.click();
  await expect(
    tools.getByRole('button', { name: 'Hide minimap', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await closeBattlePanel(page);
  await expect(minimap).toBeVisible();
  const map = await page.getByTestId('hex-map-container').boundingBox();
  if (!map) throw new Error('Expected a measured map');
  await expect
    .poll(async () => {
      const box = await minimap.boundingBox();
      return (
        !!box &&
        box.width <= map.width * 0.35 + 1 &&
        box.height <= map.height / 2 + 1
      );
    })
    .toBe(true);
  const overview = await minimap.boundingBox();
  if (!overview) throw new Error('Expected a measured overview');
  const labels = page.getByTestId('tabletop-label');
  await expect(labels).toHaveCount(2);
  for (const name of ['Hunchback', 'Atlas']) {
    await expect(
      labels.locator('text').filter({ hasText: name }),
    ).toBeInViewport({ ratio: 1 });
  }
  const covered = await labels.evaluateAll(
    (plates, box) =>
      plates
        .filter((p) => {
          const label = p.querySelector('rect')?.getBoundingClientRect();
          return (
            label &&
            label.left < box.x + box.width &&
            label.right > box.x &&
            label.top < box.y + box.height &&
            label.bottom > box.y
          );
        })
        .map((p) => p.getAttribute('data-unit-id')),
    overview,
  );
  expect(covered).toEqual([]);
  expect(await viewport.getAttribute('viewBox')).toEqual(before);
  await page.screenshot({ path: test.info().outputPath('minimap-320.png') });
}

async function seedForceLists(page: Page, extraPerSide = 11): Promise<void> {
  await page.evaluate((extra) => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay;
    const session = gameplay?.getState().session;
    if (!gameplay || !session) {
      throw new Error('Expected the demo gameplay session');
    }

    const playerUnit = session.units.find((unit) => unit.side === 'player');
    const opponentUnit = session.units.find((unit) => unit.side === 'opponent');
    if (!playerUnit || !opponentUnit) {
      throw new Error('Expected player and opponent unit templates');
    }
    const playerState = session.currentState.units[playerUnit.id];
    const opponentState = session.currentState.units[opponentUnit.id];
    if (!playerState || !opponentState) {
      throw new Error('Expected player and opponent state templates');
    }

    // Keep the stress roster playable. Each side occupies its own half of
    // the demo map, leaving the original two units on their starting hexes.
    const occupied = new Set(
      Object.values(session.currentState.units).map(
        ({ position: { q, r } }) => `${q},${r}`,
      ),
    );
    const slots = [
      [-5, 0],
      [-5, 3],
      [-4, 1],
      [-4, 4],
      [-3, -1],
      [-3, 2],
      [-2, -3],
      [-2, 3],
      [-1, -2],
      [-1, 1],
      [-1, 4],
      [-2, 0],
      [-2, 1],
    ].filter(
      ([q, r]) => !occupied.has(`${q},${r}`) && !occupied.has(`${-q},${-r}`),
    );
    if (slots.length < extra)
      throw new Error('Not enough free pairs of starting hexes');
    const callsigns = [
      'Wolverine WVR-6R',
      'Jasper',
      'Wolverine WVR-6R',
      'Frost',
      'Thunderbolt TDR-5S',
      'Wendigo (Prime)',
      'Wendigo-VP A',
      'BattleMaster BLR-1G',
      'Dawn',
      'Pine',
      'Gale',
      'Flint',
      'Reed',
      'Amber',
      'Brook',
      'Lark',
      'Iris',
      'Grove',
      'Sage',
      'Dune',
      'Aster',
      'Peak',
    ];
    const extraUnits = callsigns.slice(0, extra * 2).map((name, index) => {
      const template = index % 2 === 0 ? playerUnit : opponentUnit;
      return {
        ...structuredClone(template),
        id: `reserve-${template.side}-${index}`,
        name,
      };
    });
    const extraStates = Object.fromEntries(
      extraUnits.map((unit, index) => {
        const template = unit.side === 'player' ? playerState : opponentState;
        const sign = unit.side === 'player' ? 1 : -1;
        const [q, r] = slots[Math.floor(index / 2)];
        return [
          unit.id,
          {
            ...structuredClone(template),
            id: unit.id,
            position: { q: q * sign, r: r * sign },
          },
        ];
      }),
    );
    const positions = Object.values({
      ...session.currentState.units,
      ...extraStates,
    }).map(({ position: { q, r } }) => `${q},${r}`);
    if (new Set(positions).size !== positions.length)
      throw new Error('Roster has a shared starting hex');

    gameplay.setState({
      session: {
        ...session,
        units: [...session.units, ...extraUnits],
        currentState: {
          ...session.currentState,
          units: { ...session.currentState.units, ...extraStates },
        },
      },
    });
  }, extraPerSide);
}

const railCells = (page: Page, side: string) =>
  page
    .getByTestId(`rail-force-${side}-list`)
    .locator('button[data-testid^="rail-unit-"]');

/** Selection and activation marks of every cell, in roster order. */
const railMarks = (page: Page) =>
  page
    .getByTestId('tactical-turn-rail')
    .locator('button[data-testid^="rail-unit-"]')
    .evaluateAll((buttons) =>
      buttons.map(
        (button) =>
          button.getAttribute('data-testid') +
          ':' +
          button.getAttribute('aria-pressed') +
          ':' +
          button.getAttribute('aria-current'),
      ),
    );

/**
 * A long roster scrolls as one list inside the turn-order panel. The force
 * lists no longer scroll sideways, so there is no hidden column, no edge
 * count and no swipe hint: the last unit is reached by scrolling down.
 * Expects the turn order to be open.
 */
async function expectRosterScrollsAsOne(page: Page): Promise<void> {
  const panel = battlePanel(page);
  await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
  await expect(panel).toBeInViewport({ ratio: 1 });
  const rail = page.getByTestId('tactical-turn-rail');
  for (const side of ['allied', 'opposing']) {
    const list = await showForce(rail, side);
    await expect(list).toHaveAccessibleName(/ Force$/);
    const sideways = await list.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    );
    expect(sideways, side).toBeLessThanOrEqual(1);
  }
  await expect(
    rail.locator('[data-testid$="-more-after"], [data-testid$="-more-before"]'),
  ).toHaveCount(0);
  await expect(rail.locator('[data-under-cue="true"]')).toHaveCount(0);
  await expect(page.getByText(/Swipe/)).toHaveCount(0);

  await showForce(rail, 'allied');
  const marks = await railMarks(page);
  const first = railCells(page, 'allied').first();
  const last = railCells(page, 'allied').last();
  await first.scrollIntoViewIfNeeded();
  await expect(first).toBeInViewport({ ratio: 1 });
  // The roster is taller than its panel, so the far end starts out clipped.
  await expect(last).not.toBeInViewport();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expectCenterUnoccluded(last);
  await expect(first).not.toBeInViewport();
  // Scrolling moved only the panel: the page and the board stayed put.
  expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([
    0, 0,
  ]);
  await expect(panel).toBeInViewport({ ratio: 1 });
  await first.scrollIntoViewIfNeeded();
  await expect(first).toBeInViewport({ ratio: 1 });
  await expectCenterUnoccluded(first);
  // Reading the roster selected and activated nothing.
  expect(await railMarks(page)).toEqual(marks);
}

/**
 * With the turn order closed the phase command is on the board, fully in
 * view and ready for a tap. The battle owns the window, so no navigation
 * dock sits beneath it and the camera reset stays in reach.
 */
async function expectMobileCommandFraming(page: Page): Promise<void> {
  await expectReadableMapSurface(page);
  const phaseCommand = battleAdvance(page);
  await expect(phaseCommand).toBeInViewport({ ratio: 1 });
  await expect(phaseCommand).toBeEnabled();
  await expectCenterUnoccluded(phaseCommand);
  await expect(page.getByTestId('tactical-action-dock')).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  const reset = page.getByTestId('reset-view-btn');
  await expect(reset).toBeHidden();
  await mapTools(page, 'View');
  await expect(reset).toBeInViewport({ ratio: 1 });
  await expectCenterUnoccluded(reset);
  await closeBattlePanel(page);
  await expectCenterUnoccluded(phaseCommand);
}

async function expectCenterUnoccluded(locator: Locator): Promise<void> {
  const isUnoccluded = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return hit !== null && (hit === element || element.contains(hit));
  });
  expect(isUnoccluded).toBe(true);
}

async function removeOpponentSideMetadata(page: Page): Promise<void> {
  await page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay;
    const session = gameplay?.getState().session;
    if (!gameplay || !session) {
      throw new Error('Expected the demo gameplay session');
    }

    const mutatedSession = structuredClone(session);
    const opponent = mutatedSession.units.find(
      (gameUnit) => gameUnit.side === 'opponent',
    );
    if (!opponent) {
      throw new Error('Expected an opponent unit');
    }
    const opponentState = mutatedSession.currentState.units[opponent.id];
    if (!opponentState) {
      throw new Error('Expected opponent unit state');
    }

    Reflect.deleteProperty(opponent, 'side');
    Reflect.deleteProperty(opponentState, 'side');
    gameplay.setState({ session: mutatedSession });
  });
}

test.describe('combat turn rail narrow framing @game @combat', () => {
  test('contains mobile chrome and preserves the battlefield at 320px', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(ADVERSARIAL_MOBILE_VIEWPORT);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitForGame(page);
    await expect(page.getByTestId('compact-battle')).toBeVisible();
    await seedBattleMorale(page);

    await expectMobileChromeContained(page);
    await expectReadableMapSurface(page);
    await expectOverlayControlsReachable(page);

    // The two steady sides use only their counts.
    const { panel } = await openBattleRoster(page);
    await expect(panel.locator('[data-force-heading]')).toHaveCount(2);
    await expect(panel.getByRole('meter')).toHaveCount(0);
    await closeBattleRoster(page);

    // The view switch steps Tabletop, top-down, isometric from the View tools.
    const layer = page.getByTestId('map-projection-layer');
    await expect(layer).toHaveAttribute('data-projection-mode', 'tabletop');
    const tools = await mapTools(page, 'View');
    const projectionToggle = tools.getByTestId('projection-toggle');
    await expectCenterUnoccluded(projectionToggle);
    await projectionToggle.click();
    await expect(layer).toHaveAttribute('data-projection-mode', 'topDown');
    await expect(projectionToggle).toHaveAttribute('aria-pressed', 'false');
    await projectionToggle.click();
    await expect(layer).toHaveAttribute('data-projection-mode', 'isometric2d');
    await expect(projectionToggle).toHaveAttribute('aria-pressed', 'true');
    await closeBattlePanel(page);
    await expectMobileChromeContained(page);
    for (const id of ['projection-rotate-left', 'projection-rotate-right']) {
      const turn = page.getByTestId(id);
      await expect(turn).toBeInViewport({ ratio: 1 });
      await expectCenterUnoccluded(turn);
    }
    // Back on the Tabletop the overview and labels share the board.
    await (
      await mapTools(page, 'View')
    )
      .getByTestId('projection-tabletop')
      .click();
    await expect(layer).toHaveAttribute('data-projection-mode', 'tabletop');
    await closeBattlePanel(page);
    await expectNarrowRailAndOverview(page);
    // Ordinary phones keep a wider edge, which moves the phase bar down.
    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ ...ADVERSARIAL_MOBILE_VIEWPORT, width });
      await expect(page.getByTestId('minimap-svg')).toBeVisible();
    }
    await page.setViewportSize(ADVERSARIAL_MOBILE_VIEWPORT);
    await expectMobileCommandFraming(page);
  });

  test('offers two or three side counts in the turn order above a reachable phase command', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(MOBILE_VIEWPORT);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitForGame(page);
    await expectMobileCommandFraming(page);

    // The duel has one unit behind each side count.
    await openBattleRoster(page);
    await expectDistinctSideCounts([
      page.getByTestId('rail-force-allied'),
      page.getByTestId('rail-force-opposing'),
    ]);
    await showForce(battlePanel(page), 'allied');
    await expect(railCells(page, 'allied')).toHaveCount(1);
    await showForce(battlePanel(page), 'opposing');
    await expect(railCells(page, 'opposing')).toHaveCount(1);
    await expect(page.getByTestId('rail-force-unassigned')).toHaveCount(0);
    await expect(page.getByText(/Swipe/)).toHaveCount(0);
    // The phase and round share the bar, never in a second header row.
    await expect(
      battlePanel(page).getByTestId('rail-header-status'),
    ).toHaveCount(0);
    await expect(battlePanel(page).getByRole('heading')).toHaveCount(0);
    await expectReadableRoster(page);
    await closeBattleRoster(page);

    await seedForceLists(page);
    const { rail } = await openBattleRoster(page);
    await expect(rail.locator('[data-force-heading] button')).toHaveCount(2);
    for (const side of ['allied', 'opposing']) {
      await showForce(rail, side);
      await expect(railCells(page, side)).toHaveCount(12);
    }
    await expectRosterScrollsAsOne(page);
    await closeBattleRoster(page);
    await expectMobileCommandFraming(page);

    await removeOpponentSideMetadata(page);

    await openBattleRoster(page);
    await showForce(rail, 'opposing');
    await expect(railCells(page, 'opposing')).toHaveCount(11);
    await showForce(rail, 'unassigned');
    const unassigned = page.getByTestId('rail-force-unassigned');
    await expect(unassigned).toHaveCount(1);
    await expect(
      page.getByTestId('rail-force-unassigned-list'),
    ).toHaveAccessibleName(/Unassigned/);
    const stray = railCells(page, 'unassigned');
    await expect(stray).toHaveCount(1);
    await expect(stray).toHaveAttribute(
      'data-testid',
      `rail-unit-${DEMO_OPPONENT_UNIT}`,
    );
    await expect(stray).toHaveAttribute('data-force-tone', 'unassigned');
    await expectDistinctSideCounts([
      page.getByTestId('rail-force-allied'),
      page.getByTestId('rail-force-opposing'),
      unassigned,
    ]);
    await stray.scrollIntoViewIfNeeded();
    await expect(stray).toBeInViewport({ ratio: 1 });
    await expectCenterUnoccluded(stray);
    await closeBattleRoster(page);
    await expectMobileCommandFraming(page);
  });

  test('keeps the map and phase command reachable on a short viewport', async ({
    page,
  }) => {
    await page.setViewportSize(SHORT_MOBILE_VIEWPORT);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await waitForGame(page);

    await expect(page.getByTestId('hex-map-container')).toBeVisible();
    await expectReadableMapSurface(page);
    await expectMobileChromeContained(page);

    // The phase command needs no scrolling on a short screen, and the turn
    // order opens and closes without moving it.
    const phaseCommand = battleAdvance(page);
    await expect(phaseCommand).toBeInViewport({ ratio: 1 });
    await expectCenterUnoccluded(phaseCommand);
    const before = await phaseCommand.boundingBox();
    const { panel } = await openBattleRoster(page);
    await expect(panel).toBeInViewport({ ratio: 1 });
    const [panelBox, commandBox] = await Promise.all([
      panel.boundingBox(),
      phaseCommand.boundingBox(),
    ]);
    expect(panelBox).not.toBeNull();
    expect(commandBox).toEqual(before);
    if (!panelBox || !commandBox) {
      throw new Error('Expected turn order and phase command boxes');
    }
    // The open turn order stops above the phase command.
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(commandBox.y);
    await closeBattleRoster(page);
    await expectMobileCommandFraming(page);
  });
});

for (const viewport of [
  { width: 320, height: 568 },
  { width: 1440, height: 900 },
]) {
  test(`opponent inspector signs respect intel at ${viewport.width}px @game`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(viewport);
    await waitForGame(page);

    // Simulate only the two conditions in the live demo. Use its normal
    // roster and inspector, which grant rough intel on the other side.
    await page.evaluate((id) => {
      const gameplay = window.__ZUSTAND_STORES__!.gameplay;
      const session = gameplay.getState().session!;
      const state = session.currentState;
      const unit = state.units[id];
      if (unit?.side !== 'opponent') throw new Error('Missing demo opponent');
      gameplay.setState({
        session: {
          ...session,
          currentState: {
            ...state,
            units: {
              ...state.units,
              [id]: { ...unit, prone: true, shutdown: true },
            },
          },
        },
      });
    }, DEMO_OPPONENT_UNIT);
    const { panel, rail } = await openBattleRoster(page);
    const opponents = await showForce(rail, 'opposing');
    await opponents.getByTestId(`rail-unit-${DEMO_OPPONENT_UNIT}`).click();
    await expect(panel).toHaveAttribute('data-battle-panel', 'unit');
    const target = page.getByTestId('inspector-target');
    const signs = target.getByTestId('inspector-status-flags');
    await expect(target.getByText('Rough intel')).toBeVisible();
    await expect(signs).toHaveText('Prone');
    await expect(signs.locator('[data-icon-name="go-prone"]')).toBeInViewport({
      ratio: 1,
    });
    await expect(target.getByText('Shutdown')).toHaveCount(0);
    await expect(target.locator('[data-icon-name="power"]')).toHaveCount(0);
    await expectContentFits(target);
    if (viewport.width === 320)
      await expectClearBoard(page, 'Opponent inspector');
    await page.screenshot({
      path: info.outputPath(`opponent-simulated-rough-${viewport.width}.png`),
      animations: 'disabled',
    });

    // Exact intel is only available in the synthetic inspector harness.
    // Never widen what a player on the live board can see.
    await page.goto(
      '/e2e/intel-tier-projection?tier=exact&status=prone-shutdown',
    );
    await expect(page.getByTestId('intel-simulated-opponent')).toBeVisible();
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    await expect(signs.getByText('Prone')).toBeInViewport({ ratio: 1 });
    await expect(signs.getByText('Shutdown')).toBeInViewport({ ratio: 1 });
    await expect(signs.locator('[data-icon-name="go-prone"]')).toBeVisible();
    await expect(signs.locator('[data-icon-name="power"]')).toBeVisible();
    await expectContentFits(target);
    await page.screenshot({
      path: info.outputPath(`opponent-simulated-exact-${viewport.width}.png`),
      animations: 'disabled',
    });
  });
}

test('turn order and wordmark stay on screen at every width @game', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 800 });
  await waitForGame(page);
  await seedBattleMorale(page, true);
  await seedForceLists(page);

  // A live battle hides site navigation. A wide window can bring it back
  // from the Battle menu without replacing the board.
  await expect(page.getByTestId('app-top-bar')).toHaveCount(0);
  await battleMenu(page).click();
  const navigation = page.getByTestId('battle-layout-toggle');
  await expect(navigation).toHaveAccessibleName('Show site navigation');
  await expect(navigation).toHaveAttribute('aria-pressed', 'false');
  await navigation.click();
  await expect(navigation).toHaveAttribute('aria-pressed', 'true');
  await closeBattlePanel(page);
  const brand = page
    .getByTestId('app-top-bar')
    .getByRole('link', { name: 'MekStation', exact: true });
  await expect(brand).toBeVisible();
  await expect(brand).toHaveAttribute('href', '/');
  await expect(brand.locator('img')).toBeVisible();
  await expect(brand.locator('img')).toHaveCSS('width', '40px');
  await expect(brand.getByTestId('mekstation-wordmark')).toBeVisible();
  await expect(brand).toBeInViewport({ ratio: 1 });
  expect((await brand.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  for (const width of [1440, 1280, 1024, 1018, 768, 390, 320]) {
    const wide = width >= 1024;
    await page.setViewportSize({ width, height: width > 1100 ? 800 : 844 });
    await expect(
      page.getByTestId(wide ? 'desktop-battle' : 'compact-battle'),
    ).toBeVisible();
    // Only a wide window has room for site navigation beside the battle.
    await expect(page.getByTestId('app-top-bar')).toHaveCount(wide ? 1 : 0);
    await expect(page.getByTestId('tactical-turn-rail')).toBeHidden();
    await expectCenterUnoccluded(battleAdvance(page));

    const { panel, rail } = await openBattleRoster(page);
    await showForce(rail, 'opposing');
    await expect(panel).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByTestId('morale-level-opponent'),
    ).toHaveAccessibleName(/Overwhelming/);
    // Only the non-steady side needs an extra line.
    await expect(panel.getByRole('meter')).toHaveCount(1);
    expect(
      (await panel.getByRole('meter').boundingBox())?.height,
    ).toBeLessThanOrEqual(28);
    await page.getByTestId('morale-level-opponent').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('morale-level-opponent')).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({
      path: info.outputPath('turn-order-' + width + '.png'),
    });
    const problems = await page.evaluate(() => {
      const errors: string[] = [];
      for (const key of [
        'app-top-bar',
        'compact-status',
        'compact-panel',
        'tactical-turn-rail',
        'rail-force-allied',
        'rail-force-opposing',
        'morale-row-player',
        'morale-row-opponent',
        'rail-token-strip',
        'phase-name',
        'turn-number',
      ]) {
        const node = document.querySelector<HTMLElement>(
          '[data-testid="' + key + '"]',
        );
        if (!node || node.clientWidth === 0) continue;
        const rect = node.getBoundingClientRect();
        if (
          rect.left < -1 ||
          rect.right > innerWidth + 1 ||
          node.scrollWidth > node.clientWidth + 1
        )
          errors.push(
            key +
              ' ' +
              node.scrollWidth +
              ' in ' +
              node.clientWidth +
              ' at ' +
              Math.round(rect.left) +
              '..' +
              Math.round(rect.right),
          );
      }
      // The turn order is one column: no force list scrolls sideways.
      for (const el of document.querySelectorAll<HTMLElement>(
        '[data-testid^="rail-force-"][role="list"]',
      )) {
        if (el.scrollWidth > el.clientWidth + 1)
          errors.push('list width ' + el.scrollWidth + ' in ' + el.clientWidth);
        const frame = el.getBoundingClientRect();
        for (const item of el.querySelectorAll('[role="listitem"]')) {
          const row = item.getBoundingClientRect();
          if (row.bottom <= frame.top + 1 || row.top >= frame.bottom - 1)
            continue;
          if (row.top < frame.top - 1 || row.bottom > frame.bottom + 1)
            errors.push('partial turn row ' + item.textContent);
        }
        if (
          el.scrollHeight > el.clientHeight + 1 &&
          !el.previousElementSibling?.matches(
            '[data-wheel-rim][data-scrolling]',
          )
        )
          errors.push('turn list has no scroll indicator');
      }
      // Closed absolute dropdown panels can extend the header's scrollHeight.
      // Inspect the actual controls, leaving room for menus to open below.
      const top = document.querySelector<HTMLElement>(
        '[data-testid="app-top-bar"]',
      );
      if (!top) return errors;
      const bounds = top.getBoundingClientRect();
      for (const el of top.querySelectorAll('a,button')) {
        const rect = el.getBoundingClientRect();
        if (
          !rect.width ||
          el.closest('[aria-hidden="true"],[inert]') ||
          getComputedStyle(el).visibility === 'hidden'
        )
          continue;
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        if (
          hit &&
          el.contains(hit) &&
          (rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1)
        )
          errors.push('control outside header ' + el.textContent);
      }
      return errors;
    });
    expect.soft(problems, 'width ' + width).toEqual([]);
    await expectReadableRoster(page);
    if (wide) await expectCenterUnoccluded(brand);
    await closeBattleRoster(page);
    await expectCenterUnoccluded(battleAdvance(page));
  }
});

test.describe('touch battle header', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 667 } });
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('fits three touch cells per side on a landscape tablet @game', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await waitForGame(page);
    await seedBattleMorale(page, true);
    await seedForceLists(page, 2);
    await battlePhase(page).tap();
    const panel = battlePanel(page);
    await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
    await expect(panel).toBeInViewport({ ratio: 1 });
    await showForce(panel, 'allied');
    await page.screenshot({ path: info.outputPath('tablet-turn-order.png') });
    await expectReadableRoster(page);
    for (const side of ['allied', 'opposing']) {
      const list = await showForce(panel, side);
      const cells = list.getByRole('button');
      await expect(cells).toHaveCount(3);
      expect
        .soft(await list.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
      // A small roster needs no scrolling: every cell is a full touch target.
      for (const cell of await cells.all()) {
        const box = await cell.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect(box?.width).toBeGreaterThanOrEqual(44);
        await expect(cell).toBeInViewport({ ratio: 1, timeout: 1500 });
        await expectCenterUnoccluded(cell);
      }
    }
    // The phase bar that opened the turn order also closes it.
    await battlePhase(page).tap();
    await expect(panel).toBeHidden();
    await expect(battlePhase(page)).toBeFocused();
  });

  test('separates duplicate allies by a visible and spoken number on a narrow phone @game', async ({
    page,
  }) => {
    await page.setViewportSize(ADVERSARIAL_MOBILE_VIEWPORT);
    await waitForGame(page);
    await seedForceLists(page, 2);
    await seedBattleMorale(page, true);
    await battlePhase(page).tap();
    await expect(battlePanel(page)).toHaveAttribute(
      'data-battle-panel',
      'roster',
    );
    await showForce(battlePanel(page), 'allied');
    for (const [index, ordinal] of [
      [0, '1'],
      [2, '2'],
    ] as const) {
      const id = 'rail-unit-reserve-player-' + index;
      const unit = page.getByTestId(id);
      await unit.scrollIntoViewIfNeeded();
      const suffix = page.getByTestId(id + '-label-suffix');
      await expect(suffix).toHaveText(ordinal);
      await expect(suffix).toBeInViewport({ ratio: 1 });
      const contained = await suffix.evaluate((el) => {
        const cell = el.closest('button')!.getBoundingClientRect();
        const mark = el.getBoundingClientRect();
        return (
          mark.left >= cell.left && mark.right <= cell.right && mark.width > 0
        );
      });
      expect(contained).toBe(true);
      await expect(unit).toHaveAccessibleName(
        new RegExp('Wolverine ' + ordinal + '.*Wolverine WVR-6R'),
      );
    }
    await expectReadableRoster(page);
    await battlePhase(page).tap();
    await expect(battlePanel(page)).toBeHidden();
    await expectMobileChromeContained(page);
  });

  test('keeps touch targets usable in a roster longer than its panel @game', async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await waitForGame(page);
    await seedForceLists(page);
    await seedBattleMorale(page, true);
    const root = page.getByTestId('compact-battle');
    await expect(root).not.toHaveAttribute('data-focus-unit', /.+/);
    await battlePhase(page).tap();
    await showForce(battlePanel(page), 'allied');
    await expectRosterScrollsAsOne(page);

    // The far end of the allied list is still a full, tappable target.
    const lastAlly = railCells(page, 'allied').last();
    await lastAlly.scrollIntoViewIfNeeded();
    await expect(lastAlly).toBeInViewport({ ratio: 1 });
    const box = await lastAlly.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    await lastAlly.tap({ trial: true });
    await page.screenshot({ path: info.outputPath('touch-roster.png') });
    await expectTabRevealsWithoutSelecting(page);

    // Tapping an ally points the camera at it and puts the list away. It is
    // a view choice: the battle stays at initiative with nothing ordered.
    const atlas = page.getByTestId(`rail-unit-${DEMO_PLAYER_UNIT}`);
    await atlas.scrollIntoViewIfNeeded();
    await atlas.tap();
    await expect(root).toHaveAttribute('data-focus-unit', DEMO_PLAYER_UNIT);
    await expect(battlePanel(page)).toBeHidden();
    await expect(page.getByTestId('compact-focus')).toHaveAttribute(
      'data-camera-focused',
      'true',
    );
    await expect(battleAdvance(page)).toContainText('Roll Initiative');
    await expectMobileChromeContained(page);
  });
});

/**
 * Keyboard: Tab walks every allied cell in order. Focus scrolling inside the
 * panel brings each one fully into view with a visible ring that stays inside
 * the panel, and moving focus selects nothing. Expects the turn order open.
 */
async function expectTabRevealsWithoutSelecting(page: Page): Promise<void> {
  const cells = railCells(page, 'allied');
  const count = await cells.count();
  expect(count).toBeGreaterThan(2);
  const marks = await railMarks(page);
  // The opener already focused the first row. A touch scroll moves only
  // the viewport, so start the keyboard pass from the row now in view.
  await cells.last().focus();
  await cells.first().focus();
  await expect(cells.first()).toBeInViewport({ ratio: 1 });
  await expect(cells.last()).not.toBeInViewport();
  for (let index = 1; index < count; index += 1) {
    await page.keyboard.press('Tab');
    await expect(cells.nth(index)).toBeFocused();
    await expect(cells.nth(index)).toBeInViewport({ ratio: 1 });
  }
  const focusRing = await cells.last().evaluate((cell) => {
    const style = getComputedStyle(cell);
    const spread =
      parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const bounds = cell.getBoundingClientRect();
    const frame = cell
      .closest('[data-testid="compact-panel"]')!
      .getBoundingClientRect();
    return {
      focused: cell.matches(':focus-visible'),
      style: style.outlineStyle,
      width: parseFloat(style.outlineWidth),
      inside:
        bounds.left - spread >= frame.left - 1 &&
        bounds.right + spread <= frame.right + 1 &&
        bounds.top - spread >= frame.top - 1 &&
        bounds.bottom + spread <= frame.bottom + 1,
    };
  });
  expect(focusRing).toMatchObject({
    focused: true,
    inside: true,
    style: 'solid',
  });
  expect(focusRing.width).toBeGreaterThanOrEqual(2);
  expect(await railMarks(page)).toEqual(marks);
  await expect(battlePanel(page)).toHaveAttribute(
    'data-battle-panel',
    'roster',
  );
}
