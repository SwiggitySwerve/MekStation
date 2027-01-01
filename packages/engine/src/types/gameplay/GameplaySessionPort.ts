import type { IGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';

import type {
  DuelSide,
  GameSide,
  IEncounterMeta,
  IGameCreatedPayload,
  IGameSession,
  IGameState,
} from './GameSessionInterfaces';
import type { MapEdge } from './GameSessionStatusEvents';
import type { IHexGrid, IMovementCapability } from './HexGridInterfaces';

/**
 * Read surface of a live interactive session for gameplay views and
 * renderers; `InteractiveSession` implements it. Drive calls
 * (`advancePhase`, `runAITurn`) never go here: they stay behind store
 * actions.
 */
export interface IGameplaySessionPort {
  getState(): IGameState;
  getSession(): IGameSession;
  getGrid(): IHexGrid;
  isGameOver(): boolean;
  getResult(): IGameOutcome | null;
  getMovementCapability(unitId: string): IMovementCapability | null;
  /** The weight melee is resolved with; undefined for an unknown unit. */
  getUnitTonnage?(unitId: string): number | undefined;
  /**
   * Whether another tab went on with this battle, so that its end here does not
   * count. Known once that end is saved, or could not be.
   */
  isTaken?(): Promise<boolean>;
}

/**
 * Transitional: the three writes views still call on the session directly.
 * Deleted once they become store actions.
 */
export interface IGameplaySessionIntents {
  concede(side: GameSide): void;
  /** A custom objective's result; see `objectives/customVictory.ts`. */
  declareResult(
    by: GameSide | undefined,
    winner: DuelSide | 'draw' | null,
  ): void;
  declareWithdrawal(unitId: string, edge: MapEdge): void;
  completePhysicalAttack(unitId: string): void;
}

/**
 * Campaign linkage threaded into a battle at launch. The engine never reads
 * these fields itself: they are held verbatim and stamped onto the published
 * `ICombatOutcome` when the session ends, so the campaign store knows which
 * contract / scenario / encounter the outcome resolves.
 */
export interface IBattleLaunchLinkage {
  readonly campaignId?: string | null;
  readonly contractId?: string | null;
  readonly scenarioId?: string | null;
  readonly encounterId?: string | null;
  readonly quickMeta?: IGameCreatedPayload['quickMeta'];
  readonly encounterMeta?: IEncounterMeta;
}
