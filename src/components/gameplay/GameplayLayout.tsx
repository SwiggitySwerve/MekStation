/**
 * Gameplay Layout Component
 * Main split-view layout for the gameplay interface.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';

import { hexTerrainFromGrid } from '@/engine/GameEngine.helpers';
import { usePhaseQueueProjection } from '@/hooks/gameplay';
import { computeMovementHeat } from '@/simulation/runner/phases/heatPhaseCalculations';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import {
  selectPrimaryTargetId,
  selectSecondaryTargetIds,
} from '@/stores/useGameplayStore.attackIntent';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import { Facing, GamePhase, GameSide } from '@/types/gameplay';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement';
import { filterEventsForMovementAnimations } from '@/utils/gameplay/movement/eventLogSync';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

import type { IAttackComposerContext } from './AttackIntentComposer';
import type { GameplayFogContactMemory } from './GameplayLayout.tokens';
import type { GameplayLayoutProps } from './GameplayLayout.types';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';
import type { IMovementComposerContext } from './MovementIntentComposer';

import { fogContactFromToken } from './fogVisibility';
import { buildTacticalActionContext } from './GameplayLayout.actionContext';
import { deriveAttackInfeasibleReasons } from './GameplayLayout.attackFeasibility';
import { buildCommandPreviewInputs } from './GameplayLayout.commandPreview';
import { useGameplayLayoutControls } from './GameplayLayout.controls';
import { useFogRedactedEvents } from './GameplayLayout.fogEvents';
import { useGameplayLayoutHover } from './GameplayLayout.hover';
import { useGameplayLayoutPanelState } from './GameplayLayout.layoutState';
import { useGameplayLayoutLensState } from './GameplayLayout.lens';
import { buildPhaseAdvanceControl } from './GameplayLayout.phaseAdvance';
import {
  buildPhysicalAttackOptionsByTargetId,
  deriveValidPhysicalTargetIds,
} from './GameplayLayout.physicalAttacks';
import { GameplayLayoutView } from './GameplayLayout.render';
import { useResponsiveRecordSheet } from './GameplayLayout.sections';
import {
  buildSelectedUnitModel,
  resolveSelectedMovementCapability,
  resolveSelectedStandUpImpossibleReason,
} from './GameplayLayout.selection';
import { useGameplayTacticalProjection } from './GameplayLayout.tacticalProjection';
import {
  buildGameplayTokenProjection,
  resolveFogContactMemory,
} from './GameplayLayout.tokens';
import {
  buildEventActorLookup,
  buildEventWeaponLookup,
} from './GameplayLayout.viewModel';
import { recordSheetHeatDissipation } from './recordSheetLiveFacts';

export type { GameplayLayoutProps } from './GameplayLayout.types';

/**
 * Main gameplay layout with split view.
 */
