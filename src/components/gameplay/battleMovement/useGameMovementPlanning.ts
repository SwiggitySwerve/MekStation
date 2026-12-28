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
  buildMovementLegendState,
  canProjectMovementForSelectedUnit,
  getEffectiveMovementMps,
  getPlannedMovementForSelectedUnit,
  type IEffectiveMovementMps,
} from '@/lib/battle-session/planning/movementPlan';
import {
  buildMovementGrid,
  buildMovementRangeLookup,
  buildSelectedMovementModePlan,
  deriveBaseMovementRangeHexes,
  deriveHoveredMovementProjection,
  getHoveredMovementRangeHex,
  getRawMovementCapability,
  getSelectedUnitInfo,
  getSelectedUnitState,
  resolveMovementCapability,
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
  /** The selected unit is an aircraft that takes flight orders. */
  readonly flying: boolean;
  // Intent-first composer outputs follow. Gate what the map renders from them
  // on `composerActive`.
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

  /** The single-mode reading of one hovered hex, priced from the unit's start. */
  const resolveLegacyHoverInfo = useCallback(
    (hoveredHex: IHexCoordinate | null) =>
      getHoveredMovementRangeHex(hoveredHex, baseMovementRangeLookup) ??
      deriveHoveredMovementProjection({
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
      }) ??
      undefined,
    [
      interactiveSession,
      mover,
      movementGrid,
      canProjectMovement,
      movementType,
      baseMovementRangeLookup,
      environmentalConditions,
      optionalRules,
      hasJustStood,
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

  const { envelopeHexes, resolveHoverPreview, composedLegs } = intentComposer;
  const envelopeRangeLookup = useMemo(
    () => buildMovementRangeLookup(envelopeHexes),
    [envelopeHexes],
  );
  const resolveMovementHover = useCallback(
    (hoveredHex: IHexCoordinate | null): IGameplayMovementHover => {
      // The path of the drafted flight stands on the map, hover or not. With
      // the composer inactive there is no range or hovered cell to show.
      if (flier || !composerActive)
        return {
          movementRange: baseMovementRangeHexes,
          hoverMovementInfo: undefined,
          highlightPath: flightPath,
          hoverMpCost: undefined,
          hoverUnreachable: false,
        };
      const hoverPreview = resolveHoverPreview(hoveredHex);
      const hoverMovementInfo = composerHoverMovementInfo({
        hoveredHex,
        hoverReachable: Boolean(hoverPreview && !hoverPreview.unreachable),
        envelopeCell: getHoveredMovementRangeHex(
          hoveredHex,
          envelopeRangeLookup,
        ),
        hasWaypoint: composedLegs.length > 0,
        resolveLegacyInfo: () => resolveLegacyHoverInfo(hoveredHex),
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
      resolveLegacyHoverInfo,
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
      interactiveSession,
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
