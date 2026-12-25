import type { CombatLocation } from '@/types/gameplay';

import type { ArmorHitKind } from './specialArmor';
import type {
  IDamageWithTransferResult,
  ILocationDamageResult,
  IUnitDamageState,
} from './types';

import {
  applyDamageToLocationCore,
  applyInternalDamageToLocation,
} from './locationApplication';

export function applyDamageToLocation(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  hitKind?: ArmorHitKind,
): ILocationDamageResult {
  return applyDamageToLocationCore(state, location, damage, hitKind);
}

/** Apply damage location by location while the last one passes some on. */
function applyWithTransfer(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  applyToLocation: (
    state: IUnitDamageState,
    location: CombatLocation,
    damage: number,
  ) => ILocationDamageResult,
): IDamageWithTransferResult {
  const results: IDamageWithTransferResult['results'] = [];
  let currentState = state;
  let currentLocation: CombatLocation | null = location;
  let currentDamage = damage;

  while (currentLocation && currentDamage > 0) {
    const { state: newState, result } = applyToLocation(
      currentState,
      currentLocation,
      currentDamage,
    );
    currentState = newState;
    results.push(result);

    if (result.transferredDamage > 0 && result.transferLocation) {
      currentLocation = result.transferLocation;
      currentDamage = result.transferredDamage;
    } else {
      break;
    }
  }

  return {
    state: currentState,
    results,
  };
}

export function applyDamageWithTransfer(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
  hitKind?: ArmorHitKind,
): IDamageWithTransferResult {
  return applyWithTransfer(state, location, damage, (at, where, amount) =>
    applyDamageToLocation(at, where, amount, hitKind),
  );
}

export function applyInternalDamageWithTransfer(
  state: IUnitDamageState,
  location: CombatLocation,
  damage: number,
): IDamageWithTransferResult {
  return applyWithTransfer(
    state,
    location,
    damage,
    applyInternalDamageToLocation,
  );
}
