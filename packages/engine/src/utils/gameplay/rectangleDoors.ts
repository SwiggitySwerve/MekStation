/**
 * Where a long or wide map is refused: skirmishes, encounters, campaigns,
 * hosted matches and the replay viewer still build a hexagon from the radius
 * alone, so a half width dropped on the way would be fought on another board.
 * No battle on one is stored or published either, whatever its id.
 * Each of them asks here until it knows a rectangle.
 */
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { boardOfBattle } from './boardShape';

export const SANDBOX_ONLY =
  'A long or wide map can only be used in the sandbox so far.';

/** Whether an event opens a battle that was recorded on a rectangle. */
export function opensOnRectangle({
  type,
  payload,
}: Pick<IGameEvent, 'type' | 'payload'>): boolean {
  if (type !== GameEventType.GameCreated) return false;
  // A record that is still to be checked may have no payload or no config.
  const config = (payload as Partial<IGameCreatedPayload> | undefined | null)
    ?.config;
  return config != null && boardOfBattle(config).halfWidth !== undefined;
}
