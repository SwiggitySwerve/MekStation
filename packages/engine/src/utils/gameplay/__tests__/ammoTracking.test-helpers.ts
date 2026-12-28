import type { IAmmoConstructionData } from '@/types/gameplay/AmmoTypes';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

export function makeAmmoBin(
  overrides: Partial<IAmmoSlotState> = {},
): IAmmoSlotState {
  return {
    binId: 'bin-1',
    weaponType: 'AC/10',
    location: 'right_torso',
    remainingRounds: 10,
    maxRounds: 10,
    isExplosive: true,
    ...overrides,
  };
}

export function makeConstructionData(
  overrides: Partial<IAmmoConstructionData> = {},
): IAmmoConstructionData {
  return {
    binId: 'bin-1',
    weaponType: 'AC/10',
    location: 'right_torso',
    maxRounds: 10,
    damagePerRound: 10,
    isExplosive: true,
    ...overrides,
  };
}
