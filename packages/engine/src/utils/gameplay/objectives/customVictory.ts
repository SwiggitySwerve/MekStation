/**
 * The "Custom Objective" victory condition. No rule can tell whether it is met,
 * so people name the winner: a side's claim holds once the other side agrees
 * (MegaMek server/victory/PlayerAgreedVictory.java:29-47, /victory in
 * server/commands/VictoryCommand.java, /defeat in DefeatCommand.java). A game
 * master, or the one person at a one-computer battle, decides alone.
 * MekStation ends the battle at once, not at the end of the turn. Elimination
 * and the turn limit end these battles as they end any other.
 */
import type {
  DuelSide,
  IGameConfig,
  IGameSession,
  IGameState,
} from '@/types/gameplay';

import { GameSide, GameStatus } from '@/types/gameplay';

import { createVictoryProposalEvent } from '../gameEvents/victoryProposal';
import { GameplayActionRefused } from '../gameSessionActivation';
import { endGame } from '../gameSessionCore';
import { appendEvent } from '../gameSessionEvents';

export type VictoryWinner = DuelSide | 'draw';

/** How a battle opening records the condition, in `config.victoryConditions`. */
export function customVictoryToken(description?: string): string {
  return description ? `custom:${description}` : 'custom';
}

/** The recorded condition, or undefined when the opening has none. */
export function recordedCustomVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): IGameState['customVictory'] {
  const token = conditions?.find(
    (each) => each === 'custom' || each.startsWith('custom:'),
  );
  if (token === undefined) return undefined;
  const description = token.slice('custom:'.length);
  return description ? { description } : {};
}

/** What the opening adds to the battle's first state. */
export function seedCustomVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): Pick<IGameState, 'customVictory'> {
  const customVictory = recordedCustomVictory(conditions);
  return customVictory ? { customVictory } : {};
}

/** What the battle's screen says the objective is. */
export function customVictoryGoal({
  description,
}: NonNullable<IGameState['customVictory']>): {
  readonly label: string;
  readonly detail: string;
} {
  const text = description ?? 'The scenario names its own objective.';
  return {
    label: 'Custom Objective',
    detail: `${/[.!?]$/.test(text) ? text : `${text}.`} People decide when it is met; the last side with a unit on the field also wins.`,
  };
}

const enemyOf = (side: GameSide): DuelSide =>
  side === GameSide.Player ? GameSide.Opponent : GameSide.Player;

/**
 * Whether naming this winner ends the battle at once: someone deciding alone,
 * a side naming its enemy, or a side agreeing to the other side's claim. `by`
 * is the side answering; absent, the answer is nobody's side.
 */
export function customResultEnds(
  state: Pick<IGameState, 'victoryProposal'>,
  by: GameSide | undefined,
  winner: VictoryWinner | null,
): winner is VictoryWinner {
  if (winner === null) return false;
  if (by === undefined || winner === enemyOf(by)) return true;
  const open = state.victoryProposal;
  return open !== undefined && open.by !== by && open.winner === winner;
}

/**
 * Why this answer cannot be given, or undefined when it can. A null winner
 * refuses the other side's claim or takes back the side's own.
 */
export function customResultRefusal(
  state: Pick<IGameState, 'status' | 'customVictory' | 'victoryProposal'>,
  by: GameSide | undefined,
  winner: VictoryWinner | null,
): string | undefined {
  if (state.status !== GameStatus.Active) return 'Game is not active';
  if (!state.customVictory) return 'This battle has no custom objective.';
  const open = state.victoryProposal;
  if (winner === null)
    return by && open ? undefined : 'No result is waiting for an answer.';
  if (!open || customResultEnds(state, by, winner)) return undefined;
  if (open.by !== by) return "Answer the other side's result first.";
  return open.winner === winner
    ? 'That result is already waiting for an answer.'
    : undefined;
}

/**
 * Records the answer: the battle ends, or the claim waits for the other side,
 * or the open claim is gone. Throws what `customResultRefusal` says.
 */
export function declareCustomResult(
  session: IGameSession,
  by: GameSide | undefined,
  winner: VictoryWinner | null,
): IGameSession {
  const state = session.currentState;
  const refusal = customResultRefusal(state, by, winner);
  if (refusal) throw new GameplayActionRefused(refusal);
  if (customResultEnds(state, by, winner))
    return endGame(session, winner, 'objective');
  // Every other accepted answer comes from a side.
  return appendEvent(
    session,
    createVictoryProposalEvent(session, by as DuelSide, winner),
  );
}
