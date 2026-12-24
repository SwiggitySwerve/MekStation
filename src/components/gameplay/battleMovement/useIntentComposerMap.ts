/**
 * `useIntentComposerMap` — the React glue for the Movement Intent Composer's map
 * surface (change `tactical-movement-intent-composer`, phase 3). It reads the
 * `movementIntent` store slice + composer actions and, using the pure derivation
 * in `movementIntentRoutes.ts`, produces the intent-first map outputs
 * `useGameMovementPlanning` overlays on the legacy movement projection:
 *
 *  - `envelopeHexes` (3.1) — simultaneous affordable-mode envelopes vs remaining MP,
 *  - `resolveHoverPreview` (3.2) — hover path re-anchored at the last waypoint,
 *    resolved for a hovered hex by the layout that owns hover (perf P2),
 *  - `handleComposerHexClick` (3.3) — click-adds-waypoint / pop-on-last,
 *  - `composedLegs` + `lastWaypointHex` (3.4) — Waypoint Layer inputs,
 *  - `handleFacingSelect` (3.5) — final facing at the last waypoint, or a
 *    drafted same-hex turn while no waypoint is placed,
 *  - `handleBackspace` — Backspace pop (bound to `window` while active).
 *
 * All routing / MP comes from phase-1/2 (`movement-system`) — no UI-local math.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';

import {
  isOneShotShortcutBlocked,
  REMOVE_LAST_WAYPOINT_KEY,
} from '@/components/gameplay/help/tacticalShortcuts';
import {
  selectIntentWithoutSameHexTurn,
  type IBudgetProjectionContext,
} from '@/lib/battle-session/planning/movementIntent';
import {
  buildIntentEnvelopeHexes,
  finalFacingTurningMpCost,
  lastWaypointHex as intentLastWaypointHex,
  resolveIntentHoverPreview,
  resolveWaypointClick,
  restoredFacingAfterPop,
  selectIntentBudgetOptions,
  selectIntentForNextWaypoint,
  type IIntentHoverPreview,
} from '@/lib/battle-session/planning/movementIntentRoutes';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  Facing,
  type IBudgetOption,
  type IEnvironmentalConditions,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IMovementRangeHex,
  type IUnitGameState,
} from '@/types/gameplay';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement';
import {
  backwardCapability,
  backwardMover,
  oppositeFacing,
} from '@/utils/gameplay/movement/backwardMove';

export interface IntentComposerMapParams {
  /** `true` when the composer should own the map for the selected unit. */
  readonly active: boolean;
  readonly unitId: string | null;
  readonly unit: IUnitGameState | null;
  readonly capability: IMovementCapability | null;
  readonly grid: IHexGrid | null;
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly optionalRules: readonly string[];
  readonly hasJustStood?: boolean;
  readonly session?: IGameSession | null;
}

export interface IntentComposerMap {
  readonly budgetOptions: readonly IBudgetOption[] | undefined;
  readonly envelopeHexes: readonly IMovementRangeHex[];
  readonly resolveHoverPreview: (
    hoveredHex: IHexCoordinate | null,
  ) => IIntentHoverPreview | null;
  readonly composedLegs: readonly ILocomotionLeg[];
  readonly lastWaypointHex: IHexCoordinate | null;
  /**
   * The facing the unit ends with: the picked facing at the last waypoint,
   * else (for a ready unit with no waypoint) the drafted same-hex turn's
   * facing or the unit's own facing. `null` when the composer is not ready.
   */
  readonly finalFacing: Facing | null;
  /**
   * Pick the final facing. With no waypoint it drafts a same-hex turn priced
   * like Lock In; picking the unit's own facing removes it.
   */
  readonly handleFacingSelect: (facing: Facing) => void;
  readonly handleBackspace: () => void;
  /**
   * Returns whether the click changed the draft. An unchanged draft never
   * grants permission to submit a move through a different control.
   */
  readonly handleComposerHexClick: (hex: IHexCoordinate) => boolean;
}

function environmentalConditionsCacheKey(
  conditions: IEnvironmentalConditions | undefined,
): string {
  if (!conditions) return '';
  return [
    conditions.light,
    conditions.precipitation,
    conditions.fog,
    conditions.blowingSand ? '1' : '0',
    conditions.wind,
    conditions.gravity,
    conditions.atmosphere,
    conditions.temperature,
  ].join('|');
}

/** The unit and capability a move is planned with (`backwardMove.ts`). */
export function plannedMover(
  unit: IUnitGameState | null,
  capability: IMovementCapability | null,
  backward: boolean,
  optionalRules?: readonly string[],
): Pick<IntentComposerMapParams, 'unit' | 'capability'> {
  return backward
    ? {
        unit: unit && backwardMover(unit),
        capability: capability && backwardCapability(capability, optionalRules),
      }
    : { unit, capability };
}

const NO_LEGS: readonly ILocomotionLeg[] = [];

