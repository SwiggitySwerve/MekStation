import {
  Facing,
  LockState,
  MovementType,
  type IUnitGameState,
} from '@/types/gameplay';

/** A fresh, undamaged, not-yet-moved unit, without id, side or position. */
export function idleUnitFields(): Omit<
  IUnitGameState,
  'id' | 'side' | 'position'
> {
  return {
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}
