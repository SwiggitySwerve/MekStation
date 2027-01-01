/**
 * What the opening of a battle says about it, as a page asks for the battle
 * being set up and the sheet of many maps asks for each of its maps.
 */
import type { IGameCreatedPayload } from '@/types/gameplay';
import type { IOpeningFigures } from '@/utils/gameplay/battlefield/opening';

import { openingFigures } from '@/utils/gameplay/battlefield/opening';

import { noStartReason } from './noStartReason';

export interface IStartFacts {
  /** Why the battle cannot be opened. */
  readonly reason?: string;
  /** Only for an opening in which every unit has its place. */
  readonly opening?: IOpeningFigures;
}

export function startFactsOf(payload: IGameCreatedPayload): IStartFacts {
  const reason = noStartReason(payload);
  return reason ? { reason } : { opening: openingFigures(payload) };
}
