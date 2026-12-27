/** Units of the physical attack panel tests. */
import type { IUnitGameState } from '@/types/gameplay';

import { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';

export function unitState(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  extra: Partial<IUnitGameState> & { sensorRange?: number } = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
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
    ...extra,
  } as IUnitGameState;
}

export function rosterUnit(id: string, name: string, side: GameSide) {
  return {
    id,
    name,
    side,
    unitRef: `${id}-ref`,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}
