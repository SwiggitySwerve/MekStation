/**
 * Opt-in 3D battle view (D-3d, roadmap 2.7.3).
 *
 * The playable SVG Tabletop board is the primary battle view (with the flat
 * and legacy isometric views beside it); Orbit is the opt-in WebGL
 * inspection. Opens a battle, turns on Orbit, waits for the rendered-frame
 * signal the view exposes (`data-frame-rendered`, never fps), selects a unit
 * by clicking next to it on the WebGL canvas and checks the selection matches
 * what clicking the same unit on the SVG board does, locks a target and
 * checks its ring changes visibly, then toggles back to the SVG board.
 *
 * WebGL runs on SwiftShader through ANGLE, the flags the hosted-CI probe
 * (1.4.2) recommends. They are set for this file only, so no other spec's
 * browser changes. Screenshots of the SVG and 3D boards (and the 3D board
 * with a locked target) are written when BATTLE_VIEW_3D_SHOT_DIR is set
 * (evidence runs only). A third test plays a real move in an interactive
 * skirmish from an Orbit hex click, since movement overlays draw only on the
 * SVG board; a fourth checks every map control, Orbit included, can be
 * clicked in a 1280x720 Movement phase, the shortest common laptop map
 * panel, in Tabletop, top-down and isometric, and that Back to Tabletop
 * leaves Orbit for the Tabletop play view. At 1920x1080, 1280x720 and a
 * 390px phone, real clicks reach both Orbit camera buttons with the Event
 * Log open and the unit tray showing, rotate both ways and exit.
 *
 * @tags @game @battle-view
 */

import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

import { startInteractiveQuickSkirmish } from './helpers/interactiveQuickSkirmish';
import { GameSessionPage } from './pages/game.page';

test.use({
  launchOptions: {
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  },
});

test.setTimeout(120_000);

const SHOT_DIR = process.env.BATTLE_VIEW_3D_SHOT_DIR;
const CENTRE_TOLERANCE_PX = 1.5;

type Point = { readonly x: number; readonly y: number };
type Rings = {
  readonly selection: string | null;
  readonly target: 'active' | 'secondary' | null;
};

async function selectedUnitId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      window.__ZUSTAND_STORES__?.gameplay.getState().ui.selectedUnitId ?? null,
  );
}

async function unitIdsBySide(
  page: Page,
): Promise<{ readonly player: string; readonly enemy: string }> {
  return page.evaluate(() => {
    const units =
      window.__ZUSTAND_STORES__?.gameplay.getState().session?.units ?? [];
    return {
      player: units.find((unit) => String(unit.side) === 'player')?.id ?? '',
      enemy: units.find((unit) => String(unit.side) !== 'player')?.id ?? '',
    };
  });
}

async function projectUnit(page: Page, unitId: string): Promise<Point | null> {
  return page.evaluate(
    (id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.projectUnit(id) ?? null,
    unitId,
  );
}

async function rings(page: Page, unitId: string): Promise<Rings | null> {
  return page.evaluate(
    (id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.rings(id) ?? null,
    unitId,
  );
}

async function focusedTargetId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      window.__ZUSTAND_STORES__?.gameplay.getState().attackIntent
        .focusedTargetId ?? null,
  );
}

