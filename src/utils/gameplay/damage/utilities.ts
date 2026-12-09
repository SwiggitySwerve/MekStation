import {
  CombatLocation,
  type CombatLocationValues,
  getFrontCombatLocation,
  isRearCombatLocation,
} from '@/types/gameplay';

import { getRearArmorLocation } from './helpers';
import {
  buildCombatDamageStructureForTonnage,
  type IMechStructureOptions,
} from './structure';
import { IUnitDamageState, RearArmorLocation } from './types';

export function createDamageState(
  tonnage: number,
  armorValues: CombatLocationValues,
  rearArmorValues: Record<RearArmorLocation, number>,
  options?: Pick<IMechStructureOptions, 'isTripod'>,
): IUnitDamageState {
  const structure = buildCombatDamageStructureForTonnage(tonnage, {
    isTripod: options?.isTripod ?? armorValues.center_leg !== undefined,
  });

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
