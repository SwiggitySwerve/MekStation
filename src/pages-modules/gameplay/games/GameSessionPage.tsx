import Head from 'next/head';
import { useRouter } from 'next/router';
import React, { useEffect, useMemo } from 'react';

import { useGameMovementPlanning } from '@/components/gameplay/battleMovement/useGameMovementPlanning';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { resolveGameSessionShellMode } from '@/components/gameplay/gameSessionShellMode';
import { buildQuickGameTonnageFallback } from '@/components/gameplay/quickGameTokenTonnage';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { usePhaseQueueProjection } from '@/hooks/gameplay';
import { useP2PCommandGate } from '@/hooks/useP2PCommandGate';
import { isP2PMatchId } from '@/hooks/useP2PReconnectSession.defaults';
import { renderGameSessionBlockingSurface } from '@/pages-modules/gameplay/games/gameSessionPage.blocking';
import {
  shouldShowPlanningPanel,
  useGameSessionCallbacks,
  usePhysicalAttackIntentState,
  useSelectedPlanningWeapons,
} from '@/pages-modules/gameplay/games/gameSessionPage.helpers';
import { useGameSessionLifecycle } from '@/pages-modules/gameplay/games/GameSessionPage.lifecycle';
import { GameSessionPlanningPanel } from '@/pages-modules/gameplay/games/GameSessionPage.planningPanel';
import { gameSessionRouteContext } from '@/pages-modules/gameplay/games/GameSessionPage.route';
import { useRecoverSpectatorMode } from '@/pages-modules/gameplay/games/GameSessionPage.spectator';
import { GameLoading } from '@/pages-modules/gameplay/games/GameSessionPage.states';
import { useGmTacticalInterventionSurface } from '@/pages-modules/gameplay/games/gmTacticalInterventionSurface';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import { withWeaponsAboard } from '@/stores/weaponStatus';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { isComputerPlayed } from '@/utils/gameplay/computerPlayed';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

