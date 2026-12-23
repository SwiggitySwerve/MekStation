/** @spec openspec/specs/multiplayer-server/spec.md */
import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

/** The evidence rule: a durable `GameEnded` for this match. */
export function hasCommittedGameEnded(
  committedEvents: Iterable<Pick<IGameEvent, 'type'>>,
): boolean {
  for (const event of committedEvents) {
    if (event.type === GameEventType.GameEnded) return true;
  }
  return false;
}
