/**
 * Active Session Recovery E2E
 *
 * Seeds the browser's match-log IndexedDB with a generated non-demo match id,
 * then proves `/gameplay/games/:id` can recover and refresh that active
 * session from the event log without falling back to demo state. The
 * seeded database is opened by the raw `indexedDB.open` transaction
 * against the `MATCH_LOG_DB_NAME`-keyed `mekstation-match-log` database
 * (schema: `packages/play/src/lib/p2p/matchLogStorageSchema.ts`) — the constant itself
 * now lives in `e2e/helpers/matchLogSeeding.ts` after the 2.1 pure-move
 * extraction; restated here so the wave-4 scope-recovery QC source
 * anchor (`scripts/qc/validate-wave4-scope-recovery.mjs`'s
 * `active-session-recovery-proof`) keeps its literal token pin accurate
 * post-extraction.
 *
 * Recovery rehydration seam trust anchor (`add-seam-trust-anchor-journeys`
 * W2 group 2): the second test below (`recovers a mirrored-canonical-ref
 * roster without id collision`) is the load-bearing #1019-class regression
 * proof — its fixture mirrors one canonical `unitRef` (`atlas-as7-d`)
 * across both sides under distinct deployed ids, the exact shape the
 * original single-fixture test (both units carrying DIFFERENT unitRefs)
 * could not have caught (design.md D1). The third test (W2 group 4,
 * task 4.2) proves the route-level recovered-continuation determinism
 * scenario: two independently seeded match logs sharing one persisted
 * `config.seed`, each cold-recovered once and driven through one
 * identical phase advance, must yield equal normalized continuation
 * event streams (spec scenario "Seeded recovered continuations are
 * deterministic at the route level").
 *
 * The seeded logs above carry no `replayFidelityVersion`, so they fold as
 * legacy version 1. The fourth test saves a real Quick Game, which writes
 * producer 4 (`sequencedTurns`), and refreshes it mid-activation.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @tags @game @recovery
 */

import { test, expect, type Page } from '@playwright/test';

import { closeBattleRoster, openBattleRoster } from './helpers/battleRail';
import {
  beginPlayerMovement,
  startInteractiveQuickSkirmish,
} from './helpers/interactiveQuickSkirmish';
import {
  buildGameCreatedAndStartedEvents,
  readPersistedMatchEventSummaries,
  seedMatchLog,
  type SeededGameUnit,
} from './helpers/matchLogSeeding';
import { battleMenu, showEventLogToggle } from './helpers/sharedBattle';

// Legacy fixture (pre-existing coverage): two units with DISTINCT
// unitRefs, one per side, both keyed by their bare canonical ref. Kept
// byte-identical to the original inline `makeSeededEvents` fixture so
// this test's assertions are unaffected by the 2.1 extraction.
const TWO_UNIT_ROSTER: readonly SeededGameUnit[] = [
  {
    id: 'atlas-as7-d',
    name: 'Atlas AS7-D',
    side: 'player',
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot-player',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'marauder-mad-3r',
    name: 'Marauder MAD-3R',
    side: 'opponent',
    unitRef: 'marauder-mad-3r',
    pilotRef: 'pilot-opponent',
    gunnery: 4,
    piloting: 5,
  },
];

