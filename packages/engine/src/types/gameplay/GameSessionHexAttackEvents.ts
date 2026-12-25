import type { IWeaponAttackData } from './GameSessionAttackEvents';
import type { IHexCoordinate } from './HexGridInterfaces';

/** What of a hex is shot at: its woods, its building, or either to set it alight. */
export type HexTargetKind = 'woods' | 'building' | 'ignite';

/** How an aircraft drops bombs on a hex: out of a dive or in level flight. */
export type BombingKind = 'dive-bomb' | 'altitude-bomb';

/** High-explosive and cluster bombs. */
export interface IBombLoad {
  readonly he: number;
  readonly cluster: number;
}

/**
 * A unit's declared fire at a hex, with each weapon's target number. Of a
 * bombing run there is one for each hex, with one shot for each bomb.
 */
export interface IHexAttackDeclaredPayload {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind | BombingKind;
  readonly range: number;
  readonly weaponAttacks: readonly IWeaponAttackData[];
}

/** One weapon's shot at a hex; `damage` is what the hex took. */
export interface IHexAttackResolvedPayload {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind | BombingKind;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly roll: number;
  readonly toHitNumber: number;
  readonly hit: boolean;
  readonly damage: number;
  readonly heat: number;
  readonly shotsFired: number;
  /** The 2d6 to light the hex, and the number it needed; 0 always lights. */
  readonly ignitionRoll?: number;
  readonly ignitionNumber?: number;
  /** Where a bomb that missed came down; none when it left the map. */
  readonly landed?: IHexCoordinate;
}
