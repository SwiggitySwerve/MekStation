/**
 * Tactical command journey E2E.
 *
 * Proves the playable tactical screen can drive a visible movement command from
 * setup through preview, commit, state update, and event-log evidence.
 *
 * @spec openspec/changes/add-playable-command-screens/tasks.md task 2.6
 * @tags @game @command-screen @movement
 */

import { test, expect, type Page } from '@playwright/test';

import { startInteractiveQuickSkirmish } from './helpers/interactiveQuickSkirmish';
import {
  angleGap,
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

interface MovementJourneySetup {
  readonly sessionId: string;
  readonly eventCount: number;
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

interface PhysicalLayoutSession {
  readonly events: readonly { readonly type: string }[];
  readonly currentState: {
    readonly phase: string;
    readonly units: Readonly<
      Record<
        string,
        {
          readonly id: string;
          readonly side: string;
          readonly destroyed?: boolean;
        }
      >
    >;
  };
}

interface PhysicalLayoutStore {
  getState: () => {
    readonly session: PhysicalLayoutSession | null;
    readonly interactiveSession: {
      advancePhase: () => void;
      completePhysicalAttack: (unitId: string) => void;
      getSession: () => PhysicalLayoutSession;
    } | null;
    setSession: (session: PhysicalLayoutSession) => void;
    selectUnit: (unitId: string) => void;
  };
}

async function preparePhysicalLayout(page: Page): Promise<void> {
  await page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay as
      | PhysicalLayoutStore
      | undefined;
    const interactive = gameplay?.getState().interactiveSession;
    if (!gameplay || !interactive)
      throw new Error('Interactive fixture missing');
    for (let i = 0; i < 6; i += 1) {
      if (interactive.getSession().currentState.phase === 'physical_attack')
        break;
      interactive.advancePhase();
    }
    const session = interactive.getSession();
    if (session.currentState.phase !== 'physical_attack') {
      throw new Error('Physical fixture did not reach the required phase');
    }
    const player = Object.values(session.currentState.units).find(
      (unit) => unit.side === 'player' && !unit.destroyed,
    );
    if (!player) throw new Error('Physical fixture has no living player');
    for (const unit of Object.values(session.currentState.units)) {
      if (unit.side === 'opponent' && !unit.destroyed) {
        interactive.completePhysicalAttack(unit.id);
      }
    }
    gameplay.getState().setSession(interactive.getSession());
    gameplay.getState().selectUnit(player.id);
  });
}

async function readPhysicalLayoutProof(page: Page) {
  return page.evaluate(() => {
    const gameplay = window.__ZUSTAND_STORES__?.gameplay as
      | PhysicalLayoutStore
      | undefined;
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

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 1018, height: 876 },
]) {
  test(`physical planning preserves pointer access to phase controls at ${viewport.width}x${viewport.height} @game @combat @command-screen`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport);
    const nativeDialogs: string[] = [];
    page.on('dialog', async (dialog) => {
      nativeDialogs.push(dialog.type());
      await dialog.dismiss();
    });
    await startInteractiveQuickSkirmish(page, [/Atlas AS7-D/i]);
    await preparePhysicalLayout(page);
    const planning = page.getByTestId('combat-planning-panel-physical');
    await expect(planning).toBeVisible();
    expect(
      await planning.locator('[data-testid^="weapon-row-"]').count(),
    ).toBeGreaterThanOrEqual(6);
    const skip = page.getByTestId('physical-attack-skip-button');
    await expect(skip).toBeInViewport({ ratio: 1 });
    if (viewport.width >= 1024) {
      await expect(
        page
          .getByTestId('record-sheet-panel')
          .getByTestId('physical-attack-skip-button'),
      ).toHaveCount(1);
      await expect(page.getByTestId('weapon-list-locked')).toBeHidden();
      const map = await page.getByTestId('map-panel').boundingBox();
      expect(map?.height).toBeGreaterThan(viewport.height * 0.6);
      const extraHeight = await page
        .getByTestId('gameplay-layout')
        .evaluate((el) => el.scrollHeight - el.clientHeight);
      expect(extraHeight).toBeLessThanOrEqual(1);
    }
    await skip.click();
    const endPhase = page.getByTestId('sp-advance-phase-button');
    await expect(page.getByRole('button', { name: /^End Phase/i })).toHaveCount(
      1,
    );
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
    await endPhase.click();
    const dialog = page.getByRole('dialog', { name: 'End Phase?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Cancel$/ }).click();
    expect(await readPhysicalLayoutProof(page)).toEqual(before);
    await endPhase.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Confirm End Phase' }).click();
    await expect
      .poll(async () => (await readPhysicalLayoutProof(page)).phase)
      .toBe('heat');
    const after = await readPhysicalLayoutProof(page);
    expect(after.phaseChanges).toBe(before.phaseChanges + 1);
    await expect(dialog).toBeHidden();
    expect(nativeDialogs).toEqual([]);
  });
}

