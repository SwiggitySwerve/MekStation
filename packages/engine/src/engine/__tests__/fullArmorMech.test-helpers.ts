import type { IWeapon } from '@/simulation/ai/types';

import { GameSide, LockState } from '@/types/gameplay';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';

import type { IAdaptedUnit } from '../types';

/** A fresh 4/6 mech with full medium armor, facing the other side. */
export function fullArmorMech(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  weapons: IWeapon[],
  jumpMP: number,
): IAdaptedUnit {
  return {
    id,
    side,
    position,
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
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons,
    walkMP: 4,
    runMP: 6,
    jumpMP,
  };
}
