import type { IGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import type { IDeriveCombatOutcomeOptions } from '@/lib/battle-session/outcome/combatOutcome';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';
import type { IPhysicalAttackContext } from '@/utils/gameplay/gameSession';

import {
  calculateGameOutcome,
  isGameEnded,
} from '@/lib/battle-session/GameOutcomeCalculator';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { CombatNotCompleteError } from '@/types/combat/CombatOutcome';
import {
  type GameSide,
  GameStatus,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  battleSides,
  isFreeForAll,
  sidesStanding,
} from '@/utils/gameplay/battleSides';
import { endGame } from '@/utils/gameplay/gameSession';
import { getGridTerrainHeatEffect } from '@/utils/gameplay/heat';
import { withdrawSide } from '@/utils/gameplay/morale/withdrawalProcessing';
import {
  declareCustomResult,
  type VictoryWinner,
} from '@/utils/gameplay/objectives/customVictory';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import { publishCombatOutcome } from './combatOutcomeBus';
import { runInteractiveSessionAITurn } from './InteractiveSession.ai';
import { finalizeSessionOutcome } from './InteractiveSession.outcome';
import { persistInteractiveOutcomeAcknowledgement } from './InteractiveSession.persistence';
import { advanceInteractiveSessionPhase } from './InteractiveSession.phases';
import {
  diceRollerForResolvers,
  physicalContextByUnit,
} from './InteractiveSession.resolvers';
import {
  appendAndPersistInteractiveSessionEvent,
  applyBattlefieldWreckTerrainForNewInteractiveSessionEvents,
} from './InteractiveSession.sessionEvents';

export function diceRollerForInteractiveSessionResolvers(
  context: IInteractiveSessionRuntimeContext,
): DiceRoller | undefined {
  return diceRollerForResolvers(context.d6Roller);
}

export function physicalContextByInteractiveSessionUnit(
  context: IInteractiveSessionRuntimeContext,
): Map<string, IPhysicalAttackContext> {
  return physicalContextByUnit(
    context.getSession(),
    context.tonnageByUnit,
    context.pilotingByUnit,
    context.grid,
    context.weaponsByUnit,
  );
}

export function advanceInteractiveSession(
  context: IInteractiveSessionRuntimeContext,
  firstMover?: GameSide,
): void {
  const sessionBeforePhase = context.getSession();
  advanceInteractiveSessionPhase(
    {
      getSession: context.getSession,
      setSession: context.setSession,
      d6RollerForResolvers: () => context.d6Roller,
      diceRollerForResolvers: () =>
        diceRollerForInteractiveSessionResolvers(context),
      physicalContextByUnit: () =>
        physicalContextByInteractiveSessionUnit(context),
      grid: () => context.grid,
      movementByUnit: context.movementByUnit,
      weaponRosters: context.weaponsByUnit,
      environmentHeatEffectAt: (position) =>
        getGridTerrainHeatEffect(context.grid, position),
      isGameOver: () => isInteractiveSessionGameOver(context),
    },
    firstMover,
  );
  applyBattlefieldWreckTerrainForNewInteractiveSessionEvents(
    context,
    sessionBeforePhase,
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function runInteractiveSessionAI(
  context: IInteractiveSessionRuntimeContext,
  side: GameSide,
  unitId?: string,
): void {
  runInteractiveSessionAITurn(
    {
      side,
      getSession: context.getSession,
      setSession: context.setSession,
      appendAndPersistEvent: (event) =>
        appendAndPersistInteractiveSessionEvent(context, event),
      weaponsByUnit: context.weaponsByUnit,
      movementByUnit: context.movementByUnit,
      gunneryByUnit: context.gunneryByUnit,
      pilotingByUnit: context.pilotingByUnit,
      tonnageByUnit: context.tonnageByUnit,
      grid: context.grid,
      botPlayer: context.botPlayer,
      d6Roller: context.d6Roller,
    },
    unitId,
  );
  tryFinalizeAndPublishInteractiveSession(context);
}

export function tryFinalizeAndPublishInteractiveSession(
  context: IInteractiveSessionRuntimeContext,
): void {
  if (context.outcomeJournal.hasAcknowledged(context.getSession())) return;
  if (!isInteractiveSessionGameOver(context)) return;

  const result = finalizeSessionOutcome({
    session: context.getSession(),
    gameConfig: context.gameConfig,
    startedAt: context.startedAt,
    linkage: context.linkage,
  });
  if (result.session !== context.getSession())
    context.setSession(result.session);
  if (!result.outcome) return;
  // A staged command may still be refused. Finalize its state, but do not
  // mutate the publication journal or announce an outcome before validation.
  if (context.getDeferCommandEffects?.()) return;
  // A campaign keeps the first result it gets for a match. Two tabs can end the
  // same match in two ways, and only the log knows which of them went on with
  // it: so the ending is saved first, and a tab that was refused there gives no
  // result. How long it waits after any other failed save, `endingSave` knows.
  if (context.getFailedSave() === 'taken') return;
  const endingSave = context.getEndingSave();
  if (endingSave) {
    void endingSave.then(() =>
      tryFinalizeAndPublishInteractiveSession(context),
    );
    return;
  }
  const pending = context.outcomeJournal.begin(result.session);
  if (!pending) return;
  if (context.getSuppressOutcomePublication()) {
    context.outcomeJournal.acknowledge(pending);
    return;
  }
  if (
    !publishCombatOutcome({
      matchId: result.outcome.matchId,
      outcome: result.outcome,
      campaignId: context.linkage.campaignId,
    })
  ) {
    context.outcomeJournal.retry(pending);
    return;
  }
  context.outcomeJournal.acknowledge(pending);
  persistInteractiveOutcomeAcknowledgement(context, pending);
}

/**
 * One side gives up. Its last opponent wins; while two or more others stand,
 * its units leave the field and they fight on.
 */
export function concedeInteractiveSession(
  context: IInteractiveSessionRuntimeContext,
  side: GameSide,
): void {
  const session = context.getSession();
  if (session.currentState.status !== GameStatus.Active) {
    throw new Error('Game is not active');
  }
  const sides = battleSides(session.currentState.units);
  const others = isFreeForAll(sides)
    ? sidesStanding(session.currentState).filter((each) => each !== side)
    : sides.filter((each) => each !== side);
  const [winner] = others;
  if (winner && others.length === 1)
    context.setSession(endGame(session, winner, 'concede'));
  else context.setSession(withdrawSide(session, side));
  tryFinalizeAndPublishInteractiveSession(context);
}

export function declareInteractiveResult(
  context: IInteractiveSessionRuntimeContext,
  by: GameSide | undefined,
  winner: VictoryWinner | null,
): void {
  context.setSession(declareCustomResult(context.getSession(), by, winner));
  tryFinalizeAndPublishInteractiveSession(context);
}

export function abortInteractiveSession(
  context: IInteractiveSessionRuntimeContext,
): void {
  const session = context.getSession();
  if (session.currentState.status !== GameStatus.Active) {
    throw new Error('Game is not active');
  }
  context.setSession(endGame(session, 'draw', 'aborted'));
  tryFinalizeAndPublishInteractiveSession(context);
}

export function hasInteractiveSessionPublishedOutcome(
  context: IInteractiveSessionRuntimeContext,
): boolean {
  return context.outcomeJournal.hasAcknowledged(context.getSession());
}

export function isInteractiveSessionGameOver(
  context: IInteractiveSessionRuntimeContext,
): boolean {
  const state = context.getSession().currentState;
  return (
    state.status === GameStatus.Completed ||
    isGameEnded(state, context.gameConfig)
  );
}

export function getInteractiveSessionResult(
  context: IInteractiveSessionRuntimeContext,
): IGameOutcome | null {
  if (!isInteractiveSessionGameOver(context)) return null;
  const session = context.getSession();
  return calculateGameOutcome({
    state: session.currentState,
    events: session.events,
    config: context.gameConfig,
    startedAt: context.startedAt,
    endedAt: new Date().toISOString(),
  });
}

export function getInteractiveSessionOutcome(
  context: IInteractiveSessionRuntimeContext,
  options: IDeriveCombatOutcomeOptions = {},
): ICombatOutcome {
  if (!isInteractiveSessionGameOver(context)) {
    throw new CombatNotCompleteError();
  }
  tryFinalizeAndPublishInteractiveSession(context);
  const merged: IDeriveCombatOutcomeOptions = {
    contractId: options.contractId ?? context.linkage.contractId ?? undefined,
    scenarioId: options.scenarioId ?? context.linkage.scenarioId ?? undefined,
    capturedAt: options.capturedAt,
  };
  return deriveCombatOutcome(context.getSession(), merged);
}
