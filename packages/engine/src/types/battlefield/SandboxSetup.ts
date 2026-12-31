import type { IImportedBoard, TerrainPreset } from '@/types/encounter';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import type { BattlefieldRadius } from './Battlefield';

/** The ground of a sandbox battle: a ready-made terrain or a loaded board. */
export type SandboxMap =
  | {
      readonly kind: 'preset';
      readonly terrain: TerrainPreset;
      readonly radius: BattlefieldRadius;
      readonly mapNumber?: number;
    }
  | { readonly kind: 'board'; readonly board: IImportedBoard };

/** Everything a sandbox battle starts from. Reset loads it again. */
export interface ISandboxSetup {
  readonly version: 1;
  readonly player: readonly ISkirmishUnitSelection[];
  readonly opponent: readonly ISkirmishUnitSelection[];
  readonly map: SandboxMap;
  /** Dice of the battle. */
  readonly seed: number;
}
