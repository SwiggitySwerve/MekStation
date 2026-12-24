import type { IWeaponAttackData } from './GameSessionAttackEvents';
import type { IHexCoordinate } from './HexGridInterfaces';

/** What of a hex is shot at: its woods, its building, or either to set it alight. */
export type HexTargetKind = 'woods' | 'building' | 'ignite';

/** A unit's declared fire at a hex, with each weapon's target number. */
export interface IHexAttackDeclaredPayload {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
  readonly range: number;
  readonly weaponAttacks: readonly IWeaponAttackData[];
}

/** One weapon's shot at a hex; `damage` is what the hex took. */
export interface IHexAttackResolvedPayload {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind;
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
}