// Mirrored-canonical-ref fixture (task 2.2): BOTH sides field
// `atlas-as7-d` under distinct deployed ids (`player-1-...` /
// `opponent-1-...`), plus one more unit per side sharing a second
// canonical ref. This is the load-bearing choice design.md D1 calls
// out — it forces the recovery-side per-instance id aliasing
// (`deriveAdaptedUnitsFromSession`'s `adapted.push({ ...adaptedUnit,
// id: gameUnit.id })`, PR #1019 / `91104d43a`) to actually run.
const MIRRORED_UNIT_REF = 'atlas-as7-d';
const MIRRORED_ROSTER: readonly SeededGameUnit[] = [
  {
    id: 'player-1-atlas-as7-d',
    name: 'Atlas AS7-D',
    side: 'player',
    unitRef: MIRRORED_UNIT_REF,
    pilotRef: 'pilot-player-1',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'player-2-marauder-mad-3r',
    name: 'Marauder MAD-3R',
    side: 'player',
    unitRef: 'marauder-mad-3r',
    pilotRef: 'pilot-player-2',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'opponent-1-atlas-as7-d',
    name: 'Atlas AS7-D',
    side: 'opponent',
    unitRef: MIRRORED_UNIT_REF,
    pilotRef: 'pilot-opponent-1',
    gunnery: 4,
    piloting: 5,
  },
  {
    id: 'opponent-2-marauder-mad-3r',
    name: 'Marauder MAD-3R',
    side: 'opponent',
    unitRef: 'marauder-mad-3r',
    pilotRef: 'pilot-opponent-2',
    gunnery: 4,
    piloting: 5,
  },
];

/**
 * Exposed gameplay-store shape this spec reads via `window.__ZUSTAND_STORES__`
 * (`src/lib/e2e/storeExposure.ts:29-51`). Kept as a standalone type
 * (not imported from `src/`) — `e2e/` specs never import `@/` app
 * modules, and this is a type-only compile-time cast erased before the
 * `page.evaluate`/`page.waitForFunction` callbacks are stringified and
 * sent to the browser realm.
 */
interface ExposedGameplayState {
  isLoading?: boolean;
  error?: string | null;
  session?: {
    id?: string;
    events?: readonly { sequence?: number; type?: string }[];
    currentState?: {
      [key: string]: unknown;
      status?: string;
      phase?: string;
      activationIndex?: number;
      units?: Record<
        string,
        {
          facing?: number;
          position?: { q: number; r: number };
        }
      >;
    };
  };
  interactiveSession?: {
    advancePhase: () => void;
    applyMovement: (
      unitId: string,
      to: { q: number; r: number },
      facing: number,
      movementType: string,
    ) => void;
    getSession: () => ExposedGameplayState['session'];
    getMovementCapability: (unitId: string) => unknown;
  } | null;
}

interface ExposedZustandStores {
  gameplay?: {
    getState: () => ExposedGameplayState;
    setState?: (partial: { session?: unknown }) => void;
  };
}

type ExposedWindow = {
  __ZUSTAND_STORES__?: ExposedZustandStores;
};

async function readInteractiveSessionAuthoritySnapshot(page: Page) {
  return page.evaluate(() => {
    const stores = (window as ExposedWindow).__ZUSTAND_STORES__;
    const interactiveSession = stores?.gameplay?.getState().interactiveSession;
    if (!interactiveSession) {
      throw new Error('Interactive session not available on gameplay store');
    }

    const session = interactiveSession.getSession();
    return {
      activationIndex: session?.currentState?.activationIndex,
      currentState: session?.currentState,
      eventSummaries: (session?.events ?? []).map(({ sequence, type }) => ({
        sequence: sequence ?? -1,
        type: type ?? '',
      })),
      phase: session?.currentState?.phase,
    };
  });
}

async function expectRecoveredInteractiveSession(
  page: Page,
  matchId: string,
  expectedEventCount = 2,
): Promise<void> {
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForFunction(
    (expectedMatchId) => {
      const stores = (
        window as unknown as { __ZUSTAND_STORES__?: ExposedZustandStores }
      ).__ZUSTAND_STORES__;
      const state = stores?.gameplay?.getState();
      return (
        state?.isLoading === false &&
        state.error === null &&
        state.session?.id === expectedMatchId &&
        state.session.currentState?.status === 'active' &&
        state.interactiveSession !== null &&
        state.interactiveSession !== undefined
      );
    },
    matchId,
    { timeout: 20_000 },
  );

  await expect(page.getByTestId('game-error')).toHaveCount(0);
  await expect(page.getByTestId('tactical-turn-rail')).toBeVisible();
  await expectEventLogCount(page, expectedEventCount);
}

