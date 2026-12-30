/**
 * Tactical command journey E2E.
 *
 * Proves the playable tactical screen can drive a visible movement command from
 * setup through preview, commit, state update, and event-log evidence.
 *
 * Live battles run on the one battle surface every width shares: the root is
 * `desktop-battle` on a wide screen and `compact-battle` below it, with the
 * same `compact-*` edge controls, Orders panel and heading control inside.
 * The `/e2e/tactical-map` harness is a standalone board and keeps the legacy
 * map toolbar.
 *
 * @tags @game @command-screen @movement
 */

import { test, expect, type Locator, type Page } from '@playwright/test';

import {
  beginPlayerMovement,
  completePhase,
  plotGroundRoute,
  preparePhysicalLayout,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import { expectClearBoard, showPad } from './helpers/mobileBattle';
import {
  battleAdvance as phaseAdvance,
  declineActivation as passActivation,
  closeBattlePanel,
  expectBattleRoot,
  expectMovePrice,
  expectPanelClosed,
  leaveOrders,
  openMovementKey,
  openOrders,
} from './helpers/sharedBattle';
import {
  FACING_NEIGHBOUR_OFFSETS,
  angleGap,
  hexTestId,
  nearestFacing,
  probeTabletopBoard,
  realClickOwner,
  screenAngle,
  waitForStableBoard,
  type IAxial,
  type IPickSample,
  type ITabletopProbe,
} from './helpers/tabletopPickGeometry';

interface HexCoord {
  readonly q: number;
  readonly r: number;
}

interface MovementDestination {
  readonly unitId: string;
  readonly destination: HexCoord;
  readonly center: {
    readonly x: number;
    readonly y: number;
  };
  readonly visibleInViewport: boolean;
  readonly eventCount: number;
}

interface MovementCommitProof {
  readonly position: HexCoord;
  readonly eventCount: number;
  readonly appendedEventTypes: readonly string[];
  readonly selectedUnitId: string | null;
}

test.setTimeout(120_000);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

async function readPhysicalLayoutProof(page: Page) {
  return page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay;
    const session = gameplay?.getState().session;
    if (!session) throw new Error('Physical fixture session missing');
    return {
      phase: session.currentState.phase,
      eventCount: session.events.length,
      phaseChanges: session.events.filter(
        (event) => event.type === 'phase_changed',
      ).length,
    };
  });
}

/** Rest the pointer on a control so no hex is hovered while the board is read. */
async function parkPointer(page: Page): Promise<void> {
  await page.getByTestId('compact-status').hover();
}

/**
 * Live battles share one surface at every width. Only the root is named by
 * size, each inner control keeps its `compact-*` id and no desktop-only id
 * remains. Standalone boards (the `/e2e/tactical-map` harness, replays) have
 * no such root and keep their own toolbar.
 */
async function expectSharedBattle(page: Page, wide: boolean): Promise<void> {
  const root = await expectBattleRoot(page, wide);
  for (const id of ['compact-status', 'compact-menu', 'compact-map'])
    await expect(root.getByTestId(id), id).toBeVisible();
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 1018, height: 876 },
]) {
  test(`physical planning preserves pointer access to phase controls at ${viewport.width}x${viewport.height} @game @combat @command-screen`, async ({
    page,
  }, testInfo) => {
    const wide = viewport.width >= 1024;
    await page.setViewportSize(viewport);
    const nativeDialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      nativeDialogs.push(dialog.type());
      await dialog.dismiss();
    });
    await preparePhysicalLayout(page);
    await expectSharedBattle(page, wide);
    const panel = page.getByTestId('compact-panel');
    const orders = page.getByTestId('compact-orders');
    const planning = panel.getByTestId('combat-planning-panel-physical');
    // The battle corner's Pass is the one way to end an activation without an
    // attack. The melee panel mounts no Skip of its own.
    const pass = passActivation(page);
    const skip = page.getByTestId('physical-attack-skip-button');
    const opening = await readPhysicalLayoutProof(page);
    await expect(panel).toBeHidden();
    if (wide) {
      // The unit sheet opens in the shared panel from the unit chip. It must
      // not take or duplicate the melee order's controls.
      const sheet = page.getByTestId('record-sheet-panel');
      await expect(sheet).toBeHidden();
      const inspect = page.getByTestId('compact-unit');
      await expect(inspect).toHaveAttribute('aria-expanded', 'false');
      await inspect.click();
      await expect(inspect).toHaveAttribute('aria-expanded', 'true');
      await expect(panel).toHaveAttribute('data-battle-panel', 'unit');
      await expect(sheet).toBeVisible();
      await expect(panel.getByTestId('record-sheet-unit-name')).toContainText(
        'Atlas',
      );
      await expect(pass).toHaveCount(1);
      await pass.click({ trial: true });
      await expect(skip).toHaveCount(0);
      // The shared panel keeps the orders mounted behind the sheet. None
      // of their controls may be visible or exposed to a screen reader.
      await expect(orders).toHaveAttribute('aria-expanded', 'false');
      await expect(planning).toBeHidden();
      await expect(
        panel.locator('[data-testid^="physical-attack-"]:visible'),
      ).toHaveCount(0);
      await expect(
        planning.getByRole('radio').or(planning.getByRole('button')),
      ).toHaveCount(0);
      expect(await readPhysicalLayoutProof(page)).toEqual(opening);
      await page.keyboard.press('Escape');
      await expect(inspect).toBeFocused();
      await expect(sheet).toBeHidden();
      await expect(panel).toBeHidden();
      await expect(pass).toHaveCount(1);
      await expect(pass).toBeInViewport({ ratio: 1 });
    }
    // Melee orders sit behind the same Orders button at every width.
    await expect(orders).toHaveAttribute('aria-expanded', 'false');
    await orders.click();
    await expect(orders).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toHaveAttribute('data-battle-panel', 'orders');
    await expect(planning).toBeVisible();
    // The one enemy in reach needs no tap: it is picked and its attacks are
    // listed. Nothing is staged or declared.
    await expect(planning.getByRole('radio')).toHaveCount(1);
    await expect(planning.getByRole('radio')).toBeChecked();
    await expect(planning.getByText(/Tap a target/)).toHaveCount(0);
    const attacks = planning.locator(
      '[data-testid^="physical-attack-option-"][data-eligible="true"]',
    );
    await expect(attacks.first()).toBeVisible();
    expect(await attacks.count()).toBeGreaterThanOrEqual(6);
    await expect(planning.getByTestId('physical-attack-preview')).toHaveCount(
      0,
    );
    expect((await readPhysicalLayoutProof(page)).eventCount).toBe(
      opening.eventCount,
    );
    await expect(skip).toHaveCount(0);
    await expect(pass).toHaveCount(1);
    await expect(pass).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('weapon-list-locked')).toBeHidden();
    if (wide) {
      const map = await page.getByTestId('map-panel').boundingBox();
      expect(map?.height).toBeGreaterThan(viewport.height * 0.6);
      const extraHeight = await page
        .getByTestId('gameplay-layout')
        .evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(extraHeight).toBeLessThanOrEqual(1);
    }
    await pass.click();
    // The finished activation closes its own Orders panel and hands the
    // corner to the phase control.
    await expect(panel).toBeHidden();
    const endPhase = page.getByTestId('sp-advance-phase-button');
    await expect(
      page.getByRole('button', { name: /^Resolve Melee/i }),
    ).toHaveCount(1);
    await expect(endPhase).toBeEnabled();
    const before = await readPhysicalLayoutProof(page);
    expect(before.phase).toBe('physical_attack');
    await expect(endPhase).toBeInViewport({ ratio: 1 });
    const hitProof = await endPhase.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const center = {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
      const hit = document.elementFromPoint(center.x, center.y);
      const ancestors = [];
      for (
        let parent = button.parentElement;
        parent;
        parent = parent.parentElement
      ) {
        const box = parent.getBoundingClientRect();
        const css = getComputedStyle(parent);
        ancestors.push({
          testId: parent.getAttribute('data-testid'),
          rect: { x: box.x, y: box.y, width: box.width, height: box.height },
          clientHeight: parent.clientHeight,
          scrollHeight: parent.scrollHeight,
          scrollTop: parent.scrollTop,
          overflowY: css.overflowY,
          minHeight: css.minHeight,
        });
      }
      return {
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        center,
        viewport: { width: innerWidth, height: innerHeight },
        centerInViewport:
          center.x >= 0 &&
          center.x < innerWidth &&
          center.y >= 0 &&
          center.y < innerHeight,
        receivesPointer:
          hit === button || (hit !== null && button.contains(hit)),
        hitTestId: hit?.getAttribute('data-testid'),
        hitTag: hit?.tagName,
        ancestors,
      };
    });
    await testInfo.attach('physical-dock-hit-test.json', {
      body: JSON.stringify({ viewport, before, hitProof }, null, 2),
      contentType: 'application/json',
    });
    expect(hitProof.viewport).toEqual(viewport);
    expect(hitProof.centerInViewport).toBe(true);
    expect(hitProof.receivesPointer, JSON.stringify(hitProof)).toBe(true);
    // Every unit has acted, so one press resolves the melee.
    await endPhase.click();
    await expect
      .poll(async () => (await readPhysicalLayoutProof(page)).phase)
      .toBe('heat');
    const after = await readPhysicalLayoutProof(page);
    expect(after.phaseChanges).toBe(before.phaseChanges + 1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(nativeDialogs).toEqual([]);
  });
}

