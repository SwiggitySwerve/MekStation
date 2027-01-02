/**
 * Opt-in 3D battle view (D-3d, roadmap 2.7.3).
 *
 * The playable SVG Tabletop board is the primary battle view (with the flat
 * and legacy isometric views beside it); Orbit is the opt-in WebGL view,
 * which draws the same ground and marks and takes the same orders. Opens a battle, turns on Orbit, waits for the rendered-frame
 * signal the view exposes (`data-frame-rendered`, never fps), selects a unit
 * by clicking next to it on the WebGL canvas and checks the selection matches
 * what clicking the same unit on the SVG board does, locks a target and
 * checks its ring changes visibly, then toggles back to the SVG board.
 *
 * WebGL runs on SwiftShader through ANGLE, the flags the hosted-CI probe
 * (1.4.2) recommends. They are set for this file only, so no other spec's
 * browser changes. Screenshots of the SVG and 3D boards (and the 3D board
 * with a locked target) are written when BATTLE_VIEW_3D_SHOT_DIR is set
 * (evidence runs only). An interactive skirmish starts a move from an Orbit
 * hex click and checks the route total on phones and desktop before Lock In.
 * Another checks every map control, Orbit included, can be clicked in a
 * 1280x720 Movement phase, the shortest common laptop map
 * panel, in Tabletop, top-down and isometric, and that Back to Tabletop
 * leaves Orbit for the Tabletop play view. Those two interactive skirmishes
 * run on the shared desktop battle surface (`desktop-battle`): Orbit and the
 * projections sit in the Map flyout's View group, zoom sits on the camera
 * lens and the camera turns on the board. The playable stock demo uses
 * the same controls. At 1920x1080, 1280x720 and 390x844, opening and
 * closing the record sheet and battle history must leave both rotation
 * buttons and the way back to Tabletop reachable.
 *
 * @tags @game @battle-view
 */

import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import sharp from 'sharp';

import { closeBattleRoster, openBattleRoster } from './helpers/battleRail';
import {
  beginPlayerMovement,
  completePhase,
  preparePhysicalLayout,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectClearBoard, expectWholeMoveCosts } from './helpers/mobileBattle';
import {
  aimWheelAtFirstTarget,
  battlePanel,
  battleMenu,
  closeBattlePanel,
  declineActivation,
  mapTools,
  openOrders,
  showEventLogToggle,
} from './helpers/sharedBattle';
import { angleGap, screenAngle } from './helpers/tabletopPickGeometry';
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

/** Start a player movement activation with a freshly generated map. */
async function startPlayerMovementSkirmish(page: Page): Promise<void> {
  await startInteractiveQuickSkirmish(page);
  await beginPlayerMovement(page);
}

/** Movement selects its actor automatically. Reading the roster must leave it intact. */
async function activeMover(page: Page): Promise<string> {
  const { rail } = await openBattleRoster(page);
  const actor = rail.locator(
    '[data-testid^="rail-unit-"][aria-current="true"]',
  );
  await expect(actor).toBeVisible();
  const unitId = (await actor.getAttribute('data-testid'))?.replace(
    /^rail-unit-/,
    '',
  );
  if (!unitId) throw new Error('Active rail unit has no id');
  await closeBattleRoster(page);
  const reachable = page.locator(
    '[data-testid^="hex-"][data-reachable="true"]',
  );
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
 * Every rendered map control button: the floating toolbar or, on the shared
 * battle surface, the Map flyout's toolbar, the camera lens (zoom), the
 * camera turns on the board and the Map, Terrain and Targeting triggers.
 * Buttons in hidden groups have no box and are skipped by the readers.
 */
const MAP_CONTROL_BUTTONS = [
  '[data-testid="zoom-controls"] button',
  '[data-testid="compact-lens"] button',
  '[data-testid="compact-status"]',
  '[data-testid="isometric-rotation-controls"] button',
  '[data-testid="compact-map"]',
  '[data-testid="compact-terrain"]',
  '[data-testid="compact-targeting"]',
].join(', ');

/**
 * The Map trigger opens the flyout on its View group
 * (Tabletop, 2D and Orbit). Nothing else offers the Orbit toggle.
 */
async function openBattleViewTools(
  page: Page,
): Promise<ReturnType<Page['getByTestId']>> {
  await expect(page.locator('[data-battle-root]')).toBeVisible();
  await expect(page.getByTestId('map-view-toggle')).toHaveCount(0);
  await expect(page.getByTestId('battle-view-3d-toggle')).toBeHidden();
  const map = page.getByTestId('compact-map');
  await expect(map).toHaveAttribute('aria-expanded', 'false');
  const panel = await mapTools(page, 'View');
  await expect(map).toHaveAttribute('aria-expanded', 'true');
  await expect(map).toHaveAttribute(
    'aria-controls',
    (await panel.getAttribute('id')) ?? 'missing id',
  );
  return panel;
}

/** The board's camera heading in degrees, from the on-board turn group. */
async function cameraHeading(page: Page): Promise<number> {
  return Number(
    await page
      .getByTestId('isometric-rotation-heading')
      .getAttribute('data-isometric-rotation-degrees'),
  );
}

/**
 * Map controls whose centre is not their own (a click there would land on
 * something else), with what covers them.
 */
async function coveredMapControls(
  page: Page,
): Promise<readonly { readonly id: string; readonly coveredBy: string }[]> {
  return page.evaluate(
    (selector) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).flatMap(
        (button) => {
          if (button.getClientRects().length === 0) return [];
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
        },
      ),
    MAP_CONTROL_BUTTONS,
  );
}

/** Controls whose box intersects the given element's box. */
async function mapControlsOverlapping(
  page: Page,
  testId: string,
  controls = MAP_CONTROL_BUTTONS,
): Promise<readonly string[]> {
  return page.evaluate(
    ({ id, selector }) => {
      const other = document
        .querySelector(`[data-testid="${id}"]`)
        ?.getBoundingClientRect();
      if (!other) return [`${id} missing`];
      return Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter((button) => {
          if (button.getClientRects().length === 0) return false;
          const box = button.getBoundingClientRect();
          return (
            box.left < other.right &&
            other.left < box.right &&
            box.top < other.bottom &&
            other.top < box.bottom
          );
        })
        .map((button) => button.dataset.testid ?? button.title);
    },
    { id: testId, selector: controls },
  );
}

