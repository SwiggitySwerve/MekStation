import type React from 'react';

import { useCallback, useEffect, useMemo, useState } from 'react';

import type { PhysicalAttackIntent } from '@/components/gameplay/PhysicalAttackPanel';
import type { IGameplayActionPayload } from '@/stores/useGameplayStore.helpers';
import type { IGameSession, TacticalActionPayload } from '@/types/gameplay';
import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { buildMovementModeSeedPlanFromCommandPayload } from '@/lib/battle-session/planning/movementPlan';
import { planningWeaponsForSelectedUnit } from '@/lib/battle-session/planning/planningWeapons';
import { CompletedGame } from '@/pages-modules/gameplay/games/GameSessionPage.states';
import {
  InteractivePhase,
  useBattleDraftStore,
} from '@/stores/useGameplayStore';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';

type UnitWeaponsById = Parameters<
  typeof planningWeaponsForSelectedUnit
>[0]['unitWeapons'];

interface InteractiveActionDispatchContext extends Pick<
  GameSessionCallbacksOptions,
  'phase' | 'session' | 'selectedUnitId'
> {
  readonly actionId: string;
  readonly payload?: TacticalActionPayload;
}

type GameplayStoreState = ReturnType<
  ReturnType<typeof useBattleDraftStore>['getState']
>;

const SIMPLE_INTERACTIVE_ACTIONS: Record<
  string,
  (store: GameplayStoreState) => void
> = {
  skip: ({ skipPhase }) => skipPhase(),
  stand: ({ standActiveUnit }) => standActiveUnit(),
  'stand-careful': ({ standActiveUnit }) => standActiveUnit('careful'),
  'hull-down': ({ enterHullDownActiveUnit }) => enterHullDownActiveUnit(),
  'go-prone': ({ goProneActiveUnit }) => goProneActiveUnit(),
  'next-turn': ({ runAITurn }) => runAITurn(),
  advance: ({ advanceInteractivePhase }) => advanceInteractivePhase(),
};

interface InteractiveCompletionSession {
  getResult(): { winner?: string; reason?: string } | null;
}

interface GameSessionCallbacksOptions {
  readonly routeId: string | null;
  readonly isInteractive: boolean;
  readonly phase: GamePhase | undefined;
  readonly session: IGameSession | null;
  readonly selectedUnitId: string | null | undefined;
}

export function useSelectedPlanningWeapons(
  selectedUnitId: string | null | undefined,
  unitWeapons: UnitWeaponsById,
): ReturnType<typeof planningWeaponsForSelectedUnit> {
  return useMemo(
    () =>
      planningWeaponsForSelectedUnit({
        selectedUnitId: selectedUnitId ?? null,
        unitWeapons,
      }),
    [selectedUnitId, unitWeapons],
  );
}

export function usePhysicalAttackIntentState(
  phase: GamePhase | undefined,
  selectedUnitId: string | null | undefined,
): readonly [
  PhysicalAttackIntent | null,
  React.Dispatch<React.SetStateAction<PhysicalAttackIntent | null>>,
] {
  const [physicalAttackIntent, setPhysicalAttackIntent] =
    useState<PhysicalAttackIntent | null>(null);

  useEffect(() => {
    if (phase !== GamePhase.PhysicalAttack || !selectedUnitId) {
      setPhysicalAttackIntent(null);
    }
  }, [phase, selectedUnitId]);

  return [physicalAttackIntent, setPhysicalAttackIntent] as const;
}

export function useGameSessionCallbacks({
  routeId,
  isInteractive,
  phase,
  session,
  selectedUnitId,
}: GameSessionCallbacksOptions): {
  readonly handleInteractiveAction: (
    actionId: string,
    payload?: TacticalActionPayload,
  ) => void;
  readonly handleRetry: () => void;
  readonly handleTokenClick: (unitId: string | null) => void;
} {
  const store = useBattleDraftStore();

  const handleRetry = useCallback(() => {
    const { clearError, loadSession } = store.getState();
    clearError();
    if (typeof routeId === 'string') {
      void loadSession(routeId);
    }
  }, [routeId, store]);

  const handleTokenClick = useCallback(
    (unitId: string | null) => {
      const { selectUnit, handleInteractiveTokenClick } = store.getState();
      selectGameplayToken(
        unitId,
        isInteractive,
        selectedUnitId,
        selectUnit,
        handleInteractiveTokenClick,
      );
    },
    [isInteractive, selectedUnitId, store],
  );

  const handleInteractiveAction = useCallback(
    (actionId: string, payload?: TacticalActionPayload) => {
      const storePayload = payload as IGameplayActionPayload | undefined;
      const actions = store.getState();
      if (!isInteractive) {
        actions.handleAction(actionId, storePayload);
        return;
      }

      const handled = dispatchInteractiveAction(
        { actionId, payload, phase, session, selectedUnitId },
        actions,
      );

      if (!handled) {
        actions.handleAction(actionId, storePayload);
      }

      actions.checkGameOver();
    },
    [isInteractive, phase, session, selectedUnitId, store],
  );

  return { handleInteractiveAction, handleRetry, handleTokenClick };
}