async function selectActiveUnitAndDestination(
  page: Page,
): Promise<MovementDestination> {
  // The turn order sits behind the phase pill at every width. Read the
  // acting unit there, then return to the board.
  const status = page.getByTestId('compact-status');
  const panel = page.getByTestId('compact-panel');
  await status.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
  const activeRailUnit = panel
    .locator('[data-testid^="rail-unit-"][aria-current="true"]')
    .first();
  await expect(activeRailUnit).toBeVisible({ timeout: 20_000 });
  const railTestId = await activeRailUnit.getAttribute('data-testid');
  const unitId = railTestId?.replace(/^rail-unit-/, '');
  if (!unitId) throw new Error('Active rail unit did not expose a unit id');
  await status.click();
  await expectPanelClosed(page);

  // The active mover selects itself for its activation. Nothing here selects
  // it through the roster, its miniature or the store.
  await waitForSelectedUnitWithReachableHexes(page, unitId);

  return page.evaluate((selectedUnitId) => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay as {
      getState: () => {
        session: {
          events: readonly unknown[];
          currentState: {
            units: Record<string, { position: HexCoord }>;
          };
        };
      };
    };
    const state = gameplay.getState();
    const origin = state.session.currentState.units[selectedUnitId]?.position;
    if (!origin) throw new Error('Selected unit disappeared from session');
    const parseHexTestId = (testId: string | undefined): HexCoord | null => {
      const match = /^hex-(-?\d+)-(-?\d+)$/.exec(testId ?? '');
      if (!match) return null;
      return { q: Number(match[1]), r: Number(match[2]) };
    };

    const destination = Array.from(
      document.querySelectorAll<SVGGElement>(
        '[data-testid^="hex-"][data-reachable="true"]',
      ),
    )
      .map((element) => {
        const testId = element.dataset.testid;
        const hex = parseHexTestId(testId);
        if (!testId || !hex) return null;

        const rect = element.getBoundingClientRect();
        const center = {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
        // Clickable, not just inside the window: the map clips its board and
        // floats controls and the hotkey hint over it, so the hex must be what
        // a click at its centre actually hits.
        const hit = document.elementFromPoint(center.x, center.y);
        const visibleInViewport =
          rect.width > 0 &&
          rect.height > 0 &&
          center.x >= 0 &&
          center.y >= 0 &&
          center.x <= window.innerWidth &&
          center.y <= window.innerHeight &&
          hit !== null &&
          element.contains(hit);

        return {
          hex,
          center,
          visibleInViewport,
          distance:
            Math.abs(hex.q - origin.q) +
            Math.abs(hex.r - origin.r) +
            Math.abs(hex.q + hex.r - origin.q - origin.r),
        };
      })
      .filter(
        (
          candidate,
        ): candidate is {
          readonly hex: HexCoord;
          readonly center: { readonly x: number; readonly y: number };
          readonly visibleInViewport: boolean;
          readonly distance: number;
        } =>
          candidate !== null &&
          (candidate.hex.q !== origin.q || candidate.hex.r !== origin.r),
      )
      .sort((a, b) => {
        if (a.visibleInViewport !== b.visibleInViewport) {
          return a.visibleInViewport ? -1 : 1;
        }
        return a.distance - b.distance;
      })[0];
    if (!destination)
      throw new Error('No non-origin movement destination found');
    return {
      unitId: selectedUnitId,
      destination: destination.hex,
      center: destination.center,
      visibleInViewport: destination.visibleInViewport,
      eventCount: state.session.events.length,
    };
  }, unitId);
}

async function waitForSelectedUnitWithReachableHexes(
  page: Page,
  unitId: string,
): Promise<void> {
  await page.waitForFunction(
    (selectedUnitId) => {
      const gameplay = window.__ZUSTAND_STORES__?.gameplay as
        | {
            getState: () => {
              ui: { selectedUnitId: string | null };
            };
          }
        | undefined;
      const state = gameplay?.getState();
      return (
        state?.ui.selectedUnitId === selectedUnitId &&
        document.querySelectorAll(
          '[data-testid^="hex-"][data-reachable="true"]',
        ).length > 0
      );
    },
    unitId,
    { timeout: 20_000 },
  );
}

/**
 * Wait for the Movement Intent Composer (change
 * `tactical-movement-intent-composer`) to hold a leg ending on `destination`.
 * A placed waypoint lives in `movementIntent.items`, not the legacy
 * `plannedMovement`, so that is polled; any leg's `to.hex` may match.
 */
async function waitForComposedWaypoint(
  page: Page,
  args: {
    readonly destination: HexCoord;
  },
  timeout = 10_000,
  throwOnTimeout = true,
): Promise<boolean> {
  const wait = page.waitForFunction(
    ({ destination }) => {
      const gameplay = window.__ZUSTAND_STORES__?.gameplay as
        | {
            getState: () => {
              movementIntent?: {
                items?: readonly {
                  kind: string;
                  legs?: readonly {
                    to?: { hex?: HexCoord };
                  }[];
                }[];
              };
            };
          }
        | undefined;
      const items = gameplay?.getState().movementIntent?.items ?? [];
      const locomotion = items.find((item) => item.kind === 'locomotion');
      const legs = locomotion?.legs ?? [];
      return legs.some(
        (leg) =>
          leg.to?.hex?.q === destination.q && leg.to?.hex?.r === destination.r,
      );
    },
    args,
    { timeout },
  );
  if (throwOnTimeout) {
    await wait;
    return true;
  }
  return wait.then(
    () => true,
    () => false,
  );
}

async function waitForMovementCommit(
  page: Page,
  args: {
    readonly unitId: string;
    readonly destination: HexCoord;
    readonly eventCountBeforeCommit: number;
  },
): Promise<MovementCommitProof> {
  const handle = await page.waitForFunction(
    ({ unitId, destination, eventCountBeforeCommit }) => {
      const gameplay = window.__ZUSTAND_STORES__?.gameplay as
        | {
            getState: () => {
              session: {
                events: readonly { type: string }[];
                currentState: {
                  units: Record<string, { position: HexCoord }>;
                };
              };
              ui: { selectedUnitId: string | null };
            };
          }
        | undefined;
      const state = gameplay?.getState();
      const unit = state?.session.currentState.units[unitId];
      if (!state || !unit) return false;

      const appendedEventTypes = state.session.events
        .slice(eventCountBeforeCommit)
        .map((event) => event.type);
      const moved =
        unit.position.q === destination.q && unit.position.r === destination.r;
      const logged =
        appendedEventTypes.includes('movement_declared') &&
        appendedEventTypes.includes('movement_locked');
      if (!moved || !logged) return false;

      return {
        position: unit.position,
        eventCount: state.session.events.length,
        appendedEventTypes,
        selectedUnitId: state.ui.selectedUnitId,
      };
    },
    args,
    { timeout: 20_000 },
  );
  return (await handle.jsonValue()) as MovementCommitProof;
}

/**
 * The AI answers the committed move by appending its own events, so the log
 * must match the live session count (at least the committed count), not the
 * count captured at commit. History sits in the battle menu at every width:
 * the icon appears with the menu, opening it closes the menu, and Escape
 * hands focus back to the menu button so nothing later clicks through the
 * modal drawer.
 */
