/**
 * Opt-in 3D battle view (D-3d, roadmap 2.7.3).
 *
 * Opens a battle, turns on "3D View", waits for the rendered-frame signal the
 * view exposes (`data-frame-rendered`, never fps), selects a unit by clicking
 * it on the WebGL canvas and checks the selection matches what clicking the
 * same unit on the SVG board does, then toggles back to the 2.5D board.
 *
 * WebGL runs on SwiftShader through ANGLE, the flags the hosted-CI probe
 * (1.4.2) recommends. They are set for this file only, so no other spec's
 * browser changes. Screenshots of the SVG and 3D boards are written when
 * BATTLE_VIEW_3D_SHOT_DIR is set (evidence runs only).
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

interface Probe {
  readonly renderer: string;
  readonly frameCount: () => number;
  readonly stats: () => { readonly calls: number; readonly triangles: number };
  readonly projectUnit: (
    unitId: string,
  ) => { readonly x: number; readonly y: number } | null;
}

async function selectedUnitId(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      window.__ZUSTAND_STORES__?.gameplay.getState().ui.selectedUnitId ?? null,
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

    // SVG path: what does clicking a unit token select?
    const firstToken = page.locator('[data-testid^="unit-token-"]').first();
    const tokenTestId = await firstToken.getAttribute('data-testid');
    const unitId = tokenTestId?.replace('unit-token-', '') ?? '';
    expect(unitId).not.toBe('');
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

    const probe = await page.evaluate(() => {
      const p = window.__MEKSTATION_BATTLE_VIEW_3D__ as Probe | undefined;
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

    // Pick the same unit on the canvas.
    const point = await page.evaluate(
      (id) =>
        (
          window.__MEKSTATION_BATTLE_VIEW_3D__ as Probe | undefined
        )?.projectUnit(id) ?? null,
      unitId,
    );
    expect(point, 'projected unit position').not.toBeNull();
    if (!point) return;
    const framesBeforeClick = Number(
      await host.getAttribute('data-frame-count'),
    );
    await page.mouse.click(point.x, point.y);
    await expect.poll(() => selectedUnitId(page)).toBe(unitId);
    expect(await selectedUnitId(page)).toBe(svgSelection);
    // Selection changes the ring colour, which requests a frame.
    const framesAfterClick = await waitForNextFrame(page, framesBeforeClick);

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
    // The preference stays on; the toggle still turns it off.
    await expect(page.getByTestId('battle-view-3d-toggle')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByTestId('battle-view-3d-toggle').click();
    await expect(notice).toHaveCount(0);
  });
});
