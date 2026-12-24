import { mechStructureByLocation } from '@/simulation/runner/UnitHydrationArmor';
import {
  type CombatLocation,
  type CombatLocationValues,
  getFrontCombatLocation,
  isRearCombatLocation,
} from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IUnitDamageState, RearArmorLocation } from './types';

import { getRearArmorLocation } from './helpers';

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

export function getLocationDamageCapacity(
  state: IUnitDamageState,
  location: CombatLocation,
): number {
  const isRear = isRearCombatLocation(location);
  const armorKey = isRear ? getFrontCombatLocation(location) : location;
  const rearArmorLocation = getRearArmorLocation(location);

  const armor = rearArmorLocation
    ? (state.rearArmor[rearArmorLocation] ?? 0)
    : (state.armor[location] ?? 0);
  const structure = state.structure[armorKey] ?? 0;

  return armor + structure;
}

export function getLocationHealthPercent(
  state: IUnitDamageState,
  location: CombatLocation,
  maxArmor: number,
  maxStructure: number,
): number {
  const isRear = isRearCombatLocation(location);
  const armorKey = isRear ? getFrontCombatLocation(location) : location;
  const rearArmorLocation = getRearArmorLocation(location);

  const currentArmor = rearArmorLocation
    ? (state.rearArmor[rearArmorLocation] ?? 0)
    : (state.armor[location] ?? 0);
  const currentStructure = state.structure[armorKey] ?? 0;

  const maxTotal = maxArmor + maxStructure;
  const currentTotal = currentArmor + currentStructure;

  return maxTotal > 0 ? (currentTotal / maxTotal) * 100 : 0;
}