async function expectEventLogShowsLiveCount(
  page: Page,
  committedEventCount: number,
): Promise<void> {
  const menu = page.getByTestId('compact-menu');
  const panel = page.getByTestId('compact-panel');
  const toggle = page.getByTestId('event-log-toggle');
  const drawer = page.getByTestId('event-log-drawer');
  await expect(toggle).toBeHidden();
  await expect(drawer).toBeHidden();
  await menu.click();
  await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
  await expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
  await toggle.click();
  await expectPanelClosed(page);
  await expect(drawer).toBeVisible();
  await expect(page.getByTestId('event-log-search')).toBeFocused();
  const count = drawer.getByTestId('event-log-count');
  await expect
    .poll(async () => {
      const shown = (await count.textContent())?.trim();
      const live = await page.evaluate(
        () =>
          window.__ZUSTAND_STORES__!.gameplay.getState().session?.events
            .length ?? -1,
      );
      return live >= committedEventCount && shown === `Event Log (${live})`
        ? 'live count shown'
        : `shown "${shown}", live ${live}, committed ${committedEventCount}`;
    })
    .toBe('live count shown');
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
}

/** Pick a movement mode from the effort stops beside the pad. */
async function pickBudget(page: Page, mode: string): Promise<void> {
  const panel = await openOrders(page);
  const option = panel.getByTestId('budget-option-' + mode);
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', 'true');
}

/** The chip with the route's price stands beside the unit once it moves. */
const routeChip = (page: Page): Locator =>
  page.getByTestId('focused-movement-effects').locator('[data-effect="route"]');

interface IComposedLocomotion {
  readonly legs: readonly {
    readonly from: HexCoord;
    readonly to: HexCoord;
    readonly mpCost: number;
  }[];
  readonly finalFacing: number | null;
}

/** The composed Locomotion Path as the composer stores it, read only. */
async function readComposedLocomotion(
  page: Page,
): Promise<IComposedLocomotion> {
  return page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay as
      | {
          getState: () => {
            movementIntent?: {
              items?: readonly {
                kind: string;
                finalFacing?: number;
                legs?: readonly {
                  from: { hex: HexCoord };
                  to: { hex: HexCoord };
                  mpCost: number;
                }[];
              }[];
            };
          };
        }
      | undefined;
    const locomotion = gameplay
      ?.getState()
      .movementIntent?.items?.find((item) => item.kind === 'locomotion');
    return {
      legs: (locomotion?.legs ?? []).map((leg) => ({
        from: leg.from.hex,
        to: leg.to.hex,
        mpCost: leg.mpCost,
      })),
      finalFacing: locomotion?.finalFacing ?? null,
    };
  });
}

/**
 * A hex the map offers as the next waypoint under a ground mode (and Jump
 * when asked), whose centre a real click hits. Null otherwise.
 */
async function readPlaceableHex(
  page: Page,
  hex: HexCoord,
  needsJump: boolean,
): Promise<{ readonly x: number; readonly y: number } | null> {
  return page.evaluate(
    ({ id, needsJump }) => {
      const cell = document.querySelector(`[data-testid="${id}"]`);
      if (!cell || cell.getAttribute('data-reachable') !== 'true') return null;
      const costs = cell.getAttribute('data-movement-option-costs') ?? '';
      if (!/(?:^|\|)(?:walk|run):\d+/.test(costs)) return null;
      if (needsJump && !/(?:^|\|)jump:\d+/.test(costs)) return null;
      const rect = cell.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      return cell.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    },
    { id: hexTestId(hex), needsJump },
  );
}

async function startWolverineMovement(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await startInteractiveQuickSkirmish(page, [/Wolverine WVR-6R/i]);
  await beginPlayerMovement(page);
  await expectSharedBattle(page, true);
  // The composer stands on a wide board for the whole move, and the active
  // mover selects itself. No roster click or store call starts the order.
  await expect(page.getByTestId('movement-intent-composer')).toBeAttached();
  await expect(page.getByTestId('compact-panel')).toHaveAttribute(
    'data-battle-panel',
    'orders',
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const state = window.__ZUSTAND_STORES__?.gameplay.getState();
        const active = state?.interactiveSession?.getActiveUnitId();
        return !!active && state?.ui.selectedUnitId === active;
      }),
    )
    .toBe(true);
  const before = await page.evaluate(() => {
    const state = window.__ZUSTAND_STORES__?.gameplay.getState();
    const unitId = state?.ui.selectedUnitId;
    const unit = unitId && state?.session?.currentState.units[unitId];
    if (!state?.session || !unit || !unitId)
      throw new Error('No movement selection');
    return {
      unitId,
      origin: unit.position,
      facing: unit.facing,
      count: state.session.events.length,
    };
  });
  await parkPointer(page);
  await waitForStableBoard(page, before.origin);
  return { before };
}

/** The mover's own movement declarations appended after `count`. */
async function readMovementDeclarations(
  page: Page,
  before: { readonly count: number; readonly unitId: string },
) {
  return page.evaluate(
    ({ count, unitId }) =>
      window.__ZUSTAND_STORES__?.gameplay
        .getState()
        .session?.events.slice(count)
        .filter(
          (event) =>
            event.type === 'movement_declared' &&
            'unitId' in event.payload &&
            event.payload.unitId === unitId,
        )
        .map((event) => event.payload),
    before,
  );
}

