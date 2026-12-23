/**
 * Armor of a BLK vehicle: the location layout and patchwork armor.
 *
 * The layout is the app's `resolveBlkVehicleArmor`. Patchwork armor follows
 * BLKTankFile.setupArmorTypeAndTechLevel and BLKFile.loadSVArmor.
 */
import { resolveBlkVehicleArmor } from '@/services/conversion/blkVehicleArmorLayout';

import type { JsonObject } from '../json';
import type { BlkTags } from '../source';

import { parseSourceInteger, readInteger } from '../blk-fields';
import { SourceError } from '../python-values';
import { BAR_ARMOR_CODES, blkArmorType } from '../tables';

/** Longer than any layout, so every accepted length is found below it. */
const LENGTHS_TO_TRY = 10;

/** The error text of a refused armor array; the lengths are the ones the app accepts. */
function layoutError(
  unitType: string,
  motionType: string | undefined,
  tonnage: number,
  length: number,
): SourceError {
  const accepted = Array.from(
    { length: LENGTHS_TO_TRY },
    (_, count) => count,
  ).filter((count) =>
    resolveBlkVehicleArmor(
      unitType,
      motionType,
      tonnage,
      new Array<number>(count).fill(0),
    ),
  );
  if (accepted.length === 0)
    return new SourceError(`Unsupported BLK vehicle armor layout: ${unitType}`);
  return new SourceError(
    `Incorrect armor array length for ${unitType}: ${length} (expected ${accepted[0]}..${accepted.at(-1)})`,
  );
}

/** Armor points by location, in the order of the unit's layout; `file` starts the error text. */
export function vehicleArmor(
  file: string,
  unitType: string,
  motionType: string | undefined,
  tonnage: number,
  armor: readonly number[],
): Readonly<Record<string, number>> {
  // MekFileParser.java:233 loads a Hydrofoil through BLKTankFile, as a Tank.
  const layoutType = unitType === 'Hydrofoil' ? 'Tank' : unitType;
  const byLocation = resolveBlkVehicleArmor(
    layoutType,
    motionType,
    tonnage,
    armor,
  );
  if (byLocation)
    return Object.fromEntries(
      Object.entries(byLocation).map(([name, points]) => [
        // The app spells `Front Right` what the catalog spells `FRONT_RIGHT`.
        name.toUpperCase().replaceAll(' ', '_'),
        points,
      ]),
    );
  const error = layoutError(layoutType, motionType, tonnage, armor.length);
  throw new SourceError(`${file}: ${error.message}`);
}

/** The block prefix of a location; a tank with two turrets names them rear and front. */
function blockName(location: string, twoTurrets: boolean): string {
  if (twoTurrets && location === 'TURRET') return 'Rear Turret';
  if (twoTurrets && location === 'TURRET_2') return 'Front Turret';
  return location
    .split('_')
    .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
    .join(' ');
}

/** The armor code and, on a support vehicle, the BAR rating of every location. */
export function patchworkArmorFields(
  tags: BlkTags,
  locations: readonly string[],
  support: boolean,
): JsonObject {
  const twoTurrets = locations.includes('TURRET_2');
  const types: Record<string, number> = {};
  const bars: Record<string, number> = {};
  for (const location of locations) {
    const name = blockName(location, twoTurrets);
    if (support && tags.has(`${name}_barrating`)) {
      const rating = readInteger(tags, `${name}_barrating`);
      const code = BAR_ARMOR_CODES[rating - 2];
      if (code === undefined)
        throw new SourceError(`Invalid patchwork BAR: ${rating}`);
      types[location] = code;
      bars[location] = rating;
      continue;
    }
    const block = `${name}_armor_type`;
    // BLKTankFile.java:306-307 requires a type for every installed location.
    const value = tags.get(block);
    if (value === undefined)
      throw new SourceError(
        `Missing patchwork armor type for ${name}: <${block}>`,
      );
    const code = parseSourceInteger(block, value);
    blkArmorType(code);
    types[location] = code;
    if (support) bars[location] = 10;
  }
  return {
    typeByLocation: types,
    barRatingByLocation: Object.keys(bars).length > 0 ? bars : undefined,
  };
}
