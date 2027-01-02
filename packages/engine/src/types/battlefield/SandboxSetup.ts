import type { IImportedBoard, TerrainPreset } from '@/types/encounter';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import type { BattlefieldRadius } from './Battlefield';
import type { IMapChoice } from './MapChoice';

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
  | ({ readonly kind: 'generated' } & IMapChoice);

/** What a sandbox battle is fought on: a map, or River Tunnel, made by hand. */
export type SandboxGround = SandboxMap | { readonly kind: 'river-tunnel' };

/** Everything a sandbox battle starts from. Reset loads it again. */
export interface ISandboxSetup {
  readonly version: 1;
  readonly player: readonly ISkirmishUnitSelection[];
  readonly opponent: readonly ISkirmishUnitSelection[];
  readonly map: SandboxGround;
  /** Dice of the battle. */
  readonly seed: number;
  /** Absent: nothing happens by itself. */
  readonly resets?: ISandboxResets;
  /** Whether the computer also fires on crippled units. Absent: it does. */
  readonly finishCrippled?: boolean;
  /** Unit ids of the last eight designs fought with, the latest first. */
  readonly recent?: readonly string[];
}

/** What a sandbox battle does by itself. */
export interface ISandboxResets {
  /**
   * What happens when a unit is destroyed or its pilot ejects. `respawn`
   * brings a spare at the next round, and starts again where there is none.
   */
  readonly unitLost: 'nothing' | 'respawn' | 'restart';
  /** Put back for every unit on the field at the start of each turn. */
  readonly eachTurn: {
    readonly damage: boolean;
    readonly heat: boolean;
    readonly ammo: boolean;
  };
}