export function completedSessionElement(
  session: IGameSession | null,
  campaignId?: string,
  missionId?: string,
): React.ReactElement | null {
  if (
    session?.currentState.status !== GameStatus.Completed ||
    !session.currentState.result
  ) {
    return null;
  }

  return (
    <CompletedGame
      session={session}
      gameId={session.id}
      winner={session.currentState.result.winner}
      reason={session.currentState.result.reason}
      campaignId={campaignId}
      missionId={missionId}
    />
  );
}

export function completedInteractiveElement(
  session: IGameSession,
  interactivePhase: InteractivePhase | null,
  interactiveSession: InteractiveCompletionSession | null,
  spectatorMode: unknown,
  campaignId?: string,
  missionId?: string,
): React.ReactElement | null {
  if (
    interactivePhase !== InteractivePhase.GameOver ||
    !interactiveSession ||
    spectatorMode
  ) {
    return null;
  }

  const result = interactiveSession.getResult();
  return (
    <CompletedGame
      session={session}
      gameId={session.id}
      winner={interactiveWinner(result?.winner ?? 'draw')}
      reason={result?.reason ?? 'unknown'}
      campaignId={campaignId}
      missionId={missionId}
    />
  );
}

export function shouldShowPlanningPanel({
  isInteractive,
  isPlayerControlled,
  phase,
}: {
  readonly isInteractive: boolean;
  readonly isPlayerControlled: boolean;
  readonly phase: GamePhase | undefined;
}): boolean {
  return (
    isInteractive &&
    isPlayerControlled &&
    (phase === GamePhase.Movement ||
      phase === GamePhase.WeaponAttack ||
      phase === GamePhase.PhysicalAttack)
  );
}

function dispatchLockAction(
  context: InteractiveActionDispatchContext,
  store: GameplayStoreState,
): void {
  const selectedUnitState = context.selectedUnitId
    ? (context.session?.currentState.units[context.selectedUnitId] ?? null)
    : null;
  const movementModePlan = buildMovementModeSeedPlanFromCommandPayload({
    phase: context.phase,
    payload: context.payload,
    selectedUnitState,
  });

  if (movementModePlan) {
    store.setPlannedMovement(movementModePlan);
    return;
  }

  store.skipPhase();
}

function dispatchRuntimeMovementState(
  context: InteractiveActionDispatchContext,
  store: GameplayStoreState,
): void {
  if (!context.payload) return;
  store.applyRuntimeMovementState(
    context.payload as Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
  );
}

function dispatchInteractiveAction(
  context: InteractiveActionDispatchContext,
  store: GameplayStoreState,
): boolean {
  if (context.actionId === 'lock') {
    dispatchLockAction(context, store);
    return true;
  }

  if (context.actionId === 'runtime-movement-state') {
    dispatchRuntimeMovementState(context, store);
    return true;
  }

  const actionHandler = SIMPLE_INTERACTIVE_ACTIONS[context.actionId];
  if (!actionHandler) return false;
  actionHandler(store);
  return true;
}

function selectGameplayToken(
  unitId: string | null,
  isInteractive: boolean,
  selectedUnitId: string | null | undefined,
  selectUnit: (unitId: string | null) => void,
  handleInteractiveTokenClick: (unitId: string) => void,
): void {
  if (!unitId) {
    selectUnit(null);
    return;
  }

  if (isInteractive) {
    handleInteractiveTokenClick(unitId);
    return;
  }

  selectUnit(unitId === selectedUnitId ? null : unitId);
}

function interactiveWinner(rawWinner: string): GameSide | 'draw' {
  if (rawWinner === 'player') return GameSide.Player;
  if (rawWinner === 'opponent') return GameSide.Opponent;
  return 'draw';
}