async function normalizeToPlayerMovementPhase(
  page: Page,
): Promise<MovementJourneySetup> {
  return page.evaluate(() => {
    const stores = window.__ZUSTAND_STORES__;
    const gameplay = stores?.gameplay as
      | {
          getState: () => {
            session?: {
              id: string;
              events: readonly unknown[];
              currentState: {
                phase: string;
                units: Record<
                  string,
                  {
                    id: string;
                    side: string;
                    destroyed?: boolean;
                    position: HexCoord;
                  }
                >;
              };
            } | null;
            interactiveSession?: {
              advancePhase: () => void;
              getSession: () => {
                id: string;
                events: readonly unknown[];
                currentState: {
                  phase: string;
                  units: Record<
                    string,
                    {
                      id: string;
                      side: string;
                      destroyed?: boolean;
                      position: HexCoord;
                    }
                  >;
                };
              };
            } | null;
            ui?: Record<string, unknown>;
          };
          setState: (state: Record<string, unknown>) => void;
        }
      | undefined;

    if (!gameplay) throw new Error('Gameplay store not exposed');
    const interactiveSession = gameplay.getState().interactiveSession;
    if (!interactiveSession) throw new Error('Interactive session missing');

    for (let i = 0; i < 8; i += 1) {
      if (interactiveSession.getSession().currentState.phase === 'movement') {
        break;
      }
      interactiveSession.advancePhase();
    }

    const session = interactiveSession.getSession();
    if (session.currentState.phase !== 'movement') {
      throw new Error(
        `Expected movement phase, found ${session.currentState.phase}`,
      );
    }

    const playerUnit = Object.values(session.currentState.units).find(
      (unit) => unit.side === 'player' && unit.destroyed !== true,
    );
    if (!playerUnit) throw new Error('No movable player unit found');

    const normalizedSession = {
      ...session,
      currentState: {
        ...session.currentState,
        firstMover: 'player',
        activationIndex: 0,
      },
    };
    (interactiveSession as { session?: typeof normalizedSession }).session =
      normalizedSession;

    const previousUi = gameplay.getState().ui ?? {};
    gameplay.setState({
      session: normalizedSession,
      interactivePhase: 'select_unit',
      plannedMovement: null,
      validMovementHexes: [],
      ui: {
        ...previousUi,
        selectedUnitId: null,
        targetUnitId: null,
        queuedWeaponIds: [],
      },
    });

    return {
      sessionId: normalizedSession.id,
      eventCount: normalizedSession.events.length,
    };
  });
}

