import type { IImportedBoard, TerrainPreset } from '@/types/encounter';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import type { BattlefieldRadius, IBattlefieldRecipe } from './Battlefield';

/**
 * The ground of a sandbox battle: a ready-made terrain, a loaded board or a
 * map generated from a recipe.
 */
export type SandboxMap =
  | {
      readonly kind: 'preset';
      readonly terrain: TerrainPreset;
      readonly radius: BattlefieldRadius;
      readonly mapNumber?: number;
    }
  | { readonly kind: 'board'; readonly board: IImportedBoard }
  | { readonly kind: 'generated'; readonly recipe: IBattlefieldRecipe };

/** Everything a sandbox battle starts from. Reset loads it again. */
export interface ISandboxSetup {
  readonly version: 1;
  readonly player: readonly ISkirmishUnitSelection[];
  readonly opponent: readonly ISkirmishUnitSelection[];
  readonly map: SandboxMap;
  /** Dice of the battle. */
  readonly seed: number;
  /** Absent: nothing happens by itself. */
  readonly resets?: ISandboxResets;
}

/** What a sandbox battle does by itself. */
export interface ISandboxResets {
  /** What happens when a unit is destroyed or its pilot ejects. */
  readonly unitLost: 'nothing' | 'restart';
  /** Put back for every unit on the field at the start of each turn. */
  readonly eachTurn: {
    readonly damage: boolean;
    readonly heat: boolean;
    readonly ammo: boolean;
  };
}
