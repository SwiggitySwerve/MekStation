import type { CombatLocationValues } from '@/types/gameplay';

import type { IUnitDamageState, RearArmorLocation } from '../types';

const ZERO: CombatLocationValues = {
  head: 0,
  center_torso: 0,
  center_torso_rear: 0,
  left_torso: 0,
  left_torso_rear: 0,
  right_torso: 0,
  right_torso_rear: 0,
  left_arm: 0,
  right_arm: 0,
  left_leg: 0,
  right_leg: 0,
};

/** An unhurt pilot; every location not listed holds nothing. */
export function damageState(
  armor: Partial<CombatLocationValues>,
  rearArmor: Partial<Record<RearArmorLocation, number>>,
  structure: Partial<CombatLocationValues>,
): IUnitDamageState {
  return {
    armor: { ...ZERO, ...armor },
    rearArmor: {
      center_torso: 0,
      left_torso: 0,
      right_torso: 0,
      ...rearArmor,
    },
    structure: { ...ZERO, ...structure },
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
  };
}