test.describe('tactical command journey @game @command-screen', () => {
  test('keeps every mode cost on the hovered hex and charges the selected jump through Lock In', async ({
    page,
  }) => {
    const { before } = await startWolverineMovement(page);
    // Exercise the live merged movement envelope. Choose a real exposed
    // hex where the two modes differ and the pointer hits the hex itself.
    const pick = await page
      .locator('[data-reachable="true"][data-movement-option-costs*="jump:"]')
      .evaluateAll((cells) => {
        for (const cell of cells) {
          const costs = cell.getAttribute('data-movement-option-costs') ?? '';
          const prices = /^walk:(\d+)\|run:(\d+)\|jump:(\d+)$/.exec(costs);
          const id = cell.getAttribute('data-testid') ?? '';
          const coord = /^hex-(-?\d+)-(-?\d+)$/.exec(id);
          if (!coord || !prices || Number(prices[1]) <= Number(prices[3]))
            continue;
          const rect = cell.getBoundingClientRect();
          const x = rect.left + rect.width / 2;
          const y = rect.top + rect.height / 2;
          if (!cell.contains(document.elementFromPoint(x, y))) continue;
          return {
            id,
            costs,
            x,
            y,
            walk: Number(prices[1]),
            jump: Number(prices[3]),
            destination: { q: Number(coord[1]), r: Number(coord[2]) },
          };
        }
        throw new Error(
          'Expected an exposed Wolverine destination with different walk and jump costs',
        );
      });
    // The shared battle surface draws no hover card over the board. The
    // hovered hex itself keeps the price of every mode, and hovering stages
    // nothing.
    await page.mouse.move(pick.x, pick.y);
    await expect(page.getByTestId('hex-movement-tooltip')).toHaveCount(0);
    await expect(page.getByTestId(pick.id)).toHaveAttribute(
      'data-movement-option-costs',
      pick.costs,
    );
    expect((await readComposedLocomotion(page)).legs).toEqual([]);
    await page.mouse.click(pick.x, pick.y);
    await waitForComposedWaypoint(page, { destination: pick.destination });
    // Wolverine WVR-6R: walk 5, jump 5.
    await pickBudget(page, 'walk');
    await expectMovePrice(page, 'Walk', pick.walk, 5);
    await pickBudget(page, 'jump');
    await expectMovePrice(page, 'Jump', pick.jump, 5);
    await expect(page.getByTestId('waypoint-route-total')).toHaveAttribute(
      'data-route-total-mp',
      String(pick.jump),
    );
    await leaveOrders(page);
    await page.getByTestId('movement-lock-in-btn').click();
    await waitForMovementCommit(page, {
      unitId: before.unitId,
      destination: pick.destination,
      eventCountBeforeCommit: before.count,
    });
    expect(await readMovementDeclarations(page, before)).toEqual([
      expect.objectContaining({
        from: before.origin,
        to: pick.destination,
        movementType: 'jump',
        mpUsed: pick.jump,
      }),
    ]);
  });

  test('prices a bent ground route by jump distance once Jump is selected', async ({
    page,
  }) => {
    const { before } = await startWolverineMovement(page);
    // Two straight legs of LEG_HEXES along one facing each, bent 120 degrees
    // at the corner. The three hexes form an equilateral triangle, so each
    // jump leg spans LEG_HEXES and the landing sits LEG_HEXES from the start:
    // a 4 MP route allowance that lands for 2 MP, by board geometry alone.
    const LEG_HEXES = 2;
    const along = (hex: HexCoord, facing: number): HexCoord => {
      const offset = FACING_NEIGHBOUR_OFFSETS[facing];
      if (!offset) throw new Error('No neighbour offset for facing ' + facing);
      return {
        q: hex.q + offset.q * LEG_HEXES,
        r: hex.r + offset.r * LEG_HEXES,
      };
    };
    // Leaving along the unit's own facing costs no turn, which could let a
    // ground leg price like its jump. Try the turning starts first.
    const candidates = [0, 1, 2, 3, 4, 5]
      .flatMap((out) =>
        [2, 4].map((bend) => {
          const corner = along(before.origin, out);
          return {
            turnsAtStart: out !== before.facing,
            corner,
            landing: along(corner, (out + bend) % 6),
          };
        }),
      )
      .sort((a, b) => Number(b.turnsAtStart) - Number(a.turnsAtStart));

    let route: { corner: HexCoord; landing: HexCoord } | null = null;
    for (const candidate of candidates) {
      const corner = await readPlaceableHex(page, candidate.corner, false);
      if (!corner) continue;
      await page.mouse.click(corner.x, corner.y);
      await waitForComposedWaypoint(page, { destination: candidate.corner });
      await parkPointer(page);
      await waitForStableBoard(page, before.origin);
      const landing = await readPlaceableHex(page, candidate.landing, true);
      if (landing) {
        await page.mouse.click(landing.x, landing.y);
        await waitForComposedWaypoint(page, {
          destination: candidate.landing,
        });
        route = candidate;
        break;
      }
      // The follow-on envelope does not offer this bend; pop the corner
      // through its own marker and try the next shape.
      await page
        .getByRole('button', {
          name: `Remove last waypoint at ${candidate.corner.q}, ${candidate.corner.r}`,
        })
        .click();
      await expect
        .poll(async () => (await readComposedLocomotion(page)).legs.length)
        .toBe(0);
      await parkPointer(page);
      await waitForStableBoard(page, before.origin);
    }
    if (!route)
      throw new Error(
        'Expected a clickable ground-reachable 120-degree bend of two ' +
          LEG_HEXES +
          '-hex legs that Jump also offers',
      );
    await parkPointer(page);

    const drawn = await readComposedLocomotion(page);
    expect(drawn.legs.map((leg) => [leg.from, leg.to])).toEqual([
      [before.origin, route.corner],
      [route.corner, route.landing],
    ]);
    // The stored legs keep their ground MP. If they summed to the jump
    // distance a chip or total that kept ground MP could not be told apart.
    const groundMp = drawn.legs.reduce((sum, leg) => sum + leg.mpCost, 0);
    expect(groundMp).not.toBe(2 * LEG_HEXES);
    if (drawn.finalFacing === null)
      throw new Error('Composed route has no final facing');

    // A final-facing turn that the ground budgets pay and Jump does not. The
    // edge heading control turns the landing one hexside to the right.
    const facing = (drawn.finalFacing + 1) % 6;
    const bubble = page.getByTestId('facing-picker-overlay');
    const heading = page.getByTestId('facing-picker-trigger');
    const glyph = page.getByTestId('facing-picker-glyph');
    await expect(bubble).toHaveAttribute('data-layout', 'compact-bubble');
    await expect(bubble).toHaveAttribute(
      'data-anchor-hex',
      `${route.landing.q},${route.landing.r}`,
    );
    await expect(heading).toHaveAccessibleName(/^Final facing /);
    await expect(glyph).toHaveAttribute(
      'data-facing',
      String(drawn.finalFacing),
    );
    await showPad(page);
    await page.getByRole('button', { name: 'Turn right', exact: true }).click();
    await expect(glyph).toHaveAttribute('data-facing', String(facing));
    expect((await readComposedLocomotion(page)).finalFacing).toBe(facing);

    await pickBudget(page, 'jump');
    for (const end of [route.corner, route.landing]) {
      await expect(
        page.getByTestId(`leg-cost-chip-${end.q}-${end.r}`),
      ).toHaveAttribute('data-leg-mp', String(LEG_HEXES));
    }
    const tip = page.getByTestId('waypoint-route-total');
    await expect(tip).toHaveAttribute('data-route-total-mode', 'jump');
    await expect(tip).toHaveAttribute(
      'data-route-total-mp',
      String(2 * LEG_HEXES),
    );
    // The two legs are the whole price: the turn drafted above is free on
    // Jump.
    await expectMovePrice(page, 'Jump', 2 * LEG_HEXES, 5);
    await leaveOrders(page);

    await page.getByTestId('movement-lock-in-btn').click();
    await waitForMovementCommit(page, {
      unitId: before.unitId,
      destination: route.landing,
      eventCountBeforeCommit: before.count,
    });
    expect(await readMovementDeclarations(page, before)).toEqual([
      expect.objectContaining({
        from: before.origin,
        to: route.landing,
        facing,
        movementType: 'jump',
        mpUsed: LEG_HEXES,
      }),
    ]);
  });

  test('drafts a turn at the current hex and commits once through Lock In', async ({
    page,
  }) => {
    const { before } = await startWolverineMovement(page);
    const panel = page.getByTestId('compact-panel');
    const lock = page.getByTestId('movement-lock-in-btn');
    const eventCount = () =>
      page.evaluate(
        () =>
          window.__ZUSTAND_STORES__?.gameplay.getState().session?.events.length,
      );
    const key = await openMovementKey(page);
    await expect(key).toHaveAttribute('data-legend-presentation', 'key');
    // The key explains the bands; choosing a mode is not its job.
    await expect(
      key.getByRole('button', { name: /walk|run|jump/i }),
    ).toHaveCount(0);
    await closeBattlePanel(page);
    await expect(page.getByTestId('compact-map')).toBeFocused();
    // With nothing drafted, the board offers to hold position.
    await expect(lock).toBeVisible();
    await expect(lock).toHaveAttribute(
      'aria-label',
      'Hold Position (lock in as Stationary)',
    );
    // The one Hold stands in the row of a wide board.
    await expect(lock).toHaveCount(1);
    await expect(
      page.getByTestId('compact-hold').getByTestId('movement-lock-in-btn'),
    ).toBeVisible();
    await waitForStableBoard(page, before.origin);
    await expect(page.getByTestId('firing-arc-overlay')).toHaveAttribute(
      'data-arc-presentation',
      'subdued',
    );

    // Walk the keyboard cursor one step towards the centre, then back to
    // the unit. A ground click there must not submit a north-facing walk.
    const grid = page.getByTestId('hex-grid');
    const south = before.origin.r < 0 || before.origin.q + before.origin.r < 0;
    await grid.press(south ? 'ArrowDown' : 'ArrowUp');
    await grid.press(south ? 'ArrowUp' : 'ArrowDown');
    await expect(
      page
        .getByTestId('hex-map-container')
        .locator('[aria-live="polite"]')
        .filter({ hasText: /Hex / }),
    ).toContainText('Hex ' + before.origin.q + ',' + before.origin.r + '.');
    await grid.press('Shift+Enter');
    expect((await readComposedLocomotion(page)).legs).toEqual([]);
    await expect(lock).toHaveAttribute('aria-label', /^Hold Position/);
    expect(await eventCount()).toBe(before.count);
    await grid.press('Escape');
    // The opening heading comes from the board fit, so assert one real
    // 60-degree turn from wherever the fitted camera started. The shared
    // surface carries the heading in each turn button's accessible name.
    await expect(page.getByTestId('map-view-toggle')).toHaveCount(0);
    await expect(page.getByTestId('map-view-options')).toHaveCount(0);
    const heading = page.getByTestId('isometric-rotation-heading');
    await expect(page.getByTestId('projection-rotate-right')).toBeVisible();
    await expect(heading).toHaveAttribute(
      'data-isometric-rotation-degrees',
      /^(0|60|120|180|240|300)$/,
    );
    const step =
      Number(await heading.getAttribute('data-isometric-rotation-degrees')) /
      60;
    await grid.press('e');
    const turned = (step + 1) % 6;
    await expect(heading).toHaveAttribute(
      'data-isometric-rotation-step',
      String(turned),
    );
    await expect(heading).toHaveAttribute(
      'data-isometric-rotation-degrees',
      String(turned * 60),
    );
    // Each turn button promises exactly one 60-degree step from here.
    for (const [testId, next] of [
      ['projection-rotate-right', (turned + 1) % 6],
      ['projection-rotate-left', step],
    ] as const) {
      const turn = page.getByTestId(testId);
      await expect(turn).toBeVisible();
      await expect(turn).toHaveAccessibleName(
        new RegExp(
          `current heading ${turned * 60} degrees.*next heading ${next * 60} degrees`,
        ),
      );
      await expect(turn).toHaveAttribute(
        'data-isometric-camera-current-step',
        String(turned),
      );
      await expect(turn).toHaveAttribute(
        'data-isometric-camera-next-step',
        String(next),
      );
      await expect(turn).toHaveAttribute(
        'data-isometric-camera-next-degrees',
        String(next * 60),
      );
    }
    expect((await readComposedLocomotion(page)).legs).toEqual([]);
    expect(await eventCount()).toBe(before.count);
    // Nothing is drafted, so nothing has a price and there is no Undo.
    await expect(routeChip(page)).toHaveCount(0);
    await expect(page.getByTestId('undo-step')).toHaveCount(0);
    await parkPointer(page);
    await waitForStableBoard(page, before.origin);

    // The edge heading control drafts a turn where the unit stands.
    const bubble = page.getByTestId('facing-picker-overlay');
    const trigger = page.getByTestId('facing-picker-trigger');
    const glyph = page.getByTestId('facing-picker-glyph');
    await expect(bubble).toHaveAttribute('data-layout', 'compact-bubble');
    await expect(bubble).toHaveAttribute(
      'data-anchor-hex',
      `${before.origin.q},${before.origin.r}`,
    );
    await expect(trigger).toHaveAccessibleName(/^Turn in place /);
    await expect(glyph).toHaveAttribute('data-facing', String(before.facing));
    await expect(page.getByTestId('turn-in-place-toggle')).toHaveCount(0);
    await showPad(page);
    const facing = (before.facing + 1) % 6;
    await page.getByRole('button', { name: 'Turn right', exact: true }).click();
    await expect(glyph).toHaveAttribute('data-facing', String(facing));
    // A 60-degree world rotation is foreshortened on the tabletop. Measure
    // the projected ground direction independently from the rendered hexes.
    const board = await probeTabletopBoard(page, {
      raisedHex: before.origin,
      wallHex: before.origin,
      units: [{ unitId: before.unitId, hex: before.origin }],
      fogged: [],
    });
    const direction = board.units[0]?.neighbourDirs[facing];
    if (!direction) throw new Error('No hex direction for the drafted turn');
    expect(
      angleGap(
        Number(await glyph.getAttribute('data-heading')),
        screenAngle(direction),
      ),
    ).toBeLessThanOrEqual(6);
    // Each speed has the price of the turn before one is chosen.
    for (const [mode, capacity] of [
      ['walk', 5],
      ['run', 8],
    ] as const) {
      const speed = page.getByTestId('budget-option-' + mode);
      await expect(speed).toBeInViewport({ ratio: 1 });
      await expect(speed).toHaveAccessibleDescription(
        new RegExp(`Route uses 1 of ${capacity} MP\\.`),
      );
    }
    // A same-hex turn is a ground move, so Jump is not offered and nothing
    // locks before a mode is chosen.
    await expect(glyph).toHaveAttribute('data-facing', String(facing));
    await expect(page.getByTestId('budget-option-jump')).toHaveCount(0);
    await expect(lock).toBeDisabled();
    const hint = page.getByTestId('movement-lock-in-hint');
    await expect(hint).toHaveText(/destination replaces this turn/i);
    expect((await lock.getAttribute('aria-describedby'))?.split(' ')).toContain(
      await hint.getAttribute('id'),
    );
    await pickBudget(page, 'walk');
    await expect(lock).toHaveAttribute(
      'aria-label',
      'Lock in movement at Walk',
    );
    await expectMovePrice(page, 'Walk', 1, 5);
    expect(await eventCount()).toBe(before.count);
    await leaveOrders(page);
    await expect(lock).toBeEnabled();
    await lock.click();
    const proof = await waitForMovementCommit(page, {
      unitId: before.unitId,
      destination: before.origin,
      eventCountBeforeCommit: before.count,
    });
    expect(proof.position).toEqual(before.origin);
    expect(await readMovementDeclarations(page, before)).toEqual([
      expect.objectContaining({
        from: before.origin,
        to: before.origin,
        facing,
        mpUsed: 1,
        hexesMoved: 0,
        movementType: 'walk',
      }),
    ]);
    // The turn order records the move and nothing blocks the phase: once the
    // opponent has answered, the corner offers the movement lock.
    const advance = page.getByTestId('sp-advance-phase-button');
    await expect(advance).toContainText('Lock Movement');
    await expect(advance).toBeEnabled();
    const status = page.getByTestId('compact-status');
    await status.click();
    await expect(panel).toHaveAttribute('data-battle-panel', 'roster');
    await expect(
      panel.getByTestId('rail-unit-' + before.unitId),
    ).toHaveAccessibleName(/Moved$/);
    await expect(page.getByTestId('rail-blocker-badge')).toHaveCount(0);
    await status.click();
    await expect(panel).toBeHidden();
    await expect(status).toBeFocused();
  });

  test('previews and commits a player movement command with state and log proof', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await startInteractiveQuickSkirmish(page);
    const setup = await beginPlayerMovement(page);
    await expectSharedBattle(page, true);

    await expect(page.getByTestId('phase-name')).toContainText(/Movement/i);
    const move = await selectActiveUnitAndDestination(page);
    const destinationId = `hex-${move.destination.q}-${move.destination.r}`;
    const destinationHex = page.getByTestId(destinationId);

    await expect(destinationHex).toHaveAttribute('data-reachable', 'true');

    // Single Movement Authority: the Movement Intent Composer is the sole
    // movement surface, standing on the board, and the legacy
    // planning panel is gated off while it owns the unit.
    await expect(page.getByTestId('movement-intent-composer')).toHaveCount(1);
    await expect(
      page.getByTestId('combat-planning-panel-movement'),
    ).toBeHidden();

    // A reachable-hex click APPENDS a Waypoint to the composed intent (no
    // legacy plannedMovement is staged). Reachability is proven by
    // `data-reachable="true"` above and by the waypoint actually composing
    // below, so hovering is driven only to prove that it changes nothing.
    let composedByMapClick = false;
    if (move.visibleInViewport) {
      // Hover used to add a second dock preview. It shifted the map and
      // made the turn control oscillate out from under the pointer. The
      // shared surface adds no hover card and no dock preview.
      const heading = page.getByTestId('facing-picker-trigger');
      await parkPointer(page);
      await waitForStableBoard(page, move.destination);
      const restingCosts = await destinationHex.getAttribute(
        'data-movement-option-costs',
      );
      const restingBox = await heading.boundingBox();
      expect(restingBox).not.toBeNull();
      await page.mouse.move(move.center.x, move.center.y);
      await expect(page.getByTestId('hex-movement-tooltip')).toHaveCount(0);
      await expect(page.getByTestId('command-preview-movement')).toHaveCount(0);
      expect(await heading.boundingBox()).toEqual(restingBox);
      expect(
        await destinationHex.getAttribute('data-movement-option-costs'),
      ).toBe(restingCosts);
      await showPad(page, false);
      await showPad(page);
      expect((await readComposedLocomotion(page)).legs).toEqual([]);

      await destinationHex.click();
      composedByMapClick = await waitForComposedWaypoint(
        page,
        { destination: move.destination },
        2_500,
        false,
      );
    }
    if (!composedByMapClick) {
      // Off-viewport fallback: bring the hex into view and retry the click
      // rather than store-seeding — the composer routes the leg (and its MP) via
      // movement-system, so the test never hand-computes a cost.
      await destinationHex.scrollIntoViewIfNeeded();
      await destinationHex.click({ force: true });
    }
    await waitForComposedWaypoint(page, { destination: move.destination });

    // Pick an affordable Movement Budget last (Walk when it affords the leg,
    // else the first affordable mode). The resolver never auto-picks, so
    // Lock-In stays disabled until a budget is chosen — then commit atomically.
    const lockInButton = page.getByTestId('movement-lock-in-btn');
    await expect(lockInButton).toBeDisabled();
    const orders = await openOrders(page);
    const walkOption = orders.getByTestId('budget-option-walk');
    const budgetOption = (await walkOption.count())
      ? walkOption
      : orders.locator('[data-testid^="budget-option-"]').first();
    await expect(budgetOption).toBeVisible();
    await budgetOption.click();
    await expect(budgetOption).toHaveAttribute('aria-pressed', 'true');
    // The composed leg has its rules-derived price on the unit's chip.
    const spent = await page
      .getByTestId('waypoint-route-total')
      .getAttribute('data-route-total-mp');
    expect(Number(spent)).toBeGreaterThan(0);
    await expect(routeChip(page)).toBeInViewport({ ratio: 1 });
    await expect(routeChip(page)).toHaveText(new RegExp(`^${spent}/\\d+$`));
    await leaveOrders(page);

    await expect(lockInButton).toBeEnabled();
    await expect(lockInButton).toBeInViewport({ ratio: 1 });
    await lockInButton.click();

    const proof = await waitForMovementCommit(page, {
      unitId: move.unitId,
      destination: move.destination,
      eventCountBeforeCommit: move.eventCount,
    });

    expect(proof.position).toEqual(move.destination);
    // The next friendly activation selects itself as soon as the AI answers.
    // The completed mover and its draft must be released in either frame.
    expect(proof.selectedUnitId).not.toBe(move.unitId);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const state = window.__ZUSTAND_STORES__!.gameplay.getState();
          const next = state.interactiveSession?.getActiveUnitId();
          return (
            !!next &&
            state.ui.selectedUnitId === next &&
            state.session?.currentState.units[next].side === 'player' &&
            state.movementIntent.items.length === 0
          );
        }),
      )
      .toBe(true);
    expect(proof.eventCount).toBeGreaterThan(setup.eventCount);
    expect(proof.appendedEventTypes).toEqual(
      expect.arrayContaining(['movement_declared', 'movement_locked']),
    );
    await expectEventLogShowsLiveCount(page, proof.eventCount);
  });
});

