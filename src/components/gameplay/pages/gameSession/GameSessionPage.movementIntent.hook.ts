/**
 * `useIntentComposerMap` — the React glue for the Movement Intent Composer's map
 * surface (change `tactical-movement-intent-composer`, phase 3). It reads the
 * `movementIntent` store slice + composer actions and, using the pure derivation
 * in `GameSessionPage.movementIntent.ts`, produces the intent-first map outputs
 * `useGameMovementPlanning` overlays on the legacy movement projection:
 *
 *  - `envelopeHexes` (3.1) — simultaneous affordable-mode envelopes vs remaining MP,
 *  - `resolveHoverPreview` (3.2) — hover path re-anchored at the last waypoint,
 *    resolved for a hovered hex by the layout that owns hover (perf P2),
 *  - `handleComposerHexClick` (3.3) — click-adds-waypoint / pop-on-last,
 *  - `composedLegs` + `lastWaypointHex` (3.4) — Waypoint Layer inputs,
 *  - `handleFacingSelect` (3.5) — final facing at the last waypoint,
 *  - `handleBackspace` — Backspace pop (bound to `window` while active).
 *
 * All routing / MP comes from phase-1/2 (`movement-system`) — no UI-local math.
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-map-interface/spec.md
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { IBudgetProjectionContext } from '@/stores/useGameplayStore.movementIntent';

import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  Facing,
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
  buildIntentEnvelopeHexes,
  finalFacingTurningMpCost,
  lastWaypointHex as intentLastWaypointHex,
  resolveIntentHoverPreview,
  resolveWaypointClick,
  restoredFacingAfterPop,
  type IIntentHoverPreview,
} from './GameSessionPage.movementIntent';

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
  readonly envelopeHexes: readonly IMovementRangeHex[];
  readonly resolveHoverPreview: (
    hoveredHex: IHexCoordinate | null,
  ) => IIntentHoverPreview | null;
  readonly composedLegs: readonly ILocomotionLeg[];
  readonly lastWaypointHex: IHexCoordinate | null;
  readonly handleFacingSelect: (facing: Facing) => void;
  readonly handleBackspace: () => void;
  /**
   * Resolve a reachable-hex click. Returns `true` when the click was handled as
   * a composer edit (append / pop) OR should be swallowed; `false` when the
   * caller should fall through to its legacy click path.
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

export function useIntentComposerMap({
  active,
  unitId,
  unit,
  capability,
  grid,
  environmentalConditions,
  optionalRules,
  hasJustStood = false,
  session,
}: IntentComposerMapParams): IntentComposerMap {
  const movementIntent = useGameplaySelector((state) => state.movementIntent);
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
    readonly cache: Map<string, ILocomotionLeg | null>;
  } | null>(null);
  if (
    !routeCacheStateRef.current ||
    routeCacheStateRef.current.unitId !== unitId ||
    routeCacheStateRef.current.grid !== grid ||
    routeCacheStateRef.current.envCacheKey !== envCacheKey ||
    routeCacheStateRef.current.optionalRulesCacheKey !== optionalRulesCacheKey
  ) {
    routeCacheStateRef.current = {
      unitId,
      grid,
      envCacheKey,
      optionalRulesCacheKey,
      cache: new Map(),
    };
  }
  const routeCache = routeCacheStateRef.current.cache;

  const ready = Boolean(active && unit && capability && grid && unitId);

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

  const envelopeHexes = useMemo(() => {
    if (!ready || !unit || !capability || !grid || !budgetContext) {
      return [] as readonly IMovementRangeHex[];
    }
    return buildIntentEnvelopeHexes({
      intent: movementIntent,
      unit,
      capability,
      grid,
      budgetContext,
      environmentalConditions: effectiveEnvironmentalConditions,
      optionalRules,
      hasJustStood: effectiveHasJustStood,
    });
  }, [
    ready,
    unit,
    capability,
    grid,
    budgetContext,
    movementIntent,
    effectiveEnvironmentalConditions,
    optionalRules,
    effectiveHasJustStood,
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
        intent: movementIntent,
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
      });
    },
    [
      ready,
      unit,
      capability,
      grid,
      budgetContext,
      unitId,
      movementIntent,
      routeCache,
      effectiveEnvironmentalConditions,
      optionalRules,
      effectiveHasJustStood,
    ],
  );

  const composedLegs = useMemo(() => {
    const locomotion = movementIntent.items.find(
      (item) => item.kind === 'locomotion',
    );
    return locomotion && locomotion.kind === 'locomotion'
      ? locomotion.legs
      : ([] as readonly ILocomotionLeg[]);
  }, [movementIntent]);

  const lastWaypointHex = useMemo(
    () => (ready ? intentLastWaypointHex(movementIntent) : null),
    [ready, movementIntent],
  );

  const handleFacingSelect = useCallback(
    (facing: Facing) => {
      // A composed path (the only time the picker shows) needs a unit.
      if (!unit) return;
      setFinalFacing(
        facing,
        finalFacingTurningMpCost(
          movementIntent,
          unit,
          capability,
          facing,
          effectiveHasJustStood,
        ),
      );
    },
    [unit, capability, movementIntent, effectiveHasJustStood, setFinalFacing],
  );

  const handleBackspace = useCallback(() => {
    if (!ready || !unit) return;
    popWaypoint(restoredFacingAfterPop(movementIntent, unit));
  }, [ready, unit, movementIntent, popWaypoint]);

  // Backspace pops the last Waypoint while the composer is active (spec: pop via
  // Backspace or last-waypoint-click). Ignored while typing in an input so a
  // Backspace in a chat / name field never mutates the path.
  useEffect(() => {
    if (!ready) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        target?.isContentEditable === true
      ) {
        return;
      }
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
        intent: movementIntent,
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
      });
      if (result.kind === 'append') {
        appendWaypoint(result.leg, result.finalFacing);
        return true;
      }
      if (result.kind === 'pop') {
        popWaypoint(result.restoredFinalFacing);
        return true;
      }
      // 'ignore' — let the caller run its legacy click path (interactive click).
      return false;
    },
    [
      ready,
      unit,
      capability,
      grid,
      budgetContext,
      unitId,
      movementIntent,
      routeCache,
      effectiveEnvironmentalConditions,
      optionalRules,
      effectiveHasJustStood,
      appendWaypoint,
      popWaypoint,
    ],
  );

  return {
    envelopeHexes,
    resolveHoverPreview,
    composedLegs,
    lastWaypointHex,
    handleFacingSelect,
    handleBackspace,
    handleComposerHexClick,
  };
}
