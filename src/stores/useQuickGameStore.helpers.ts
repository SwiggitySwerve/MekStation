import type { IAdaptedUnit } from '@/engine/types';
import type {
  IQuickGameInstance,
  IQuickGameUnit,
} from '@/types/quickgame/QuickGameInterfaces';

import {
  GameEventType,
  GameSide,
  GameStatus,
  type IGameSession,
} from '@/types/gameplay';
import { QuickGameStep } from '@/types/quickgame/QuickGameInterfaces';
import { getGameEndedPayload } from '@/utils/gameplay/eventPayloads';

export function matchesQuickGameSession(
  game: IQuickGameInstance | null,
  session: IGameSession | null,
): session is IGameSession {
  if (!game || !session) return false;
  if (game.activeTacticalSession) {
    return game.activeTacticalSession.id === (session.matchId ?? session.id);
  }
  if (game.status !== GameStatus.Completed) return false;
  const created = game.events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  const sessionCreated = session.events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  return Boolean(
    created &&
    sessionCreated &&
    created.gameId === session.id &&
    created.id === sessionCreated.id,
  );
}

export function getQuickGameCompletion(
  game: IQuickGameInstance | null,
  expectedGameId: string,
  session: IGameSession | null,
): {
  winner: 'player' | 'opponent' | 'draw';
  reason: string;
  endedAt: string;
} | null {
  if (
    !game ||
    game.id !== expectedGameId ||
    game.status !== GameStatus.Active ||
    game.step !== QuickGameStep.Playing ||
    !session ||
    !matchesQuickGameSession(game, session) ||
    session.currentState.status !== GameStatus.Completed ||
    !session.currentState.result
  )
    return null;

  const ended = session.events.find(
    (event) => event.type === GameEventType.GameEnded,
  );
  const result = ended && getGameEndedPayload(ended);
  if (
    !ended ||
    ended.gameId !== session.id ||
    !result ||
    result.winner !== session.currentState.result.winner ||
    result.reason !== session.currentState.result.reason
  )
    return null;

  return {
    winner: quickGameWinner(result.winner),
    reason: result.reason,
    endedAt: ended.timestamp,
  };
}

export function quickGameWinner(
  winner: GameSide | 'draw' | undefined,
): 'player' | 'opponent' | 'draw' {
  return winner === GameSide.Player
    ? 'player'
    : winner === GameSide.Opponent
      ? 'opponent'
      : 'draw';
}

export function completeQuickGame(
  game: IQuickGameInstance,
  winner: 'player' | 'opponent' | 'draw',
  reason: string,
  endedAt: string,
): IQuickGameInstance {
  return {
    ...game,
    status: GameStatus.Completed,
    step: QuickGameStep.Results,
    winner,
    victoryReason: reason,
    endedAt,
  };
}

/**
 * Raised when a selected roster unit cannot be loaded for combat. Launching
 * with the remaining units would build a game whose roster no longer matches
 * the adapted combatants, so every launch mode rejects the whole load and
 * leaves the setup intact for a retry.
 */
export class QuickGameUnitLoadError extends Error {
  constructor(
    readonly side: GameSide,
    readonly unitNames: readonly string[],
  ) {
    const count = unitNames.length;
    const isPlayer = side === GameSide.Player;
    // Generated enemy units cannot be edited in setup; regenerating the
    // scenario is the only way the player can replace them.
    const advice = isPlayer
      ? `Remove or replace ${count === 1 ? 'it' : 'them'}, then try again.`
      : 'Generate the scenario again to draw a different enemy force, then try again.';
    super(
      `Couldn't load ${count} ${count === 1 ? 'unit' : 'units'} from ` +
        `${isPlayer ? 'your force' : 'the opposing force'}: ` +
        `${unitNames.join(', ')}. ${advice}`,
    );
    this.name = 'QuickGameUnitLoadError';
  }
}

export async function adaptUnits(
  units: readonly IQuickGameUnit[],
  side: GameSide,
): Promise<IAdaptedUnit[]> {
  const { adaptUnit } = await import('@/engine/adapters/CompendiumAdapter');
  const adapted: IAdaptedUnit[] = [];
  const missing: string[] = [];
  for (const unit of units) {
    const result = await adaptUnit(unit.sourceUnitId, {
      side,
      gunnery: unit.gunnery,
      piloting: unit.piloting,
    });
    if (!result) {
      missing.push(unit.name);
      continue;
    }
    // Catalog identity stays in sourceUnitId/unitRef; combat identity must
    // remain per roster instance because RAT generation permits duplicates.
    adapted.push({
      ...result,
      id: unit.instanceId,
    });
  }
  if (missing.length > 0) throw new QuickGameUnitLoadError(side, missing);
  return adapted;
}