async function projectNearUnit(
  page: Page,
  unitId: string,
): Promise<Point | null> {
  return page.evaluate(
    (id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.projectNearUnit(id) ?? null,
    unitId,
  );
}

/** Two animation frames: long enough for a key press to re-render. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

async function storedBattleView3d(page: Page): Promise<boolean | undefined> {
  return page.evaluate(() => {
    const raw = window.localStorage.getItem('tactical-settings:v1');
    if (!raw) return undefined;
    return (JSON.parse(raw) as { state?: { battleView3d?: boolean } }).state
      ?.battleView3d;
  });
}

async function expectCentred(
  page: Page,
  containerTestId: string,
  content: string,
): Promise<void> {
  const container = await page.getByTestId(containerTestId).boundingBox();
  const inner = await page
    .getByTestId(containerTestId)
    .locator(content)
    .first()
    .boundingBox();
  expect(container && inner, `${containerTestId} boxes`).toBeTruthy();
  if (!container || !inner) return;
  const dx = Math.abs(
    container.x + container.width / 2 - (inner.x + inner.width / 2),
  );
  const dy = Math.abs(
    container.y + container.height / 2 - (inner.y + inner.height / 2),
  );
  expect(dx, `${containerTestId} horizontal centring`).toBeLessThanOrEqual(
    CENTRE_TOLERANCE_PX,
  );
  expect(dy, `${containerTestId} vertical centring`).toBeLessThanOrEqual(
    CENTRE_TOLERANCE_PX,
  );
}

async function waitForNextFrame(page: Page, after: number): Promise<number> {
  const host = page.getByTestId('battle-view-3d');
  await expect
    .poll(async () => Number(await host.getAttribute('data-frame-count')), {
      timeout: 30_000,
    })
    .toBeGreaterThan(after);
  return Number(await host.getAttribute('data-frame-count'));
}

type HexCoord = { readonly q: number; readonly r: number };

/**
 * Interactive quick skirmish in its player Movement phase, as
 * tactical-command-journey sets it up (the demo battle is not interactive).
 */
async function startPlayerMovementSkirmish(page: Page): Promise<void> {
  await startInteractiveQuickSkirmish(page);

  await page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay;
    const interactive = gameplay?.getState().interactiveSession;
    if (!gameplay || !interactive) throw new Error('No interactive session');
    for (let i = 0; i < 8; i += 1) {
      if (String(interactive.getSession().currentState.phase) === 'movement') {
        break;
      }
      interactive.advancePhase();
    }
    const session = interactive.getSession();
    if (String(session.currentState.phase) !== 'movement') {
      throw new Error(`Expected movement, got ${session.currentState.phase}`);
    }
    const normalized = {
      ...session,
      currentState: {
        ...session.currentState,
        firstMover: 'player',
        activationIndex: 0,
      },
    };
    (interactive as unknown as { session: unknown }).session = normalized;
    const ui = gameplay.getState().ui;
    gameplay.setState({
      session: normalized,
      interactivePhase: 'select_unit',
      plannedMovement: null,
      validMovementHexes: [],
      ui: { ...ui, selectedUnitId: null, targetUnitId: null },
    } as never);
  });
}

/** The active rail unit, selected for movement through the turn rail. */
async function selectRailUnitForMovement(page: Page): Promise<string> {
  const rail = page
    .locator('[data-testid^="rail-unit-"][aria-current="true"]')
    .first();
  await expect(rail).toBeVisible({ timeout: 20_000 });
  const unitId = (await rail.getAttribute('data-testid'))?.replace(
    /^rail-unit-/,
    '',
  );
  if (!unitId) throw new Error('Active rail unit has no id');
  await rail.click({ force: true });
  const reachable = page.locator(
    '[data-testid^="hex-"][data-reachable="true"]',
  );
  if (
    !(await reachable
      .first()
      .isVisible()
      .catch(() => false))
  ) {
    await page.evaluate((id) => {
      window.__ZUSTAND_STORES__?.gameplay.getState().selectUnitForMovement(id);
    }, unitId);
  }
  await expect
    .poll(() => selectedUnitId(page), { timeout: 20_000 })
    .toBe(unitId);
  await expect(reachable.first()).toBeAttached({ timeout: 20_000 });
  return unitId;
}

/**
 * Reachable hexes (from the board's reachability flags) whose 3D screen
 * point is at least one hex pitch from every unit, where the 3D canvas is the
 * top element (no HTML overlay above it), and which the scene's own pick
 * resolves to that same hex (not a taller neighbour in front, not a unit);
 * most isolated first. Also returns the screen hex pitch.
 */
