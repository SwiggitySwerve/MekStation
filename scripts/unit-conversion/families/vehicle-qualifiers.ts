/**
 * The vehicle facts that a file states itself; nothing is derived from a
 * construction default. Citations: ../VEHICLE_QUALIFIERS_RULES.md.
 */
import type { JsonObject, JsonValue } from '../json';
import type { BlkTags } from '../source';

import {
  TECH_RATINGS,
  getText,
  readInteger,
  readNumber,
  sourceQualifiers,
} from '../blk-fields';
import { Float } from '../json';
import { strip } from '../python-values';

// Their loaders never read the block (BLKVTOLFile, BLKSupportTankFile).
const CONTROL_SYSTEMS_IGNORED: ReadonlySet<string | undefined> = new Set([
  'VTOL',
  'SupportTank',
]);

const TON_BLOCKS = [
  'baseChassisTurretWeight',
  'baseChassisTurret2Weight',
  'baseChassisSponsonPintleWeight',
  'baseChassisFireConWeight',
  'fuel',
] as const;

const WHOLE_NUMBER_BLOCKS: readonly (readonly [
  block: string,
  field: string,
])[] = [...TECH_RATINGS, ['internal_type', 'internalType']];

/** The unit types that the support vehicle loaders read. */
export const SUPPORT_UNIT_TYPES: ReadonlySet<string | undefined> = new Set([
  'SupportTank',
  'LargeSupportTank',
  'SupportVTOL',
]);

// BLKTankFile.java:135-137; the support loaders never read the seats. BLKVTOLFile
// skips them too, but BLKFile.java:1302-1304 writes them for a VTOL.
function extraCrewSeats(tags: BlkTags): number | undefined {
  if (
    !tags.has('extra_seats') ||
    SUPPORT_UNIT_TYPES.has(getText(tags, 'UnitType'))
  )
    return undefined;
  return readInteger(tags, 'extra_seats') || undefined;
}

/** The block is read without regard to case (BLKTankFile.java:268-270). */
function hasNoControlSystems(tags: BlkTags): boolean {
  if (CONTROL_SYSTEMS_IGNORED.has(getText(tags, 'UnitType'))) return false;
  return [...tags.keys()].some(
    (name) => name.toLowerCase() === 'hasnocontrolsystems',
  );
}

export function vehicleQualifiers(tags: BlkTags): JsonObject {
  // Evaluated first, so its errors are reported before those of the numbers.
  const shared = sourceQualifiers(tags);
  const numbers: Record<string, JsonValue> = {};
  for (const block of TON_BLOCKS)
    if (tags.has(block)) numbers[block] = new Float(readNumber(tags, block));
  for (const [block, field] of WHOLE_NUMBER_BLOCKS)
    if (tags.has(block)) numbers[field] = readInteger(tags, block);
  const fuelType = tags.get('fuelType');
  return {
    isOmni: shared.isOmni,
    // Presence alone decides these two, whatever the block holds.
    isTrailer: tags.has('trailer') ? true : undefined,
    hasNoControlSystems: hasNoControlSystems(tags) ? true : undefined,
    extraCrewSeats: extraCrewSeats(tags),
    clanEngine: shared.clanEngine,
    ...numbers,
    fuelType: fuelType === undefined ? undefined : strip(String(fuelType)),
    transporters: shared.transporters,
  };
}