/**
 * Isolated, non-live board: the default `/e2e/tactical-map` harness scenario
 * (`packages/engine/src/testing/tactical-map.fixtures.ts`). Relief: building hex (1,0) at
 * elevation 4 beside level-0 ground, (-1,0) at 5, water at -1. Visible units
 * and their fixture facings below; two fogged contacts: `hidden-contact`
 * (live -2,1, no last-known hex) and `last-known-contact` (live -3,1, shown
 * at -1,2).
 */
const TABLETOP_RAISED_HEX: IAxial = { q: 1, r: 0 };
const TABLETOP_UNITS: readonly {
  readonly unitId: string;
  readonly hex: IAxial;
  readonly facing: number;
}[] = [
  { unitId: 'attacker', hex: { q: -1, r: 0 }, facing: 1 },
  { unitId: 'occluded', hex: { q: 0, r: 0 }, facing: 4 },
  { unitId: 'blocked-target', hex: { q: 2, r: 0 }, facing: 4 },
  { unitId: 'medium-target', hex: { q: 1, r: 2 }, facing: 4 },
  { unitId: 'water-cover-target', hex: { q: 0, r: 2 }, facing: 4 },
];
const ARROW_TOLERANCE_DEGREES = 15;

function boardPicks(samples: readonly IPickSample[]): readonly IPickSample[] {
  // A unit standing in front may legitimately cover terrain; anything else
  // that is not the expected owner is a mis-pick.
  return samples.filter((s) => !s.owner?.startsWith('unit-token-'));
}