export function useIntentComposerMap({
  active,
  unitId,
  unit: actualUnit,
  capability: actualCapability,
  grid,
  environmentalConditions,
  optionalRules,
  hasJustStood = false,
  session,
}: IntentComposerMapParams): IntentComposerMap {
  const movementIntent = useGameplaySelector((state) => state.movementIntent);
  // Everything below plans a backward walk as the forward walk of a unit that
  // faces the other way. Only the facings going in and out are turned round.
  const backward = movementIntent.backward === true;
  const { unit, capability } = useMemo(
    () => plannedMover(actualUnit, actualCapability, backward, optionalRules),
    [actualUnit, actualCapability, backward, optionalRules],
  );
  const appendWaypoint = useGameplaySelector((state) => state.appendWaypoint);
  const popWaypoint = useGameplaySelector((state) => state.popWaypoint);
  const setFinalFacing = useGameplaySelector((state) => state.setFinalFacing);

  const effectiveEnvironmentalConditions =
    environmentalConditions ?? session?.config.environmentalConditions;
  const effectiveHasJustStood = useMemo(
    () =>
      session && unitId
        ? hasPendingStandaloneStandUp(session, unitId)
        : hasJustStood,
    [session, unitId, hasJustStood],
  );

  const envCacheKey = environmentalConditionsCacheKey(
    effectiveEnvironmentalConditions,
  );
  const optionalRulesCacheKey = optionalRules.join('\0');

  // Caller-owned route memo (design D2). Reset synchronously during render when
  // the unit, grid, environment, or optional rules change so render-time hover
  // consumers never read stale routes before a post-commit effect runs.
  const routeCacheStateRef = useRef<{
    readonly unitId: string | null;
    readonly grid: IHexGrid | null;
    readonly envCacheKey: string;
    readonly optionalRulesCacheKey: string;
    readonly backward: boolean;
    readonly cache: Map<string, ILocomotionLeg | null>;
  } | null>(null);
  if (
    !routeCacheStateRef.current ||
    routeCacheStateRef.current.unitId !== unitId ||
    routeCacheStateRef.current.grid !== grid ||
    routeCacheStateRef.current.envCacheKey !== envCacheKey ||
    routeCacheStateRef.current.backward !== backward ||
    routeCacheStateRef.current.optionalRulesCacheKey !== optionalRulesCacheKey
  ) {
    routeCacheStateRef.current = {
      unitId,
      grid,
      envCacheKey,
      optionalRulesCacheKey,
      backward,
      cache: new Map(),
    };
  }
  const routeCache = routeCacheStateRef.current.cache;

  const ready = Boolean(active && unit && capability && grid && unitId);

  // A new waypoint replaces a drafted same-hex turn or a picked final facing,
  // so map routing prices legs from the composition without them.
  const routingIntent = useMemo(
    () =>
      unit
        ? selectIntentForNextWaypoint(movementIntent, unit)
        : selectIntentWithoutSameHexTurn(movementIntent),
    [movementIntent, unit],
  );

  const budgetContext = useMemo<IBudgetProjectionContext | null>(() => {
    if (!capability || !unit) return null;
    return {
      capability,
      currentHeat: unit.heat,
      movementHeatProfile: capability.movementHeatProfile,
      environmentalConditions: effectiveEnvironmentalConditions,
      unit,
      unitId: unitId ?? unit.id,
      session,
      hasJustStood: effectiveHasJustStood,
    };
  }, [
    capability,
    unit,
    effectiveEnvironmentalConditions,
    unitId,
    session,
    effectiveHasJustStood,
  ]);

  // Check the draft once for both the ledger and routing. A new waypoint
  // replaces a same-hex turn, so only then does routing need a second view.
  const { budgetOptions, affordableBudgets } = useMemo(() => {
    if (!ready || !unit || !capability || !grid || !budgetContext) {
      return { budgetOptions: undefined, affordableBudgets: undefined };
    }
    const inputs = {
      unit,
      capability,
      grid,
      budgetContext,
      environmentalConditions: effectiveEnvironmentalConditions,
      optionalRules,
      hasJustStood: effectiveHasJustStood,
    };
    const options = selectIntentBudgetOptions({
      ...inputs,
      intent: movementIntent,
    });
    const routing =
      routingIntent === movementIntent
        ? options
        : selectIntentBudgetOptions({ ...inputs, intent: routingIntent });
    return {
      budgetOptions: options,
      affordableBudgets: routing.filter((budget) => budget.affordable),
    };
  }, [
    ready,
    unit,
    capability,
    grid,
    budgetContext,
    movementIntent,
    routingIntent,
    effectiveEnvironmentalConditions,
    optionalRules,
    effectiveHasJustStood,
  ]);

  const envelopeHexes = useMemo(() => {
    if (!ready || !unit || !capability || !grid || !budgetContext) {
      return [] as readonly IMovementRangeHex[];
    }
    return buildIntentEnvelopeHexes({
      intent: routingIntent,
      unit,
      capability,
      grid,
      budgetContext,
      environmentalConditions: effectiveEnvironmentalConditions,
      optionalRules,
      hasJustStood: effectiveHasJustStood,
      affordableBudgets,
      unitId: unitId ?? undefined,
      routeCache,
    });
  }, [
    ready,
    unit,
    capability,
    grid,
    budgetContext,
    routingIntent,
    effectiveEnvironmentalConditions,
    optionalRules,
    effectiveHasJustStood,
    affordableBudgets,
    unitId,
    routeCache,
  ]);

  const resolveHoverPreview = useCallback(
    (hoveredHex: IHexCoordinate | null): IIntentHoverPreview | null => {
      if (
        !ready ||
        !unit ||
        !capability ||
        !grid ||
        !budgetContext ||
        !unitId
      ) {
        return null;
      }
      return resolveIntentHoverPreview({
        intent: routingIntent,
        unit,
        capability,
        grid,
        budgetContext,
        hoveredHex,
        routeCache,
        unitId,
        environmentalConditions: effectiveEnvironmentalConditions,
        optionalRules,
        hasJustStood: effectiveHasJustStood,
        affordableBudgets,
      });
    },
    [
      ready,
      unit,
      capability,
      grid,
      budgetContext,
      unitId,
      routingIntent,
      routeCache,
      effectiveEnvironmentalConditions,
      optionalRules,
      effectiveHasJustStood,
      affordableBudgets,
    ],
  );

  const locomotion = movementIntent.items.find(
    (item) => item.kind === 'locomotion',
  );
  const composedLegs = locomotion?.legs ?? NO_LEGS;

  const lastWaypointHex = useMemo(
    () => (ready ? intentLastWaypointHex(movementIntent) : null),
    [ready, movementIntent],
  );

  const handleFacingSelect = useCallback(
    (picked: Facing) => {
      if (!unit) return;
      const facing = backward ? oppositeFacing(picked) : picked;
      // Without a waypoint the pick drafts a same-hex turn, which only a
      // ready composer may do.
      if (!ready && composedLegs.length === 0) return;
      setFinalFacing(
        facing,
        finalFacingTurningMpCost(
          movementIntent,
          unit,
          capability,
          facing,
          effectiveHasJustStood,
        ),
        unit.facing,
      );
    },
    [
      ready,
      backward,
      unit,
      capability,
      composedLegs.length,
      movementIntent,
      effectiveHasJustStood,
      setFinalFacing,
    ],
  );

  const handleBackspace = useCallback(() => {
    if (!ready || !unit) return;
    popWaypoint(restoredFacingAfterPop(movementIntent, unit));
  }, [ready, unit, movementIntent, popWaypoint]);

  // Backspace pops the last Waypoint while the composer is active (spec: pop via
  // Backspace or last-waypoint-click). Form fields, dialogs, chords, a held key
  // and already-handled events never mutate the path.
  useEffect(() => {
    if (!ready) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== REMOVE_LAST_WAYPOINT_KEY) return;
      if (isOneShotShortcutBlocked(event)) return;
      event.preventDefault();
      handleBackspace();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ready, handleBackspace]);

  const handleComposerHexClick = useCallback(
    (hex: IHexCoordinate): boolean => {
      if (
        !ready ||
        !unit ||
        !capability ||
        !grid ||
        !budgetContext ||
        !unitId
      ) {
        return false;
      }
      const result = resolveWaypointClick({
        intent: routingIntent,
        unit,
        unitId,
        capability,
        grid,
        budgetContext,
        clickedHex: hex,
        routeCache,
        environmentalConditions: effectiveEnvironmentalConditions,
        optionalRules,
        hasJustStood: effectiveHasJustStood,
        affordableBudgets,
      });
      if (result.kind === 'append') {
        appendWaypoint(result.leg, result.finalFacing);
        return true;
      }
      if (result.kind === 'pop') {
        popWaypoint(result.restoredFinalFacing);
        return true;
      }
      return false;
    },
    [
      ready,
      unit,
      capability,
      grid,
      budgetContext,
      unitId,
      routingIntent,
      routeCache,
      effectiveEnvironmentalConditions,
      optionalRules,
      effectiveHasJustStood,
      affordableBudgets,
      appendWaypoint,
      popWaypoint,
    ],
  );

  const plannedFacing = lastWaypointHex
    ? (locomotion?.finalFacing ?? null)
    : ready && unit
      ? (locomotion?.finalFacing ?? unit.facing)
      : null;

  return {
    budgetOptions,
    envelopeHexes,
    resolveHoverPreview,
    composedLegs,
    lastWaypointHex,
    finalFacing:
      backward && plannedFacing !== null
        ? oppositeFacing(plannedFacing)
        : plannedFacing,
    handleFacingSelect,
    handleBackspace,
    handleComposerHexClick,
  };
}