/**
 * The floating log (desktop play) keeps its count inside a native modal
 * drawer behind one icon toggle; the inline log shows it in its toggle. Read
 * the count, then shut the drawer so later clicks and screenshots are not
 * blocked by the modal.
 */
async function expectEventLogCount(page: Page, count: number): Promise<void> {
  const toggle = page.getByTestId('event-log-toggle');
  const floating = (await toggle.getAttribute('aria-haspopup')) === 'dialog';
  if (!floating) {
    await expect(page.getByTestId('event-log-count')).toHaveText(
      `Event Log (${count})`,
    );
    return;
  }
  const drawer = page.getByTestId('event-log-drawer');
  await expect(drawer).toHaveCount(0);
  await toggle.click();
  await expect(drawer).toBeVisible();
  await expect(page.getByTestId('event-log-search')).toBeFocused();
  await expect(drawer.getByTestId('event-log-count')).toHaveText(
    `Event Log (${count})`,
  );
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
}

/**
 * Snapshot of the mirrored-roster recovery invariants, read from the
 * exposed gameplay store INSIDE the browser realm so
 * `interactiveSession.getMovementCapability(...)` — a real class method,
 * not a structured-clonable value — can be invoked before the result is
 * serialized back to Node for `expect()`.
 */
interface MirroredRosterSnapshot {
  readonly isLoading: boolean | undefined;
  readonly error: string | null | undefined;
  readonly sessionId: string | undefined;
  readonly status: string | undefined;
  readonly hasInteractiveSession: boolean;
  readonly deployedCapabilityPresent: Record<string, boolean>;
  readonly bareCanonicalRefCapabilityPresent: boolean;
  readonly unitCount: number;
  readonly eventTypes: readonly string[];
}

async function readMirroredRosterSnapshot(
  page: Page,
  deployedIds: readonly string[],
  bareCanonicalRef: string,
): Promise<MirroredRosterSnapshot> {
  return page.evaluate(
    ({ ids, bareRef }) => {
      const stores = (
        window as unknown as { __ZUSTAND_STORES__?: ExposedZustandStores }
      ).__ZUSTAND_STORES__;
      const state = stores?.gameplay?.getState();
      const interactiveSession = state?.interactiveSession;

      const deployedCapabilityPresent: Record<string, boolean> = {};
      for (const id of ids) {
        deployedCapabilityPresent[id] =
          !!interactiveSession &&
          interactiveSession.getMovementCapability(id) !== null;
      }

      return {
        isLoading: state?.isLoading,
        error: state?.error,
        sessionId: state?.session?.id,
        status: state?.session?.currentState?.status,
        hasInteractiveSession:
          interactiveSession !== null && interactiveSession !== undefined,
        deployedCapabilityPresent,
        bareCanonicalRefCapabilityPresent:
          !!interactiveSession &&
          interactiveSession.getMovementCapability(bareRef) !== null,
        unitCount: Object.keys(state?.session?.currentState?.units ?? {})
          .length,
        eventTypes: (state?.session?.events ?? []).map(
          (event) => event.type ?? '',
        ),
      };
    },
    { ids: deployedIds, bareRef: bareCanonicalRef },
  );
}

/**
 * Hard-asserts every recovery-rehydration invariant for the
 * mirrored-canonical-ref roster (spec scenarios "Cold route mount
 * recovers the seeded match", "Mirrored canonical refs survive
 * recovery without id collision", "Recovery does not manufacture a
 * terminal outcome"). Fails if the #1019 recovery-side aliasing fix
 * (`adapted.push({ ...adaptedUnit, id: gameUnit.id })`,
 * `packages/engine/src/engine/InteractiveSession.recovery.ts`) is reverted — a bare
 * `unitRef` lookup would then resolve for BOTH deployed ids (or
 * neither would resolve at all).
 */