async function clearReachableHexes(
  page: Page,
  unitId: string,
): Promise<{
  readonly pitch: number;
  readonly candidates: readonly {
    readonly hex: HexCoord;
    readonly point: Point;
  }[];
}> {
  const found = await page.evaluate((selected) => {
    const probe = window.__MEKSTATION_BATTLE_VIEW_3D__;
    const state = window.__ZUSTAND_STORES__?.gameplay.getState();
    const origin = state?.session?.currentState.units[selected]?.position;
    if (!probe || !state?.session || !origin) return null;
    const here = probe.projectHex(origin.q, origin.r);
    const next = probe.projectHex(origin.q + 1, origin.r);
    if (!here || !next) return null;
    const pitch = Math.hypot(next.x - here.x, next.y - here.y);
    const unitPoints = Object.keys(state.session.currentState.units)
      .map((id) => probe.projectUnit(id))
      .filter((point): point is Point => point !== null);
    const candidates = Array.from(
      document.querySelectorAll<SVGGElement>(
        '[data-testid^="hex-"][data-reachable="true"]',
      ),
    )
      .map((element) => {
        const match = /^hex-(-?\d+)-(-?\d+)$/.exec(
          element.dataset.testid ?? '',
        );
        if (!match) return null;
        const hex = { q: Number(match[1]), r: Number(match[2]) };
        const point = probe.projectHex(hex.q, hex.r);
        if (!point) return null;
        const distance =
          (Math.abs(hex.q - origin.q) +
            Math.abs(hex.r - origin.r) +
            Math.abs(hex.q + hex.r - origin.q - origin.r)) /
          2;
        const clearance = Math.min(
          ...unitPoints.map((unit) =>
            Math.hypot(unit.x - point.x, unit.y - point.y),
          ),
        );
        const picked = probe.pickHex(point.x, point.y);
        // The canvas must be the top element there too: HTML overlays (the
        // hotkey hint badge, MP legend, phase banner, 3D controls) sit above
        // it and would take the click.
        const top = document.elementFromPoint(point.x, point.y);
        const unoccluded =
          picked?.q === hex.q &&
          picked.r === hex.r &&
          top?.tagName === 'CANVAS' &&
          top.closest('[data-testid="battle-view-3d"]') !== null;
        return { hex, point, distance, clearance, unoccluded };
      })
      .filter(
        (candidate): candidate is NonNullable<typeof candidate> =>
          candidate !== null &&
          candidate.unoccluded &&
          candidate.distance >= 1 &&
          candidate.clearance >= pitch &&
          candidate.point.x > 0 &&
          candidate.point.y > 0 &&
          candidate.point.x < window.innerWidth &&
          candidate.point.y < window.innerHeight,
      )
      .sort((a, b) => b.clearance - a.clearance);
    return {
      pitch,
      candidates: candidates.map(({ hex, point }) => ({ hex, point })),
    };
  }, unitId);
  if (!found?.candidates.length) {
    throw new Error('No clear reachable hex on the 3D board');
  }
  return found;
}

async function composedWaypoint(page: Page): Promise<HexCoord | null> {
  return page.evaluate(() => {
    const items =
      window.__ZUSTAND_STORES__?.gameplay.getState().movementIntent?.items ??
      [];
    const locomotion = items.find((item) => item.kind === 'locomotion') as
      | { legs?: readonly { to?: { hex?: HexCoord } }[] }
      | undefined;
    const legs = locomotion?.legs ?? [];
    return legs[legs.length - 1]?.to?.hex ?? null;
  });
}

/**
 * Map controls whose centre is not their own (a click there would land on
 * something else), with what covers them.
 */
async function coveredMapControls(
  page: Page,
): Promise<readonly { readonly id: string; readonly coveredBy: string }[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="zoom-controls"] button',
      ),
    ).flatMap((button) => {
      const box = button.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      if (top && button.contains(top)) return [];
      return [
        {
          id: button.dataset.testid ?? button.title,
          coveredBy:
            top?.closest('[data-testid]')?.getAttribute('data-testid') ??
            top?.tagName ??
            'nothing (off screen)',
        },
      ];
    }),
  );
}

/** Map controls whose box intersects the given element's box. */
async function mapControlsOverlapping(
  page: Page,
  testId: string,
): Promise<readonly string[]> {
  return page.evaluate((id) => {
    const other = document
      .querySelector(`[data-testid="${id}"]`)
      ?.getBoundingClientRect();
    if (!other) return [`${id} missing`];
    return Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-testid="zoom-controls"] button',
      ),
    )
      .filter((button) => {
        const box = button.getBoundingClientRect();
        return (
          box.left < other.right &&
          other.left < box.right &&
          box.top < other.bottom &&
          other.top < box.bottom
        );
      })
      .map((button) => button.dataset.testid ?? button.title);
  }, testId);
}

/**
 * Orbit camera buttons that are not the topmost element at their centre, or
 * whose box meets the map tools tray, its open Event Log or Lenses panel, the
 * unit tray or a map toolbar button, with what is in the way.
 */
async function blockedOrbitCameraButtons(
  page: Page,
): Promise<readonly { readonly id: string; readonly blockedBy: string }[]> {
  return page.evaluate(() => {
    const others: { readonly name: string; readonly box: DOMRect }[] = [];
    const add = (name: string, element: Element | null | undefined) => {
      if (element) others.push({ name, box: element.getBoundingClientRect() });
    };
    const mapTools = document
      .querySelector('[data-testid="left-tray-toggle"]')
      ?.closest('[data-map-fit-inset]');
    add('map tools tray', mapTools);
    // Open Lenses and Event Log panels hang below the tray, outside its box.
    mapTools
      ?.querySelectorAll('.absolute')
      .forEach((panel) => add('map tools panel', panel));
    add(
      'unit tray',
      document.querySelector('aside[aria-label="Unit details"]'),
    );
    add(
      'resize handle',
      document.querySelector('[data-testid="resize-handle"]'),
    );
    document
      .querySelectorAll('[data-testid="zoom-controls"] button')
      .forEach((button) =>
        add(button.getAttribute('data-testid') ?? 'toolbar button', button),
      );
    return [
      'battle-view-3d-rotate-left',
      'battle-view-3d-rotate-right',
    ].flatMap((id) => {
      const button = document.querySelector(`[data-testid="${id}"]`);
      if (!button) return [{ id, blockedBy: 'missing' }];
      const box = button.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      const blocked: { id: string; blockedBy: string }[] = [];
      if (!top || !button.contains(top)) {
        blocked.push({
          id,
          blockedBy:
            top?.closest('[data-testid]')?.getAttribute('data-testid') ??
            top?.tagName ??
            'nothing (off screen)',
        });
      }
      for (const other of others) {
        if (
          box.left < other.box.right &&
          other.box.left < box.right &&
          box.top < other.box.bottom &&
          other.box.top < box.bottom
        ) {
          blocked.push({ id, blockedBy: other.name });
        }
      }
      return blocked;
    });
  });
}

