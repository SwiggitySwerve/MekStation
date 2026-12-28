import { useCallback, useEffect, useMemo } from 'react';

import type { IGameplayMovementHover } from '@/components/gameplay/GameplayLayout.types';
import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';

import {
  draftedPath,
  unitToFly,
} from '@/components/gameplay/FlightOrders/flightOrders.model';
import { useFlightDraft } from '@/components/gameplay/FlightOrders/useFlightDraft';
import { projectActiveUnitId } from '@/hooks/gameplay/phaseQueueProjection';
import { composerHoverMovementInfo } from '@/lib/battle-session/planning/movementIntentRoutes.followOn';
import {
  appendHoveredMovementProjection,
  buildMovementLegendState,
  canProjectMovementForSelectedUnit,
  getEffectiveMovementMps,
  getPlannedMovementForSelectedUnit,
  type IEffectiveMovementMps,
} from '@/lib/battle-session/planning/movementPlan';
import {
  buildMovementGrid,
  buildMovementRangeLookup,
  buildReachableKeySet,
  buildSelectedMovementModePlan,
  deriveBaseMovementRangeHexes,
  deriveHoveredMovementProjection,
  getHoverMpCost,
  getHoveredMovementRangeHex,
  getHoveredPath,
  getHoverUnreachable,
  getRawMovementCapability,
  getSelectedUnitInfo,
  getSelectedUnitState,
  resolveMovementCapability,
  selectMovementPlan,
  shouldClearPlannedMovement,
} from '@/lib/battle-session/planning/movementRange';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  GameSide,
  type IBudgetOption,
  type IGameSession,
  type IHexCoordinate,
  type ILocomotionLeg,
  type IMovementCapability,
  MovementType,
} from '@/types/gameplay';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement';
import { logger } from '@/utils/logger';

import {
  plannedMover,
  useIntentComposerMap,
  type IMovementSteps,
} from './useIntentComposerMap';

const EMPTY_OPTIONAL_RULES: readonly string[] = [];
const EMPTY_PATH: readonly IHexCoordinate[] = [];

interface MovementPlanningParams {
  readonly playerSide?: GameSide;
  readonly session: IGameSession | null;
  readonly interactiveSession: IGameplaySessionPort | null;
  readonly selectedUnitId: string | null;
  readonly phase: GamePhase | undefined;
  readonly handleInteractiveHexClick: (hex: IHexCoordinate) => void;
}

interface MovementPlanningResult {
  readonly capability: IMovementCapability | null;
  readonly effectiveMovementMps: IEffectiveMovementMps | null;
  readonly isPlayerControlled: boolean;
  /**
   * The movement range, hovered range hex, hover path, hover MP cost and
   * unreachable flag for a hovered hex. The layout owns the hovered hex and
   * calls this, so a hover never re-renders the page (perf P2).
   */
  readonly resolveMovementHover: (
    hoveredHex: IHexCoordinate | null,
  ) => IGameplayMovementHover;
  readonly mpLegend: MapMovementPointLegendState | undefined;
  readonly handleHexClick: (hex: IHexCoordinate) => void;
  readonly handleMovementModeSelect: (mode: MapMovementKind) => void;
  /**
   * Intent-first (tactical-movement-intent-composer, phase 3) outputs. When the
   * composer is active for the selected unit these drive the map's Waypoint
   * Layer and pop affordance; they are inert (empty / null) otherwise so the
   * legacy path is untouched.
   */
  /** The selected unit is an aircraft that takes flight orders. */
  readonly flying: boolean;
  readonly composerActive: boolean;
  readonly budgetOptions: readonly IBudgetOption[] | undefined;
  /** The composed Locomotion Path legs so the Waypoint Layer can render markers. */
  readonly composedLegs: readonly ILocomotionLeg[];
  /** The current last waypoint hex, or `null` when the path is empty. */
  readonly lastWaypointHex: IHexCoordinate | null;
  readonly finalFacing: Facing | null;
  /** Pop the final leg (Backspace / last-waypoint-click). */
  readonly handleWaypointBackspace: () => void;
  /** One hex forward or backward (the directional pad). */
  readonly steps: IMovementSteps;
  /** Set the final facing at the last waypoint (Facing Picker Overlay). */
  readonly handleFacingSelect: (facing: Facing) => void;
}

