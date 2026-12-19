/** The shape test for the fittings a weapon mount depicts. The catalog and
 * the battle gate share it, so a list one accepts the other can read.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/tactical-map-interface/spec.md
 */
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { normalizeWeaponKey } from '@/utils/effects/weaponEffectMap';

import type { IMountTrial } from './pack';

export type Depicted = NonNullable<IMountTrial['depicted']>;

/** A depicted item names its family, a real location and an item whose
 * name normalizes to a key. */
function isDepictedItem(value: unknown): value is Depicted[number] {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const { family, name, location } = value as Record<string, unknown>;
  return (
    typeof family === 'string' &&
    typeof name === 'string' &&
    typeof location === 'string' &&
    !!mapMechLocation(location) &&
    normalizeWeaponKey(name) !== ''
  );
}

/** Whether a manifest's `depicted` value is a well-formed list. */
export function isDepictedList(value: unknown): value is Depicted {
  return Array.isArray(value) && value.every(isDepictedItem);
}
