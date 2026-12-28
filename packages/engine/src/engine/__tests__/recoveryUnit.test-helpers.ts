import type { IAdaptedUnit } from '@/engine/types';

import { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';

/** An adapted BattleMech with one medium laser, two hexes from the center. */
export function makeRecoveryUnit(
  id: string,
  side: GameSide,
  weaponId: string,
): IAdaptedUnit {
  const structure = {
    head: 3,
    center_torso: 21,
    left_torso: 14,
    right_torso: 14,
    left_arm: 11,
    right_arm: 11,
    left_leg: 14,
    right_leg: 14,
  };
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure,
    startingInternalStructure: { ...structure },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [
      {
        id: weaponId,
        name: 'Medium Laser',
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
        damage: 5,
        heat: 3,
        minRange: 0,
        ammoPerTon: -1,
        destroyed: false,
      },
    ],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}
