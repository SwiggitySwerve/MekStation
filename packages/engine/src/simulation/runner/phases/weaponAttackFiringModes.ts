import type { IGameState, IToHitModifier } from '@/types/gameplay';

import {
  findAvailableAmmoBin,
  getTotalAmmo,
} from '@/utils/gameplay/ammoTracking';
export { selectedAmmoWeaponType };
import {
  hasAmmoForAttack,
  platoonAmmunition,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';
import { isLiveWeaponJammed } from '@/utils/gameplay/attackLegality';
import { missSpendsAmmoAndHeat } from '@/utils/gameplay/clusterWeapons';
import { isSemiGuidedLRM } from '@/utils/gameplay/specialWeaponMechanics';

import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

import { isClusterSlugMode } from './weaponAttackFiringModeClassifiers';
import { weaponTypeFromMountId } from './weaponAttackHelpers';
export {
  rateOfFireHits,
  resolveClusterModeHit,
  resolveSpecialProjectileHit,
} from './weaponAttackFiringModeProjectiles';
export type { IResolvedShotWeapon } from './weaponAttackFiringModeProjectiles';

export function getSelectedFiringMode(
  weapon: IWeapon,
  modeId: string | undefined,
): IWeaponFiringMode | undefined {
  if (!modeId) return undefined;
  return weapon.firingModes?.modes.find((candidate) => candidate.id === modeId);
}

function applySelectedFiringMode(
  weapon: IWeapon,
  mode: IWeaponFiringMode | undefined,
): IWeapon {
  if (!mode) return weapon;
  return {
    ...weapon,
    damage: mode.damage,
    heat: mode.heat,
  };
}

/** The weapon as one shot of the selected mode: per-shot damage and heat. */
export function singleShotWeapon(
  weapon: IWeapon,
  mode: IWeaponFiringMode | undefined,
): IWeapon {
  const shot = applySelectedFiringMode(weapon, mode);
  const shots = selectedShotCount(weapon, mode);
  return { ...shot, damage: shot.damage / shots, heat: shot.heat / shots };
}

function selectedShotCount(
  weapon: IWeapon,
  mode: IWeaponFiringMode | undefined,
): number {
  return mode && weapon.firingModes?.kind === 'rate-of-fire'
    ? Math.max(1, mode.shotsPerTurn)
    : 1;
}

/**
 * Shots this attack fires: the selected rate of fire, cut to the rounds left
 * (UltraWeaponHandler.java:78-84, RACHandler.java:166-176). The caller has
 * already refused a weapon with no rounds.
 */
export function shotsFiredThisAttack(
  unit: IGameState['units'][string],
  weapon: IWeapon,
  mode: IWeaponFiringMode | undefined,
): number {
  const shots = selectedShotCount(weapon, mode);
  if (shots === 1 || Object.keys(unit.ammoState ?? {}).length === 0) {
    return shots;
  }
  const rounds = getTotalAmmo(
    unit.ammoState ?? {},
    selectedAmmoWeaponType(weapon, mode),
    weapon.id,
  );
  return Math.max(1, Math.min(shots, rounds));
}

export function hasAmmoForValidShot(
  unit: IGameState['units'][string],
  weapon: IWeapon,
  mode?: IWeaponFiringMode,
): boolean {
  const personal = platoonAmmunition(unit, weapon);
  if (personal) return personal === 'personal' || personal.remaining > 0;
  return hasAmmoForAttack(
    unit.ammoState,
    weapon,
    selectedAmmoWeaponType(weapon, mode),
  );
}

export function isSemiGuidedAmmoSelectedForWeapon(
  unit: IGameState['units'][string],
  weapon: IWeapon,
  mode?: IWeaponFiringMode,
): boolean {
  const ammoState = unit.ammoState;
  if (!ammoState || Object.keys(ammoState).length === 0) {
    return false;
  }

  const selectedBin = findAvailableAmmoBin(
    ammoState,
    selectedAmmoWeaponType(weapon, mode),
    weapon.id,
  );
  return selectedBin !== null && isSemiGuidedLRM(selectedBin.weaponType);
}

export function isWeaponJammed(
  unit: IGameState['units'][string],
  weaponId: string,
): boolean {
  return isLiveWeaponJammed(unit, weaponId);
}

export function markWeaponFiredForHeat(
  currentState: IGameState,
  unitId: string,
  weaponId: string,
  shots = 1,
): IGameState {
  const unit = currentState.units[unitId];
  const fired = Array.from({ length: shots }, () => weaponId);
  return {
    ...currentState,
    units: {
      ...currentState.units,
      [unitId]: {
        ...unit,
        weaponsFiredThisTurn: [...(unit.weaponsFiredThisTurn ?? []), ...fired],
      },
    },
  };
}

export function markWeaponJammed(
  currentState: IGameState,
  unitId: string,
  weaponId: string,
): IGameState {
  const unit = currentState.units[unitId];
  const jammedWeapons = unit.jammedWeapons ?? [];
  if (jammedWeapons.includes(weaponId)) {
    return currentState;
  }

  return {
    ...currentState,
    units: {
      ...currentState.units,
      [unitId]: {
        ...unit,
        jammedWeapons: [...jammedWeapons, weaponId],
      },
    },
  };
}

export function shouldSpendAmmoAndHeatOnMiss(weapon: IWeapon): boolean {
  return missSpendsAmmoAndHeat(weapon.id, weapon.name);
}

export function selectedModeToHitModifier(
  weapon: IWeapon,
  mode: IWeaponFiringMode | undefined,
): IToHitModifier | null {
  if (!isClusterSlugMode(weapon, mode)) {
    return null;
  }

  return {
    name: 'LB-X cluster mode',
    value: -1,
    source: 'equipment',
  };
}

/**
 * Highest attack roll that jams an autocannon after `shotsFired` shots; 0 means
 * it cannot jam. A single shot never jams. A Rotary autocannon jams more easily
 * the faster it fires (MegaMek 48fcb2f64a1b RACHandler.java:122-129). Ultra and
 * rapid-fire autocannons jam only on a 2 (UltraWeaponHandler.java:164-168).
 */
export function autocannonJamThreshold(
  weapon: IWeapon,
  shotsFired: number,
): number {
  if (weapon.firingModes?.kind !== 'rate-of-fire' || shotsFired <= 1) return 0;
  if (!isRotaryAutocannon(weapon) || shotsFired <= 3) return 2;
  return shotsFired >= 6 ? 4 : 3;
}

function isRotaryAutocannon(weapon: IWeapon): boolean {
  return (
    /(?:^|-)rac-\d+/i.test(weaponTypeFromMountId(weapon.id)) ||
    /rotary\s*AC/i.test(weapon.name)
  );
}
