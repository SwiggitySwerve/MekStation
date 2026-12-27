/**
 * Stand-in for catalog adaptation on the registry path. Suites pass it to
 * `adaptUnit: jest.fn(...)` inside their
 * `jest.mock('@/engine/adapters/CompendiumAdapter')` factory.
 */

import { GameSide, LockState } from '@/types/gameplay/GameSessionInterfaces';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';

export async function adaptedUnitDouble(
  unitRef: string,
  options: {
    readonly side?: GameSide;
    readonly position?: { readonly q: number; readonly r: number };
    readonly facing?: Facing;
  } = {},
) {
  return {
    id: unitRef,
    side: options.side ?? GameSide.Player,
    position: options.position ?? { q: 0, r: 0 },
    facing: options.facing ?? Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { center_torso: 30 },
    structure: { center_torso: 20 },
    startingInternalStructure: { center_torso: 20 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    weapons: [],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    heatSinks: 10,
    heatSinkType: 'single',
    tonnage: 75,
  };
}
