/**
 * The BLK loader installs armor by location. Keep the material codes and
 * per-location ratings identical in the native BV and catalog projections.
 * MegaMek 48fcb2f64 BLKFile.java:484-500, BLKTankFile.java:305-313,
 * BLKVTOLFile.java:154-159 and BVCalculator.java:367-434.
 */
import type { IVehicleArmorSource } from '@/types/unit/VehicleInterfaces';

import {
  getJavaArmorTechProgression,
  JAVA_PATCHWORK_ARMOR_CODE,
} from '@/types/construction/ArmorType';
import {
  isSupportBarArmorCode,
  isSupportBarRating,
} from '@/types/construction/SupportArmorCodes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { SupportPatchworkLocationArmor } from './supportPatchworkArmor';

import { getSupportArmorBarRating } from './armor';

interface NativePatchworkSource extends Pick<
  IVehicleArmorSource,
  'armorSourceError'
> {
  readonly unitType: UnitType;
  readonly patchworkArmors?: readonly SupportPatchworkLocationArmor[];
  readonly patchworkArmorError?: string;
  readonly armorTypeByLocation?: Readonly<Record<string, string | number>>;
}

function fail(reason: string): never {
  throw new Error('Invalid patchwork armor: ' + reason);
}

export function projectNativeVehiclePatchwork(
  source: NativePatchworkSource,
  locations: readonly string[],
): {
  readonly armorTypeByLocation: Record<string, number>;
  readonly barRatingByLocation?: Record<string, number>;
} {
  if (source.armorSourceError) fail(source.armorSourceError);
  if (source.patchworkArmorError) fail(source.patchworkArmorError);
  const support = source.unitType === UnitType.SUPPORT_VEHICLE;
  const materials = new Map(
    source.patchworkArmors?.map((spec) => [spec.location, spec]),
  );
  const armorTypeByLocation: Record<string, number> = {};
  const barRatingByLocation: Record<string, number> = {};
  for (const location of locations) {
    const spec = materials.get(location);
    const code = support
      ? spec?.armorCode
      : source.armorTypeByLocation?.[location];
    if (
      typeof code !== 'number' ||
      !Number.isInteger(code) ||
      code < 0 ||
      code === JAVA_PATCHWORK_ARMOR_CODE ||
      (!isSupportBarArmorCode(code) &&
        getJavaArmorTechProgression(code, spec?.clan ?? false) === undefined)
    ) {
      fail(`missing or unsupported armor type ${String(code)} at ${location}`);
    }
    armorTypeByLocation[location] = code;
    if (support) {
      const rating = spec?.barRating ?? getSupportArmorBarRating(code);
      if (!isSupportBarRating(rating))
        fail(`invalid BAR rating ${rating} at ${location}`);
      barRatingByLocation[location] = rating;
    }
  }
  if (!locations.length) fail('missing installed locations');
  return { armorTypeByLocation, ...(support ? { barRatingByLocation } : {}) };
}
