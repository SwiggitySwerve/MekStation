import type { IWeapon } from '@/simulation/ai/types';

import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IAmmoSlotState,
  type IUnitGameState,
} from '@/types/gameplay';

export function makeAmmoBin(
  overrides: Partial<IAmmoSlotState> = {},
): IAmmoSlotState {
  return {
    binId: 'ams-bin-1',
    weaponType: 'ams',
    location: 'center_torso',
    remainingRounds: 12,
    maxRounds: 12,
    isExplosive: true,
    ...overrides,
  };
}

export function makeAmsWeapon(
  id: string = 'ams-1',
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return {
    id,
    name: 'Anti-Missile System',
    damage: 0,
    heat: 1,
    minRange: 0,
    shortRange: 0,
    mediumRange: 0,
    longRange: 0,
    ammoPerTon: 12,
    location: 'center_torso',
    destroyed: false,
    ...overrides,
  };
}

export function makeLaserAmsWeapon(
  id: string = 'laser-ams-1',
  overrides: Partial<IWeapon> = {},
): IWeapon {
  return makeAmsWeapon(id, {
    name: 'Laser Anti-Missile System',
    heat: 7,
    ammoPerTon: -1,
    ...overrides,
  });
}

export function makeDefenderState(
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  const bin = makeAmmoBin();
  return {
    id: 'defender-1',
    side: GameSide.Opponent,
    position: { q: 3, r: 0 },
    facing: Facing.Northwest,
    armor: { center_torso: 30, left_torso: 20, right_torso: 20 },
    structure: { center_torso: 20, left_torso: 15, right_torso: 15 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: { ams: bin.remainingRounds },
    componentDamage: {
      engineHits: 0,
      gyroHits: 0,
      sensorHits: 0,
      lifeSupport: 0,
      cockpitHit: false,
      heatSinksDestroyed: 0,
      jumpJetsDestroyed: 0,
      weaponsDestroyed: [],
      actuators: {},
    },
    heat: 0,
    shutdown: false,
    prone: false,
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    weaponsFiredThisTurn: [],
    lockState: LockState.Pending,
    ammoState: { [bin.binId]: bin },
    ...overrides,
  };
}
