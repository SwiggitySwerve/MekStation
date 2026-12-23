/**
 * Pure BLK header input validation for native aerospace/capital source mass.
 *
 * Guards required and enum/range-constrained BLK fields before delegating to
 * `sourceChassis`, preventing silent zero or default fallbacks on malformed or
 * incomplete inputs.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `Aero.java:106-109, 437-439` (cockpit codes `0..3`, design types `0..1`)
 * - `Jumpship.java:89-93` (K-F drive core codes `0..4`)
 * - `BLKAeroSpaceFighterFile.java:73-135`, `BLKConvFighterFile.java:71-125`
 * - `BLKSmallCraftFile.java:72-155`, `BLKDropshipFile.java:100-165`
 * - `BLKJumpshipFile.java:118-195`, `BLKWarshipFile.java:123-215`, `BLKSpaceStationFile.java:116-195`
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { readBlkFieldLines } from '@/services/conversion/blkConstructionFields';
import { parseJavaInt } from '@/services/conversion/BlkParserService.helpers';
import { isValidWeight } from '@/utils/physical/weightUtils';

import type { AerospaceChassisFamily } from './sourceFamily';

function isNonNegativeInt(value: number | undefined): boolean {
  return value !== undefined && Number.isInteger(value) && value >= 0;
}

/**
 * Validate required/sensitive BLK header fields for `sourceChassis`.
 * Returns an explicit diagnostic reason string on invalid input, or `undefined` if valid.
 */
export function validateAerospaceChassisInputs(
  document: IBlkDocument,
  family: AerospaceChassisFamily,
): string | undefined {
  if (!Number.isFinite(document.year)) {
    return `Invalid year: ${document.year}`;
  }
  if (
    document.originalBuildYear !== undefined &&
    !Number.isFinite(document.originalBuildYear)
  ) {
    return `Invalid originalBuildYear: ${document.originalBuildYear}`;
  }
  if (document.fuel === undefined || !isValidWeight(document.fuel)) {
    return `Missing or invalid fuel for ${document.unitType}`;
  }
  if (!isNonNegativeInt(document.heatsinks)) {
    return `Missing or invalid heatsinks for ${document.unitType}`;
  }
  if (
    family !== 'jumpShip' &&
    family !== 'spaceStation' &&
    !isNonNegativeInt(document.safeThrust)
  ) {
    return `Missing or invalid SafeThrust for ${document.unitType}`;
  }

  if (family === 'aerospaceFighter') {
    const cockpit = document.cockpitType ?? 0;
    if (!Number.isInteger(cockpit) || cockpit < 0 || cockpit > 3) {
      return `Unsupported AeroSpaceFighter cockpit_type: ${document.cockpitType}`;
    }
    return undefined;
  }

  if (family === 'conventionalFighter') {
    return undefined;
  }

  if (!isNonNegativeInt(document.structuralIntegrity)) {
    return `Missing or invalid structural_integrity for ${document.unitType}`;
  }

  if (family === 'smallCraft' || family === 'dropShip') {
    if (!document.motionType || !document.motionType.trim()) {
      return `Missing motion_type for ${document.unitType}`;
    }
    if (
      document.designType !== undefined &&
      document.designType !== 0 &&
      document.designType !== 1
    ) {
      return `Invalid designType for ${document.unitType}: ${document.designType}`;
    }
    if (family === 'dropShip') {
      if (!isNonNegativeInt(document.lifeBoat)) {
        return 'Missing or invalid life_boat for Dropship';
      }
      if (!isNonNegativeInt(document.escapePod)) {
        return 'Missing or invalid escape_pod for Dropship';
      }
    } else {
      if (
        document.lifeBoat !== undefined &&
        !isNonNegativeInt(document.lifeBoat)
      ) {
        return `Invalid life_boat for SmallCraft: ${document.lifeBoat}`;
      }
      if (
        document.escapePod !== undefined &&
        !isNonNegativeInt(document.escapePod)
      ) {
        return `Invalid escape_pod for SmallCraft: ${document.escapePod}`;
      }
    }
    return undefined;
  }

  if (!isNonNegativeInt(document.lifeBoat)) {
    return `Missing or invalid life_boat for ${document.unitType}`;
  }
  if (!isNonNegativeInt(document.escapePod)) {
    return `Missing or invalid escape_pod for ${document.unitType}`;
  }

  if (family === 'warShip') {
    const rawCore = readBlkFieldLines(document.rawTags, 'kf_core')[0];
    if (rawCore !== undefined) {
      const core = parseJavaInt(rawCore);
      if (core === undefined || core < 0 || core > 4) {
        return `Invalid kf_core tag on Warship: ${rawCore}`;
      }
    }
    const rawRange = readBlkFieldLines(document.rawTags, 'jump_range')[0];
    if (rawRange !== undefined) {
      const range = parseJavaInt(rawRange);
      if (range === undefined || range < 0) {
        return `Invalid jump_range tag on Warship: ${rawRange}`;
      }
    }
  }

  const rawSail = readBlkFieldLines(document.rawTags, 'sail')[0];
  if (rawSail !== undefined && parseJavaInt(rawSail) === undefined) {
    return `Invalid sail tag on ${document.unitType}: ${rawSail}`;
  }

  for (const line of readBlkFieldLines(document.rawTags, 'grav_decks')) {
    for (const token of line.trim().split(/\s+/)) {
      const diameter = parseJavaInt(token);
      if (diameter === undefined || diameter <= 0) {
        return (
          'Invalid grav_decks diameter on ' + document.unitType + ': ' + token
        );
      }
    }
  }

  for (const key of [
    'grav_deck',
    'grav_deck_large',
    'grav_deck_huge',
  ] as const) {
    const rawCount = readBlkFieldLines(document.rawTags, key)[0];
    if (rawCount !== undefined) {
      const count = parseJavaInt(rawCount);
      if (count === undefined || count < 0) {
        return `Invalid ${key} count on ${document.unitType}: ${rawCount}`;
      }
    }
  }

  return undefined;
}
