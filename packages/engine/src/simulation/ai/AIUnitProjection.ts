import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';

import { BASE_HEAT_SINKS } from '@/constants/heat';
import {
  ammoFromWeapons,
  selectedAmmoWeaponType,
} from '@/utils/gameplay/ammoTracking/weapons';
import { isAMSMount } from '@/utils/gameplay/amsEligibility';
import { applyLiveWeaponLegalityToWeapons } from '@/utils/gameplay/attackLegality';
import { standingHeat, workingHeatSinkCapacity } from '@/utils/gameplay/heat';
import { workingMachineGunArray } from '@/utils/gameplay/machineGunArrays';
import { nativeDamageTargetBlockedReason } from '@/utils/gameplay/nativeDamageTarget';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit/stateHydration';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import {
  applyLiveVehicleMountArcsToWeapons,
  effectiveWeaponLocation,
} from '@/utils/gameplay/weaponMountArcProfile';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
  torsoTwistRange,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IAIUnitState, IWeapon } from './types';

function normalizeMountedLocation(value: string | undefined): string {
  return value?.toLowerCase().replace(/[^a-z0-9]+/g, '') ?? '';
}

function stripDestroyedArtemisGuidance(
  weapon: IWeapon,
  destroyedKinds: ReadonlySet<string>,
): IWeapon {
  let next = weapon;

  if (destroyedKinds.has('artemis_iv') && next.hasArtemisIV !== undefined) {
    const { hasArtemisIV: _removed, ...rest } = next;
    next = rest;
  }
  if (
    destroyedKinds.has('prototype_artemis_iv') &&
    next.hasPrototypeArtemisIV !== undefined
  ) {
    const { hasPrototypeArtemisIV: _removed, ...rest } = next;
    next = rest;
  }
  if (destroyedKinds.has('artemis_v') && next.hasArtemisV !== undefined) {
    const { hasArtemisV: _removed, ...rest } = next;
    next = rest;
  }
  if (destroyedKinds.has('apollo') && next.hasApollo !== undefined) {
    const { hasApollo: _removed, ...rest } = next;
    next = rest;
  }

  return next;
}

export function applyDestroyedArtemisFcsToWeapons(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
): readonly IWeapon[] {
  const destroyedFcs = unit.destroyedArtemisFcs ?? [];
  if (destroyedFcs.length === 0) {
    return weapons;
  }

  return weapons.map((weapon) => {
    const linkedDestroyedKinds = new Set(
      destroyedFcs
        .filter(
          (entry) =>
            entry.linkedWeaponId !== undefined &&
            (entry.linkedWeaponId === weapon.id ||
              entry.linkedWeaponId === weapon.name),
        )
        .map((entry) => entry.kind),
    );
    if (linkedDestroyedKinds.size > 0) {
      return stripDestroyedArtemisGuidance(weapon, linkedDestroyedKinds);
    }

    const weaponLocation = normalizeMountedLocation(weapon.location);
    if (!weaponLocation) {
      return weapon;
    }

    const destroyedKinds = new Set(
      destroyedFcs
        .filter(
          (entry) =>
            entry.linkedWeaponId === undefined &&
            normalizeMountedLocation(entry.location) === weaponLocation,
        )
        .map((entry) => entry.kind),
    );

    return destroyedKinds.size > 0
      ? stripDestroyedArtemisGuidance(weapon, destroyedKinds)
      : weapon;
  });
}

function applyUnitWeaponLocationsToWeapons(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
): readonly IWeapon[] {
  const locationById = unit.weaponLocationById;
  if (!locationById) {
    return weapons;
  }

  let changed = false;
  const projected = weapons.map((weapon) => {
    if (weapon.location !== undefined) {
      return weapon;
    }
    const mappedLocation = effectiveWeaponLocation(unit, weapon);
    if (mappedLocation === undefined) {
      return weapon;
    }
    changed = true;
    return { ...weapon, location: mappedLocation };
  });
  return changed ? projected : weapons;
}

/**
 * Heat the working sinks remove each turn, less what engine damage and stealth
 * armor add. Below zero the unit heats up even when it holds its fire.
 */
