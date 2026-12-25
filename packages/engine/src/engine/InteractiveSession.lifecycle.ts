import type { IGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import type { IDeriveCombatOutcomeOptions } from '@/lib/battle-session/outcome/combatOutcome';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { D6Roller, DiceRoller } from '@/utils/gameplay/diceTypes';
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
  d6RollerForResolvers,
  diceRollerForResolvers,
  environmentHeatEffectAt,
  physicalContextByUnit,
  waterDepthAt,
} from './InteractiveSession.resolvers';
import {
  appendAndPersistInteractiveSessionEvent,
  applyBattlefieldWreckTerrainForNewInteractiveSessionEvents,
} from './InteractiveSession.sessionEvents';

export function d6RollerForInteractiveSessionResolvers(
  context: IInteractiveSessionRuntimeContext,
): D6Roller | undefined {
  return d6RollerForResolvers(context.d6Roller);
}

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

function waterDepthAtInteractiveSession(
  context: IInteractiveSessionRuntimeContext,
  position: IHexCoordinate,
): number {
  return waterDepthAt(context.grid, position);
}

function environmentHeatEffectAtInteractiveSession(
  context: IInteractiveSessionRuntimeContext,
  position: IHexCoordinate,
): number {
  return environmentHeatEffectAt(context.grid, position);
}

export function elevationDifferenceBetweenInteractiveSessionUnits(
  context: IInteractiveSessionRuntimeContext,
  attackerId: string,
  targetId: string,
): number {
  const session = context.getSession();
  const attacker = session.currentState.units[attackerId];
  const target = session.currentState.units[targetId];
  if (!attacker || !target) return 0;
  const attackerHex = context.grid.hexes.get(
    `${attacker.position.q},${attacker.position.r}`,
  );
  const targetHex = context.grid.hexes.get(
    `${target.position.q},${target.position.r}`,
  );
  return (targetHex?.elevation ?? 0) - (attackerHex?.elevation ?? 0);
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
      d6RollerForResolvers: () =>
        d6RollerForInteractiveSessionResolvers(context),
      diceRollerForResolvers: () =>
        diceRollerForInteractiveSessionResolvers(context),
      physicalContextByUnit: () =>
        physicalContextByInteractiveSessionUnit(context),
      grid: () => context.grid,
      weaponRosters: context.weaponsByUnit,
      waterDepthAt: (position) =>
        waterDepthAtInteractiveSession(context, position),
      environmentHeatEffectAt: (position) =>
        environmentHeatEffectAtInteractiveSession(context, position),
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