export function GameplayLayout({
  session,
  planningPanel,
  selectedUnitId,
  onUnitSelect,
  onAction,
  onHexClick,
  onHexHover: onHexHoverProp,
  canUndo = false,
  isPlayerTurn = true,
  unitWeapons = {},
  unitTonnageFallback,
  maxArmor = {},
  maxStructure = {},
  pilotNames = {},
  heatSinks = {},
  unitSpas = {},
  interactivePhase,
  hitChance,
  validTargetIds = [],
  movementRange: movementRangeProp = [],
  hoveredHex: hoveredHexProp,
  hoverMovementInfo: hoverMovementInfoProp,
  highlightPath: highlightPathProp = [],
  hoverMpCost: hoverMpCostProp,
  hoverUnreachable: hoverUnreachableProp = false,
  resolveMovementHover,
  mpLegend,
  onMovementModeSelect,
  intentComposer,
  interactiveSession,
  physicalAttackIntent,
  playerSide = GameSide.Player,
  shellMode = 'combat',
  gmIntervention,
  commandGate,
  className = '',
}: GameplayLayoutProps): React.ReactElement {
  const { currentState, config, units } = session;
  const {
    hoveredHex,
    onHexHover,
    movementRange,
    hoverMovementInfo,
    highlightPath,
    hoverMpCost,
    hoverUnreachable,
  } = useGameplayLayoutHover({
    resolveMovementHover,
    hoveredHex: hoveredHexProp,
    onHexHover: onHexHoverProp,
    movementRange: movementRangeProp,
    hoverMovementInfo: hoverMovementInfoProp,
    highlightPath: highlightPathProp,
    hoverMpCost: hoverMpCostProp,
    hoverUnreachable: hoverUnreachableProp,
  });
  const activeAnimations = useAnimationQueue((state) => state.active);
  const queuedAnimations = useAnimationQueue((state) => state.queue);
  const activeTargetId = useGameplaySelector(
    (state) => state.attackPlan.targetUnitId,
  );
  const selectedWeaponIds = useGameplaySelector(
    (state) => state.attackPlan.selectedWeapons,
  );
  const plannedMovement = useGameplaySelector((state) => state.plannedMovement);
  const attackIntent = useGameplaySelector((state) => state.attackIntent);
  const physicalAttackPlan = usePhysicalAttackPlanStore(
    (state) => state.physicalAttackPlan,
  );
  const phaseQueueProjection = usePhaseQueueProjection();
  const { layout, containerRef, startDragging, handleEventLogCollapsedChange } =
    useGameplayLayoutPanelState(currentState.phase);
  const [mapInteraction, setMapInteraction] =
    useState<MapInteractionState | null>(null);
  const lensState = useGameplayLayoutLensState(mapInteraction);
  const { isNarrow, drawerOpen, handleToggleDrawer } =
    useResponsiveRecordSheet();

  const eventActorLookup = useMemo(() => buildEventActorLookup(units), [units]);
  const eventWeaponLookup = useMemo(
    () => buildEventWeaponLookup(unitWeapons),
    [unitWeapons],
  );
  const combatGrid = useMemo(
    () => interactiveSession?.getGrid() ?? null,
    [interactiveSession],
  );
  const viewer = useMemo(
    () =>
      buildViewerVisibility(
        { currentState, sideOwners: session.sideOwners, config, units },
        combatGrid,
        playerSide,
      ),
    [combatGrid, config, currentState, playerSide, session.sideOwners, units],
  );
  const { unitInfoLookup, visibilityState, localFogPlayerId } = viewer;
  // Every reader of the list (log, record sheet, map effects) gets the
  // viewer's fog-of-war view; the stored events stay untouched.
  const fogEvents = useFogRedactedEvents(session, localFogPlayerId, combatGrid);
  const visibleEvents = useMemo(
    () =>
      filterEventsForMovementAnimations(
        fogEvents,
        [...activeAnimations, ...queuedAnimations],
        session.id,
      ),
    [activeAnimations, fogEvents, queuedAnimations, session.id],
  );
  const fogContactMemoryRef = useRef<GameplayFogContactMemory | null>(null);
  const fogContactMemory = resolveFogContactMemory(
    fogContactMemoryRef,
    session.id,
  );
  const isHiddenFromViewer = useCallback(
    (unitId: string) => isUnitHiddenFromViewer(viewer, unitId),
    [viewer],
  );
  // A fogged enemy stays selected for inspection, but no command, preview or
  // target marker is derived from its live state.
  const actingUnitId =
    selectedUnitId && isHiddenFromViewer(selectedUnitId)
      ? null
      : selectedUnitId;

  const physicalAttackOptionsByTargetId = useMemo(
    () =>
      buildPhysicalAttackOptionsByTargetId({
        currentState,
        unitBindings: units,
        selectedUnitId: actingUnitId,
        optionalRules: config.optionalRules,
        combatGrid,
        unitWeapons,
        events: session.events,
      }),
    [
      actingUnitId,
      combatGrid,
      config.optionalRules,
      currentState,
      units,
      unitWeapons,
      session.events,
    ],
  );
  const validPhysicalTargetIds = useMemo(
    () => deriveValidPhysicalTargetIds(physicalAttackOptionsByTargetId),
    [physicalAttackOptionsByTargetId],
  );
  // Attack Intent Composer map bindings (attack-phase-intent-composer,
  // phase 3): while the composer owns the weapon-attack phase, the primary
  // ring binds to the composed volley's FIRST-assigned target and every
  // other assigned target carries the secondary encoding; outside the
  // composer the legacy attackPlan binding applies (MODIFIED Target Lock
  // Visualization).
  const attackComposerActive =
    currentState.phase === GamePhase.WeaponAttack &&
    isPlayerTurn &&
    Boolean(actingUnitId);
  const composerPrimaryTargetId = attackComposerActive
    ? selectPrimaryTargetId(attackIntent)
    : null;
  const composerSecondaryTargetIds = useMemo(
    () => (attackComposerActive ? selectSecondaryTargetIds(attackIntent) : []),
    [attackComposerActive, attackIntent],
  );
  // At-source feasibility visuals (twist-aware): unit id → reason when NO
  // weapon of the composing unit can engage. Same legality inputs as the
  // composer palette; recomputes live on twist change.
  const attackInfeasibleReasonByUnitId = useMemo(
    () =>
      attackComposerActive && actingUnitId
        ? deriveAttackInfeasibleReasons({
            attackerId: actingUnitId,
            currentState,
            roster: units,
            weapons: unitWeapons[actingUnitId] ?? [],
            grid: combatGrid,
            playerSide,
            composedTwist: attackIntent.composedTwist,
            isVisibleToViewer: (unitId) => !isHiddenFromViewer(unitId),
          })
        : {},
    [
      attackComposerActive,
      combatGrid,
      actingUnitId,
      currentState,
      units,
      unitWeapons,
      playerSide,
      attackIntent.composedTwist,
      isHiddenFromViewer,
    ],
  );

  const tokens = useMemo(
    () =>
      buildGameplayTokenProjection({
        currentState,
        config,
        session,
        unitInfoLookup,
        selectedUnitId,
        validTargetIds,
        activeTargetId: attackComposerActive
          ? composerPrimaryTargetId
          : activeTargetId,
        secondaryTargetIds: composerSecondaryTargetIds,
        attackInfeasibleReasonByUnitId,
        validPhysicalTargetIds,
        activePhysicalTargetId: physicalAttackPlan.targetUnitId,
        playerSide,
        localFogPlayerId,
        visibilityState,
        fogContactMemory,
        combatGrid,
        unitWeapons,
        selectedWeaponIds,
        hasInteractiveSession: Boolean(interactiveSession),
        activeUnitId: phaseQueueProjection.activeUnitId,
        tonnageFallbackByUnitId: unitTonnageFallback,
      }),
    [
      activeTargetId,
      attackComposerActive,
      attackInfeasibleReasonByUnitId,
      combatGrid,
      composerPrimaryTargetId,
      composerSecondaryTargetIds,
      config,
      currentState,
      fogContactMemory,
      interactiveSession,
      localFogPlayerId,
      phaseQueueProjection.activeUnitId,
      physicalAttackPlan.targetUnitId,
      playerSide,
      selectedUnitId,
      selectedWeaponIds,
      session,
      unitInfoLookup,
      unitTonnageFallback,
      unitWeapons,
      validPhysicalTargetIds,
      validTargetIds,
      visibilityState,
    ],
  );
  const hexTerrain = useMemo(
    () => (combatGrid ? hexTerrainFromGrid(combatGrid) : []),
    [combatGrid],
  );
  const { tacticalProjectionFrame, movementProjectionByHex } =
    useGameplayTacticalProjection({
      sessionId: session.id,
      events: session.events,
      mapRadius: config.mapRadius,
      currentState,
      selectedUnitId,
      activeTargetId,
      playerSide,
      tokens,
      hexTerrain,
      movementRange,
      hoverMovementInfo,
      grid: combatGrid,
      unitWeapons,
      selectedWeaponIds,
      optionalRules: config.optionalRules,
      environmentalConditions: config.environmentalConditions,
    });
  const commandPreviewInputs = useMemo(
    () =>
      buildCommandPreviewInputs({
        currentState,
        events: session.events,
        physicalAttackOptionsByTargetId,
        selectedUnitId: actingUnitId,
        activeTargetId,
        tokens,
        unitBindings: units,
        mapRadius: config.mapRadius,
        grid: combatGrid,
        unitWeapons,
        selectedWeaponIds,
        hitChance,
        physicalAttackTargetId: physicalAttackPlan.targetUnitId,
        physicalAttackType: physicalAttackPlan.attackType,
        physicalAttackLimb: physicalAttackPlan.limb,
        optionalRules: config.optionalRules,
        environmentalConditions: config.environmentalConditions,
        hoveredHex,
        movementInfo: hoverMovementInfo,
        highlightPath,
        hoverMpCost,
        hoverUnreachable,
        tacticalProjectionFrame,
      }),
    [
      actingUnitId,
      activeTargetId,
      combatGrid,
      config.environmentalConditions,
      config.mapRadius,
      config.optionalRules,
      currentState,
      highlightPath,
      hitChance,
      hoveredHex,
      hoverMovementInfo,
      hoverMpCost,
      hoverUnreachable,
      physicalAttackOptionsByTargetId,
      session.events,
      physicalAttackPlan.attackType,
      physicalAttackPlan.limb,
      physicalAttackPlan.targetUnitId,
      selectedWeaponIds,
      tacticalProjectionFrame,
      tokens,
      unitWeapons,
      units,
    ],
  );
  const fogContactFor = useCallback(
    (unitId: string) =>
      isHiddenFromViewer(unitId)
        ? fogContactFromToken(tokens.find((token) => token.unitId === unitId))
        : null,
    [isHiddenFromViewer, tokens],
  );
  const selectedUnitModel = useMemo(
    () =>
      buildSelectedUnitModel({
        currentState,
        selectedUnitId,
        unitInfoLookup,
        units,
        combatGrid,
        selectedUnitFogContact: selectedUnitId
          ? fogContactFor(selectedUnitId)
          : null,
      }),
    [
      combatGrid,
      currentState,
      fogContactFor,
      selectedUnitId,
      unitInfoLookup,
      units,
    ],
  );
  const selectedMovementCapability = useMemo(
    () =>
      resolveSelectedMovementCapability({
        interactiveSession,
        selectedUnit: selectedUnitModel.selectedUnit,
        selectedUnitId: actingUnitId,
      }),
    [actingUnitId, interactiveSession, selectedUnitModel.selectedUnit],
  );
  const selectedStandUpImpossibleReason =
    resolveSelectedStandUpImpossibleReason({
      selectedUnit: selectedUnitModel.selectedUnit,
      selectedUnitFromSession: selectedUnitModel.selectedUnitFromSession,
    });
  const actionContext = useMemo(
    () =>
      buildTacticalActionContext({
        selectedUnitId,
        activeTargetId,
        commandPreviewInputs,
        movementProjectionByHex,
        physicalAttackTargetId: physicalAttackPlan.targetUnitId,
        physicalAttackOptionsByTargetId,
        phase: currentState.phase,
        canAct: isPlayerTurn,
        selectedUnit: selectedUnitModel.selectedUnit,
        selectedUnitMapHex: selectedUnitModel.selectedUnitMapHex,
        plannedMovement,
        selectedStandUpImpossibleReason,
        optionalRules: session.config.optionalRules,
        selectedMovementCapability,
      }),
    [
      activeTargetId,
      commandPreviewInputs,
      currentState.phase,
      isPlayerTurn,
      movementProjectionByHex,
      physicalAttackOptionsByTargetId,
      physicalAttackPlan.targetUnitId,
      plannedMovement,
      selectedMovementCapability,
      selectedStandUpImpossibleReason,
      selectedUnitId,
      selectedUnitModel.selectedUnit,
      selectedUnitModel.selectedUnitMapHex,
      session.config.optionalRules,
    ],
  );
  const phaseAdvanceControl = useMemo(
    () =>
      buildPhaseAdvanceControl({
        actionContext,
        commandGate,
        shellMode,
        phaseQueueProjection,
        units,
        onAction,
      }),
    [
      actionContext,
      commandGate,
      onAction,
      phaseQueueProjection,
      shellMode,
      units,
    ],
  );
  const controls = useGameplayLayoutControls({
    tokens,
    selectedUnitId,
    mapInteraction,
    onUnitSelect,
    onHexClick,
  });

  // Movement Intent Composer dock context (tactical-movement-intent-composer,
  // phase 4). Activates in lockstep with the map surface (`intentComposer.
  // composerActive`) so the dock-hosted composer and the map's envelopes /
  // waypoints are the SAME session. Sources the command context (posture
  // legality), runtime capability, and start hex/facing already computed here.
  const selectedUnitHasJustStood = useMemo(
    () => hasPendingStandaloneStandUp(session, actingUnitId),
    [session, actingUnitId],
  );
  const composerDockContext = useMemo<IMovementComposerContext>(
    () => ({
      active: Boolean(
        intentComposer?.composerActive && actionContext.activeUnitId,
      ),
      budgetOptions: intentComposer?.budgetOptions,
      capability: selectedMovementCapability,
      unit: selectedUnitModel.selectedUnit,
      commandContext: actionContext,
      startHex: selectedUnitModel.selectedUnit?.position ?? null,
      startFacing: selectedUnitModel.selectedUnit?.facing ?? Facing.North,
      movementHeatProfile: selectedMovementCapability?.movementHeatProfile,
      environmentalConditions: config.environmentalConditions,
      session,
      hasJustStood: selectedUnitHasJustStood,
    }),
    [
      intentComposer?.composerActive,
      intentComposer?.budgetOptions,
      selectedMovementCapability,
      selectedUnitModel.selectedUnit,
      actionContext,
      config.environmentalConditions,
      session,
      selectedUnitHasJustStood,
    ],
  );

  // Attack Intent Composer dock context (attack-phase-intent-composer,
  // phase 2). Active during the weapon-attack phase for the local player's
  // selected unit; every rules value the composer renders derives from the
  // session/weapon projections already computed here (heat SSOT movement
  // heat, per-unit dissipation, weapon statuses, live grid).
  const attackComposerContext = useMemo<IAttackComposerContext>(() => {
    const unit = selectedUnitModel.selectedUnit;
    const attackerId = selectedUnitId ?? null;
    const sessionUnit = selectedUnitModel.selectedUnitFromSession;
    return {
      active: Boolean(
        currentState.phase === GamePhase.WeaponAttack &&
        isPlayerTurn &&
        attackerId &&
        actionContext.activeUnitId,
      ),
      attackerId,
      unit: unit ?? null,
      weapons: attackerId ? (unitWeapons[attackerId] ?? []) : [],
      session,
      grid: combatGrid,
      gunnery:
        units.find((candidate) => candidate.id === attackerId)?.gunnery ?? 4,
      // Same working dissipation the record sheet and heat phase use.
      heatDissipation:
        attackerId && unit && sessionUnit
          ? recordSheetHeatDissipation(heatSinks[attackerId], sessionUnit, unit)
          : 0,
      movementHeat: unit ? computeMovementHeat(unit) : 0,
      viewerTokens: tokens,
    };
  }, [
    actionContext.activeUnitId,
    currentState.phase,
    isPlayerTurn,
    selectedUnitId,
    selectedUnitModel.selectedUnit,
    selectedUnitModel.selectedUnitFromSession,
    unitWeapons,
    session,
    combatGrid,
    units,
    heatSinks,
    tokens,
  ]);

  const projectedToHit = commandPreviewInputs.combatInfo?.toHitNumber;
  const legacyHitChance =
    !attackComposerActive && activeTargetId && projectedToHit !== undefined
      ? getTwoD6HitProbability(projectedToHit)
      : null;

  return (
    <GameplayLayoutView
      className={className}
      planningPanel={planningPanel}
      session={session}
      interactiveSession={interactiveSession}
      phaseQueueProjection={phaseQueueProjection}
      shellMode={shellMode}
      gmIntervention={gmIntervention}
      commandGate={commandGate}
      localFogPlayerId={localFogPlayerId}
      playerSide={playerSide}
      selectedUnitId={selectedUnitId}
      onUnitSelect={onUnitSelect}
      isNarrow={isNarrow}
      drawerOpen={drawerOpen}
      onToggleDrawer={handleToggleDrawer}
      layout={layout}
      containerRef={containerRef}
      onStartDragging={startDragging}
      lensState={lensState}
      tokens={tokens}
      visibleEvents={visibleEvents}
      eventActorLookup={eventActorLookup}
      eventWeaponLookup={eventWeaponLookup}
      selectedUnitModel={selectedUnitModel}
      fogContactFor={fogContactFor}
      isHiddenFromViewer={isHiddenFromViewer}
      hexTerrain={hexTerrain}
      tacticalProjectionFrame={tacticalProjectionFrame}
      movementRange={movementRange}
      // The tag follows the target under consideration. The lock rings
      // continue to identify already assigned groups in the volley.
      activeTargetId={
        attackComposerActive ? attackIntent.focusedTargetId : activeTargetId
      }
      unitWeapons={unitWeapons}
      selectedWeaponIds={selectedWeaponIds}
      highlightPath={highlightPath}
      hoverMpCost={hoverMpCost}
      hoverUnreachable={hoverUnreachable}
      mpLegend={mpLegend}
      onMovementModeSelect={onMovementModeSelect}
      onHexHover={onHexHover}
      intentComposer={composerDockContext.active ? intentComposer : undefined}
      onInteractionReady={setMapInteraction}
      controls={controls}
      physicalAttackIntent={physicalAttackIntent}
      interactivePhase={interactivePhase}
      hitChance={legacyHitChance}
      maxArmor={maxArmor}
      maxStructure={maxStructure}
      pilotNames={pilotNames}
      heatSinks={heatSinks}
      unitSpas={unitSpas}
      actionContext={actionContext}
      canUndo={canUndo}
      isPlayerTurn={isPlayerTurn}
      onAction={onAction}
      commandPreviewInputs={commandPreviewInputs}
      composerDockContext={composerDockContext}
      attackComposerContext={attackComposerContext}
      phaseAdvanceControl={phaseAdvanceControl}
      onEventLogCollapsedChange={handleEventLogCollapsedChange}
    />
  );
}

export default GameplayLayout;
