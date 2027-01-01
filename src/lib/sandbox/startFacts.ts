/**
 * What the opening of a battle says about it, as One Map asks for it and the
 * sheet of many maps asks for each of its maps.
 */
import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameCreatedPayload } from '@/types/gameplay';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { noStartReason } from '@/lib/gameplay/noStartReason';
import { openingFigures } from '@/utils/gameplay/battlefield/opening';

export interface IStartFacts {
  /** Why the battle cannot be opened. */
  readonly reason?: string;
  /** Only for an opening in which every unit has its place. */
  readonly opening?: IOpeningFigures;
}

export function startFactsOf(battle: InteractiveSession): IStartFacts {
  const payload = battle.getSession().events[0]!.payload as IGameCreatedPayload;
  const reason = noStartReason(payload);
  return reason ? { reason } : { opening: openingFigures(payload) };
}
