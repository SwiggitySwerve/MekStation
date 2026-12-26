/**
 * What the game master told this side of units of others, from its own log. A
 * side's own finds stand there too, as `bySight`.
 */
import type { FogDetail } from '@/types/gameplay/FogView';

import {
  GameEventType,
  type IGameEvent,
  type IUnitRevealedPayload,
} from '@/types/gameplay';

export interface IGameMasterReveal {
  readonly unitId: string;
  readonly detail: FogDetail;
  /**
   * Names this reveal, also after a reload. The number of an event does not:
   * after the battle was taken back another event has it.
   */
  readonly key: string;
}

export const gameMasterReveals = (
  events: readonly IGameEvent[],
): readonly IGameMasterReveal[] =>
  events.flatMap(({ id, type, payload, timestamp }) => {
    if (type !== GameEventType.UnitRevealed) return [];
    const { unitId, detail, bySight } = payload as IUnitRevealedPayload;
    return bySight
      ? []
      : [
          {
            unitId,
            detail,
            key: JSON.stringify([id, timestamp, unitId, detail]),
          },
        ];
  });
