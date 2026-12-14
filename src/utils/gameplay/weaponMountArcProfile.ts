/**
 * Live mount arcs for automated decisions and per-installation validation.
 *
 * Uses existing `vehicleFiringArc.ts` single-owner rules without inventing
 * arcs when mount metadata is absent.
 */

import type { IWeapon } from '@/simulation/ai/types';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { type IUnitGameState } from '@/types/gameplay';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  getVehicleWeaponArcs,
  isPrimaryTurretLocked,
  isSecondaryTurretLocked,
} from '@/utils/gameplay/vehicleFiringArc';
import { type IWeaponMountFacingProfile } from '@/utils/gameplay/weaponMountFiringArc';

function effectiveVehicleArcOverride(
  unit: IUnitGameState,
  weapon: IWeapon,
): Pick<IWeaponMountFacingProfile, 'mountingArc' | 'mountingArcs'> | undefined {
  const isTurretMount =
    weapon.vehicleIsTurretMounted === true ||
    weapon.vehicleMountLocation === VehicleLocation.TURRET ||
    weapon.vehicleMountLocation === VehicleLocation.TURRET_2;

  if (isTurretMount) {
    if (unit.combatState?.kind !== 'vehicle') return undefined;
    const vehicle = unit.combatState.state;
    const isSecondary =
      weapon.vehicleMountLocation === VehicleLocation.TURRET_2;
    const turretLocked = isSecondary
      ? isSecondaryTurretLocked(vehicle)
      : isPrimaryTurretLocked(vehicle) || vehicle.motive.turretLocked === true;

    if (turretLocked) {
      const arcs = getVehicleWeaponArcs({
        mountLocation: weapon.vehicleMountLocation ?? VehicleLocation.TURRET,
        isTurretMounted: true,
        isSponsonMounted: false,
        turretType: vehicle.turretType ?? TurretType.SINGLE,
        turretLocked: true,
        isSecondary,
        secondaryTurretType: TurretType.SINGLE,
        secondaryTurretLocked: true,
      });
      return {
        mountingArc: arcs.length === 1 ? arcs[0] : undefined,
        mountingArcs: arcs,
      };
    }

    if (
      weapon.mountingArcs === undefined &&
      weapon.mountingArc === undefined &&
      vehicle.turretType !== undefined
    ) {
      const arcs = getVehicleWeaponArcs({
        mountLocation: weapon.vehicleMountLocation ?? VehicleLocation.TURRET,
        isTurretMounted: true,
        isSponsonMounted: false,
        turretType: vehicle.turretType,
        turretLocked: false,
        isSecondary,
        secondaryTurretType:
          isSecondary && vehicle.turretType === TurretType.DUAL
            ? TurretType.SINGLE
            : undefined,
        secondaryTurretLocked: false,
      });
      return {
        mountingArc: arcs.length === 1 ? arcs[0] : undefined,
        mountingArcs: arcs,
      };
    }

    return undefined;
  }

  if (
    weapon.vehicleMountLocation !== undefined &&
    weapon.mountingArcs === undefined &&
    weapon.mountingArc === undefined
  ) {
    const arcs = getVehicleWeaponArcs({
      mountLocation: weapon.vehicleMountLocation,
      isTurretMounted: false,
      isSponsonMounted: false,
      turretLocked: false,
    });
    return {
      mountingArc: arcs.length === 1 ? arcs[0] : undefined,
      mountingArcs: arcs,
    };
  }

  return undefined;
}

/** Inventory mount locations take precedence over the unit's fallback map. */
export function effectiveWeaponLocation(
  unit: Pick<IUnitGameState, 'weaponLocationById'> | undefined,
  weapon: Pick<IWeapon, 'id' | 'location'>,
): string | undefined {
  return weapon.location ?? unit?.weaponLocationById?.[weapon.id];
}

export function effectiveWeaponMountArcProfile(
  unit: IUnitGameState,
  weapon: IWeapon,
): IWeaponMountFacingProfile {
  const effectiveLocation = effectiveWeaponLocation(unit, weapon);
  const vehicleArcOverride = effectiveVehicleArcOverride(unit, weapon);
  return {
    id: weapon.id,
    name: weapon.name,
    mountingArc: vehicleArcOverride
      ? vehicleArcOverride.mountingArc
      : weapon.mountingArc,
    mountingArcs: vehicleArcOverride
      ? vehicleArcOverride.mountingArcs
      : weapon.mountingArcs,
    location: effectiveLocation,
    vehicleMountLocation: weapon.vehicleMountLocation,
    vehicleIsTurretMounted: weapon.vehicleIsTurretMounted,
  };
}

export function applyLiveVehicleMountArcsToWeapons(
  unit: IUnitGameState,
  weapons: readonly IWeapon[],
): readonly IWeapon[] {
  if (unit.combatState?.kind !== 'vehicle' || weapons.length === 0) {
    return weapons;
  }
  let changed = false;
  const projected = weapons.map((weapon) => {
    const override = effectiveVehicleArcOverride(unit, weapon);
    if (!override) return weapon;
    changed = true;
    const { mountingArc: _prevArc, mountingArcs: _prevArcs, ...rest } = weapon;
    return {
      ...rest,
      ...(override.mountingArc !== undefined
        ? { mountingArc: override.mountingArc }
        : {}),
      ...(override.mountingArcs !== undefined
        ? { mountingArcs: override.mountingArcs }
        : {}),
    };
  });
  return changed ? projected : weapons;
}
