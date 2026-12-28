/**
 * `useIntentComposerMap` — the React glue for the Movement Intent Composer's
 * map surface. It reads the `movementIntent` store slice + composer actions
 * and, using the pure derivation in `movementIntentRoutes.ts`, produces the
 * intent-first map outputs `useGameMovementPlanning` overlays on the movement
 * projection:
 *
 *  - `envelopeHexes` — simultaneous affordable-mode envelopes vs remaining MP,
 *  - `resolveHoverPreview` — hover path re-anchored at the last waypoint,
 *    resolved for a hovered hex by the layout that owns hover,
 *  - `handleComposerHexClick` — click-adds-waypoint / pop-on-last,
 *  - `composedLegs` + `lastWaypointHex` — Waypoint Layer inputs,
 *  - `handleFacingSelect` — final facing at the last waypoint, or a
 *    drafted same-hex turn while no waypoint is placed,
 *  - `steps` — one hex forward or backward from where the draft ends,
 *  - `handleBackspace` — Backspace pop (bound to `window` while active).
 *
 * All routing and MP come from that derivation — no UI-local math.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';

import {
  isOneShotShortcutBlocked,
  REMOVE_LAST_WAYPOINT_KEY,
} from '@/components/gameplay/help/tacticalShortcuts';
import {
  appendWaypointReducer,
  selectIntentWithoutSameHexTurn,
  setBackwardReducer,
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
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import {
  backwardCapability,
  backwardMover,
  canWalkBackwards,
  oppositeFacing,
} from '@/utils/gameplay/movement/backwardMove';

/** A walk one hex ahead or back, as the directional pad orders it. */
export type StepDirection = 'forward' | 'backward';

export interface IMovementSteps {
  /** Whether the draft can go one more hex this way. */
  readonly can: Readonly<Record<StepDirection, boolean>>;
  readonly take: (direction: StepDirection) => void;
}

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
  readonly steps: IMovementSteps;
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
  const setBackward = useGameplaySelector((state) => state.setBackward);

  const envCacheKey = environmentalConditionsCacheKey(environmentalConditions);
  const optionalRulesCacheKey = optionalRules.join('\0');

  // Caller-owned route memo. Reset synchronously during render when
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
      environmentalConditions,
      unit,
      unitId: unitId ?? unit.id,
      session,
      hasJustStood,
    };
  }, [
    capability,
    unit,
    environmentalConditions,
    unitId,
    session,
    hasJustStood,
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
      environmentalConditions,
      optionalRules,
      hasJustStood,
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
    environmentalConditions,
    optionalRules,
    hasJustStood,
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
      environmentalConditions,
      optionalRules,
      hasJustStood,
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
    environmentalConditions,
    optionalRules,
    hasJustStood,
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
        environmentalConditions,
        optionalRules,
        hasJustStood,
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
      environmentalConditions,
      optionalRules,
      hasJustStood,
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
          hasJustStood,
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
      hasJustStood,
      setFinalFacing,
    ],
  );

  const handleBackspace = useCallback(() => {
    if (!ready || !unit) return;
    popWaypoint(restoredFacingAfterPop(movementIntent, unit));
  }, [ready, unit, movementIntent, popWaypoint]);

  // Backspace pops the last Waypoint while the composer is active, as does a
  // click on the last waypoint. Form fields, dialogs, chords, a held key and
  // already-handled events never mutate the path.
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
        environmentalConditions,
        optionalRules,
        hasJustStood,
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
      environmentalConditions,
      optionalRules,
      hasJustStood,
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

  const finalFacing =
    backward && plannedFacing !== null
      ? oppositeFacing(plannedFacing)
      : plannedFacing;

  const plannedSteps = useMemo(() => {
    const plan = (direction: StepDirection) => {
      const back = direction === 'backward';
      if (
        !ready ||
        !actualUnit ||
        !actualCapability ||
        !grid ||
        !budgetContext ||
        !unitId ||
        finalFacing === null ||
        (back && !canWalkBackwards(actualCapability))
      ) {
        return null;
      }
      const sameWay = back === backward;
      const mover = sameWay
        ? { unit, capability }
        : plannedMover(actualUnit, actualCapability, back, optionalRules);
      if (!mover.unit || !mover.capability) return null;
      const intent = setBackwardReducer(movementIntent, back);
      const travel = back ? oppositeFacing(finalFacing) : finalFacing;
      const from = intentLastWaypointHex(intent) ?? actualUnit.position;
      const result = resolveWaypointClick({
        intent,
        unit: mover.unit,
        unitId,
        capability: mover.capability,
        grid,
        budgetContext: {
          ...budgetContext,
          unit: mover.unit,
          capability: mover.capability,
        },
        clickedHex: hexNeighbor(from, travel),
        routeCache: sameWay ? routeCache : new Map(),
        environmentalConditions,
        optionalRules,
        hasJustStood,
        affordableBudgets: sameWay ? affordableBudgets : undefined,
      });
      // A way round to the next hex is not a step.
      if (result.kind !== 'append' || result.leg.path.length !== 1) return null;
      // A side step can keep the facing the unit had before its turn.
      const turnMp =
        result.finalFacing === travel
          ? null
          : finalFacingTurningMpCost(
              appendWaypointReducer(intent, result.leg, result.finalFacing),
              mover.unit,
              mover.capability,
              travel,
              hasJustStood,
            );
      return { ...result, travel, turnMp, startFacing: mover.unit.facing };
    };
    return { forward: plan('forward'), backward: plan('backward') };
  }, [
    ready,
    actualUnit,
    actualCapability,
    unit,
    capability,
    backward,
    grid,
    budgetContext,
    unitId,
    finalFacing,
    movementIntent,
    routeCache,
    environmentalConditions,
    optionalRules,
    hasJustStood,
    affordableBudgets,
  ]);

  const steps = useMemo<IMovementSteps>(
    () => ({
      can: {
        forward: plannedSteps.forward !== null,
        backward: plannedSteps.backward !== null,
      },
      take: (direction) => {
        const step = plannedSteps[direction];
        if (!step) return;
        setBackward(direction === 'backward');
        appendWaypoint(step.leg, step.finalFacing);
        if (step.turnMp !== null)
          setFinalFacing(step.travel, step.turnMp, step.startFacing);
        // Only this hex goes backwards. A tap on the map walks ahead again.
        setBackward(false);
      },
    }),
    [plannedSteps, setBackward, appendWaypoint, setFinalFacing],
  );

  return {
    steps,
    budgetOptions,
    envelopeHexes,
    resolveHoverPreview,
    composedLegs,
    lastWaypointHex,
    finalFacing,
    handleFacingSelect,
    handleBackspace,
    handleComposerHexClick,
  };
}
