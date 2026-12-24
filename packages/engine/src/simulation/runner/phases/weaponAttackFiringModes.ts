import type { IGameState } from '@/types/gameplay';

import { getTotalAmmo } from '@/utils/gameplay/ammoTracking';
export { selectedAmmoWeaponType };
import {
  hasAmmoForAttack,
  platoonAmmunition,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';
import { isLiveWeaponJammed } from '@/utils/gameplay/attackLegality';
import { missSpendsAmmoAndHeat } from '@/utils/gameplay/clusterWeapons';
import { loadedSemiGuided } from '@/utils/gameplay/indirectFireSemiGuided';
import { entryAt } from '@/utils/indexed';

import type { IWeapon, IWeaponFiringMode } from '../../ai/types';

export {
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

/** Shots of the selected mode; each of them heats (`fireModeHeat`). */
export function selectedShotCount(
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
  return loadedSemiGuided(
    unit.ammoState,
    weapon,
    selectedAmmoWeaponType(weapon, mode),
  );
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
  const unit = entryAt(currentState.units, unitId);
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

export function shouldSpendAmmoAndHeatOnMiss(
  weapon: IWeapon,
  mode?: string,
): boolean {
  return missSpendsAmmoAndHeat(weapon.id, weapon.name, mode);
}