export default function GameSessionPage(): React.ReactElement {
  const router = useRouter();
  const routeContext = gameSessionRouteContext(router);
  const session = useGameplaySelector((state) => state.session);
  const isLoading = useGameplaySelector((state) => state.isLoading);
  const error = useGameplaySelector((state) => state.error);
  const loadSession = useGameplaySelector((state) => state.loadSession);
  const setSession = useGameplaySelector((state) => state.setSession);
  const ui = useGameplaySelector((state) => state.ui);
  const selectUnit = useGameplaySelector((state) => state.selectUnit);
  const listedWeapons = useGameplaySelector((state) => state.unitWeapons);
  const maxArmor = useGameplaySelector((state) => state.maxArmor);
  const maxStructure = useGameplaySelector((state) => state.maxStructure);
  const pilotNames = useGameplaySelector((state) => state.pilotNames);
  const heatSinks = useGameplaySelector((state) => state.heatSinks);
  const unitSpas = useGameplaySelector((state) => state.unitSpas);
  const interactiveSession = useGameplaySelector(
    (state) => state.interactiveSession,
  );
  const interactivePhase = useGameplaySelector(
    (state) => state.interactivePhase,
  );
  const spectatorMode = useGameplaySelector((state) => state.spectatorMode);
  const validTargetIds = useGameplaySelector((state) => state.validTargetIds);
  const hitChance = useGameplaySelector((state) => state.hitChance);
  const handleInteractiveHexClick = useGameplaySelector(
    (state) => state.handleInteractiveHexClick,
  );
  const handleInteractiveTokenClick = useGameplaySelector(
    (state) => state.handleInteractiveTokenClick,
  );
  const runAITurn = useGameplaySelector((state) => state.runAITurn);
  const setSpectatorMode = useGameplaySelector(
    (state) => state.setSpectatorMode,
  );
  const unitWeapons = useMemo(
    () =>
      session
        ? withWeaponsAboard(
            listedWeapons,
            session.currentState.units,
            createRecoveredGridFromSession(session),
          )
        : listedWeapons,
    [listedWeapons, session],
  );

  const isCompletedForRedirect =
    session?.currentState.status === GameStatus.Completed;
  const isCampaignBound = Boolean(session?.config.contractId);
  useGameSessionLifecycle({
    router,
    routeId: routeContext.routeId,
    matchId: routeContext.matchId,
    session,
    interactiveSession,
    isSpectatorMode: Boolean(spectatorMode?.enabled),
    isCompletedForRedirect,
    isCampaignBound,
    loadSession,
  });
  useRecoverSpectatorMode({
    isSpectatorRoute: routeContext.isSpectatorMode,
    interactiveSession,
    isSpectatorMode: Boolean(spectatorMode?.enabled),
    setSpectatorMode,
  });

  // A P2P match with an absent peer refuses tactical commands; a local
  // battle gets no gate at all (umbrella 19.2, finding #61).
  const commandGate = useP2PCommandGate(routeContext.matchId);
  const isInteractive = Boolean(interactiveSession);
  const quickGame = useQuickGameStore((state) => state.game);
  const unitTonnageFallback = useMemo(
    () =>
      isInteractive
        ? buildQuickGameTonnageFallback(quickGame, session)
        : undefined,
    [isInteractive, quickGame, session],
  );
  const phase = session?.currentState.phase;
  const phaseQueueProjection = usePhaseQueueProjection();
  const { activeSide, activeUnitId } = phaseQueueProjection;
  // The computer also plays some units on the player's side.
  const isComputersUnit =
    !!session && !!activeUnitId && isComputerPlayed(session, activeUnitId);
  const isPlayersActivation =
    activeSide === GameSide.Player && !isComputersUnit;
  const pendingWinner = session ? pendingInitiativeWinner(session) : null;
  // Several unseen enemies may act in a row, each in a new view.
  const unseenTurn =
    session?.currentState.fogView?.activeSide === GameSide.Opponent &&
    !phaseQueueProjection.activeUnitId
      ? session
      : null;
  // A local session has a match ID too. Only P2P routes supply a gate.
  const isLocalPlay =
    !routeContext.isSpectatorMode &&
    !spectatorMode?.enabled &&
    commandGate === undefined;
  useEffect(() => {
    if (!isLocalPlay) return;
    if (isInteractive && (pendingWinner === GameSide.Opponent || unseenTurn)) {
      runAITurn();
      return;
    }
    if (
      isInteractive &&
      activeUnitId &&
      (activeSide === GameSide.Opponent || isComputersUnit) &&
      (phase === GamePhase.Movement ||
        phase === GamePhase.WeaponAttack ||
        phase === GamePhase.PhysicalAttack)
    ) {
      runAITurn(activeUnitId);
    }
  }, [
    isInteractive,
    phase,
    pendingWinner,
    unseenTurn,
    isLocalPlay,
    activeSide,
    activeUnitId,
    isComputersUnit,
    runAITurn,
  ]);
  // Select once per local activation. Later inspection or closing the tray
  // must not continuously steal selection back from the player.
  const activeMover =
    isInteractive &&
    session?.currentState.sequencedTurns &&
    phase === GamePhase.Movement &&
    isPlayersActivation &&
    isLocalPlay
      ? activeUnitId
      : null;
  // After a fall the same unit may be up again, with less MP each time.
  const mpBeforeFall =
    activeMover &&
    session?.currentState.units[activeMover]?.movingOnAfterFall?.mpSpent;
  useEffect(() => {
    if (activeMover) handleInteractiveTokenClick(activeMover);
  }, [
    activeMover,
    mpBeforeFall,
    session?.id,
    session?.currentState.turn,
    handleInteractiveTokenClick,
  ]);

  const movement = useGameMovementPlanning({
    session,
    interactiveSession,
    selectedUnitId: ui.selectedUnitId,
    phase,
    handleInteractiveHexClick,
  });
  const selectedPlanningWeapons = useSelectedPlanningWeapons(
    ui.selectedUnitId,
    unitWeapons,
  );
  const [physicalAttackIntent, setPhysicalAttackIntent] =
    usePhysicalAttackIntentState(phase, ui.selectedUnitId);
  const { handleInteractiveAction, handleRetry, handleTokenClick } =
    useGameSessionCallbacks({
      routeId: routeContext.routeId,
      isInteractive,
      phase,
      session,
      selectedUnitId: ui.selectedUnitId,
    });
  const handleGameplayUnitSelect = (unitId: string | null): void => {
    if (phase !== GamePhase.PhysicalAttack) return handleTokenClick(unitId);
    if (unitId === null || (unitId === activeUnitId && isPlayersActivation)) {
      selectUnit(unitId);
    }
  };
  const shellMode = resolveGameSessionShellMode(router.query);
  const gmIntervention = useGmTacticalInterventionSurface({
    enabled: shellMode === 'gm',
    session,
    interactiveSession,
    campaignId: routeContext.campaignId,
    networked: isP2PMatchId(routeContext.matchId),
    setSession,
  });

  const blockingSurface = renderGameSessionBlockingSurface({
    campaignId: routeContext.campaignId,
    error,
    handleRetry,
    interactivePhase,
    interactiveSession,
    isSpectatorRoute: routeContext.isSpectatorMode,
    isLoading,
    missionId: routeContext.missionId,
    session,
    spectatorMode,
  });
  if (blockingSurface) return blockingSurface;

  if (!session) return <GameLoading />;

  const showPlanningPanel = shouldShowPlanningPanel({
    isInteractive,
    isPlayerControlled:
      movement.isPlayerControlled &&
      (!session.currentState.sequencedTurns ||
        (isPlayersActivation &&
          ui.selectedUnitId !== null &&
          ui.selectedUnitId === activeUnitId)),
    phase,
  });

  return (
    <>
      <Head>
        <title>Game Session - MekStation</title>
      </Head>
      <div
        className="flex h-full flex-col overflow-hidden"
        data-testid="game-session"
      >
        {session.id.startsWith('p2p-') && <ModeAvailabilityNotice mode="p2p" />}
        <div className="flex-1 overflow-hidden">
          <GameplayLayout
            session={session}
            planningPanel={
              <GameSessionPlanningPanel
                movement={movement}
                onPhysicalAttackIntentChange={setPhysicalAttackIntent}
                selectedPlanningWeapons={selectedPlanningWeapons}
                selectedUnitId={ui.selectedUnitId}
                showPlanningPanel={showPlanningPanel}
              />
            }
            selectedUnitId={ui.selectedUnitId}
            onUnitSelect={handleGameplayUnitSelect}
            onAction={handleInteractiveAction}
            onHexClick={movement.handleHexClick}
            isPlayerTurn={
              (phaseQueueProjection.unresolvedUnits.length === 0 &&
                !unseenTurn) ||
              isPlayersActivation
            }
            unitWeapons={unitWeapons}
            unitTonnageFallback={unitTonnageFallback}
            maxArmor={maxArmor}
            maxStructure={maxStructure}
            pilotNames={pilotNames}
            heatSinks={heatSinks}
            unitSpas={unitSpas}
            interactivePhase={isInteractive ? interactivePhase : undefined}
            hitChance={hitChance}
            validTargetIds={validTargetIds}
            resolveMovementHover={movement.resolveMovementHover}
            mpLegend={movement.mpLegend}
            onMovementModeSelect={movement.handleMovementModeSelect}
            intentComposer={{
              composerActive: movement.composerActive,
              budgetOptions: movement.budgetOptions,
              composedLegs: movement.composedLegs,
              lastWaypointHex: movement.lastWaypointHex,
              finalFacing: movement.finalFacing,
              onPopLastWaypoint: movement.handleWaypointBackspace,
              onFacingSelect: movement.handleFacingSelect,
            }}
            interactiveSession={interactiveSession ?? undefined}
            physicalAttackIntent={physicalAttackIntent}
            playerSide={GameSide.Player}
            shellMode={shellMode}
            gmIntervention={gmIntervention}
            commandGate={commandGate}
          />
        </div>
      </div>
    </>
  );
}
