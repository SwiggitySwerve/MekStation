/**
 * Construction Component Interfaces
 *
 * Defines interfaces for mech construction components.
 * All interfaces extend from core entity types.
 */

/**
 * Armor allocation by location
 */
export interface IArmorAllocation {
  readonly head: number;
  readonly centerTorso: number;
  readonly centerTorsoRear: number;
  readonly leftTorso: number;
  readonly leftTorsoRear: number;
  readonly rightTorso: number;
  readonly rightTorsoRear: number;
  readonly leftArm: number;
  readonly rightArm: number;
  readonly leftLeg: number;
  readonly rightLeg: number;
}
