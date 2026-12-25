/**
 * Gear that lets a vehicle into water, and the sealing that water and vacuum
 * both ask for (MegaMek 48fcb2f64 Tank.java:811-900,
 * EnvironmentalSealingRules.java).
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IMovementWaterCapability } from '@/types/gameplay/HexGridInterfaces';

import {
  booleanField,
  mountsGear,
  recordField,
  stringField,
} from './CompendiumAdapter.fields';
import { isVehicleDefinition } from './CompendiumAdapter.vehicle';

export function isSealed(unitData: object): boolean {
  return mountsGear(unitData, 'environmentalseal');
}

/** Whether the unit has an engine that burns air, or none at all. */
export function engineNeedsAir(unitData: object): boolean {
  const { engine } = unitData as Record<string, unknown>;
  return /^(ice|steam|none)$|combustion/i.test(
    stringField(recordField(engine), 'type') ?? '',
  );
}

const isVehicle = (unitData: object) =>
  isVehicleDefinition(unitData as IFullUnit);

/**
 * A vehicle that floats. The amphibious chassis of a support vehicle is other
 * gear, which MegaMek gives no effect on movement.
 */
export function isFullyAmphibious(unitData: object): boolean {
  return (
    booleanField(
      unitData as Record<string, unknown>,
      'isAmphibious',
      'amphibious',
      'fullyAmphibious',
      'isFullyAmphibious',
    ) ||
    (isVehicle(unitData) && mountsGear(unitData, 'fullyamphibious'))
  );
}

/** What the unit brings for water; undefined for nothing. */
export function waterCapabilityFromUnitData(
  unitData: Record<string, unknown>,
): IMovementWaterCapability | undefined {
  const vehicle = isVehicle(unitData);
  const frogmanSpecialist = booleanField(
    unitData,
    'frogman',
    'hasFrogman',
    'isFrogman',
    'frogmanSpecialist',
  );
  const sealedDrive =
    vehicle && isSealed(unitData) && !engineNeedsAir(unitData);
  const waterCapability: IMovementWaterCapability = {
    fullyAmphibious: isFullyAmphibious(unitData),
    limitedAmphibious:
      booleanField(unitData, 'limitedAmphibious', 'isLimitedAmphibious') ||
      (vehicle && mountsGear(unitData, 'limitedamphibious')),
    flotationHull:
      booleanField(unitData, 'hasFlotationHull', 'flotationHull') ||
      (vehicle && mountsGear(unitData, 'flotationhull')),
    ...(sealedDrive ? { sealedDrive } : {}),
    ...(frogmanSpecialist ? { frogmanSpecialist } : {}),
  };
  return Object.values(waterCapability).includes(true)
    ? waterCapability
    : undefined;
}
