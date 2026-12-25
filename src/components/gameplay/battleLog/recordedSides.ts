import {
  GameEventType,
  type GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { battleSides } from '@/utils/gameplay/battleSides';

/** The sides a recording opened with; a fragment without its opening reads
 * as a battle of two. */
export function recordedSides(
  events: readonly IGameEvent[],
): readonly GameSide[] {
  const opening = events.find((e) => e.type === GameEventType.GameCreated);
  const units = (opening?.payload as Partial<IGameCreatedPayload> | undefined)
    ?.units;
  return battleSides(Array.isArray(units) ? units : []);
}