async function checkOrbitRoute(page: Page, unitId: string) {
  const id = 'battle-view-3d-route-total';
  const total = page.getByTestId(id);
  const label =
    (await page
      .getByTestId('waypoint-route-total')
      .getAttribute('aria-label')) ?? '';
  expect(label).toMatch(/\d+ MP, facing \w+$/);
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 568, height: 320 },
    { width: 720, height: 320 },
    { width: 1600, height: 1000 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await settle(page);
    await expect(total).toHaveRole('status');
    await expect(total).toHaveText(label);
    await expect(total).toHaveCSS('clip-path', 'inset(50%)');
    if (SHOT_DIR) {
      await page.screenshot({
        path: path.join(SHOT_DIR, `route-${viewport.width}.png`),
      });
    }
    const size = `Orbit route at ${viewport.width}x${viewport.height}`;
    // In the opening camera view the mover sits just above the short
    // landscape control row. Lifting the label too far hides its token.
    const coversMover = await total.evaluate((element, mover) => {
      const point = window.__MEKSTATION_BATTLE_VIEW_3D__?.projectUnit(mover);
      if (!point) throw new Error('Orbit lost the active mover');
      const name = document
        .querySelector('[data-testid="orbit-unit-name"]')
        ?.getBoundingClientRect();
      if (
        !name ||
        name.width === 0 ||
        name.left < 0 ||
        name.right > innerWidth ||
        name.top < 0 ||
        name.bottom > innerHeight ||
        name.left > point.x ||
        name.right < point.x ||
        (name.bottom > point.y && name.top < point.y)
      ) {
        throw new Error('Orbit name must follow the mover without hiding it');
      }
      const box = element.getBoundingClientRect();
      return (
        point.x >= box.left &&
        point.x <= box.right &&
        point.y >= box.top &&
        point.y <= box.bottom
      );
    }, unitId);
    expect(coversMover, `${size} covers the active mover`).toBe(false);
  }
}

/**
 * Orbit camera buttons that are not the topmost element at their centre, or
 * whose box meets another edge control or a panel.
 */