function expectTabletopPicks(probe: ITabletopProbe, step: number): void {
  const at = `camera step ${step}`;
  const raisedId = `hex-${TABLETOP_RAISED_HEX.q}-${TABLETOP_RAISED_HEX.r}`;
  expect(probe.mode, at).toBe('tabletop');
  expect(probe.step, at).toBe(step);
  // The projected centre and bounds must agree with the browser's layout.
  expect(probe.ctmBoxDelta, at).toBeLessThanOrEqual(1.5);

  // Raised top: every terrain pick inside it resolves to the raised hex, and
  // at least one of those points also lies inside a farther hex's top.
  const top = boardPicks(probe.raisedTop);
  expect(top.length, `${at} raised-top samples`).toBeGreaterThan(0);
  expect(
    top.filter((s) => s.owner !== raisedId),
    `${at} raised-top mis-picks`,
  ).toEqual([]);
  expect(
    top.some((s) => (s.underHexes?.length ?? 0) > 0),
    `${at}: raised top overlaps no farther hex`,
  ).toBe(true);

  // A real, nonzero wall belongs to the upper tile.
  expect(
    probe.walls.some((w) => w.drop > 0 && w.screenHeight >= 4),
    `${at} walls ${JSON.stringify(probe.walls)}`,
  ).toBe(true);
  const wall = boardPicks(probe.wallSamples);
  expect(wall.length, `${at} wall samples`).toBeGreaterThan(0);
  expect(
    wall.filter((s) => s.owner !== raisedId),
    `${at} wall mis-picks`,
  ).toEqual([]);

  for (const unit of TABLETOP_UNITS) {
    const seen = probe.units.find((u) => u.unitId === unit.unitId);
    const ownId = `unit-token-${unit.unitId}`;
    expect(seen, `${at} ${unit.unitId}`).toBeDefined();
    if (!seen) continue;
    // Painted body pixels belong to a unit, never to terrain beneath.
    expect(
      seen.bodySamples.filter((s) => !s.owner?.startsWith('unit-token-')),
      `${at} ${unit.unitId} body mis-picks`,
    ).toEqual([]);
    expect(
      seen.bodySamples.some((s) => s.owner === ownId),
      `${at} ${unit.unitId} body never picked`,
    ).toBe(true);
    // The overhead arrow points at the facing neighbour's screen direction,
    // closer to it than to any other neighbour.
    expect(seen.arrow, `${at} ${unit.unitId} arrow`).not.toBeNull();
    if (!seen.arrow) continue;
    const nearest = nearestFacing(seen.arrow, seen.neighbourDirs);
    expect(
      nearest.facing,
      `${at} ${unit.unitId} arrow ${screenAngle(seen.arrow).toFixed(1)}deg`,
    ).toBe(unit.facing);
    expect(nearest.gap, `${at} ${unit.unitId}`).toBeLessThanOrEqual(
      ARROW_TOLERANCE_DEGREES,
    );
  }

  // Fog: contacts carry no model, name plate or arrow, and occupancy never
  // reveals a live hex. Visible units' tiles are the positive control.
  for (const unit of TABLETOP_UNITS) {
    expect(
      probe.occupied[`tabletop-tile-${unit.hex.q}-${unit.hex.r}`],
      `${at} ${unit.unitId} tile occupied`,
    ).toBe('true');
  }
  expect(probe.occupied['tabletop-tile--2-1'], at).not.toBe('true');
  expect(probe.occupied['tabletop-tile--3-1'], at).not.toBe('true');
  expect(probe.occupied['tabletop-tile--1-2'], at).toBe('true');
  for (const contact of probe.fogged) {
    const label = `${at} ${contact.unitId}`;
    expect(contact.hasModel, label).toBe(false);
    expect(contact.labelled, label).toBe(false);
    if (contact.rendered) expect(contact.neutralContact, label).toBe(true);
  }
  const lastKnown = probe.fogged.find((c) => c.unitId === 'last-known-contact');
  expect(
    probe.fogged.find((c) => c.unitId === 'hidden-contact')?.rendered,
    at,
  ).toBe(false);
  expect(lastKnown?.rendered, at).toBe(true);
  expect(lastKnown?.baseSamples.length, at).toBeGreaterThan(0);
  expect(
    lastKnown?.baseSamples.filter(
      (s) => s.owner !== 'hex--1-2' && !s.owner?.startsWith('unit-token-'),
    ),
    `${at} last-known base mis-picks`,
  ).toEqual([]);
}

