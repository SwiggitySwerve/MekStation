/**
 * Gameplay Layout Component
 * Main split-view layout for the gameplay interface.
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';

import { usePhaseQueueProjection } from '@/hooks/gameplay';
import { revealedWeaponNames } from '@/lib/battle-session/battleWeaponNames';
import { buildEventWeaponLookup } from '@/lib/battle-session/battleWeaponNames';
import { foggedContactOf } from '@/lib/battle-session/fogView/foggedContact';
import { buildEventActorLookup } from '@/lib/battle-session/gameplayTokens';
import { deriveAttackInfeasibleReasons } from '@/lib/battle-session/planning/attackFeasibility';
import {
  selectPrimaryTargetId,
  selectSecondaryTargetIds,
} from '@/lib/battle-session/planning/attackIntent';
import {
  buildPhysicalAttackOptionsByTargetId,
  deriveValidPhysicalTargetIds,
} from '@/lib/battle-session/planning/physicalAttackOptions';
import { computeMovementHeat } from '@/simulation/runner/phases/heatPhaseCalculations';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import {
  Facing,
  GamePhase,
  GameSide,
  type MovementType,
} from '@/types/gameplay';
import {
  declaredAttacksForTurn,
  declaredWeaponIdsForTurn,
} from '@/utils/gameplay/attackLegality';
import { choosesGhostTarget } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { hasPendingStandaloneStandUp } from '@/utils/gameplay/movement';
import { standUpTryHeat } from '@/utils/gameplay/movement/declaredHeat';
import { filterEventsForMovementAnimations } from '@/utils/gameplay/movement/eventLogSync';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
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

import { useBattleAutomaticSteps } from './automaticSteps/useAutomaticSteps';
import { useBattlePresentation } from './compactBattle/BattleLayoutToggle';
import { fogContactFromToken } from './fogVisibility';
import { buildTacticalActionContext } from './GameplayLayout.actionContext';
import { useBoardTerrain } from './GameplayLayout.boardTerrain';
import { buildCommandPreviewInputs } from './GameplayLayout.commandPreview';
import { useGameplayLayoutControls } from './GameplayLayout.controls';
import {
  useFogRedactedEvents,
  withoutEnemySecrets,
} from './GameplayLayout.fogEvents';
import { useGameplayLayoutHover } from './GameplayLayout.hover';
import { useGameplayLayoutPanelState } from './GameplayLayout.layoutState';
import { buildPhaseAdvanceControl } from './GameplayLayout.phaseAdvance';
import { GameplayLayoutView } from './GameplayLayout.render';
import { useResponsiveRecordSheet } from './GameplayLayout.sections';
import {
  buildSelectedUnitModel,
  resolveSelectedMovementCapability,
  resolveSelectedStandUpImpossibleReason,
  unitTonnages,
} from './GameplayLayout.selection';
import { useGameplayTacticalProjection } from './GameplayLayout.tacticalProjection';
import {
  buildGameplayTokenProjection,
  resolveFogContactMemory,
} from './GameplayLayout.tokens';
import { useHexAttackPick } from './HexAttackDialog';
import {
  liveFiringWeapons,
  recordSheetHeatDissipation,
} from './recordSheetLiveFacts';
import {
  advanceLabel,
  attackPassReason,
} from './turnSequence/turnPresentation';

export type { GameplayLayoutProps } from './GameplayLayout.types';

/** Shared lists: a new one on every render rebuilds the tokens and ranges. */
const NO_TARGETS: readonly string[] = [];
const NO_RANGE: NonNullable<GameplayLayoutProps['movementRange']> = [];
/** What the map draws of a move under the game master's tools on a phone. */
const NOTHING_PLOTTED: readonly never[] = [];

/**
 * Main gameplay layout with split view.
 */