export function useGameMovementPlanning({
  playerSide = GameSide.Player,
  session,
  interactiveSession,
  selectedUnitId,
  phase,
  handleInteractiveHexClick,
}: MovementPlanningParams): MovementPlanningResult {
  const plannedMovement = useGameplaySelector((state) => state.plannedMovement);
  const setPlannedMovement = useGameplaySelector(
    (state) => state.setPlannedMovement,
  );
  const clearPlannedMovement = useGameplaySelector(
    (state) => state.clearPlannedMovement,
  );

  const selectedUnitState = useMemo(
    () => getSelectedUnitState(session, selectedUnitId),
    [session, selectedUnitId],
  );

  const capability = useMemo(
    () =>
      resolveMovementCapability(
        getRawMovementCapability(interactiveSession, selectedUnitId),
        selectedUnitState,
      ),
    [interactiveSession, selectedUnitId, selectedUnitState],
  );

  const selectedUnitInfo = useMemo(
    () => getSelectedUnitInfo(session, selectedUnitId),
    [session, selectedUnitId],
  );

  const isPlayerControlled =
    selectedUnitInfo?.side === playerSide &&
    (!session?.currentState.sequencedTurns ||
      selectedUnitId === projectActiveUnitId(session));
  const flightDraft = useGameplaySelector((state) => state.flightOrders);
  const flier = useMemo(
    () => unitToFly(session, selectedUnitId, playerSide, flightDraft),
    [session, selectedUnitId, playerSide, flightDraft],
  );
  const flightOrders = useFlightDraft(flier);
  // It has no movement range, nor does one with a drafted take-off.
  const flying =
    flier !== null ||
    (phase === GamePhase.Movement &&
      isInFlight(selectedUnitState ?? undefined));
  const canProjectMovement =
    !flying &&
    canProjectMovementForSelectedUnit({
      phase,
      isPlayerControlled,
      selectedUnitState,
    });
  const plannedMovementForSelected = getPlannedMovementForSelectedUnit(
    plannedMovement,
    selectedUnitId,
  );
  const movementType =
    plannedMovementForSelected?.movementType ?? MovementType.Walk;
  const optionalRules = session?.config.optionalRules ?? EMPTY_OPTIONAL_RULES;
  const environmentalConditions = session?.config.environmentalConditions;
  const hasJustStood = useMemo(
    () => hasPendingStandaloneStandUp(session, selectedUnitId),
    [session, selectedUnitId],
  );
  const effectiveMovementMps = useMemo((): IEffectiveMovementMps | null => {
    if (!capability || !selectedUnitState) return null;
    return getEffectiveMovementMps(capability, selectedUnitState.heat);
  }, [capability, selectedUnitState]);
  const movementGrid = useMemo(
    () =>
      buildMovementGrid(
        interactiveSession,
        session,
        selectedUnitState,
        playerSide,
      ),
    [interactiveSession, session, selectedUnitState, playerSide],
  );

  const flightPath = useMemo(
    () =>
      flier && movementGrid
        ? draftedPath(flier, movementGrid, flightOrders)
        : EMPTY_PATH,
    [flier, movementGrid, flightOrders],
  );

  // A blocked hex explains itself for the way the unit is ordered to walk.
  const backward = useGameplaySelector(
    (state) => state.movementIntent.backward === true,
  );
  const mover = useMemo(
    () => plannedMover(selectedUnitState, capability, backward, optionalRules),
    [selectedUnitState, capability, backward, optionalRules],
  );

  const baseMovementRangeHexes = useMemo(
    () =>
      deriveBaseMovementRangeHexes({
        interactiveSession,
        selectedUnitState: mover.unit,
        capability: mover.capability,
        movementGrid,
        canProjectMovement,
        movementType,
        environmentalConditions,
        optionalRules,
        hasJustStood,
      }),
    [
      interactiveSession,
      mover,
      movementGrid,
      canProjectMovement,
      movementType,
      optionalRules,
      environmentalConditions,
      hasJustStood,
    ],
  );

  const baseMovementRangeLookup = useMemo(
    () => buildMovementRangeLookup(baseMovementRangeHexes),
    [baseMovementRangeHexes],
  );

  const baseReachableKeySet = useMemo(
    () => buildReachableKeySet(baseMovementRangeHexes),
    [baseMovementRangeHexes],
  );

  /** Legacy single-mode hover projection, as derived before perf P2. */
  const resolveLegacyHover = useCallback(
    (hoveredHex: IHexCoordinate | null) => {
      const hoveredMovementProjection = deriveHoveredMovementProjection({
        hoveredHex,
        interactiveSession,
        selectedUnitState: mover.unit,
        capability: mover.capability,
        movementGrid,
        canProjectMovement,
        movementType,
        baseMovementRangeLookup,
        environmentalConditions,
        optionalRules,
        hasJustStood,
      });
      const movementRangeHexes = appendHoveredMovementProjection(
        baseMovementRangeHexes,
        hoveredMovementProjection,
      );
      const isBaseRange = movementRangeHexes === baseMovementRangeHexes;
      const reachableKeySet = isBaseRange
        ? baseReachableKeySet
        : buildReachableKeySet(movementRangeHexes);
      const movementRangeLookup = isBaseRange
        ? baseMovementRangeLookup
        : buildMovementRangeLookup(movementRangeHexes);
      const hoveredMovementRangeHex = getHoveredMovementRangeHex(
        hoveredHex,
        movementRangeLookup,
      );
      return {
        movementRangeHexes,
        hoveredMovementRangeHex,
        hoveredPath: getHoveredPath(
          hoveredMovementRangeHex,
          selectedUnitState,
          phase,
        ),
        hoverMpCost: getHoverMpCost(hoveredMovementRangeHex),
        hoverUnreachable: getHoverUnreachable({
          canProjectMovement,
          hoveredHex,
          movementRangeHexes,
          reachableKeySet,
        }),
      };
    },
    [
      interactiveSession,
      selectedUnitState,
      mover,
      movementGrid,
      canProjectMovement,
      movementType,
      baseMovementRangeHexes,
      baseMovementRangeLookup,
      baseReachableKeySet,
      environmentalConditions,
      optionalRules,
      hasJustStood,
      phase,
    ],
  );

  const mpLegend = useMemo(() => {
    return buildMovementLegendState({
      phase,
      isPlayerControlled: canProjectMovement,
      effectiveMovementMps,
      movementType,
      movementMode: capability?.movementMode,
    });
  }, [
    capability?.movementMode,
    canProjectMovement,
    effectiveMovementMps,
    movementType,
    phase,
  ]);

  // -------------------------------------------------------------------------
  // Intent-first flow (tactical-movement-intent-composer, phase 3)
  //
  // When the composer is active for the selected unit, the map is driven by the
  // `movementIntent` slice: simultaneous affordable-mode envelopes recomputed
  // against remaining MP, a hover preview re-anchored at the last waypoint, and
  // click-adds-waypoint. All costs come from `movement-system` via phase-1/2.
  // The wiring lives in `useIntentComposerMap` to keep this hook focused.
  // -------------------------------------------------------------------------
  const composerActive = Boolean(
    canProjectMovement && capability && selectedUnitState && movementGrid,
  );
  const intentComposer = useIntentComposerMap({
    active: composerActive,
    session,
    unitId: selectedUnitId,
    unit: selectedUnitState,
    capability,
    grid: movementGrid,
    environmentalConditions,
    optionalRules,
    hasJustStood,
  });

  // Effective map outputs: intent-first when the composer owns the map, legacy
  // single-mode projection otherwise (so the legacy dock / legend still work
  // until phase 4 removes them).
  const { envelopeHexes, resolveHoverPreview, composedLegs } = intentComposer;
  const envelopeRangeLookup = useMemo(
    () => buildMovementRangeLookup(envelopeHexes),
    [envelopeHexes],
  );
  const resolveMovementHover = useCallback(
    (hoveredHex: IHexCoordinate | null): IGameplayMovementHover => {
      // The path of the drafted flight stands on the map, hover or not.
      if (flier)
        return {
          movementRange: baseMovementRangeHexes,
          hoverMovementInfo: undefined,
          highlightPath: flightPath,
          hoverMpCost: undefined,
          hoverUnreachable: false,
        };
      if (!composerActive) {
        const legacy = resolveLegacyHover(hoveredHex);
        return {
          movementRange: legacy.movementRangeHexes,
          hoverMovementInfo: legacy.hoveredMovementRangeHex,
          highlightPath: legacy.hoveredPath,
          hoverMpCost: legacy.hoverMpCost,
          hoverUnreachable: legacy.hoverUnreachable,
        };
      }
      const hoverPreview = resolveHoverPreview(hoveredHex);
      const hoverMovementInfo = composerHoverMovementInfo({
        hoveredHex,
        hoverReachable: Boolean(hoverPreview && !hoverPreview.unreachable),
        envelopeCell: getHoveredMovementRangeHex(
          hoveredHex,
          envelopeRangeLookup,
        ),
        hasWaypoint: composedLegs.length > 0,
        resolveLegacyInfo: () =>
          resolveLegacyHover(hoveredHex).hoveredMovementRangeHex,
      });
      return {
        movementRange: envelopeHexes,
        hoverMovementInfo,
        highlightPath: hoverPreview?.path ?? [],
        hoverMpCost:
          hoverPreview && !hoverPreview.unreachable
            ? hoverPreview.cumulativeMpCost
            : undefined,
        hoverUnreachable: Boolean(hoverPreview?.unreachable),
      };
    },
    [
      flier,
      flightPath,
      baseMovementRangeHexes,
      composerActive,
      composedLegs,
      envelopeHexes,
      envelopeRangeLookup,
      resolveHoverPreview,
      resolveLegacyHover,
    ],
  );

  const handleHexClick = useCallback(
    (hex: IHexCoordinate) => {
      // A click plans nothing for an aircraft that takes flight orders.
      if (flier) return;
      // The composer owns even ignored clicks. Falling through on the unit's
      // own hex or an unreachable hex can commit a walk outside Lock In.
      if (composerActive) {
        intentComposer.handleComposerHexClick(hex);
        return;
      }

      // The composer is inactive here, so no hover projection exists (it
      // needs the same unit, capability, grid and projection gate) and the
      // hover-inclusive lookup equals the base lookup.
      const plan = selectMovementPlan({
        hex,
        canProjectMovement,
        selectedUnitState,
        movementRangeLookup: baseMovementRangeLookup,
        movementType,
      });
      if (plan) {
        setPlannedMovement(plan);
        return;
      }

      if (interactiveSession) {
        handleInteractiveHexClick(hex);
      } else {
        logger.debug('Hex clicked:', hex);
      }
    },
    [
      flier,
      composerActive,
      intentComposer,
      canProjectMovement,
      selectedUnitState,
      baseMovementRangeLookup,
      movementType,
      interactiveSession,
      setPlannedMovement,
      handleInteractiveHexClick,
    ],
  );

  const handleMovementModeSelect = useCallback(
    (mode: MapMovementKind) => {
      const plan = buildSelectedMovementModePlan({
        mode,
        canProjectMovement,
        selectedUnitState,
        effectiveMovementMps,
      });
      if (plan) setPlannedMovement(plan);
    },
    [
      canProjectMovement,
      selectedUnitState,
      effectiveMovementMps,
      setPlannedMovement,
    ],
  );

  useEffect(() => {
    if (
      shouldClearPlannedMovement({
        plannedMovement,
        plannedMovementForSelected,
        canProjectMovement,
        phase,
      })
    ) {
      clearPlannedMovement();
    }
  }, [
    canProjectMovement,
    phase,
    plannedMovement,
    plannedMovementForSelected,
    clearPlannedMovement,
  ]);

  return {
    capability,
    effectiveMovementMps,
    isPlayerControlled,
    resolveMovementHover,
    mpLegend,
    handleHexClick,
    handleMovementModeSelect,
    flying,
    composerActive,
    budgetOptions: intentComposer.budgetOptions,
    composedLegs: intentComposer.composedLegs,
    lastWaypointHex: intentComposer.lastWaypointHex,
    finalFacing: intentComposer.finalFacing,
    handleWaypointBackspace: intentComposer.handleBackspace,
    steps: intentComposer.steps,
    handleFacingSelect: intentComposer.handleFacingSelect,
  };
}
