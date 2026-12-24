import type { IWeaponAttackData } from './GameSessionAttackEvents';
import type { IHexCoordinate } from './HexGridInterfaces';

/** What of the hex is aimed at; artillery lands on the hex and all in it. */
type HexTargetKind = 'woods' | 'building' | 'artillery';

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
  /** Where an artillery shell came down; absent when nothing landed on the map. */
  readonly landed?: IHexCoordinate;
}
