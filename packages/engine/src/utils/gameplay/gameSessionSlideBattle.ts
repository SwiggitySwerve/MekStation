import type { IHexGrid } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

/** The unit that is skidding, and the board and dice of its battle. */
export interface ISlideBattle {
  readonly unitId: string;
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
}
