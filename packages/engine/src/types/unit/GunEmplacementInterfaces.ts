/**
 * Gun emplacement: weapons fitted to a building, with or without a turret
 * (MegaMek 48fcb2f64 GunEmplacement.java:68-74). It has no weight, armor,
 * structure or movement of its own.
 */
import type { IBaseUnit } from './BaseUnitInterfaces';
import type { UnitType } from './BattleMechInterfaces';

/** One gun, ammunition bin or other item as the source file names it. */
export interface IGunEmplacementEquipment {
  readonly id: string;
  readonly name: string;
  readonly location: 'GUNS';
}

export interface IGunEmplacement extends IBaseUnit {
  readonly unitType: UnitType.GUN_EMPLACEMENT;
  readonly isTurret: boolean;
  readonly equipment: readonly IGunEmplacementEquipment[];
}