test.describe('tabletop picks and facing @game @command-screen @tabletop', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/e2e/tactical-map', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('tactical-map-e2e-harness')).toBeVisible({
      timeout: 30_000,
    });
    const layer = page.getByTestId('map-projection-layer');
    await expect(layer).toBeVisible({ timeout: 30_000 });

    const tabletop = page.getByTestId('projection-tabletop');
    await tabletop.click();
    await expect(tabletop).toHaveAttribute('aria-pressed', 'true');
    await expect(layer).toHaveAttribute('data-projection-mode', 'tabletop');
    await expect(page.getByTestId('tabletop-labels')).toBeVisible();
  });

  test('keeps an inspected hilltop centred through all six board headings', async ({
    page,
  }) => {
    const hill = page
      .getByTestId(hexTestId(TABLETOP_RAISED_HEX))
      .locator(':scope > path[pointer-events="all"]');
    const layer = page.getByTestId('map-projection-layer');
    const frame = page.getByTestId('map-viewport-sizer');
    const measure = async () => {
      await waitForStableBoard(page, TABLETOP_RAISED_HEX);
      // Measure the drawn top, excluding walls, labels and scenery.
      const top = await hill.boundingBox();
      const board = await page.getByTestId('hex-map-container').boundingBox();
      if (!top || !board) throw new Error('Expected the hilltop and map');
      const x = board.x + board.width / 2;
      const y = board.y + board.height / 2;
      return {
        x,
        y,
        dx: top.x + top.width / 2 - x,
        dy: top.y + top.height / 2 - y,
      };
    };
    await page.getByTestId('zoom-in-btn').click();
    await page.getByTestId('zoom-in-btn').click();
    const start = await measure();
    const drag = async (dx: number, dy: number) => {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down({ button: 'middle' });
      await page.mouse.move(start.x + dx, start.y + dy, { steps: 5 });
      await page.mouse.up({ button: 'middle' });
      await page.mouse.move(0, 0);
      return measure();
    };
    // Measure the browser's pan scale instead of duplicating map projection math.
    const shifted = await drag(40, 0);
    const scale = (shifted.dx - start.dx) / 40;
    expect(scale).toBeGreaterThan(0);
    const centred = await drag(-shifted.dx / scale, -shifted.dy / scale);
    expect(Math.hypot(centred.dx, centred.dy)).toBeLessThan(2);
    const zoom = () =>
      frame.evaluate((node) => {
        const { width, height } = (node as SVGSVGElement).viewBox.baseVal;
        return { width, height };
      });
    const size = await zoom();
    for (let i = 1; i <= 6; i++) {
      await page.getByTestId('projection-rotate-right').click();
      await expect(layer).toHaveAttribute(
        'data-isometric-rotation-step',
        String(i % 6),
      );
      const { dx, dy } = await measure();
      expect(Math.hypot(dx, dy), 'hilltop at heading ' + i).toBeLessThan(2);
      expect(await zoom()).toEqual(size);
    }
  });

  test('raised tops, walls, units and fog pick their owners through six camera turns', async ({
    page,
  }, testInfo) => {
    const layer = page.getByTestId('map-projection-layer');
    const request = {
      raisedHex: TABLETOP_RAISED_HEX,
      wallHex: TABLETOP_RAISED_HEX,
      units: TABLETOP_UNITS.map(({ unitId, hex }) => ({ unitId, hex })),
      fogged: [{ unitId: 'hidden-contact' }, { unitId: 'last-known-contact' }],
    };
    // The harness is a standalone board, not a live battle: it has no shared
    // battle surface, so the legacy toolbar keeps the projection buttons and
    // camera turns on the map itself.
    await expect(page.locator('[data-battle-root]')).toHaveCount(0);
    await expect(page.getByTestId('compact-map')).toHaveCount(0);
    await expect(page.getByTestId('map-view-toggle')).toHaveCount(0);
    const rotateRight = page.getByTestId('projection-rotate-right');
    await expect(rotateRight).toBeVisible();
    const evidence: unknown[] = [];
    let firstArrows: Map<string, number> | null = null;
    let previousNorth: number | null = null;

    try {
      for (let turn = 0; turn <= 6; turn += 1) {
        const step = turn % 6;
        if (turn > 0) {
          await expect(rotateRight).toBeEnabled();
          await rotateRight.click();
        }
        await expect(layer).toHaveAttribute(
          'data-isometric-rotation-step',
          String(step),
        );
        // Park the pointer off the board so hover overlays stay out of picks.
        await page.mouse.move(0, 0);
        await waitForStableBoard(page, TABLETOP_RAISED_HEX);
        const probe = await probeTabletopBoard(page, request);
        evidence.push({ turn, probe });
        expectTabletopPicks(probe, step);

        // The camera really turned: map north moved on screen.
        const northDir = probe.units.find((u) => u.unitId === 'attacker')
          ?.neighbourDirs[0];
        expect(northDir, `turn ${turn} north`).toBeTruthy();
        const north = northDir ? screenAngle(northDir) : 0;
        if (previousNorth !== null) {
          expect(
            angleGap(previousNorth, north),
            `turn ${turn} camera did not turn`,
          ).toBeGreaterThan(25);
        }
        previousNorth = north;

        const arrows = new Map(
          probe.units.map((u) => [
            u.unitId,
            u.arrow ? screenAngle(u.arrow) : -1,
          ]),
        );
        if (turn === 0) firstArrows = arrows;
        if (turn === 6 && firstArrows) {
          for (const [unitId, angle] of firstArrows) {
            expect(
              angleGap(angle, arrows.get(unitId) ?? -1),
              `${unitId} after a full turn`,
            ).toBeLessThanOrEqual(2);
          }
        }

        // Real pointer clicks after this turn reach the same owners.
        const raisedId = `hex-${TABLETOP_RAISED_HEX.q}-${TABLETOP_RAISED_HEX.r}`;
        const topPoint = probe.raisedTop.find(
          (s) => s.owner === raisedId && (s.underHexes?.length ?? 0) > 0,
        );
        const wallPoint = probe.wallSamples.find((s) => s.owner === raisedId);
        const bodyPoint = probe.units
          .find((u) => u.unitId === 'attacker')
          ?.bodySamples.find((s) => s.owner === 'unit-token-attacker');
        for (const [point, owner] of [
          [topPoint, raisedId],
          [wallPoint, raisedId],
          [bodyPoint, 'unit-token-attacker'],
        ] as const) {
          expect(point, `turn ${turn} ${owner} click point`).toBeDefined();
          if (point) {
            expect(
              await realClickOwner(page, point),
              `turn ${turn} click`,
            ).toBe(owner);
          }
        }
      }
    } finally {
      await testInfo.attach('tabletop-picks.json', {
        body: JSON.stringify(evidence, null, 2),
        contentType: 'application/json',
      });
    }
  });
});

/** Read-only turn facts for the battle history journey. */
async function readHistoryTurn(page: Page) {
  return page.evaluate(() => {
    const state = window.__ZUSTAND_STORES__?.gameplay.getState();
    const session = state?.session;
    if (!state || !session) throw new Error('No Quick Game session');
    return {
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      players: session.units.filter((u) => u.side === 'player').length,
      // The log keeps back where the enemy's artillery will land.
      events: session.events.filter(
        ({ type, payload }) =>
          type !== 'hex_attack_declared' ||
          !('weaponAttacks' in payload) ||
          session.units.find(({ id }) => id === payload.attackerId)?.side ===
            'player' ||
          !payload.weaponAttacks?.some(
            (shot) => 'landsTurn' in shot && shot.landsTurn !== undefined,
          ),
      ).length,
      initiativeTurns: session.events
        .filter((e) => e.type === 'initiative_rolled')
        .map((e) => e.turn),
      activeUnitId: state.interactiveSession?.getActiveUnitId() ?? null,
      selectedUnitId: state.ui.selectedUnitId,
    };
  });
}

/**
 * One whole turn through the public controls, with the same legal per-seat
 * Pass and phase locks as alternating-turns.spec.ts. A wide board keeps Pass
 * on its edge. While a player seat is acting the corner holds its order, so
 * no phase lock is offered until every seat has passed.
 */
async function playPassedTurn(page: Page): Promise<void> {
  await beginPlayerMovement(page);
  const { players } = await readHistoryTurn(page);
  for (const lock of ['Lock Movement', 'Lock Shooting']) {
    for (let seat = 0; seat < players; seat++) {
      const actor = (await readHistoryTurn(page)).activeUnitId;
      await expect(passActivation(page)).toBeEnabled();
      await expect(phaseAdvance(page)).toBeHidden();
      await passActivation(page).click();
      await expect
        .poll(async () => (await readHistoryTurn(page)).activeUnitId)
        .not.toBe(actor);
    }
    await completePhase(page, lock);
  }
  await expect(page.getByTestId('phase-name')).toHaveText('Melee');
  await completePhase(page, 'Resolve Melee');
  await expect(phaseAdvance(page)).toContainText('Resolve Heat');
  await phaseAdvance(page).click();
  await expect(phaseAdvance(page)).toContainText('End Round');
  await phaseAdvance(page).click();
  await expect(phaseAdvance(page)).toContainText('Roll Initiative');
}

