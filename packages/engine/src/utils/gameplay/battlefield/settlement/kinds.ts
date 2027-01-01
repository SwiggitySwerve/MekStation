/** The table of settlements that can be built. Each builder has its own file. */
import type { Settlement } from '@/types/battlefield/SiteProfile';

import type { ISettlementWork } from './site';

import { buildFarmland } from './farms';
import { buildTown } from './town';
import { buildVillage } from './village';

/** One kind of settlement: how far it reaches and what builds it. */
export interface IKind {
  /** Reach as a share of the radius of the board, and its most in hexes. */
  readonly reach: number;
  readonly most: number;
  /**
   * Builds the place. Returns what it lacks to be one, each as a sentence;
   * such a try is thrown away.
   */
  readonly build: (work: ISettlementWork) => readonly string[];
}

export const KINDS: Partial<Record<Exclude<Settlement, 'none'>, IKind>> = {
  village: { reach: 0.5, most: 7, build: buildVillage },
  farmland: { reach: 1, most: 17, build: buildFarmland },
  town: { reach: 0.6, most: 9, build: buildTown },
};
