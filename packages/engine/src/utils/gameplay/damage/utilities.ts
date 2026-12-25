import { mechStructureByLocation } from '@/simulation/runner/UnitHydrationArmor';
import {
  type CombatLocation,
  type CombatLocationValues,
} from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IUnitDamageState, RearArmorLocation } from './types';

export function createDamageState(
  tonnage: number,
  armorValues: CombatLocationValues,
  rearArmorValues: Record<RearArmorLocation, number>,
  options?: { readonly isTripod?: boolean },
): IUnitDamageState {
  const isTripod = options?.isTripod ?? armorValues.center_leg !== undefined;
  const front = mechStructureByLocation(
    tonnage,
    isTripod ? MechConfiguration.TRIPOD : MechConfiguration.BIPED,
  );
  const structure = {
    ...front,
    center_torso_rear: front.center_torso,
    left_torso_rear: front.left_torso,
    right_torso_rear: front.right_torso,
  } as Record<CombatLocation, number>;

  return {
    armor: { ...armorValues },
    rearArmor: { ...rearArmorValues },
    structure,
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
  };
}