test.describe('battle history drawer @game @command-screen', () => {
  test('reads, searches and dismisses the desktop battle history without losing a movement draft', async ({
    page,
  }, info) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await startInteractiveQuickSkirmish(page, undefined, 987);
    await expectSharedBattle(page, true);
    await playPassedTurn(page);
    await playPassedTurn(page);
    expect(await readHistoryTurn(page)).toMatchObject({ turn: 3 });

    // Turn 3 movement: draft a real route for the active seat, do not lock it.
    // The active seat selects itself; the composer stands on the board.
    await beginPlayerMovement(page);
    const turn3 = await readHistoryTurn(page);
    expect(turn3).toMatchObject({ turn: 3, phase: 'movement' });
    const active = turn3.activeUnitId;
    expect(active).not.toBeNull();
    await expect
      .poll(async () => (await readHistoryTurn(page)).selectedUnitId)
      .toBe(active);
    await expect(page.getByTestId('movement-intent-composer')).toBeAttached();
    const origin = await page.evaluate(
      (id) =>
        window.__ZUSTAND_STORES__!.gameplay.getState().session!.currentState
          .units[id!].position,
      active,
    );
    await parkPointer(page);
    await waitForStableBoard(page, origin);
    await plotGroundRoute(page, 'mouse');
    await expect
      .poll(async () => (await readComposedLocomotion(page)).legs.length)
      .toBeGreaterThan(0);
    const draft = await readComposedLocomotion(page);
    const drafted = await readHistoryTurn(page);
    expect(drafted.selectedUnitId).toBe(active);
    await page.screenshot({ path: info.outputPath('history-draft.png') });

    // History sits in the battle menu behind one icon-only trigger. Opening
    // it closes the menu.
    const menu = page.getByTestId('compact-menu');
    const panel = page.getByTestId('compact-panel');
    const toggle = page.getByTestId('event-log-toggle');
    const drawer = page.getByTestId('event-log-drawer');
    await expect(toggle).toBeHidden();
    await expect(drawer).toBeHidden();
    await menu.click();
    await expect(panel).toHaveAttribute('data-battle-panel', 'menu');
    await expect(toggle).toBeInViewport({ ratio: 1 });
    await expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAccessibleName('Event log');
    expect(((await toggle.textContent()) ?? '').trim()).toBe('');
    await toggle.click();
    await expectPanelClosed(page);
    await expect(drawer).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const search = drawer.getByTestId('event-log-search');
    await expect(search).toBeFocused();
    await expect(search).toHaveAttribute(
      'placeholder',
      'Search battle history',
    );
    await expect(drawer.getByTestId('event-log-count')).toHaveText(
      `Event Log (${drafted.events})`,
    );

    // Large: full viewport height and a reading width, not a small popover.
    const box = (await drawer.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(1080 - 1);
    expect(box.width).toBeGreaterThanOrEqual(400);
    expect(box.x + box.width).toBeCloseTo(1920, 0);

    // Two turns fit a full-height screen, so scroll a shorter one.
    const originalDrawer = await drawer.elementHandle();
    await page.setViewportSize({ width: 1920, height: 560 });
    await expect(page.locator('[data-phone-battle]')).toBeVisible();
    expect(await originalDrawer!.evaluate((node) => node.isConnected)).toBe(
      true,
    );

    // Independently scrollable: only the rows move, the page and heading stay.
    const scroller = drawer.getByTestId('event-log-content');
    const list = drawer.getByTestId('event-log-list');
    const heading = drawer.getByTestId('event-log-count');
    const metrics = await scroller.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    }));
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
    const pageScroll = await page.evaluate(() => [
      window.scrollX,
      window.scrollY,
    ]);
    const { x, y, height } = (await heading.boundingBox())!;
    const scrollerBox = (await scroller.boundingBox())!;
    await page.mouse.move(
      scrollerBox.x + scrollerBox.width / 2,
      scrollerBox.y + scrollerBox.height / 2,
    );
    await page.mouse.wheel(0, 600);
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(0);
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual(
      pageScroll,
    );
    // Jump to latest shares this row when it appears. The count keeps its
    // top-left anchor and line height while giving the button room.
    expect(await heading.boundingBox()).toMatchObject({ x, y, height });
    const openSearch = drawer.getByTestId('event-log-search-open');
    await expect(openSearch).toBeInViewport({ ratio: 1 });

    // Earlier turns stay readable: End reaches the oldest rows from turn 1.
    await list.focus();
    await page.keyboard.press('End');
    await expect(drawer.getByTitle('Forces deployed').last()).toBeInViewport();
    await expect(
      drawer.getByRole('heading', { name: 'Deployment', exact: true }).last(),
    ).toBeInViewport();
    const jumpLatest = drawer.getByTestId('event-log-jump-latest');
    await expect(jumpLatest).toBeVisible();
    await page.screenshot({
      path: info.outputPath('history-earlier-turn.png'),
    });

    // Jump to latest returns to the newest row from the current turn.
    await jumpLatest.click();
    await expect(jumpLatest).toHaveCount(0);
    const newest = drawer.locator('[data-row-index="0"]');
    await expect(newest).toBeInViewport();
    await expect(drawer.getByTestId('event-log-turn').first()).toHaveText(
      'Round 3',
    );

    // Find every initiative roll, then step with Enter and Shift+Enter.
    const rolls = drafted.initiativeTurns.length;
    expect(rolls).toBeGreaterThanOrEqual(3);
    const count = drawer.getByTestId('event-log-search-count');
    const current = drawer.locator('[role="listitem"][aria-current="true"]');
    await openSearch.click();
    await expect(search).toBeFocused();
    await search.fill('Initiative: Your side');
    await expect(count).toHaveText(`1 of ${rolls}`);
    await expect(current).toContainText(/Initiative Your side .*\d+ vs Enemy /);
    await expect(current).toBeInViewport();
    const firstRoll = await current.getAttribute('data-row-id');
    await search.press('Enter');
    await expect(count).toHaveText(`2 of ${rolls}`);
    await expect(current).toContainText(/Initiative Your side .*\d+ vs Enemy /);
    await expect(current).toBeInViewport();
    await expect(current).not.toHaveAttribute('data-row-id', firstRoll!);
    await page.screenshot({ path: info.outputPath('history-search.png') });

    // A match can start in view, then slide under the edge as the buttons
    // above it grow to their phone height. Check after both layouts settle.
    const secondRoll = await current.getAttribute('data-row-id');
    const rowsSettled = () =>
      expect
        .poll(() =>
          list.evaluate((el) => el.getAnimations({ subtree: true }).length),
        )
        .toBe(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('[data-phone-battle]')).toHaveCount(0);
    await rowsSettled();
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(drawer).toHaveAttribute('data-phone-log', 'true');
    await rowsSettled();
    await expect(current).toHaveAttribute('data-row-id', secondRoll!);
    await expect(current).toBeInViewport({ ratio: 1 });
    await expectClearBoard(page, 'Search result after resizing the battle log');

    await search.press('Shift+Enter');
    await expect(count).toHaveText(`1 of ${rolls}`);
    await expect(current).toHaveAttribute('data-row-id', firstRoll!);

    await page.setViewportSize({ width: 1920, height: 1080 });

    await expect(page.locator('[data-phone-battle]')).toHaveCount(0);
    await expect(search).toHaveValue('Initiative: Your side');
    await expect(current).toHaveAttribute('data-row-id', firstRoll!);
    // First Escape clears the search and keeps the drawer open.
    await page.keyboard.press('Escape');
    await expect(search).toHaveValue('');
    await expect(count).toHaveText('');
    await expect(current).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(search).toBeFocused();

    // Second Escape dismisses the drawer. Its icon folded away with the
    // menu, so focus returns to the menu button on the board.
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeHidden();
    await expect(menu).toBeFocused();
    await page.screenshot({ path: info.outputPath('history-dismissed.png') });

    // The movement draft survives reading the history.
    expect(await readComposedLocomotion(page)).toEqual(draft);
    expect(await readHistoryTurn(page)).toMatchObject({
      turn: 3,
      phase: 'movement',
      activeUnitId: active,
      selectedUnitId: active,
    });
    await expect(page.getByTestId('movement-intent-composer')).toBeAttached();
    await expectSharedBattle(page, true);
  });
});