async function blockedOrbitCameraButtons(
  page: Page,
): Promise<readonly { readonly id: string; readonly blockedBy: string }[]> {
  return page.evaluate(() => {
    const others: { readonly name: string; readonly box: DOMRect }[] = [];
    const add = (name: string, element: Element | null | undefined) => {
      if (element) others.push({ name, box: element.getBoundingClientRect() });
    };
    document
      .querySelectorAll(
        '[data-battle-root] button[data-testid^="compact-"], [data-testid="compact-panel"]',
      )
      .forEach((element) => {
        if (element.getClientRects().length > 0)
          add(element.getAttribute('data-testid') ?? 'edge control', element);
      });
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

/** Trench and rampart are amber, as on the Tabletop. Counts such pixels round a point. */
async function amberPixels(page: Page, { x, y }: Point): Promise<number> {
  const shot = await page.screenshot({
    clip: { x: x - 20, y: y - 14, width: 40, height: 28 },
  });
  return page.evaluate(async (png) => {
    const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const pen = canvas.getContext('2d')!;
    pen.drawImage(picture, 0, 0);
    const { data } = pen.getImageData(0, 0, picture.width, picture.height);
    let amber = 0;
    for (let i = 0; i < data.length; i += 4)
      if (
        data[i] > 190 &&
        data[i + 1] > 90 &&
        data[i + 1] < 190 &&
        data[i + 2] < 70
      )
        amber++;
    return amber;
  }, shot.toString('base64'));
}

/** How light the open ground is on both sides of the line where play ends, and
 * how much the light differs along a row in the last rings of the land. */
async function lightAroundEdge(page: Page) {
  const places = await page.evaluate(() => {
    const view = window.__MEKSTATION_BATTLE_VIEW_3D__!;
    const canvas = document.querySelector(
      '[data-testid="battle-view-3d-canvas"] canvas',
    );
    const at = (q: number, r: number) => {
      const point = view.projectHex(q, r);
      return point && document.elementFromPoint(point.x, point.y) === canvas
        ? point
        : null;
    };
    const onBoard = (q: number, r: number) => {
      const point = at(q, r);
      const hit = point && view.pickHex(point.x, point.y);
      return hit?.q === q && hit?.r === r;
    };
    const around = Array.from({ length: 81 * 81 }, (_, i) => {
      const [q, r] = [(i % 81) - 40, Math.floor(i / 81) - 40];
      return {
        q,
        r,
        ring: Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)),
      };
    });
    const radius = Math.max(
      ...around.filter(({ q, r }) => onBoard(q, r)).map(({ ring }) => ring),
    );
    const pairs = [];
    const far = [];
    for (const { q, r, ring } of around) {
      if (ring === radius) {
        // The hex straight outside, past the corner or the side it lies at.
        const out = 1 + 1 / radius;
        const inside = at(q, r);
        const outside = at(Math.round(q * out), Math.round(r * out));
        if (inside && outside) pairs.push({ inside, outside });
      }
      if (ring > radius + 13 && ring <= radius + 16) {
        const point = at(q, r);
        if (point) far.push(point);
      }
    }
    return { pairs, far };
  });
  expect(places.pairs.length).toBeGreaterThan(20);
  expect(places.far.length).toBeGreaterThan(20);
  const { data, info } = await sharp(await page.screenshot())
    .raw()
    .toBuffer({ resolveWithObject: true });
  const light = ({ x, y }: { x: number; y: number }) => {
    const from = info.channels * (Math.round(x) + Math.round(y) * info.width);
    return (data[from] + data[from + 1] + data[from + 2]) / 3;
  };
  const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
  // Toward the sky the haze grows lighter, so each place is held against those
  // beside it on its own row of the picture.
  const rows = new Map<number, number[]>();
  for (const place of places.far) {
    const row = Math.round(place.y);
    rows.set(row, [...(rows.get(row) ?? []), light(place)]);
  }
  const beside = [...rows.values()].filter(({ length }) => length > 1);
  expect(beside.flat().length).toBeGreaterThan(20);
  return {
    inside: sum(places.pairs.map(({ inside }) => light(inside))),
    outside: sum(places.pairs.map(({ outside }) => light(outside))),
    farSpread: Math.max(
      ...beside.map((lights) => Math.max(...lights) - Math.min(...lights)),
    ),
  };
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
    await openBattleViewTools(page);
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);

    // An inspection opens the same record on either board. The camera
    // and the selected actor remain independent of the inspected unit.
    await closeBattlePanel(page);
    const { player: unitId, enemy: enemyId } = await unitIdsBySide(page);
    expect(unitId).not.toBe('');
    expect(enemyId).not.toBe('');
    const openingSelection = await selectedUnitId(page);
    await page.getByTestId(`unit-token-${unitId}`).click();
    const record = battlePanel(page).getByTestId('record-sheet');
    await expect(record).toHaveAccessibleName(/Atlas.*record sheet/i);
    const svgName = await battlePanel(page)
      .getByTestId('record-sheet-unit-name')
      .innerText();
    expect(await selectedUnitId(page)).toBe(openingSelection);
    await closeBattlePanel(page);

    if (SHOT_DIR) {
      // Move off the board so no hover tooltip covers the SVG shot.
      await page.mouse.move(0, 0);
      await page
        .getByTestId('map-panel')
        .screenshot({ path: path.join(SHOT_DIR, 'battle-svg.png') });
    }

    // Turn on Orbit and wait for a rendered frame.
    await openBattleViewTools(page);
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

    // Zoom now drives Orbit. Only tools for the hidden board disappear.
    for (const id of ['zoom-in-btn', 'zoom-out-btn']) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    for (const testId of [
      'reset-view-btn',
      'projection-toggle',
      'overlay-toggle-arcs',
      'overlay-toggle-los',
      'minimap',
    ]) {
      await expect(page.getByTestId(testId), testId).toHaveCount(0);
    }
    await expect(page.getByTestId('battle-view-3d-overlay-hint')).toHaveText(
      'Orbit shows every order and mark. Tabletop adds terrain layers.',
    );
    await expect(toggle).toHaveAccessibleName('Orbit 3D inspection');
    await expect(toggle).toHaveText('Orbit');
    await expect(
      page.getByTestId('orbit-return-tabletop'),
    ).toHaveAccessibleName('Back to Tabletop');
    await expect(host).toHaveAttribute('role', 'region');
    await expect(host).toHaveAttribute(
      'aria-label',
      '3D battle map, camera heading 0 degrees',
    );
    await expect(host).toHaveAttribute(
      'aria-description',
      /Arrow keys explore hexes/,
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

    await expectCentred(page, 'battle-view-3d-toggle', 'svg');
    await closeBattlePanel(page);
    await expectCentred(page, 'battle-view-3d-rotate-left', 'svg');
    await expectCentred(page, 'battle-view-3d-rotate-right', 'svg');

    // Right-drag slides the board, so the canvas swallows the context menu.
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
    await page.mouse.click(near.x, near.y);
    await expect(record).toHaveAccessibleName(/Atlas.*record sheet/i);
    await expect(
      battlePanel(page).getByTestId('record-sheet-unit-name'),
    ).toHaveText(svgName);
    expect(await selectedUnitId(page)).toBe(openingSelection);
    await closeBattlePanel(page);

    // The active player is selected by the turn engine. Roll initiative,
    // pass movement and let the enemy move before taking aim.
    const beforeActivation = Number(
      await host.getAttribute('data-frame-count'),
    );
    await beginPlayerMovement(page);
    await expect.poll(() => selectedUnitId(page)).toBe(unitId);
    await expect
      .poll(async () => (await rings(page, unitId))?.selection)
      .toBe('#fbbf24');
    await waitForNextFrame(page, beforeActivation);
    await declineActivation(page).click();
    await completePhase(page, 'Lock Movement');
    await expect(page.getByTestId('attack-intent-composer')).toBeVisible();
    await expect.poll(() => selectedUnitId(page)).toBe(unitId);
    await settle(page);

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
    const aimed = await aimWheelAtFirstTarget(page);
    expect(aimed.targetId).toBe(enemyId);
    await expect.poll(() => focusedTargetId(page)).toBe(enemyId);
    await page.mouse.move(0, 0);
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
    await page.getByRole('button', { name: 'Undo last order' }).click();
    await expect(aimed.fire).toBeDisabled();
    await expect
      .poll(async () => (await rings(page, enemyId))?.target)
      .toBeNull();

    // Board hotkeys must leave the hidden SVG camera unchanged.
    await host.focus();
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

    // The same actor is selected on return to Tabletop.
    await mapTools(page, 'View');
    await toggle.click();
    await closeBattlePanel(page);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    await expect(page.getByTestId(`unit-token-${unitId}`)).toBeVisible();
    await expect(page.getByTestId('zoom-in-btn')).toBeVisible();
    expect(await selectedUnitId(page)).toBe(unitId);
    await expect.poll(() => storedBattleView3d(page)).toBe(false);

    expect(threeWarnings, 'three / R3F deprecation warnings').toEqual([]);
  });

  test('the movement facing arrow follows Orbit yaw without turning the unit', async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/gameplay/games/demo');
    await beginPlayerMovement(page);
    const glyph = page
      .getByTestId('facing-picker-trigger')
      .getByTestId('facing-picker-glyph');
    await expect(glyph).toHaveAttribute('data-facing', /^[0-5]$/);
    const facing = (await glyph.getAttribute('data-facing'))!;
    const direction = async () => {
      await expect(glyph).toBeVisible();
      await expect(glyph).toHaveAttribute('data-facing', facing);
      // Read the painted arrow in screen coordinates, independently of the
      // hidden board and the glyph's own reported heading.
      const vector = await glyph
        .locator('[data-part="shaft"]')
        .evaluate((el) => {
          const shaft = el as SVGLineElement;
          const matrix = shaft.getScreenCTM()!;
          const tail = shaft.getPointAtLength(0).matrixTransform(matrix);
          const tip = shaft
            .getPointAtLength(shaft.getTotalLength())
            .matrixTransform(matrix);
          return { x: tip.x - tail.x, y: tip.y - tail.y };
        });
      expect(Math.hypot(vector.x, vector.y)).toBeGreaterThan(0);
      return screenAngle(vector);
    };
    const tabletop = await direction();
    const tools = await mapTools(page, 'View');
    await tools.getByTestId('battle-view-3d-toggle').click();
    await waitForNextFrame(page, 0);
    await closeBattlePanel(page);
    const host = page.getByTestId('battle-view-3d');
    await expect(host).toHaveAttribute('data-heading-step', '0');
    // The heading button reports the destination before a tween finishes.
    // Wait for world east on the rendered camera, at one common elevation.
    const { player } = await unitIdsBySide(page);
    const waitForEast = async (degrees: 90 | 270) => {
      await expect
        .poll(
          async () => {
            const east = await page.evaluate((id) => {
              const camera = window.__MEKSTATION_BATTLE_VIEW_3D__!;
              const a = camera.projectHexAtUnitHeight(0, 0, id)!;
              const b = camera.projectHexAtUnitHeight(2, -1, id)!;
              return { x: b.x - a.x, y: b.y - a.y };
            }, player);
            return angleGap(screenAngle(east), degrees);
          },
          { timeout: 30_000 },
        )
        .toBeLessThan(0.01);
      await settle(page);
    };
    await waitForEast(90);
    const initial = await direction();
    await page.screenshot({ path: info.outputPath('orbit-facing-0.png') });
    for (let step = 1; step <= 3; step++) {
      const frame = Number(await host.getAttribute('data-frame-count'));
      await host.getByTestId('battle-view-3d-rotate-right').click();
      await expect(host).toHaveAttribute('data-heading-step', String(step));
      await waitForNextFrame(page, frame);
    }
    await expect(page.getByTestId('hex-grid')).toBeHidden();
    await waitForEast(270);
    expect.soft(angleGap(await direction(), initial + 180)).toBeLessThan(1);
    await page.screenshot({ path: info.outputPath('orbit-facing-180.png') });

    // At a half turn South is above North and the left arm selects East.
    // Read top to bottom and left to right, independently of DOM order.
    const mover = await projectUnit(page, player);
    if (!mover) throw new Error('Orbit lost the withdrawing unit');
    await battleMenu(page).click();
    await page.getByTestId('withdraw-disclosure-toggle').click();
    const pad = page.getByTestId('withdraw-edge-picker');
    await expect(pad).toBeVisible();
    const coversMover = await battlePanel(page).evaluate((menu, point) => {
      const box = menu.getBoundingClientRect();
      return (
        point.x >= box.left &&
        point.x <= box.right &&
        point.y >= box.top &&
        point.y <= box.bottom
      );
    }, mover);
    expect(coversMover, 'Withdrawal covers the Orbit unit').toBe(false);
    expect(await projectUnit(page, player)).toEqual(mover);
    await expectWholeMoveCosts(battlePanel(page));
    await expectClearBoard(page, 'Withdrawal in Orbit');
    const keys = pad.getByRole('radio');
    await expect(keys).toHaveCount(4);
    const arms = await keys.evaluateAll((buttons) =>
      buttons
        .map((button) => {
          const { x, y } = button.getBoundingClientRect();
          return {
            x,
            y,
            letter: button.textContent,
            name: button.getAttribute('aria-label'),
          };
        })
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map(({ letter, name }) => [letter, name]),
    );
    expect(arms).toEqual([
      ['S', 'South'],
      ['E', 'East'],
      ['W', 'West'],
      ['N', 'North'],
    ]);
    await expect(pad.getByRole('radio', { checked: true })).toHaveCount(0);
    await pad.getByRole('radio', { name: 'North' }).press('ArrowLeft');
    await expect(pad.getByRole('radio', { name: 'East' })).toBeChecked();
    await expect(
      page.getByTestId('withdraw-declare-button'),
    ).toHaveAccessibleName('Withdraw unit toward east edge');
    await page.screenshot({
      path: info.outputPath('orbit-withdrawal-180.png'),
    });
    await page.getByTestId('withdraw-cancel').click();
    await closeBattlePanel(page);
    await mapTools(page, 'View');
    await page.getByTestId('orbit-return-tabletop').click();
    await closeBattlePanel(page);
    await expect(host).toHaveCount(0);
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    expect(angleGap(await direction(), tabletop)).toBeLessThan(1);
  });

  // A record inspection and a trip through history must leave the
  // camera and map controls usable at both desktop and phone widths.
  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 568, height: 320 },
    { width: 1440, height: 900 },
  ]) {
    test(`Orbit camera buttons rotate both ways and exit at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const session = new GameSessionPage(page);
      await session.navigate('demo');
      await session.waitForGameLoaded();

      const { player: unitId } = await unitIdsBySide(page);
      await page.getByTestId(`unit-token-${unitId}`).click();
      await expect(battlePanel(page)).toHaveAttribute(
        'data-battle-panel',
        'unit',
      );
      await expect(
        battlePanel(page).getByTestId('record-sheet'),
      ).toHaveAccessibleName(/Atlas.*record sheet/i);
      await closeBattlePanel(page);
      await openBattleViewTools(page);
      const toggle = page.getByTestId('battle-view-3d-toggle');
      await toggle.click();
      const host = page.getByTestId('battle-view-3d');
      await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
        timeout: 30_000,
      });

      await closeBattlePanel(page);
      const logToggle = await showEventLogToggle(page);
      await logToggle.click();
      await expect(logToggle).toHaveAttribute('aria-expanded', 'true');
      if (viewport.width <= 568) {
        await expect(page.getByTestId('event-log-close')).toBeFocused();
        await page.getByTestId('event-log-search-open').click();
      }
      await expect(page.getByTestId('event-log-search')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(battleMenu(page)).toBeFocused();

      // The initial perspective must keep both units inside a phone's sides.
      const { enemy } = await unitIdsBySide(page);
      const expectUnitsInView = async () => {
        for (const id of [unitId, enemy]) {
          const point = await projectUnit(page, id);
          expect(point?.x).toBeGreaterThan(16);
          expect(point?.x).toBeLessThan(viewport.width - 16);
        }
      };
      await expectUnitsInView();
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
      await expectUnitsInView();
      await left.click();
      await expect(host).toHaveAttribute('data-heading-step', '0');
      await left.click();
      await expect(host).toHaveAttribute('data-heading-step', '5');
      const heading = page.getByTestId('battle-view-3d-heading');
      await expect(heading).toHaveText('View 300 deg');
      await expect(heading).toHaveRole('status');
      await expect(heading).toHaveCSS('clip-path', 'inset(50%)');

      // Check both plates at every snap, including the two headings
      // that place the opposing unit against a phone's right edge.
      for (let step = 0; step < 6; step++) {
        await right.click();
        await expect(host).toHaveAttribute('data-heading-step', String(step));
        await settle(page);
        await expectUnitsInView();
        for (const id of [unitId, enemy]) {
          const plate = host.locator(`svg[data-unit-id="${id}"]`);
          await expect(plate).toBeVisible();
          const box = (await plate.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(8);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 8);
        }
      }

      // Enlarge the actual 3D board from the same tools as the tabletop.
      await mapTools(page, 'View');
      if (viewport.width <= 568) {
        const spacing = async () => {
          const a = (await projectUnit(page, unitId))!;
          const b = (await projectUnit(page, enemy))!;
          return Math.hypot(a.x - b.x, a.y - b.y);
        };
        await page.waitForTimeout(400);
        const initial = await spacing();
        await page.getByTestId('zoom-in-btn').click({ timeout: 3000 });
        await expect.poll(spacing).toBeGreaterThan(initial * 1.1);
        await page.getByTestId('zoom-out-btn').click();
        await expect.poll(spacing).toBeCloseTo(initial, 0);
      }
      // Exit: Back to Tabletop leaves Orbit for the playable board.
      await page.getByTestId('orbit-return-tabletop').click();
      await closeBattlePanel(page);
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');
      await expect(host).toHaveCount(0);
      await expect(page.getByTestId('hex-grid')).toBeVisible();
    });
  }

  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ]) {
    test(`the movement record keeps both Orbit figures clear at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/gameplay/games/demo');
      await beginPlayerMovement(page);
      const { player, enemy } = await unitIdsBySide(page);
      const tools = await mapTools(page, 'View');
      await tools.getByTestId('battle-view-3d-toggle').click();
      await waitForNextFrame(page, 0);
      await closeBattlePanel(page);
      const host = page.getByTestId('battle-view-3d');
      // Covering a unit or waypoint while reading must leave the player's
      // projection, selected actor and destination intact on return.
      for (const state of ['initial', 'draft', 'opposite']) {
        const heading = state === 'opposite' ? 3 : 0;
        for (let step = 0; step < heading; step++) {
          const frame = Number(await host.getAttribute('data-frame-count'));
          await host.getByTestId('battle-view-3d-rotate-right').click();
          await waitForNextFrame(page, frame);
        }
        await expect(host).toHaveAttribute(
          'data-heading-step',
          String(heading),
        );
        await settle(page);
        let waypoint: Point | null = null;
        if (state === 'draft') {
          // The reachable W3 hex just below and to the right of the Atlas.
          const hex = { q: -1, r: 5 };
          waypoint = await page.evaluate(({ q, r }) => {
            const probe = window.__MEKSTATION_BATTLE_VIEW_3D__!;
            return probe.projectHex(q, r);
          }, hex);
          if (!waypoint) throw new Error('Orbit lost the draft hex');
          await page.mouse.click(waypoint.x, waypoint.y);
          await expect.poll(() => composedWaypoint(page)).toEqual(hex);
          await settle(page);
        }
        const units = [player, enemy];
        const projections = () =>
          Promise.all(units.map((id) => projectUnit(page, id)));
        const before = await projections();
        expect(before).not.toContain(null);
        const selected = await selectedUnitId(page);
        const destination = await composedWaypoint(page);
        await page.getByTestId('compact-focus').click();
        await page.getByTestId('compact-unit').click();
        const sheet = battlePanel(page);
        await expect(sheet.getByTestId('record-sheet')).toBeVisible();
        await expect(sheet).toHaveAttribute('data-battle-panel', 'unit');
        await expect(sheet).toHaveAttribute('data-unit-record', 'read-only');
        await settle(page);
        await expectClearBoard(page, 'Orbit movement record');
        await expect(sheet).toBeInViewport({ ratio: 1 });
        expect(await projections()).toEqual(before);
        await sheet.getByTestId('compact-panel-close').click();
        await expect(sheet).toBeHidden();
        await settle(page);
        await expect(host).toHaveAttribute(
          'data-heading-step',
          String(heading),
        );
        expect(await projections()).toEqual(before);
        expect(await selectedUnitId(page)).toBe(selected);
        expect(await composedWaypoint(page)).toEqual(destination);
        await expectClearBoard(page, 'Return to Orbit movement');
        if (waypoint) {
          await page.getByTestId('undo-step').click();
          await expect.poll(() => composedWaypoint(page)).toBeNull();
        }
      }
    });
  }

  test('falls back to the 2.5D board with a notice when the WebGL context is lost', async ({
    page,
  }) => {
    const session = new GameSessionPage(page);
    await session.navigate('demo');
    await session.waitForGameLoaded();
    await openBattleViewTools(page);
    await page.getByTestId('battle-view-3d-toggle').click();
    const host = page.getByTestId('battle-view-3d');
    await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
      timeout: 30_000,
    });
    await closeBattlePanel(page);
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
    expect(await mapControlsOverlapping(page, 'battle-view-3d-notice')).toEqual(
      [],
    );
    // The toggle is stowed. The visible Map button receives focus.
    await expect(page.getByTestId('compact-map')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('battle-view-3d-toggle')).toBeVisible();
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
    // The Orbit route and the hidden SVG board must describe the same move.
    // Compose it from the canvas, choose a gait and commit from the edge.
    await page.setViewportSize({ width: 1280, height: 720 });
    await startPlayerMovementSkirmish(page);
    await expect(page.getByTestId('phase-name')).toContainText(/Movement/i);
    const unitId = await activeMover(page);
    const eventsBefore = await page.evaluate(
      () =>
        window.__ZUSTAND_STORES__?.gameplay.getState().session?.events.length ??
        0,
    );

    const viewTools = await openBattleViewTools(page);
    await viewTools.getByTestId('battle-view-3d-toggle').click();
    const host = page.getByTestId('battle-view-3d');
    await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
      timeout: 30_000,
    });
    // The flyout now holds only the Orbit toggle, its (icon-only) overlay
    // hint and Back to Tabletop; the Terrain group folds away.
    await expect(page.getByTestId('battle-view-3d-overlay-hint')).toHaveText(
      'Orbit shows every order and mark. Tabletop adds terrain layers.',
    );
    await expect(page.getByTestId('compact-terrain')).toHaveCount(0);
    await expect(page.getByTestId('compact-targeting')).toBeVisible();
    await expect(
      viewTools
        .getByTestId('zoom-controls')
        .getByTestId('battle-view-3d-toggle'),
    ).toHaveAttribute('aria-pressed', 'true');
    // Close the flyout so the canvas, not the panel, takes the hex click.
    await closeBattlePanel(page);
    await expect(page.getByTestId('movement-step')).toHaveAttribute(
      'data-move-step',
      'plot-or-stay',
    );

    const nameplate = page.getByTestId('orbit-unit-name');
    await expect(
      nameplate.getByTestId('tabletop-label-side-allied'),
    ).toBeVisible();
    await expect(
      page
        .getByTestId('orbit-other-name')
        .getByTestId('tabletop-label-side-opposing')
        .first(),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="orbit-cost"]:visible text').first(),
    ).toHaveText(/^[WRJ]\d+/);
    await expect(nameplate).toHaveAttribute('data-unit-id', unitId);
    await expect(nameplate).toHaveCSS('pointer-events', 'none');
    await expect(nameplate).toHaveText(/\S/);

    await page.setViewportSize({ width: 320, height: 568 });
    await expect(
      page.getByTestId('compact-hold').getByTestId('movement-lock-in-btn'),
    ).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });
    await settle(page);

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
    const picker = page.getByTestId('facing-picker-trigger');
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

    // Pick the gait in the panel, then commit from the edge of the board.
    const walkOption = page.getByTestId('budget-option-walk');
    const budgetOption = (await walkOption.count())
      ? walkOption
      : page.locator('[data-testid^="budget-option-"]').first();
    await budgetOption.click();
    const lockIn = page.getByTestId('movement-lock-in-btn');
    await expect(lockIn).toBeEnabled();
    await checkOrbitRoute(page, unitId);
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
    const unitId = await activeMover(page);
    const view = page.getByTestId('compact-map');
    const options = await openBattleViewTools(page);
    const toggle = options.getByTestId('battle-view-3d-toggle');
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');

    // Tabletop is the primary play view; the legacy projection toggle then
    // steps Tabletop -> top-down -> isometric -> top-down. Tabletop and
    // isometric turn the camera from the turn group on the board; top-down
    // cannot turn.
    const projection = options.getByTestId('projection-toggle');
    const tabletop = options.getByTestId('projection-tabletop');
    const rotateLeft = page.getByTestId('projection-rotate-left');
    const rotateRight = page.getByTestId('projection-rotate-right');
    await expect(tabletop).toHaveAttribute('aria-pressed', 'true');
    for (const [mode, label, turns] of [
      ['tabletop', 'Tabletop', true],
      ['topDown', 'top-down', false],
      ['isometric2d', 'isometric', true],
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
      if (turns) {
        const heading = page.getByTestId('isometric-rotation-heading');
        await expect(heading).toHaveAttribute(
          'data-isometric-rotation-degrees',
          /^(0|60|120|180|240|300)$/,
        );
        const start = await cameraHeading(page);
        await rotateRight.click();
        await expect(heading).toHaveAttribute(
          'data-isometric-rotation-degrees',
          String((start + 60) % 360),
        );
        await rotateLeft.click();
        await expect(heading).toHaveAttribute(
          'data-isometric-rotation-degrees',
          String(start),
        );
        // A camera turn on the board leaves the View group open (or reopens it).
        await mapTools(page, 'View');
      } else {
        await expect(rotateLeft).toHaveCount(0);
        await expect(rotateRight).toHaveCount(0);
        await expect(
          page.getByTestId('isometric-rotation-heading'),
        ).toHaveCount(0);
      }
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
    // Escape closes the flyout and hands focus back to Map.
    await mapTools(page, 'View');
    await closeBattlePanel(page);
    await expect(view).toHaveAttribute('aria-expanded', 'false');
    await expect(view).toBeFocused();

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
    await expect(page.getByTestId('movement-step')).toHaveAttribute(
      'data-move-step',
      'plot-or-stay',
    );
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

    // Reopen View with the facing picker up: every flyout control is still on
    // top, and a real click (Playwright's actionability check fails if
    // anything else would receive it) turns Orbit on.
    await mapTools(page, 'View');
    expect(await coveredMapControls(page)).toEqual([]);
    await toggle.click();
    // Orbit keeps the toggle and Back to Tabletop in the flyout; the Terrain
    // group folds away.
    const orbitToggle = options
      .getByTestId('zoom-controls')
      .getByTestId('battle-view-3d-toggle');
    await expect(orbitToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(projection).toHaveCount(0);
    await expect(page.getByTestId('compact-terrain')).toHaveCount(0);
    await expect(page.getByTestId('compact-targeting')).toBeVisible();
    await expect(page.getByTestId('battle-view-3d')).toHaveAttribute(
      'data-frame-rendered',
      'true',
      { timeout: 30_000 },
    );
    expect(await coveredMapControls(page)).toEqual([]);

    // Back to Tabletop leaves Orbit for the Tabletop play view, even though
    // the SVG board was on top-down when Orbit opened. Focus stays in the
    // flyout, Escape hands it to Map, and the next Enter reopens View without
    // advancing the battle.
    await expect(orbitToggle).toBeFocused();
    await page.getByTestId('orbit-return-tabletop').press('Enter');
    await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);
    await expect(page.getByTestId('hex-grid')).toBeVisible();
    await expect(options).toHaveAttribute('data-map-section', 'View');
    await expect(options.locator(':focus')).toHaveCount(1);
    await closeBattlePanel(page);
    await expect(view).toBeFocused();
    await expect(view).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(view).toHaveAttribute('aria-expanded', 'true');
    expect(await composedWaypoint(page)).toEqual(destination);
    await expect(options).toBeVisible();
    await expect(options).toHaveAttribute('data-map-section', 'View');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(tabletop).toHaveAttribute('aria-pressed', 'true');
    await expect(projection).toHaveAttribute(
      'data-map-projection-current-mode',
      'tabletop',
    );
    await expect(rotateLeft).toBeVisible();
    await expect(rotateRight).toBeVisible();
    expect(await coveredMapControls(page)).toEqual([]);
  });

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    test(`draws trench, rampart, mines and tunnel entrances, and takes orders by keyboard and menu at ${viewport.width}x${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/gameplay/sandbox');
      await page.getByLabel('Terrain').selectOption('river-tunnel');
      await page.getByRole('button', { name: 'Fight', exact: true }).click();
      await expect(page.getByTestId('sp-advance-phase-button')).toBeVisible({
        timeout: 30_000,
      });
      await beginPlayerMovement(page);

      await mapTools(page, 'View');
      await page.getByTestId('battle-view-3d-toggle').click();
      const host = page.getByTestId('battle-view-3d');
      await expect(host).toHaveAttribute('data-frame-rendered', 'true', {
        timeout: 30_000,
      });
      await closeBattlePanel(page);

      // Only generated maps have works and only this one has a tunnel, so the
      // works are laid by the battle's own record of changed ground.
      const works = [
        { hex: { q: 0, r: 2 }, type: 'trench' },
        { hex: { q: 1, r: 1 }, type: 'rampart' },
      ];
      const at = async (q: number, r: number) => {
        const point = await page.evaluate(
          ([q, r]) => window.__MEKSTATION_BATTLE_VIEW_3D__!.projectHex(q, r),
          [q, r] as const,
        );
        if (!point) throw new Error(`hex ${q},${r} is outside the picture`);
        return point;
      };
      const amber = () =>
        Promise.all(
          works.map(async ({ hex }) =>
            amberPixels(page, await at(hex.q, hex.r)),
          ),
        );
      expect(await amber()).toEqual([0, 0]);
      const lay = () =>
        page.evaluate((works) => {
          const store = window.__ZUSTAND_STORES__!.gameplay;
          const session = store.getState().session!;
          const mine = { damagePerLeg: 6, density: 10, hidden: true };
          store.setState({
            session: {
              ...session,
              currentState: {
                ...session.currentState,
                terrainOverrides: Object.fromEntries(
                  works.map(({ hex, type }) => [
                    `${hex.q},${hex.r}`,
                    { hex, terrain: type, elevation: 0 },
                  ]),
                ),
                minefields: {
                  '-1,3': { ...mine, detectedBySides: ['player'] },
                  '-1,2': { ...mine, detectedBySides: ['opponent'] },
                },
              },
            } as typeof session,
          });
        }, works);
      await lay();
      for (const index of [0, 1])
        await expect
          .poll(async () => (await amber())[index], {
            message: works[index].type,
          })
          .toBeGreaterThan(40);

      // The signs stand on their hexes, and the enemy's own mines stay secret.
      const marks = page.getByTestId('battle-view-3d-marks');
      await expect(marks.getByTestId('map-mine--1,3')).toBeVisible();
      await expect(page.getByTestId('map-mine--1,2')).toHaveCount(0);
      const entrance = marks.getByTestId('map-tunnel--2,5');
      await expect(entrance).toBeVisible();
      const sign = (await entrance.boundingBox())!;
      const foot = await at(-2, 5);
      expect(Math.abs(sign.x + sign.width / 2 - foot.x)).toBeLessThan(4);

      // The orders menu of a hex, and back to the map.
      const trench = await at(0, 2);
      await page.mouse.click(trench.x, trench.y, { button: 'right' });
      const center = page.getByRole('menuitem', { name: 'Center Here' });
      await expect(center).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(center).toHaveCount(0);

      // Plot and give a move with the keyboard alone.
      const mover = (await selectedUnitId(page))!;
      await host.focus();
      await page.keyboard.press('ArrowUp');
      await expect(marks.getByTestId('tabletop-keyboard-cursor')).toBeVisible();
      await page.keyboard.press('Enter');
      await expect.poll(() => composedWaypoint(page)).toEqual({ q: -2, r: 4 });
      // A phone folds the speeds away.
      if (viewport.width < 720)
        await page.getByTestId('compact-orders').press('Enter');
      await page.getByTestId('budget-option-walk').press('Enter');
      const lockIn = page.getByTestId('movement-lock-in-btn');
      await expect(lockIn).toBeEnabled();
      await lockIn.press('Enter');
      await expect
        .poll(() =>
          page.evaluate(
            (id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.unitHex(id),
            mover,
          ),
        )
        .toEqual({ q: -2, r: 4 });
    });
  }

  test('takes a kick at the enemy beside the unit', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { player, enemy } = await preparePhysicalLayout(page);
    await openBattleViewTools(page);
    await page.getByTestId('battle-view-3d-toggle').click();
    await expect(page.getByTestId('battle-view-3d')).toHaveAttribute(
      'data-frame-rendered',
      'true',
      { timeout: 30_000 },
    );
    await closeBattlePanel(page);

    // The low block a 'Mech is drawn as without its model, at its foot.
    const blockOf = (id: string) =>
      page.evaluate((unitId) => {
        const view = window.__MEKSTATION_BATTLE_VIEW_3D__!;
        const { q, r } = view.unitHex(unitId)!;
        return view.projectHex(q, r)!;
      }, id);

    // The right button opens the orders of the figure it points at, here of one
    // close behind another.
    for (const [id, name] of [
      [player, /Atlas/],
      [enemy, /Awesome/],
    ] as const) {
      const block = await blockOf(id);
      await page.mouse.click(block.x, block.y, { button: 'right' });
      await expect(page.getByRole('menu', { name })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name })).toHaveCount(0);
    }

    // The line of sight runs to what the pointer is over.
    const at = await blockOf(enemy);
    const line = page
      .getByTestId('battle-view-3d-marks')
      .getByTestId('los-overlay');
    await page.mouse.move(0, 0);
    await page.keyboard.press('l');
    await expect(line).toHaveCount(0);
    await page.mouse.move(at.x, at.y);
    await expect(line).toHaveCount(1);

    // The land past the edge answers neither the pointer nor a click.
    const beyond = await page.evaluate(
      (ids) => {
        const view = window.__MEKSTATION_BATTLE_VIEW_3D__!;
        const canvas = document.querySelector(
          '[data-testid="battle-view-3d-canvas"] canvas',
        );
        // Under a unit the pick finds no ground either.
        const taken = ids.map((id) => view.unitHex(id)!);
        const isFree = ({ x, y }: { x: number; y: number }) =>
          document.elementFromPoint(x, y) === canvas && !view.pickHex(x, y);
        for (let ring = 1; ring < 60; ring++)
          for (const [q, r] of [
            [ring, 0],
            [-ring, 0],
            [0, ring],
            [0, -ring],
            [ring, -ring],
            [-ring, ring],
          ]) {
            const point = view.projectHex(q, r);
            if (taken.some((hex) => hex.q === q && hex.r === r)) continue;
            if (point && isFree(point)) return point;
          }
        return null;
      },
      [player, enemy],
    );
    expect(beyond, 'land past the edge in view').not.toBeNull();
    await page.mouse.move(beyond!.x, beyond!.y);
    await expect(line).toHaveCount(0);
    const choices = () =>
      page.evaluate(() =>
        JSON.stringify(window.__ZUSTAND_STORES__?.gameplay.getState().ui),
      );
    const before = await choices();
    await page.mouse.click(beyond!.x, beyond!.y);
    await settle(page);
    expect(await choices()).toBe(before);
    await expect(page.getByRole('menu')).toHaveCount(0);

    await page.mouse.move(at.x, at.y);
    await expect(line).toHaveCount(1);
    await page.keyboard.press('l');
    await expect(line).toHaveCount(0);

    // The enemy's figure takes the click, one hex from the kicker.
    await page.mouse.click(at.x, at.y);
    const orders = await openOrders(page);
    await expect(orders.getByRole('radio', { name: /Awesome/ })).toBeChecked();
    await orders
      .locator('[data-testid^="physical-attack-preview-toggle-kick-"]')
      .first()
      .click();
    await page.getByTestId('physical-forecast-confirm-button').click();
    const kicks = () =>
      page.evaluate(() =>
        window
          .__ZUSTAND_STORES__!.gameplay.getState()
          .session!.events.filter(
            (event) => event.type === 'physical_attack_declared',
          )
          .map(({ payload }) => {
            const { attackerId, targetId, attackType } = payload as {
              attackerId: string;
              targetId: string;
              attackType: string;
            };
            return { attackerId, targetId, attackType };
          }),
      );
    await expect.poll(kicks).toContainEqual({
      attackerId: player,
      targetId: enemy,
      attackType: 'kick',
    });
    await expect(page.getByTestId('battle-view-3d')).toBeVisible();

    // Past the line the land is darker at once, and far out it is one haze.
    await closeBattlePanel(page);
    await page.mouse.move(720, 500);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 400);
    await page.mouse.move(0, 0);
    await settle(page);
    const light = await lightAroundEdge(page);
    expect(light.outside / light.inside).toBeLessThan(0.85);
    expect(light.farSpread).toBeLessThan(6);
  });

  test('keeps the land beside a mountain before the sky from a low camera', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/gameplay/sandbox');
    await page.getByRole('tab', { name: 'Generated Maps' }).click();
    const stored = () =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('mekstation.sandbox.setup') ?? '{}')
            .map?.kind,
      );
    await expect.poll(stored).toBe('generated');
    const fight = page.getByRole('button', { name: 'Fight', exact: true });
    await expect(fight).toBeEnabled();
    await page.evaluate(() => {
      const key = 'mekstation.sandbox.setup';
      const setup = JSON.parse(localStorage.getItem(key)!);
      const { recipe } = setup.map;
      const site = {
        ...recipe.site,
        landform: 'mountain_side',
        water: 'none',
        settlement: 'none',
      };
      const size = { radius: 10, halfWidth: 20, seed: 7 };
      setup.map.recipe = { ...recipe, ...size, site };
      localStorage.setItem(key, JSON.stringify(setup));
    });
    await page.reload();
    await expect(fight).toBeEnabled();
    await fight.click();
    await expect(page.getByTestId('sp-advance-phase-button')).toBeVisible({
      timeout: 30_000,
    });
    await mapTools(page, 'View');
    await page.getByTestId('battle-view-3d-toggle').click();
    await expect(page.getByTestId('battle-view-3d')).toHaveAttribute(
      'data-frame-rendered',
      'true',
      { timeout: 30_000 },
    );
    await closeBattlePanel(page);
    for (let i = 0; i < 5; i++)
      await page.getByTestId('battle-view-3d-rotate-right').click();
    await page.mouse.move(600, 560);
    await page.mouse.down();
    await page.mouse.move(660, 310, { steps: 5 });
    for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -200);
    await settle(page);
    const { data, info } = await sharp(await page.screenshot())
      .raw()
      .toBuffer({ resolveWithObject: true });
    await page.mouse.up();

    // The sky has its lowest colour in a thin band only. Where land is lost to
    // it, that colour stands from the line of the sky down to the board.
    const lowest = [0xa9, 0xc0, 0xc2];
    let tallest = 0;
    for (let x = 80; x < 1360; x += 20) {
      let run = 0;
      for (let y = 0; y < info.height; y++) {
        const at = info.channels * (x + y * info.width);
        const same = lowest.every((c, i) => Math.abs(data[at + i] - c) < 4);
        run = same ? run + 1 : 0;
        tallest = Math.max(tallest, run);
      }
    }
    expect(tallest).toBeLessThan(20);
  });
});
