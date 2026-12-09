/**
 * Opt-in 3D battle view (D-3d, roadmap 2.7.3).
 *
 * Opens a battle, turns on "3D View", waits for the rendered-frame signal the
 * view exposes (`data-frame-rendered`, never fps), selects a unit by clicking
 * next to it on the WebGL canvas and checks the selection matches what
 * clicking the same unit on the SVG board does, locks a target and checks its
 * ring changes visibly, then toggles back to the 2.5D board.
 *
 * WebGL runs on SwiftShader through ANGLE, the flags the hosted-CI probe
 * (1.4.2) recommends. They are set for this file only, so no other spec's
 * browser changes. Screenshots of the SVG and 3D boards (and the 3D board
 * with a locked target) are written when BATTLE_VIEW_3D_SHOT_DIR is set
 * (evidence runs only).
 *
 * @tags @game @battle-view
 */

import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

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

    // Turn on 3D and wait for a rendered frame.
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
      'Movement and attack overlays show in 2.5D only',
    );
    await expect(host).toHaveAttribute('role', 'region');
    await expect(host).toHaveAttribute(
      'aria-label',
      /turn off 3D View for the accessible 2\.5D board/,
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

    // Back to the 2.5D board: selection is shared, the SVG board returns.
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
    // Keyboard focus inside the 3D view when the context goes.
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
});