function heatDissipationForAI(unit: IUnitGameState): number {
  return (
    workingHeatSinkCapacity(
      unit.heatSinks ?? BASE_HEAT_SINKS,
      unit.heatSinkType,
      unit.componentDamage?.heatSinksDestroyed,
    ) - standingHeat(unit)
  );
}

/**
 * Project the represented state for bot decisions. Callers choose their own
 * skill and legacy ammunition defaults. Never invent equipment here.
 * See MegaMek 48fcb2f64 Mek.java:2499-2504,2533-2535,2657-2667
 * and Tank.java:1306-1308 for the facing rules delegated below.
 */
export function projectAIUnit(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
  gunnery: number,
  fallbackAmmo: IAIUnitState['ammo'],
): IAIUnitState {
  const locatedWeapons = applyUnitWeaponLocationsToWeapons(unit, weapons);
  const supportsTorsoTwist = attackerSupportsTorsoTwist(
    attackerArcContextFromUnitState(unit.id, unit),
  );
  const torsoTwist = supportsTorsoTwist ? unit.torsoTwist : undefined;
  const twistRange =
    supportsTorsoTwist && !unit.isBracing ? torsoTwistRange(unit) : 0;
  const attackerState = buildWeaponAttackAttackerToHitState(unit, gunnery);
  const targetState = buildWeaponAttackTargetToHitState(unit, false);
  const projectedAirborne = targetState.isAirborne ?? unit.isAirborne;

  return {
    unitId: unit.id,
    ...(nativeDamageTargetBlockedReason(unit) && {
      nativeDamageUnavailable: true,
    }),
    position: unit.position,
    facing: unit.facing,
    ...(unit.secondaryFacing !== undefined && supportsTorsoTwist
      ? { secondaryFacing: unit.secondaryFacing }
      : {}),
    ...(torsoTwist !== undefined ? { torsoTwist } : {}),
    ...(twistRange > 0 ? { torsoTwistRange: twistRange } : {}),
    heat: unit.heat,
    heatDissipation: heatDissipationForAI(unit),
    weapons: applyLiveVehicleMountArcsToWeapons(
      unit,
      applyDestroyedArtemisFcsToWeapons(
        unit,
        applyLiveWeaponLegalityToWeapons(unit, locatedWeapons)
          // An anti-missile system only shoots down missiles.
          .filter((weapon) => !isAMSMount(weapon.id, weapon.name))
          .map((weapon) =>
            workingMachineGunArray(weapon, locatedWeapons, unit),
          ),
      ),
    ),
    ammo:
      unit.ammoState && Object.keys(unit.ammoState).length > 0
        ? ammoFromWeapons(
            locatedWeapons,
            unit.ammoState,
            selectedAmmoWeaponType,
            unit,
          )
        : fallbackAmmo,
    destroyed: !getUnitOperability(unit).onField,
    gunnery,
    movementType: unit.movementThisTurn,
    hexesMoved: unit.hexesMovedThisTurn,
    prone: unit.prone ?? false,
    ...(unit.hullDown === true ? { hullDown: true } : {}),
    ...(unit.isTripod === true ? { isTripod: true } : {}),
    ...(unit.destroyedLocations?.length > 0
      ? { destroyedLocations: [...unit.destroyedLocations] }
      : {}),
    unitType: unit.unitType,
    ...(unit.combatState?.kind !== undefined
      ? { combatStateKind: unit.combatState.kind }
      : {}),
    ...(projectedAirborne !== undefined
      ? { isAirborne: projectedAirborne }
      : {}),
    ...(unit.isEvading === true ? { isEvading: true } : {}),
    abilities: unit.abilities,
    estimatedShotContext: {
      attackerState,
      targetState,
      terrainUnit: {
        combatState: unit.combatState,
        pilotSpas: unit.pilotSpas,
        isIlluminated: unit.isIlluminated,
        destroyed: unit.destroyed,
        tonnage: unit.tonnage,
        motionType: unit.motionType,
        unitHeight: unit.unitHeight,
        conversionMode: unit.conversionMode,
        lamAirMekAltitude: unit.lamAirMekAltitude,
      },
    },
  };
}