async function expectMirroredRosterRecovered(
  page: Page,
  matchId: string,
  deployedIds: readonly string[],
  bareCanonicalRef: string,
  expectedUnitCount: number,
): Promise<void> {
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 20_000,
  });

  // Poll until recovery settles AND every deployed id resolves a
  // movement capability — a partially-hydrated interactive session
  // must not satisfy the wait.
  await page.waitForFunction(
    ({ expectedMatchId, ids }) => {
      const stores = (
        window as unknown as { __ZUSTAND_STORES__?: ExposedZustandStores }
      ).__ZUSTAND_STORES__;
      const state = stores?.gameplay?.getState();
      if (!state) {
        return false;
      }
      if (
        state.isLoading !== false ||
        state.error !== null ||
        state.session?.id !== expectedMatchId ||
        state.session?.currentState?.status !== 'active' ||
        !state.interactiveSession
      ) {
        return false;
      }
      const interactiveSession = state.interactiveSession;
      return ids.every(
        (id) => interactiveSession.getMovementCapability(id) !== null,
      );
    },
    { expectedMatchId: matchId, ids: deployedIds },
    { timeout: 20_000 },
  );

  await expect(page.getByTestId('game-error')).toHaveCount(0);

  const snapshot = await readMirroredRosterSnapshot(
    page,
    deployedIds,
    bareCanonicalRef,
  );

  expect(snapshot.isLoading).toBe(false);
  expect(snapshot.error).toBeNull();
  expect(snapshot.sessionId).toBe(matchId);
  // Recovery does not manufacture a terminal outcome (status stays
  // active, not completed).
  expect(snapshot.status).toBe('active');
  expect(snapshot.hasInteractiveSession).toBe(true);

  for (const id of deployedIds) {
    expect(snapshot.deployedCapabilityPresent[id]).toBe(true);
  }
  // The bare canonical unitRef shared across sides must NOT itself
  // resolve as a deployed unit id — the #1019 collision signature.
  expect(snapshot.bareCanonicalRefCapabilityPresent).toBe(false);
  // Full seeded roster survives recovery with no id-collision collapse.
  expect(snapshot.unitCount).toBe(expectedUnitCount);
  // No terminal-outcome event beyond the seeded log.
  expect(snapshot.eventTypes).not.toContain('game_ended');
}

// =============================================================================
// Route-level recovered-continuation determinism (task 4.2, W2 group 4)
// =============================================================================

/**
 * Fixed, finite `IGameConfig.seed` for the continuation-determinism
 * fixture. Per design D5 no golden trace is asserted against this value
 * — the two runs below are compared to EACH OTHER only.
 */
const CONTINUATION_SEED = 4242424242;

/**
 * The seeded fixture always writes exactly `GameCreated` (sequence 0) +
 * `GameStarted` (sequence 1) — `buildGameCreatedAndStartedEvents`
 * (`e2e/helpers/matchLogSeeding.ts`). Continuation events start here.
 */
const SEEDED_PREFIX_LENGTH = 2;

/**
 * Minimal shape for the `InteractiveSession` methods this scenario
 * drives directly — `advancePhase()` (no unit declarations, mirrors
 * `e2e/seam-fresh-construction-no-instant-defeat.spec.ts`'s
 * `advanceInteractiveSessionPhaseOnce`) and `getSession()` to read back
 * the full event log the call just appended AND persisted (recovered
 * `InteractiveSession`s auto-persist every new event via
 * `appendAndPersistInteractiveSessionEvent`,
 * `packages/engine/src/engine/InteractiveSession.sessionEvents.ts`).
 */
interface ContinuationInteractiveSession {
  readonly advancePhase: () => void;
  readonly getSession: () => {
    readonly events: readonly Record<string, unknown>[];
  };
}

interface ContinuationGameplayState {
  readonly interactiveSession?: ContinuationInteractiveSession | null;
}

interface ContinuationZustandStores {
  gameplay?: {
    getState: () => ContinuationGameplayState;
    setState?: (partial: { session?: unknown }) => void;
  };
}