async function selectActiveUnitAndDestination(
  page: Page,
): Promise<MovementDestination> {
  const activeRailUnit = page
    .locator('[data-testid^="rail-unit-"][aria-current="true"]')
    .first();
  await expect(activeRailUnit).toBeVisible({ timeout: 20_000 });
  await activeRailUnit.scrollIntoViewIfNeeded();

  const railTestId = await activeRailUnit.getAttribute('data-testid');
  const unitId = railTestId?.replace(/^rail-unit-/, '');
  if (!unitId) throw new Error('Active rail unit did not expose a unit id');

  await activeRailUnit.click({ force: true });
  let selected = await waitForSelectedUnitWithReachableHexes(
    page,
    unitId,
    3_000,
  );
  if (!selected) {
    const token = page.getByTestId(`unit-token-${unitId}`);
    if (await token.isVisible().catch(() => false)) {
      await token.click({ force: true });
      selected = await waitForSelectedUnitWithReachableHexes(
        page,
        unitId,
        3_000,
      );
    }
  }
  if (!selected) {
    await page.evaluate((selectedUnitId) => {
      const gameplay = window.__ZUSTAND_STORES__?.gameplay as
        | {
            getState: () => {
              selectUnitForMovement?: (unitId: string) => void;
            };
          }
        | undefined;
      gameplay?.getState().selectUnitForMovement?.(selectedUnitId);
    }, unitId);
  }

  await waitForSelectedUnitWithReachableHexes(page, unitId, 20_000, true);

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
  timeout: number,
  throwOnTimeout = false,
): Promise<boolean> {
  const wait = page.waitForFunction(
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

/**
 * Wait for the Movement Intent Composer to hold a composed Locomotion Path whose
 * final leg lands on `destination`. Under the intent-first flow (change
 * `tactical-movement-intent-composer`) a reachable-hex click no longer stages a
 * legacy `plannedMovement` — it appends a Waypoint to `movementIntent.items`, so
 * the composed intent is the source-of-truth this step polls. The routed leg's
 * `to.hex` is the placed waypoint; a single click to the destination is the
 * degenerate one-leg case.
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

async function startWolverineMovement(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await startInteractiveQuickSkirmish(page, [/Wolverine WVR-6R/i]);
  await page.getByTestId('sp-advance-phase-button').click();
  await expect(page.getByTestId('phase-name')).toContainText(/Movement/i);
  const rail = page
    .locator('[data-testid^="rail-unit-"][data-side="player"]')
    .first();
  await expect(rail).toBeVisible();
  await rail.click();
  await expect(page.getByTestId('movement-intent-composer')).toBeVisible();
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
  await page.getByTestId('phase-name').hover();
  await waitForStableBoard(page, before.origin);
  return { rail, before };
}

test.describe('tactical command journey @game @command-screen', () => {
  /** @spec openspec/specs/tactical-movement-intent/spec.md */
  test('keeps all costs on hover and charges the selected jump through Lock In', async ({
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
            run: Number(prices[2]),
            jump: Number(prices[3]),
            destination: { q: Number(coord[1]), r: Number(coord[2]) },
          };
        }
        throw new Error(
          'Expected an exposed Wolverine destination with different walk and jump costs',
        );
      });
    await page.mouse.move(pick.x, pick.y);
    const preview = page.getByTestId('hex-movement-tooltip');
    await expect(preview).toBeVisible();
    await expect(page.getByTestId(pick.id)).toHaveAttribute(
      'data-movement-option-costs',
      pick.costs,
    );
    await expect(preview).toContainText('Walk · ' + pick.walk + ' MP');
    await expect(preview).toContainText('Run ' + pick.run + ' MP');
    await expect(preview).toContainText('Jump ' + pick.jump + ' MP');
    await page.mouse.click(pick.x, pick.y);
    await waitForComposedWaypoint(page, { destination: pick.destination });
    const total = page.getByTestId('movement-cost-ledger-total');
    await page.getByTestId('budget-option-walk').click();
    await expect(total).toContainText(pick.walk + ' MP');
    await page.getByTestId('budget-option-jump').click();
    await expect(total).toContainText(pick.jump + ' MP');
    await expect(page.getByTestId('ledger-row-0')).toHaveAttribute(
      'data-ledger-row-mp',
      String(pick.jump),
    );
    await expect(page.getByTestId('ledger-budget-jump')).toContainText(
      String(5 - pick.jump) + ' left',
    );
    await page.getByTestId('movement-lock-in-btn').click();
    await waitForMovementCommit(page, {
      unitId: before.unitId,
      destination: pick.destination,
      eventCountBeforeCommit: before.count,
    });
    const declarations = await page.evaluate(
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
    expect(declarations).toEqual([
      expect.objectContaining({
        from: before.origin,
        to: pick.destination,
        movementType: 'jump',
        mpUsed: pick.jump,
      }),
    ]);
  });

  /** @spec openspec/specs/tactical-movement-intent/spec.md */
  test('drafts a turn at the current hex and commits once through Lock In', async ({
    page,
  }) => {
    const { rail, before } = await startWolverineMovement(page);
    const key = page.getByTestId('mp-legend');
    await expect(key).toHaveAttribute('data-legend-presentation', 'key');
    await expect(key.getByRole('button')).toHaveCount(0);
    await expect(page.getByTestId('firing-arc-overlay')).toHaveAttribute(
      'data-arc-presentation',
      'subdued',
    );
    const lock = page.getByTestId('movement-lock-in-btn');
    await expect(lock).toHaveText('Hold position');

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
    await expect(rail).toHaveAttribute('aria-pressed', 'true');
    await expect(lock).toHaveText('Hold position');
    await grid.press('Escape');
    await grid.press('e');
    await expect(page.getByTestId('isometric-rotation-heading')).toHaveText(
      /60 deg/,
    );
    await expect(page.getByTestId('movement-cost-ledger-empty')).toBeVisible();
    await waitForStableBoard(page, before.origin);
    const turnToggle = page.getByTestId('turn-in-place-toggle');
    await turnToggle.click();
    const facing = (before.facing + 1) % 6;
    const arrow = page.getByTestId('facing-' + facing);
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
    await expect(arrow).toHaveAttribute(
      'data-screen-heading',
      String(Math.round(screenAngle(direction))),
    );
    await arrow.click();
    await expect(arrow).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('ledger-row-turn-in-place')).toContainText(
      '1 MP',
    );
    await expect(page.getByTestId('budget-option-jump')).toHaveCount(0);
    await expect(lock).toHaveAccessibleDescription(
      /destination replaces this turn/i,
    );
    await expect(lock).toBeDisabled();
    await page.getByTestId('budget-option-walk').click();
    await expect(lock).toHaveText('Lock In');
    expect(
      await page.evaluate(
        () =>
          window.__ZUSTAND_STORES__?.gameplay.getState().session?.events.length,
      ),
    ).toBe(before.count);
    await lock.click();
    const proof = await waitForMovementCommit(page, {
      unitId: before.unitId,
      destination: before.origin,
      eventCountBeforeCommit: before.count,
    });
    expect(proof.position).toEqual(before.origin);
    await expect(rail).toHaveAccessibleName(/Moved$/);
    await expect(page.getByTestId('rail-blocker-badge')).toHaveCount(0);
    await expect(
      page.getByTestId('tactical-action-dock-instruction'),
    ).toContainText('All units have moved. End the phase to continue.');
    const declarations = await page.evaluate(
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
    expect(declarations).toEqual([
      expect.objectContaining({
        from: before.origin,
        to: before.origin,
        facing,
        mpUsed: 1,
        hexesMoved: 0,
        movementType: 'walk',
      }),
    ]);
  });

  test('previews and commits a player movement command with state and log proof', async ({
    page,
  }) => {
    await startInteractiveQuickSkirmish(page);
    const setup = await normalizeToPlayerMovementPhase(page);

    await expect(page.getByTestId('phase-name')).toContainText(/Movement/i);
    const move = await selectActiveUnitAndDestination(page);
    const destinationId = `hex-${move.destination.q}-${move.destination.r}`;
    const destinationHex = page.getByTestId(destinationId);

    await expect(destinationHex).toHaveAttribute('data-reachable', 'true');

    // Single Movement Authority: the Movement Intent Composer is the sole
    // movement surface, and the legacy planning panel is gated off while it
    // owns the unit. Prove both before driving the composed move.
    await expect(page.getByTestId('movement-intent-composer')).toBeVisible();
    await expect(
      page.getByTestId('combat-planning-panel-movement'),
    ).toBeHidden();

    // A reachable-hex click now APPENDS a Waypoint to the composed intent (no
    // legacy plannedMovement is staged). Hover first so the map preview renders,
    // then click the destination to compose the single-leg path.
    //
    // Note: under the intent-first flow the hover preview anchors on the CHEAPEST
    // affordable mode, so its `unreachable` hint can read true for a hex that is
    // still placeable under a pricier affordable mode (the envelope merges every
    // affordable mode). Reachability is proven by `data-reachable="true"` above
    // and by the waypoint actually composing below — not by the soft hover hint,
    // so this step drives the hover for coverage without asserting its verdict.
    let composedByMapClick = false;
    if (move.visibleInViewport) {
      // Hover used to add a second dock preview. It shifted the map and
      // made the turn control oscillate out from under the pointer.
      const turnToggle = page.getByTestId('turn-in-place-toggle');
      await page.getByTestId('phase-name').hover();
      await waitForStableBoard(page, move.destination);
      const restingCosts = await destinationHex.getAttribute(
        'data-movement-option-costs',
      );
      const restingBox = await turnToggle.boundingBox();
      expect(restingBox).not.toBeNull();
      await page.mouse.move(move.center.x, move.center.y);
      await expect(page.getByTestId('hex-movement-tooltip')).toBeVisible();
      await expect(page.getByTestId('command-preview-movement')).toHaveCount(0);
      expect(await turnToggle.boundingBox()).toEqual(restingBox);
      expect(
        await destinationHex.getAttribute('data-movement-option-costs'),
      ).toBe(restingCosts);
      await turnToggle.click();
      await expect(turnToggle).toHaveAttribute('aria-expanded', 'true');
      await turnToggle.click();
      await expect(turnToggle).toHaveAttribute('aria-expanded', 'false');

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

    // The composed leg surfaces as the first Cost Ledger row (rules-derived MP).
    await expect(
      page.getByTestId('movement-cost-ledger').getByTestId('ledger-row-0'),
    ).toBeVisible();

    // Pick an affordable Movement Budget last (Walk when it affords the leg,
    // else the first affordable mode). The resolver never auto-picks, so
    // Lock-In stays disabled until a budget is chosen — then commit atomically.
    const walkOption = page.getByTestId('budget-option-walk');
    const budgetOption = (await walkOption.count())
      ? walkOption
      : page.locator('[data-testid^="budget-option-"]').first();
    await expect(budgetOption).toBeVisible();
    await budgetOption.click();

    const lockInButton = page.getByTestId('movement-lock-in-btn');
    await expect(lockInButton).toBeEnabled();
    await lockInButton.click();

    const proof = await waitForMovementCommit(page, {
      unitId: move.unitId,
      destination: move.destination,
      eventCountBeforeCommit: move.eventCount,
    });

    expect(proof.position).toEqual(move.destination);
    expect(proof.selectedUnitId).toBeNull();
    expect(proof.eventCount).toBeGreaterThan(setup.eventCount);
    expect(proof.appendedEventTypes).toEqual(
      expect.arrayContaining(['movement_declared', 'movement_locked']),
    );
    await expect(page.getByTestId('event-log-count')).toContainText(
      `Event Log (${proof.eventCount})`,
    );
  });
});

/**
 * Isolated, non-live board: the default `/e2e/tactical-map` harness scenario
 * (`src/testing/tactical-map.fixtures.ts`). Relief: building hex (1,0) at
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
      (s) =>
        s.owner !== 'unit-token-last-known-contact' &&
        s.owner !== 'hex--1-2' &&
        !s.owner?.startsWith('unit-token-'),
    ),
    `${at} last-known base mis-picks`,
  ).toEqual([]);
}

test.describe('tabletop picks and facing @game @command-screen @tabletop', () => {
  test('raised tops, walls, units and fog pick their owners through six camera turns', async ({
    page,
  }, testInfo) => {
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

    const request = {
      raisedHex: TABLETOP_RAISED_HEX,
      wallHex: TABLETOP_RAISED_HEX,
      units: TABLETOP_UNITS.map(({ unitId, hex }) => ({ unitId, hex })),
      fogged: [{ unitId: 'hidden-contact' }, { unitId: 'last-known-contact' }],
    };
    const rotateRight = page.getByTestId('projection-rotate-right');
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