test.describe('opt-in 3D battle view @game @battle-view', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('renders, picks a unit like the SVG board, snaps heading and toggles back', async ({
    page,
  }) => {
    const threeWarnings: string[] = [];
    page.on('console', (message) => {
      const text = message.text();
      if (
        (message.type() === 'warning' || message.type() === 'error') &&
        /THREE\.|deprecated|has been removed/i.test(text)
      ) {
        threeWarnings.push(text);
      }
    });

    const session = new GameSessionPage(page);
    await session.navigate('demo');
    await session.waitForGameLoaded();
    const toggle = page.getByTestId('battle-view-3d-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);

    // SVG path: what does clicking a player unit token select?
    const { player: unitId, enemy: enemyId } = await unitIdsBySide(page);
    expect(unitId).not.toBe('');
    expect(enemyId).not.toBe('');
    if ((await selectedUnitId(page)) === unitId) {
      await page.getByTestId(`unit-token-${unitId}`).click();
    }
    await page.getByTestId(`unit-token-${unitId}`).click();
    await expect.poll(() => selectedUnitId(page)).toBe(unitId);
    const svgSelection = await selectedUnitId(page);
    await page.getByTestId(`unit-token-${unitId}`).click();
    await expect.poll(() => selectedUnitId(page)).toBeNull();

    if (SHOT_DIR) {
      // Move off the board so no hover tooltip covers the SVG shot.
      await page.mouse.move(0, 0);
      await page
        .getByTestId('map-panel')
        .screenshot({ path: path.join(SHOT_DIR, 'battle-svg.png') });
    }

    // Turn on Orbit and wait for a rendered frame.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => storedBattleView3d(page)).toBe(true);
    const host = page.getByTestId('battle-view-3d');
    await expect(host).toBeVisible();
    await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
      timeout: 30_000,
    });
    await expect(host).toHaveAttribute('data-reduced-motion', 'true');
    await expect(page.getByTestId('hex-grid')).toBeHidden();
    await expect(page.getByTestId('battle-view-3d-notice')).toHaveCount(0);

    // Controls that act on the hidden SVG board are gone; a hint says why.
    for (const testId of [
      'zoom-in-btn',
      'zoom-out-btn',
      'reset-view-btn',
      'projection-toggle',
      'overlay-toggle-arcs',
      'overlay-toggle-los',
      'minimap',
    ]) {
      await expect(page.getByTestId(testId), testId).toHaveCount(0);
    }
    await expect(page.getByTestId('battle-view-3d-overlay-hint')).toHaveText(
      'Orbit inspection: no movement or attack overlays',
    );
    await expect(toggle).toHaveAccessibleName('Orbit 3D inspection');
    await expect(toggle).toHaveText('Orbit');
    await expect(page.getByTestId('orbit-return-tabletop')).toHaveText(
      'Back to Tabletop',
    );
    await expect(host).toHaveAttribute('role', 'region');
    await expect(host).toHaveAttribute(
      'aria-label',
      /Orbit is visual only; choose Back to Tabletop for the accessible play view/,
    );
    await expect(host).toHaveAttribute(
      'aria-roledescription',
      'Orbit 3D inspection',
    );

    const probe = await page.evaluate(() => {
      const p = window.__MEKSTATION_BATTLE_VIEW_3D__;
      return p
        ? { renderer: p.renderer, frames: p.frameCount(), ...p.stats() }
        : null;
    });
    expect(probe, 'E2E probe').not.toBeNull();
    test.info().annotations.push({
      type: 'webgl',
      description: JSON.stringify(probe),
    });

    if (SHOT_DIR) {
      await page
        .getByTestId('map-panel')
        .screenshot({ path: path.join(SHOT_DIR, 'battle-3d.png') });
    }

    await expectCentred(page, 'battle-view-3d-toggle', 'span');
    await expectCentred(page, 'battle-view-3d-rotate-left', 'svg');
    await expectCentred(page, 'battle-view-3d-rotate-right', 'svg');

    // Right-drag orbits, so the canvas swallows the context menu.
    const menuBlocked = await page.evaluate(() => {
      const canvas = document.querySelector(
        '[data-testid="battle-view-3d"] canvas',
      );
      const event = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
      });
      canvas?.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(menuBlocked, 'context menu prevented on the canvas').toBe(true);

    // Pick the same unit on the canvas by clicking beside the model (the
    // pick volume is wider than the model, as the SVG token is).
    expect(await rings(page, unitId)).toEqual({
      selection: null,
      target: null,
    });
    const near = await projectNearUnit(page, unitId);
    expect(near, 'point beside the unit').not.toBeNull();
    if (!near) return;
    const framesBeforeClick = Number(
      await host.getAttribute('data-frame-count'),
    );
    await page.mouse.click(near.x, near.y);
    await expect.poll(() => selectedUnitId(page)).toBe(unitId);
    expect(await selectedUnitId(page)).toBe(svgSelection);
    // Selection adds the yellow ring, which requests a frame.
    await expect
      .poll(async () => (await rings(page, unitId))?.selection)
      .toBe('#fbbf24');
    await waitForNextFrame(page, framesBeforeClick);

    // Lock a target through the attack composer: make the enemy the working
    // target, then assign a weapon to it. The demo battle is not interactive:
    // an enemy click there selects the enemy on both boards rather than
    // focusing it, and every weapon toggle is blocked, so the store actions
    // the interactive enemy click and the weapon toggle call stand in.
    await page.evaluate((id) => {
      window.__ZUSTAND_STORES__?.gameplay.getState().focusAttackTarget(id);
    }, enemyId);
    await expect.poll(() => focusedTargetId(page)).toBe(enemyId);
    expect(await selectedUnitId(page)).toBe(unitId);

    // Locking changes the enemy's ring visibly: no lock marker before, the
    // larger red locked-target ring after, and the pixels around it change.
    const enemyPoint = await projectUnit(page, enemyId);
    expect(enemyPoint, 'projected enemy position').not.toBeNull();
    if (!enemyPoint) return;
    const clip = {
      x: Math.max(0, enemyPoint.x - 70),
      y: Math.max(0, enemyPoint.y - 60),
      width: 140,
      height: 120,
    };
    expect((await rings(page, enemyId))?.target).toBeNull();
    // Off the canvas, so no hover tooltip sits in either shot.
    await page.mouse.move(0, 0);
    const enemyBefore = await page.screenshot({ clip });
    const framesBeforeLock = Number(
      await host.getAttribute('data-frame-count'),
    );
    const weaponTestId = await page
      .locator('[data-testid^="weapon-toggle-"]')
      .first()
      .getAttribute('data-testid');
    const weaponId = weaponTestId?.replace('weapon-toggle-', '') ?? '';
    expect(weaponId).not.toBe('');
    const toggleAssignment = (): Promise<void> =>
      page.evaluate((id) => {
        window.__ZUSTAND_STORES__?.gameplay
          .getState()
          .toggleWeaponAssignment(id);
      }, weaponId);
    await toggleAssignment();
    await expect
      .poll(async () => (await rings(page, enemyId))?.target)
      .toBe('active');
    // The hidden SVG board shows its own lock pulse for the same unit.
    await expect(
      page
        .getByTestId(`unit-token-${enemyId}`)
        .getByTestId('unit-active-target-pulse'),
    ).toHaveCount(1);
    await waitForNextFrame(page, framesBeforeLock);
    const enemyAfter = await page.screenshot({ clip });
    expect(
      enemyAfter.equals(enemyBefore),
      'locked target ring changes the pixels around the enemy',
    ).toBe(false);
    if (SHOT_DIR) {
      await page
        .getByTestId('map-panel')
        .screenshot({ path: path.join(SHOT_DIR, 'battle-3d-target.png') });
    }
    // Unassign: the lock marker goes again.
    await toggleAssignment();
    await expect
      .poll(async () => (await rings(page, enemyId))?.target)
      .toBeNull();

    // Board hotkeys would move the hidden SVG camera; in 3D they do nothing.
    const svgViewBox = await page
      .getByTestId('hex-grid')
      .getAttribute('viewBox');
    for (const key of ['+', 'w', 'ArrowLeft', ' ']) {
      await page.keyboard.press(key);
    }
    await settle(page);
    expect(await page.getByTestId('hex-grid').getAttribute('viewBox')).toBe(
      svgViewBox,
    );
    const framesAfterClick = Number(
      await host.getAttribute('data-frame-count'),
    );

    // Keyboard heading snap (instant under reduced motion).
    await host.focus();
    await page.keyboard.press('e');
    await expect(host).toHaveAttribute('data-heading-step', '1');
    await expect(page.getByTestId('battle-view-3d-heading')).toHaveText(
      'View 60 deg',
    );
    await waitForNextFrame(page, framesAfterClick);
    await page.getByTestId('battle-view-3d-rotate-left').click();
    await expect(host).toHaveAttribute('data-heading-step', '0');

    // Orbit off: selection is shared, the SVG board returns.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    await expect(page.getByTestId(`unit-token-${unitId}`)).toBeVisible();
    await expect(page.getByTestId('zoom-in-btn')).toBeVisible();
    expect(await selectedUnitId(page)).toBe(unitId);
    await expect.poll(() => storedBattleView3d(page)).toBe(false);

    expect(threeWarnings, 'three / R3F deprecation warnings').toEqual([]);
  });

  // The Lenses / Event Log tray once covered the camera buttons, so a real
  // click (no force) must reach each of them with the live Event Log open and
  // the unit tray showing, at both desktop widths and on a phone.
  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
  ]) {
    const narrow = viewport.width < 1024;
    test(`Orbit camera buttons rotate both ways and exit at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const session = new GameSessionPage(page);
      await session.navigate('demo');
      await session.waitForGameLoaded();

      if (!narrow) {
        // An inspected unit opens the unit tray on the right edge.
        const { player: unitId } = await unitIdsBySide(page);
        if ((await selectedUnitId(page)) !== unitId) {
          await page.getByTestId(`unit-token-${unitId}`).click();
        }
        await expect.poll(() => selectedUnitId(page)).toBe(unitId);
        await expect(
          page.locator('aside[aria-label="Unit details"]'),
        ).toBeVisible();
      }

      const toggle = page.getByTestId('battle-view-3d-toggle');
      await toggle.click();
      const host = page.getByTestId('battle-view-3d');
      await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
        timeout: 30_000,
      });

      if (!narrow) {
        const logToggle = page.getByTestId('event-log-toggle');
        await logToggle.click();
        await expect(logToggle).toHaveAttribute('aria-expanded', 'true');
      }

      const left = page.getByTestId('battle-view-3d-rotate-left');
      const right = page.getByTestId('battle-view-3d-rotate-right');
      for (const button of [left, right]) {
        const box = await button.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      expect(await blockedOrbitCameraButtons(page)).toEqual([]);
      expect(await coveredMapControls(page)).toEqual([]);

      await expect(host).toHaveAttribute('data-heading-step', '0');
      await right.click();
      await expect(host).toHaveAttribute('data-heading-step', '1');
      await left.click();
      await expect(host).toHaveAttribute('data-heading-step', '0');
      await left.click();
      await expect(host).toHaveAttribute('data-heading-step', '5');
      await expect(page.getByTestId('battle-view-3d-heading')).toHaveText(
        'View 300 deg',
      );

      // Exit: Back to Tabletop leaves Orbit for the playable board.
      await page.getByTestId('orbit-return-tabletop').click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await expect(host).toHaveCount(0);
      await expect(page.getByTestId('hex-grid')).toBeVisible();
    });
  }

  test('falls back to the 2.5D board with a notice when the WebGL context is lost', async ({
    page,
  }) => {
    const session = new GameSessionPage(page);
    await session.navigate('demo');
    await session.waitForGameLoaded();
    await page.getByTestId('battle-view-3d-toggle').click();
    const host = page.getByTestId('battle-view-3d');
    await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
      timeout: 30_000,
    });
    // Keyboard focus inside Orbit when the context goes.
    await page.getByTestId('battle-view-3d-rotate-left').focus();

    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-testid="battle-view-3d"] canvas',
      );
      const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    });

    const notice = page.getByTestId('battle-view-3d-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute(
      'data-battle-view-3d-status',
      'context-lost',
    );
    await expect(notice).toHaveText(
      'Orbit stopped because the WebGL context was lost. Showing the playable map instead.',
    );
    await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    // Focus moves to the toggle instead of dropping to the page body.
    await expect(page.getByTestId('battle-view-3d-toggle')).toBeFocused();
    // The preference stays on; the toggle still turns it off.
    await expect(page.getByTestId('battle-view-3d-toggle')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('battle-view-3d-toggle').click();
    await expect(notice).toHaveCount(0);
  });

  test('completes a move started by a 3D hex click; every control it needs stays reachable', async ({
    page,
  }) => {
    // Movement overlays (waypoints, path preview) draw only on the hidden SVG
    // board, so prove a move started from the canvas can still be finished:
    // the waypoint composes, the facing picker is on top of the canvas, and
    // the composer's budget and Lock In controls commit it.
    await page.setViewportSize({ width: 1280, height: 720 });
    await startPlayerMovementSkirmish(page);
    await expect(page.getByTestId('phase-name')).toContainText(/Movement/i);
    const unitId = await selectRailUnitForMovement(page);
    const eventsBefore = await page.evaluate(
      () =>
        window.__ZUSTAND_STORES__?.gameplay.getState().session?.events.length ??
        0,
    );

    await page.getByTestId('battle-view-3d-toggle').click();
    const host = page.getByTestId('battle-view-3d');
    await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
      timeout: 30_000,
    });
    await expect(page.getByTestId('battle-view-3d-overlay-hint')).toBeVisible();
    // Until the composer is active a hex click falls through to selection.
    await expect(page.getByTestId('movement-intent-composer')).toBeVisible();

    // One click on the clearest reachable hex the scene's pick resolves to
    // itself: that exact hex must become the composed waypoint.
    const { candidates } = await clearReachableHexes(page, unitId);
    const [{ hex, point }] = candidates;
    await page.mouse.click(point.x, point.y);
    await expect
      .poll(() => composedWaypoint(page), { timeout: 5_000 })
      .toEqual(hex);
    expect(await selectedUnitId(page)).toBe(unitId);

    // The facing picker is an HTML panel outside the hidden SVG, drawn over
    // the canvas: visible, and the topmost element at its centre.
    const picker = page.getByTestId('facing-picker-overlay');
    await expect(picker).toBeVisible();
    const pickerOnTop = await picker.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return top !== null && element.contains(top);
    });
    expect(pickerOnTop, 'facing picker above the 3D canvas').toBe(true);

    // The composer panel commits the move, as on the SVG board.
    await expect(page.getByTestId('movement-intent-composer')).toBeVisible();
    const walkOption = page.getByTestId('budget-option-walk');
    const budgetOption = (await walkOption.count())
      ? walkOption
      : page.locator('[data-testid^="budget-option-"]').first();
    await budgetOption.click();
    const lockIn = page.getByTestId('movement-lock-in-btn');
    await expect(lockIn).toBeEnabled();
    await lockIn.click();

    await expect
      .poll(
        () =>
          page.evaluate(
            ({ id, before }) => {
              const session =
                window.__ZUSTAND_STORES__?.gameplay.getState().session;
              const position = session?.currentState.units[id]?.position;
              const types = (session?.events ?? [])
                .slice(before)
                .map((event) => String(event.type));
              return {
                position: position ? { q: position.q, r: position.r } : null,
                locked: types.includes('movement_locked'),
              };
            },
            { id: unitId, before: eventsBefore },
          ),
        { timeout: 20_000 },
      )
      .toEqual({ position: hex, locked: true });
    // The 3D view is still up and its token is drawn on the clicked hex: the
    // model places it there, and on screen it sits within half a hex pitch of
    // that hex. A token drawn one hex off sits a whole pitch away.
    await expect(host).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(
            (id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.unitHex(id) ?? null,
            unitId,
          ),
        { timeout: 10_000 },
      )
      .toEqual(hex);
    // One read: Lock In unmounts the composer, the dock shrinks and the canvas
    // grows a moment later (R3F resizes on its own render). Token, hex and
    // pitch must come from the same canvas size and camera, or a resize
    // between two reads moves one point and not the other. The hex and its
    // neighbour are projected at the token's own height, so the token's lift
    // adds no offset and a higher neighbour does not stretch the pitch.
    const onScreen = await page.evaluate(
      ({ id, q, r }) => {
        const probe = window.__MEKSTATION_BATTLE_VIEW_3D__;
        const drawn = probe?.projectUnit(id);
        const at = probe?.projectHexAtUnitHeight(q, r, id);
        const next = probe?.projectHexAtUnitHeight(q + 1, r, id);
        if (!drawn || !at || !next) return null;
        return {
          offset: Math.hypot(drawn.x - at.x, drawn.y - at.y),
          pitch: Math.hypot(next.x - at.x, next.y - at.y),
        };
      },
      { id: unitId, ...hex },
    );
    if (!onScreen) throw new Error('3D probe lost the unit or hex');
    expect(onScreen.offset, '3D token drawn on the clicked hex').toBeLessThan(
      onScreen.pitch / 2,
    );
  });

  test('every map control, 3D View included, can be clicked in a 1280x720 Movement phase', async ({
    page,
  }) => {
    // The interactive Movement phase has the shortest map panel (about 250px
    // at 1280x720, under the turn rail and morale band). The control cluster
    // must stay inside it: it used to rise under the morale band, which then
    // took the Orbit toggle's clicks.
    await page.setViewportSize({ width: 1280, height: 720 });
    await startPlayerMovementSkirmish(page);
    const unitId = await selectRailUnitForMovement(page);
    const toggle = page.getByTestId('battle-view-3d-toggle');
    await expect(toggle).toBeVisible();

    // Tabletop is the primary play view; the legacy projection toggle then
    // steps Tabletop -> top-down -> isometric -> top-down.
    const projection = page.getByTestId('projection-toggle');
    const tabletop = page.getByTestId('projection-tabletop');
    await expect(tabletop).toHaveAttribute('aria-pressed', 'true');
    for (const [mode, label] of [
      ['tabletop', 'Tabletop'],
      ['topDown', 'top-down'],
      ['isometric2d', 'isometric'],
    ] as const) {
      if (mode !== 'tabletop') await projection.click();
      await expect(projection).toHaveAttribute(
        'data-map-projection-current-mode',
        mode,
      );
      await expect(tabletop).toHaveAttribute(
        'aria-pressed',
        String(mode === 'tabletop'),
      );
      expect(
        await coveredMapControls(page),
        `${label}: every map control on top`,
      ).toEqual([]);
    }
    await projection.click();
    await expect(projection).toHaveAttribute(
      'data-map-projection-current-mode',
      'topDown',
    );

    // Compose a waypoint on the SVG board: the facing picker opens beside the
    // control cluster without covering it.
    // A reachable hex no unit stands on (the composer ignores occupied hexes
    // and the click would fall through to unit selection), nearest first.
    const destination = await page.evaluate((id) => {
      const units =
        window.__ZUSTAND_STORES__?.gameplay.getState().session?.currentState
          .units ?? {};
      const origin = units[id]?.position;
      if (!origin) return null;
      const occupied = new Set(
        Object.values(units).flatMap((unit) =>
          unit.position ? [`${unit.position.q},${unit.position.r}`] : [],
        ),
      );
      return (
        Array.from(
          document.querySelectorAll<SVGGElement>(
            '[data-testid^="hex-"][data-reachable="true"]',
          ),
        )
          .flatMap((element) => {
            const match = /^hex-(-?\d+)-(-?\d+)$/.exec(
              element.dataset.testid ?? '',
            );
            if (!match) return [];
            const hex = { q: Number(match[1]), r: Number(match[2]) };
            if (occupied.has(`${hex.q},${hex.r}`)) return [];
            const distance =
              (Math.abs(hex.q - origin.q) +
                Math.abs(hex.r - origin.r) +
                Math.abs(hex.q + hex.r - origin.q - origin.r)) /
              2;
            return [{ hex, distance }];
          })
          .sort((a, b) => a.distance - b.distance)[0]?.hex ?? null
      );
    }, unitId);
    if (!destination) throw new Error('No unoccupied reachable hex');
    expect(await selectedUnitId(page)).toBe(unitId);
    // Until the composer is active a hex click falls through to selection.
    await expect(page.getByTestId('movement-intent-composer')).toBeVisible();
    await page
      .getByTestId(`hex-${destination.q}-${destination.r}`)
      .dispatchEvent('click');
    await expect
      .poll(() => composedWaypoint(page), { timeout: 5_000 })
      .toEqual(destination);
    await expect(page.getByTestId('facing-picker-overlay')).toBeVisible();
    expect(await mapControlsOverlapping(page, 'facing-picker-overlay')).toEqual(
      [],
    );
    expect(await coveredMapControls(page)).toEqual([]);

    // A real click (Playwright's actionability check fails if anything else
    // would receive it) turns Orbit on.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('battle-view-3d')).toHaveAttribute(
      'data-frame-rendered',
      'true',
      { timeout: 30_000 },
    );
    expect(await coveredMapControls(page)).toEqual([]);

    // Back to Tabletop leaves Orbit for the Tabletop play view, even though
    // the SVG board was on top-down when Orbit opened.
    await page.getByTestId('orbit-return-tabletop').click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    await expect(page.getByTestId('projection-tabletop')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByTestId('projection-toggle')).toHaveAttribute(
      'data-map-projection-current-mode',
      'tabletop',
    );
    expect(await coveredMapControls(page)).toEqual([]);
  });
});