export function GameplayLayout({
  session,
  serverBattle,
  planningPanel,
  selectedUnitId: orderedUnitId,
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
  validTargetIds = NO_TARGETS,
  movementRange: movementRangeProp = NO_RANGE,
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
  const { compact, phoneLayout, battleLayout } = useBattlePresentation(
    session.id,
    Boolean(
      currentState.sequencedTurns &&
      (shellMode === 'combat' ||
        shellMode === 'spectator' ||
        shellMode === 'gm') &&
      (serverBattle?.source ?? interactiveSession),
    ),
    shellMode === 'gm',
  );
  // The game master corrects units here and plots nothing.
  const gmTools = compact && shellMode === 'gm';
  // The unit they pick is kept apart from the player's selection, which would
  // drop the orders drafted for the unit whose turn it is.
  const [gmPick, setGmPick] = useState<string | null>(null);
  if (gmPick && shellMode !== 'gm') setGmPick(null);
  const selectedUnitId = (gmTools && gmPick) || orderedUnitId;
  const selectUnit = gmTools ? setGmPick : onUnitSelect;
  const {
    hoveredHex,
    onHexHover,
    movementRange,
    hoverMovementInfo,
    highlightPath,
    hoverMpCost,
    hoverUnreachable,
  } = useGameplayLayoutHover({
    resolveMovementHover: gmTools ? undefined : resolveMovementHover,
    hoveredHex: hoveredHexProp,
    onHexHover: onHexHoverProp,
    movementRange: gmTools ? NOTHING_PLOTTED : movementRangeProp,
    hoverMovementInfo: hoverMovementInfoProp,
    highlightPath: gmTools ? NOTHING_PLOTTED : highlightPathProp,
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
  const localPhysicalPlan = usePhysicalAttackPlanStore(
    (state) => state.physicalAttackPlan,
  );
  const physicalAttackPlan = serverBattle
    ? {
        targetUnitId: serverBattle.melee?.targetId ?? null,
        attackType: null,
        limb: undefined,
      }
    : localPhysicalPlan;
  const phaseQueueProjection = usePhaseQueueProjection(session);
  const source = serverBattle?.source ?? interactiveSession;
  const { layout, containerRef, startDragging, handleEventLogCollapsedChange } =
    useGameplayLayoutPanelState(currentState.phase);
  const [mapInteraction, setMapInteraction] =
    useState<MapInteractionState | null>(null);
  const { isNarrow, drawerOpen, handleToggleDrawer } =
    useResponsiveRecordSheet();

  const eventActorLookup = useMemo(() => buildEventActorLookup(units), [units]);
  const combatGrid = useMemo(() => source?.getGrid() ?? null, [source]);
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
  const eventWeaponLookup = useMemo(
    () => ({
      ...revealedWeaponNames(fogEvents),
      ...buildEventWeaponLookup(unitWeapons),
    }),
    [unitWeapons, fogEvents],
  );
  const visibleEvents = useMemo(
    () =>
      filterEventsForMovementAnimations(
        withoutEnemySecrets(fogEvents, session.units, playerSide),
        [...activeAnimations, ...queuedAnimations],
        session.id,
      ),
    [
      activeAnimations,
      fogEvents,
      playerSide,
      queuedAnimations,
      session.id,
      session.units,
    ],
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
  const physicalTargetId =
    physicalAttackPlan.targetUnitId &&
    !isHiddenFromViewer(physicalAttackPlan.targetUnitId)
      ? physicalAttackPlan.targetUnitId
      : null;
  const actingUnitId =
    selectedUnitId &&
    (serverBattle?.missingProfile ||
      isHiddenFromViewer(selectedUnitId) ||
      attackPassReason(currentState, selectedUnitId, playerSide) ||
      (currentState.sequencedTurns &&
        phaseQueueProjection.activeUnitId !== selectedUnitId))
      ? null
      : selectedUnitId;
  // Orders for its gear stay open while the unit names a ghost target.
  const orderingUnitId =
    actingUnitId ??
    (!serverBattle?.missingProfile &&
    phaseQueueProjection.activeUnitId === selectedUnitId &&
    choosesGhostTarget(session, selectedUnitId)
      ? selectedUnitId
      : null);

  const tonnageByUnit = useMemo(
    () => serverBattle?.tonnageByUnit ?? unitTonnages(source, units),
    [serverBattle?.tonnageByUnit, source, units],
  );
  const meleeOptionsFor = useCallback(
    (attackerId: string | null) =>
      buildPhysicalAttackOptionsByTargetId({
        tonnageByUnitId: tonnageByUnit,
        currentState,
        unitBindings: units,
        isTargetHidden: isHiddenFromViewer,
        selectedUnitId: attackerId,
        optionalRules: config.optionalRules,
        combatGrid,
        unitWeapons,
        events: session.events,
        attackerJumpMP: attackerId
          ? source?.getMovementCapability?.(attackerId)?.jumpMP
          : undefined,
      }),
    [
      source,
      tonnageByUnit,
      isHiddenFromViewer,
      combatGrid,
      config.optionalRules,
      currentState,
      units,
      unitWeapons,
      session.events,
    ],
  );
  const physicalAttackOptionsByTargetId = useMemo(
    () => meleeOptionsFor(actingUnitId),
    [meleeOptionsFor, actingUnitId],
  );
  const validPhysicalTargetIds = useMemo(
    () => deriveValidPhysicalTargetIds(physicalAttackOptionsByTargetId),
    [physicalAttackOptionsByTargetId],
  );
  const firingWeapons = useMemo(() => {
    const live = liveFiringWeapons(unitWeapons, currentState.units);
    if (currentState.phase !== GamePhase.WeaponAttack || !actingUnitId)
      return live;
    // Weapons already spent on a hex are no choice for the next target.
    const spent = declaredWeaponIdsForTurn(session, actingUnitId);
    if (!spent.length) return live;
    return {
      ...live,
      [actingUnitId]: (live[actingUnitId] ?? []).filter(
        ({ id }) => !spent.includes(id),
      ),
    };
  }, [unitWeapons, currentState, session, actingUnitId]);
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
            weapons: firingWeapons[actingUnitId] ?? [],
            grid: combatGrid,
            playerSide,
            composedTwist: attackIntent.composedTwist,
            composedFrontTurret: attackIntent.composedFrontTurret,
            isVisibleToViewer: (unitId) => !isHiddenFromViewer(unitId),
          })
        : {},
    [
      attackComposerActive,
      combatGrid,
      actingUnitId,
      currentState,
      units,
      firingWeapons,
      playerSide,
      attackIntent.composedTwist,
      attackIntent.composedFrontTurret,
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
        activePhysicalTargetId: physicalTargetId,
        playerSide,
        localFogPlayerId,
        visibilityState,
        fogContactMemory,
        combatGrid,
        unitWeapons: firingWeapons,
        selectedWeaponIds,
        hasInteractiveSession: Boolean(source),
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
      source,
      localFogPlayerId,
      phaseQueueProjection.activeUnitId,
      physicalTargetId,
      playerSide,
      selectedUnitId,
      selectedWeaponIds,
      session,
      unitInfoLookup,
      unitTonnageFallback,
      firingWeapons,
      validPhysicalTargetIds,
      validTargetIds,
      visibilityState,
    ],
  );
  const hexTerrain = useBoardTerrain(combatGrid, currentState.terrainOverrides);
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
      unitWeapons: firingWeapons,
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
        unitWeapons: firingWeapons,
        selectedWeaponIds,
        hitChance,
        physicalAttackTargetId: physicalTargetId,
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
      physicalTargetId,
      selectedWeaponIds,
      tacticalProjectionFrame,
      tokens,
      firingWeapons,
      units,
    ],
  );
  const fogContactFor = useCallback(
    (unitId: string) =>
      // A battle that arrives as a view says how much is known of each unit.
      foggedContactOf(currentState, unitId) ??
      (isHiddenFromViewer(unitId)
        ? fogContactFromToken(tokens.find((token) => token.unitId === unitId))
        : null),
    [currentState, isHiddenFromViewer, tokens],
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
        interactiveSession: source,
        selectedUnit: selectedUnitModel.selectedUnit,
        selectedUnitId: actingUnitId,
      }),
    [actingUnitId, source, selectedUnitModel.selectedUnit],
  );
  const selectedStandUpImpossibleReason =
    resolveSelectedStandUpImpossibleReason({
      movementCapability: selectedMovementCapability,
      optionalRules: session.config.optionalRules,
      selectedUnit: selectedUnitModel.selectedUnit,
      selectedUnitFromSession: selectedUnitModel.selectedUnitFromSession,
    });
  const actionContext = useMemo(
    () =>
      buildTacticalActionContext({
        session,
        grid: combatGrid,
        selectedUnitId: currentState.sequencedTurns
          ? orderingUnitId
          : selectedUnitId,
        activeTargetId,
        focusedTargetId: attackIntent.focusedTargetId,
        commandPreviewInputs,
        movementProjectionByHex,
        physicalAttackTargetId: physicalTargetId,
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
      combatGrid,
      session,
      activeTargetId,
      attackIntent.focusedTargetId,
      orderingUnitId,
      currentState.sequencedTurns,
      commandPreviewInputs,
      currentState.phase,
      isPlayerTurn,
      movementProjectionByHex,
      physicalAttackOptionsByTargetId,
      physicalTargetId,
      plannedMovement,
      selectedMovementCapability,
      selectedStandUpImpossibleReason,
      selectedUnitId,
      selectedUnitModel.selectedUnit,
      selectedUnitModel.selectedUnitMapHex,
    ],
  );
  const phaseAdvanceControl = useMemo(() => {
    const control = buildPhaseAdvanceControl({
      actionContext,
      commandGate,
      shellMode,
      phaseQueueProjection,
      units,
      onAction,
    });
    return control && currentState.sequencedTurns
      ? { ...control, label: advanceLabel(currentState) }
      : control;
  }, [
    currentState,
    actionContext,
    commandGate,
    onAction,
    phaseQueueProjection,
    shellMode,
    units,
  ]);
  const advance = serverBattle ? serverBattle.advance : phaseAdvanceControl;
  const automaticSteps = useBattleAutomaticSteps({
    // Hosted and peer matches wait for people; old saves keep their buttons.
    allowed: Boolean(
      currentState.sequencedTurns &&
      shellMode === 'combat' &&
      source &&
      serverBattle?.mode !== 'hosted' &&
      (serverBattle || !commandGate),
    ),
    session,
    side: playerSide,
    activeUnitId: phaseQueueProjection.activeUnitId,
    available: commandGate?.available !== false && !serverBattle?.paused,
    advance,
    onOpponent: serverBattle?.onOpponent,
    onPass: (unitId) => onAction('pass-activation', { unitId }),
    hasMeleeOption: (unitId) =>
      (unitId === actingUnitId
        ? validPhysicalTargetIds
        : deriveValidPhysicalTargetIds(meleeOptionsFor(unitId))
      ).length > 0,
    isHidden: isHiddenFromViewer,
    events: fogEvents,
    names: eventActorLookup,
  });
  // A click on woods or a building offers them as the firing unit's target.
  const hexAttack = useHexAttackPick({
    session,
    grid: combatGrid ?? undefined,
    attackerId:
      attackComposerActive &&
      commandGate?.available !== false &&
      actingUnitId &&
      currentState.units[actingUnitId]?.side === playerSide
        ? actingUnitId
        : null,
    onHexClick,
  });
  const controls = useGameplayLayoutControls({
    // A phone has no room for the minimap in the older layout either.
    compact: compact || phoneLayout,
    battleLayout,
    tokens,
    selectedUnitId,
    mapInteraction,
    onUnitSelect: selectUnit,
    onHexClick: hexAttack.onHexClick,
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
  const [pendingMode, setPendingMode] = useState<MovementType | null>(null);
  const movementActor = intentComposer?.composerActive
    ? actionContext.activeUnitId
    : null;
  React.useEffect(
    () => setPendingMode(null),
    [movementActor, session.id, currentState.turn],
  );
  // Only the composer's own envelope; it holds still while the pointer moves.
  const composerReach = intentComposer?.composerActive
    ? movementRange
    : undefined;
  const composerDockContext = useMemo<IMovementComposerContext>(
    () => ({
      active: Boolean(
        intentComposer?.composerActive && actionContext.activeUnitId,
      ),
      budgetOptions: intentComposer?.budgetOptions,
      reach: composerReach,
      finalFacing: intentComposer?.finalFacing,
      choice: [pendingMode, setPendingMode],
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
      composerReach,
      intentComposer?.finalFacing,
      pendingMode,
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
        actionContext.activeUnitId &&
        !choosesGhostTarget(session, attackerId),
      ),
      attackerId,
      unit: unit ?? null,
      weapons: attackerId ? (firingWeapons[attackerId] ?? []) : [],
      session,
      grid: combatGrid,
      gunnery:
        units.find((candidate) => candidate.id === attackerId)?.gunnery ?? 4,
      // Same working dissipation the record sheet and heat phase use.
      heatDissipation:
        attackerId && unit && sessionUnit
          ? recordSheetHeatDissipation(heatSinks[attackerId], sessionUnit, unit)
          : 0,
      movementHeat: unit
        ? computeMovementHeat(unit) +
          standUpTryHeat(
            session.events.filter(({ turn }) => turn === currentState.turn),
            unit,
          ) +
          [...declaredAttacksForTurn(session, unit.id)]
            .flatMap(({ weaponAttacks }) => weaponAttacks ?? [])
            .reduce((sum, shot) => sum + shot.heat, 0)
        : 0,
      viewerTokens: tokens,
      antiMekOptionsByTargetId: physicalAttackOptionsByTargetId,
    };
  }, [
    physicalAttackOptionsByTargetId,
    actionContext.activeUnitId,
    currentState.phase,
    currentState.turn,
    isPlayerTurn,
    selectedUnitId,
    selectedUnitModel.selectedUnit,
    selectedUnitModel.selectedUnitFromSession,
    firingWeapons,
    session,
    combatGrid,
    units,
    heatSinks,
    tokens,
  ]);

  const projectedToHit = commandPreviewInputs.combatInfo?.toHitNumber;
  const legacyHitChance =
    !attackComposerActive && activeTargetId && projectedToHit !== undefined
      ? getTwoD6HitProbability(
          projectedToHit,
          hasGunneryAptitude(selectedUnitModel.selectedUnit?.abilities),
        )
      : null;

  const battleScreen = (
    <GameplayLayoutView
      serverBattle={serverBattle}
      compact={compact}
      phoneLayout={phoneLayout}
      className={className}
      planningPanel={
        attackPassReason(
          currentState,
          phaseQueueProjection.activeUnitId,
          playerSide,
        )
          ? undefined
          : (serverBattle?.melee?.render(physicalAttackOptionsByTargetId) ??
            planningPanel)
      }
      session={session}
      interactiveSession={interactiveSession}
      phaseQueueProjection={phaseQueueProjection}
      shellMode={shellMode}
      gmIntervention={gmIntervention}
      commandGate={commandGate}
      localFogPlayerId={localFogPlayerId}
      playerSide={playerSide}
      selectedUnitId={selectedUnitId}
      onUnitSelect={selectUnit}
      isNarrow={isNarrow}
      drawerOpen={drawerOpen}
      onToggleDrawer={handleToggleDrawer}
      layout={layout}
      containerRef={containerRef}
      onStartDragging={startDragging}
      tokens={tokens}
      movementEvents={fogEvents}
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
      intentComposer={
        composerDockContext.active && intentComposer
          ? { ...intentComposer, previewMode: pendingMode ?? undefined }
          : undefined
      }
      onInteractionReady={setMapInteraction}
      controls={controls}
      physicalAttackIntent={
        physicalAttackPlan.targetUnitId && !physicalTargetId
          ? null
          : physicalAttackIntent
      }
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
      phaseAdvanceControl={advance}
      automaticSteps={automaticSteps}
      onEventLogCollapsedChange={handleEventLogCollapsedChange}
    />
  );
  return (
    <>
      {battleScreen}
      {hexAttack.dialog}
    </>
  );
}

export default GameplayLayout;