/**
 * Cold-recover `matchId`, drive exactly one `advancePhase()` (the
 * Initiative -> Movement transition, which rolls initiative — the
 * dice-consuming step the persisted `config.seed` re-seed exists to
 * make reproducible, design D4), and return the raw continuation events
 * appended after the seeded two-event prefix. Reuses
 * `expectRecoveredInteractiveSession` for the cold-mount wait/assert so
 * this scenario shares the exact recovery-settled gate the structural
 * anchor above already proves, rather than re-deriving its own.
 */
async function recoverAndDriveOneContinuation(
  page: Page,
  matchId: string,
): Promise<readonly Record<string, unknown>[]> {
  await page.goto(`/gameplay/games/${matchId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await expect(page).toHaveURL(new RegExp(`/gameplay/games/${matchId}$`));
  await expectRecoveredInteractiveSession(page, matchId);

  return page.evaluate((prefixLength) => {
    const stores = (
      window as unknown as { __ZUSTAND_STORES__?: ContinuationZustandStores }
    ).__ZUSTAND_STORES__;
    const gameplay = stores?.gameplay;
    const interactiveSession = gameplay?.getState().interactiveSession;
    if (!gameplay || !interactiveSession) {
      throw new Error('Interactive session not available on gameplay store');
    }
    interactiveSession.advancePhase();
    const session = interactiveSession.getSession();
    gameplay.setState?.({ session });
    return session.events.slice(prefixLength);
  }, SEEDED_PREFIX_LENGTH);
}

/**
 * Live producer-4 activation read from the recovered host. Opening the
 * event log must leave every field unchanged.
 */
async function readV4Activation(page: Page) {
  return page.evaluate(() => {
    const host =
      window.__ZUSTAND_STORES__?.gameplay.getState().interactiveSession;
    if (!host) throw new Error('Interactive session not available');
    const session = host.getSession();
    const created = session.events.find((e) => e.type === 'game_created');
    const activeUnitId = host.getActiveUnitId();
    const { phase, turn, sequencedTurns, firstMover } = session.currentState;
    return {
      sessionId: session.id,
      replayFidelityVersion: (
        created?.payload as { replayFidelityVersion?: number } | undefined
      )?.replayFidelityVersion,
      sequencedTurns,
      phase,
      turn,
      firstMover,
      activeUnitId,
      activeSide: session.units.find((u) => u.id === activeUnitId)?.side,
      eventSummaries: session.events.map(({ sequence, type }) => ({
        sequence,
        type,
      })),
    };
  });
}

/**
 * Strip the fields that legitimately differ between the two independent
 * match logs this scenario seeds — `id` (uuidv4, per-event random) and
 * `timestamp` (wall-clock), exactly as
 * `interactiveSessionRecoveryDeterminism.test.ts`'s
 * `normalizeEventsForComparison` (the W1 D4 proof this scenario extends
 * to the route level) — PLUS `gameId`, which that jest suite never had
 * to strip because it recovers ONE match id twice. This scenario cannot
 * reuse a single match id for two independent recoveries: a recovered
 * `InteractiveSession` auto-persists every new event back to the SAME
 * match log (`InteractiveSession.sessionEvents.ts`), so a second cold
 * load of the SAME id would recover run #1's continuation as part of
 * its prefix rather than starting from the identical seeded state. Two
 * independently-seeded match ids (necessarily distinct primary keys)
 * are therefore the correct route-level shape — every other field
 * (sequence, turn, phase, type, actorId, visibility, side, payload,
 * including the dice-driven `InitiativeRolled` roll values) stays in
 * scope for the equality check.
 */
function normalizeContinuationEvents(
  events: readonly Record<string, unknown>[],
): readonly unknown[] {
  return events.map(
    ({ id: _id, gameId: _gameId, timestamp: _timestamp, ...rest }) => rest,
  );
}

test.describe('active game session recovery @game @recovery', () => {
  test('deep-links and refreshes a generated match from local match-log storage', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);

    const matchId = `e2e-recovery-${Date.now()}`;
    page.on('dialog', (dialog) => dialog.accept());

    const events = buildGameCreatedAndStartedEvents(matchId, TWO_UNIT_ROSTER);
    await seedMatchLog(page, matchId, events);

    await page.goto(`/gameplay/games/${matchId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page).toHaveURL(new RegExp(`/gameplay/games/${matchId}$`));
    await expectRecoveredInteractiveSession(page, matchId);

    await page.evaluate(() => {
      const stores = (window as ExposedWindow).__ZUSTAND_STORES__;
      const gameplay = stores?.gameplay;
      const interactiveSession = gameplay?.getState().interactiveSession;
      if (!gameplay || !interactiveSession) {
        throw new Error('Interactive session not available on gameplay store');
      }

      interactiveSession.advancePhase();
      const session = interactiveSession.getSession();
      gameplay.setState?.({ session });
    });

    await expect
      .poll(async () => {
        const live = await readInteractiveSessionAuthoritySnapshot(page);
        const persisted = await readPersistedMatchEventSummaries(page, matchId);
        return (
          JSON.stringify(persisted) === JSON.stringify(live.eventSummaries)
        );
      })
      .toBe(true);
    const beforeReload = await readInteractiveSessionAuthoritySnapshot(page);
    const persistedBeforeReload = await readPersistedMatchEventSummaries(
      page,
      matchId,
    );

    expect(beforeReload.phase).toBe('movement');
    expect(persistedBeforeReload).toEqual(beforeReload.eventSummaries);
    await testInfo.attach('pre-reload-combat-state', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    await expect(page).toHaveURL(new RegExp(`/gameplay/games/${matchId}$`));
    await expectRecoveredInteractiveSession(
      page,
      matchId,
      beforeReload.eventSummaries.length,
    );
    await testInfo.attach('recovered-combat-state', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
    const activeUnitTestId = await page
      .locator('[data-testid^="rail-unit-"][aria-current="true"]')
      .getAttribute('data-testid');
    const activeUnitId = activeUnitTestId?.replace(/^rail-unit-/, '');
    if (!activeUnitId) throw new Error('Active rail unit is unavailable');

    const afterReload = await page.evaluate((unitId) => {
      const stores = (window as ExposedWindow).__ZUSTAND_STORES__;
      const gameplay = stores?.gameplay;
      const interactiveSession = gameplay?.getState().interactiveSession;
      if (!gameplay || !interactiveSession) {
        throw new Error('Interactive session not available on gameplay store');
      }

      const recoveredSession = interactiveSession.getSession();
      const recovered = {
        activationIndex: recoveredSession?.currentState?.activationIndex,
        currentState: recoveredSession?.currentState,
        eventSummaries: (recoveredSession?.events ?? []).map(
          ({ sequence, type }) => ({
            sequence: sequence ?? -1,
            type: type ?? '',
          }),
        ),
        phase: recoveredSession?.currentState?.phase,
      };
      const unit = recoveredSession?.currentState?.units?.[unitId];
      if (!unit?.position || unit.facing === undefined) {
        throw new Error(`Active movement unit ${unitId} is unavailable`);
      }
      interactiveSession.applyMovement(
        unitId,
        unit.position,
        unit.facing,
        'stationary',
      );
      const continuedSession = interactiveSession.getSession();
      gameplay.setState?.({ session: continuedSession });

      return {
        continuedEventCount: continuedSession?.events?.length ?? 0,
        recovered,
      };
    }, activeUnitId);

    expect(afterReload.recovered).toEqual(beforeReload);
    expect(afterReload.continuedEventCount).toBeGreaterThan(
      beforeReload.eventSummaries.length,
    );
    await expect
      .poll(() => readPersistedMatchEventSummaries(page, matchId))
      .toEqual(
        await readInteractiveSessionAuthoritySnapshot(page).then(
          ({ eventSummaries }) => eventSummaries,
        ),
      );
    await testInfo.attach('continued-combat-state', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
    await testInfo.attach('combat-event-durability-proof', {
      body: JSON.stringify(
        {
          afterReload,
          beforeReload,
          matchId,
          persistedBeforeReload,
        },
        null,
        2,
      ),
      contentType: 'application/json',
    });
  });

  test('recovers a mirrored-canonical-ref roster without id collision', async ({
    page,
  }) => {
    test.setTimeout(120_000);

    const matchId = `e2e-recovery-mirrored-${Date.now()}`;
    page.on('dialog', (dialog) => dialog.accept());

    const deployedIds = MIRRORED_ROSTER.map((unit) => unit.id);
    const events = buildGameCreatedAndStartedEvents(matchId, MIRRORED_ROSTER);
    await seedMatchLog(page, matchId, events);

    await page.goto(`/gameplay/games/${matchId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
    await expect(page).toHaveURL(new RegExp(`/gameplay/games/${matchId}$`));
    await expectMirroredRosterRecovered(
      page,
      matchId,
      deployedIds,
      MIRRORED_UNIT_REF,
      MIRRORED_ROSTER.length,
    );

    // Reload re-recovers idempotently — every invariant re-holds.
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    await expect(page).toHaveURL(new RegExp(`/gameplay/games/${matchId}$`));
    await expectMirroredRosterRecovered(
      page,
      matchId,
      deployedIds,
      MIRRORED_UNIT_REF,
      MIRRORED_ROSTER.length,
    );
  });

  test('seeded recovered continuations are deterministic at the route level', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    page.on('dialog', (dialog) => dialog.accept());

    // Two independently-seeded match logs sharing one finite
    // `config.seed` and the same starting roster (task 4.2). Not the
    // same match id recovered twice — see `normalizeContinuationEvents`
    // for why a recovered session's auto-persisted continuation rules
    // that out at the route level.
    const matchIdA = `e2e-recovery-continuation-a-${Date.now()}`;
    const matchIdB = `e2e-recovery-continuation-b-${Date.now()}`;

    const eventsA = buildGameCreatedAndStartedEvents(
      matchIdA,
      TWO_UNIT_ROSTER,
      { seed: CONTINUATION_SEED },
    );
    const eventsB = buildGameCreatedAndStartedEvents(
      matchIdB,
      TWO_UNIT_ROSTER,
      { seed: CONTINUATION_SEED },
    );
    await seedMatchLog(page, matchIdA, eventsA);
    await seedMatchLog(page, matchIdB, eventsB);

    const continuationA = await recoverAndDriveOneContinuation(page, matchIdA);
    const continuationB = await recoverAndDriveOneContinuation(page, matchIdB);

    // A real dice-consuming step actually ran (the Initiative -> Movement
    // roll) — an empty continuation would make the equality check below
    // vacuous.
    expect(continuationA.length).toBeGreaterThan(0);

    // Run-to-run equality ONLY (design D6 / D5): no roll value, outcome,
    // or uninterrupted-run claim is pinned — a divergence here is a W1
    // re-seed wiring bug (a recovery-path RNG consumer not re-seeded
    // from `config.seed`), never a normalizer to widen.
    expect(normalizeContinuationEvents(continuationA)).toEqual(
      normalizeContinuationEvents(continuationB),
    );
  });

  test('refreshes a real v4 Quick Game at a stable activation and opens one event log', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    page.on('dialog', (dialog) => dialog.accept());
    await page.setViewportSize({ width: 1440, height: 900 });
    await startInteractiveQuickSkirmish(page, undefined, 42);
    const { sessionId } = await beginPlayerMovement(page);

    // The player leads movement with no unit locked yet: a stable activation.
    const before = await readV4Activation(page);
    expect(before).toMatchObject({
      sessionId,
      replayFidelityVersion: 4,
      sequencedTurns: true,
      phase: 'movement',
      firstMover: 'player',
      activeSide: 'player',
    });
    expect(before.activeUnitId).toEqual(expect.any(String));
    await expect
      .poll(() => readPersistedMatchEventSummaries(page, sessionId))
      .toEqual(before.eventSummaries);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
    await expect(page).toHaveURL(new RegExp(`/gameplay/games/${sessionId}$`));
    await expect(page.getByTestId('game-session')).toBeVisible({
      timeout: 20_000,
    });
    await page.waitForFunction(
      (id) => {
        const state = window.__ZUSTAND_STORES__?.gameplay.getState();
        return (
          state?.isLoading === false &&
          state.error === null &&
          state.session?.id === id &&
          state.session.currentState.status === 'active' &&
          !!state.interactiveSession
        );
      },
      sessionId,
      { timeout: 20_000 },
    );
    await expect(page.getByTestId('game-error')).toHaveCount(0);
    const recovered = await readV4Activation(page);
    expect(recovered).toEqual(before);

    // The recovered actor and phase are the visible ones.
    await expect(page.getByTestId('phase-name')).toHaveText('Movement');
    const { rail } = await openBattleRoster(page);
    const activeToken = rail.locator(
      '[data-testid^="rail-unit-"][aria-current="true"]',
    );
    await expect(activeToken).toHaveCount(1);
    await expect(activeToken).toBeVisible();
    await expect(activeToken).toHaveAttribute(
      'data-testid',
      `rail-unit-${recovered.activeUnitId}`,
    );
    await closeBattleRoster(page);
    await expect(
      page.getByRole('button', { name: 'Pass activation', exact: true }),
    ).toBeEnabled();

    // Exactly one event log, behind one icon-only toggle.
    await expect(page.getByTestId('event-log')).toHaveCount(1);
    const toggle = await showEventLogToggle(page);
    await expect(toggle).toHaveCount(1);
    await expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(toggle).toHaveText('');
    const drawer = page.getByTestId('event-log-drawer');
    await expect(drawer).toHaveCount(0);

    await toggle.click();
    await expect(drawer).toHaveCount(1);
    await expect(
      page.getByRole('dialog', { name: 'Event Log', exact: true }),
    ).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('event-log-search')).toBeFocused();
    await expect(drawer.getByTestId('event-log-count')).toHaveText(
      /^Event Log \([1-9]\d*\)$/,
    );

    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(battleMenu(page)).toBeFocused();
    await expect(toggle).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');

    // Board shortcut keys typed into the history drawer stay in the drawer.
    const readBoard = async () => ({
      camera: await page
        .getByTestId('map-viewport-sizer')
        .getAttribute('viewBox'),
      layer: await page.getByTestId('map-camera-layer').getAttribute('style'),
      draft: await page.evaluate(
        () =>
          window.__ZUSTAND_STORES__?.gameplay.getState().movementIntent.items
            .length,
      ),
    });
    const board = await readBoard();
    await (await showEventLogToggle(page)).click();
    const search = page.getByTestId('event-log-search');
    await expect(search).toBeFocused();
    await page.keyboard.type('q e');
    await expect(search).toHaveValue('q e');
    await page.keyboard.press('Enter');
    await expect(search).toBeFocused();
    await expect(page.getByTestId('event-log-search-count')).not.toHaveText('');
    const list = drawer.getByTestId('event-log-list');
    await list.focus();
    for (const key of ['PageDown', 'q', 'e', ' ', 'Home']) {
      await page.keyboard.press(key);
    }
    await expect(drawer.locator(':focus')).toHaveCount(1);
    await expect(search).toHaveValue('q e');
    // The first Escape clears the query and refocuses it; the second closes.
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(1);
    await expect(search).toHaveValue('');
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(battleMenu(page)).toBeFocused();
    expect(await readBoard()).toEqual(board);

    // Opening and closing the log issued no order.
    expect(await readV4Activation(page)).toEqual(recovered);
    expect(await readPersistedMatchEventSummaries(page, sessionId)).toEqual(
      recovered.eventSummaries,
    );
    await openBattleRoster(page);
    await expect(activeToken).toHaveAttribute(
      'data-testid',
      `rail-unit-${recovered.activeUnitId}`,
    );
    await closeBattleRoster(page);
  });
});
