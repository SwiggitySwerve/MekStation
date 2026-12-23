import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import {
  getStructurePoints,
  STRUCTURE_POINTS_TABLE,
} from '@/types/construction/InternalStructureType';
import { getLocationsForConfig } from '@/types/construction/MechConfigurationSystem';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { defaultFrankenTonnage } from '../structureCalculations';

/** Maximum head armor for standard and ultralight BattleMechs (`TestMek.java:686`). */
export const MAX_HEAD_ARMOR = 9;

/** Maximum head armor for superheavy BattleMechs (`weight > 100`, `TestMek.java:687`, `Mek.java:7167-7169`). */
export const SUPERHEAVY_MAX_HEAD_ARMOR = 12;

export interface IBattleMechArmorLimitOptions {
  readonly configuration?: MechConfiguration;
  readonly frankenStructure?: Pick<ISerializedStructure, 'locationTonnage'>;
}

const QUAD_NATIVE_KEY_BY_ALIAS: Readonly<Record<string, string>> = {
  FRONT_RIGHT_LEG: 'RIGHT_ARM',
  FRONT_LEFT_LEG: 'LEFT_ARM',
  REAR_RIGHT_LEG: 'RIGHT_LEG',
  REAR_LEFT_LEG: 'LEFT_LEG',
};

const QUAD_CONFIGURATIONS = new Set<MechConfiguration>([
  MechConfiguration.QUAD,
  MechConfiguration.QUADVEE,
]);

function normalizeArmorLocationKey(location: string): string {
  const token = location.toLowerCase().replace(/[^a-z]/g, '');
  if (token === 'hd' || token === 'head') return 'HEAD';
  if (token === 'ct' || token === 'centertorso') return 'CENTER_TORSO';
  if (token === 'lt' || token === 'lefttorso') return 'LEFT_TORSO';
  if (token === 'rt' || token === 'righttorso') return 'RIGHT_TORSO';
  if (token === 'la' || token === 'leftarm') return 'LEFT_ARM';
  if (token === 'ra' || token === 'rightarm') return 'RIGHT_ARM';
  if (token === 'll' || token === 'leftleg') return 'LEFT_LEG';
  if (token === 'rl' || token === 'rightleg') return 'RIGHT_LEG';
  if (token === 'cl' || token === 'centerleg') return 'CENTER_LEG';
  if (token === 'fll' || token === 'frontleftleg') return 'FRONT_LEFT_LEG';
  if (token === 'frl' || token === 'frontrightleg') return 'FRONT_RIGHT_LEG';
  if (token === 'rll' || token === 'rearleftleg') return 'REAR_LEFT_LEG';
  if (token === 'rrl' || token === 'rearrightleg') return 'REAR_RIGHT_LEG';
  return location.toUpperCase().replace(/\s+/g, '_');
}

function clampFrankenTableTonnage(donorTonnage: number): number {
  const sanitized = Math.max(10, Math.ceil(donorTonnage));
  return STRUCTURE_POINTS_TABLE[sanitized] !== undefined
    ? sanitized
    : Math.max(10, Math.min(200, Math.floor((sanitized + 4) / 5) * 5));
}

function resolveLocationStructureTonnage(
  tonnage: number,
  serializedKey: string,
  frankenStructure?: Pick<ISerializedStructure, 'locationTonnage'>,
): number {
  const locationTonnage = frankenStructure?.locationTonnage;
  if (!locationTonnage) {
    return tonnage;
  }
  const nativeAlias = QUAD_NATIVE_KEY_BY_ALIAS[serializedKey];
  const declared =
    locationTonnage[serializedKey] ??
    (nativeAlias !== undefined ? locationTonnage[nativeAlias] : undefined);
  return clampFrankenTableTonnage(
    declared === undefined ? defaultFrankenTonnage(tonnage) : declared,
  );
}

/**
 * Maximum head armor for a BattleMech (`TestMek.java:685-692`, `Mek.java:7167-7169`).
 * Standard/ultralight (`<= 100t`): 9. Superheavy (`> 100t`): 12.
 */
export function getMaxHeadArmor(tonnage: number): number {
  return tonnage > 100 ? SUPERHEAVY_MAX_HEAD_ARMOR : MAX_HEAD_ARMOR;
}

/**
 * Internal structure points for a BattleMech location, accounting for Quad/QuadVee
 * front legs (`QuadMek.java:306-315`), Tripod center legs (`TripodMek.java:263-273`),
 * and FrankenMek donor tonnages (`Mek.java:1062-1135`).
 */
export function getBattleMechLocationStructurePoints(
  tonnage: number,
  location: string,
  options?: IBattleMechArmorLimitOptions,
): number {
  const serializedKey = normalizeArmorLocationKey(location);
  const effectiveTonnage = resolveLocationStructureTonnage(
    tonnage,
    serializedKey,
    options?.frankenStructure,
  );
  const isQuad =
    options?.configuration !== undefined &&
    QUAD_CONFIGURATIONS.has(options.configuration);

  if (serializedKey === 'HEAD') {
    return getStructurePoints(effectiveTonnage, 'head');
  }
  if (serializedKey === 'CENTER_TORSO') {
    return getStructurePoints(effectiveTonnage, 'centerTorso');
  }
  if (serializedKey === 'LEFT_TORSO' || serializedKey === 'RIGHT_TORSO') {
    return getStructurePoints(effectiveTonnage, 'sideTorso');
  }
  if (
    serializedKey.includes('LEG') ||
    (isQuad && (serializedKey === 'LEFT_ARM' || serializedKey === 'RIGHT_ARM'))
  ) {
    return getStructurePoints(effectiveTonnage, 'leg');
  }
  if (serializedKey === 'LEFT_ARM' || serializedKey === 'RIGHT_ARM') {
    return getStructurePoints(effectiveTonnage, 'arm');
  }

  return getStructurePoints(effectiveTonnage, location);
}

/**
 * Maximum armor points for a single BattleMech location (`TestMek.java:684-703`).
 * Head is capped at 9 (or 12 when superheavy, `weight > 100`); all other locations
 * are capped at `2 * internalStructure` (front + rear combined for torsos).
 */
export function getMaxArmorForLocation(
  tonnage: number,
  location: string,
  options?: IBattleMechArmorLimitOptions,
): number {
  const normalizedLocation = location.toLowerCase();
  if (normalizedLocation === 'hd' || normalizedLocation.includes('head')) {
    return getMaxHeadArmor(tonnage);
  }
  const structurePoints = getBattleMechLocationStructurePoints(
    tonnage,
    location,
    options,
  );
  return structurePoints * 2;
}

export function getMaxTotalArmor(
  tonnage: number,
  configuration?: MechConfiguration,
  frankenStructure?: Pick<ISerializedStructure, 'locationTonnage'>,
): number {
  const config = configuration ?? MechConfiguration.BIPED;
  const locations = getLocationsForConfig(config);
  let total = 0;
  for (const location of locations) {
    total += getMaxArmorForLocation(tonnage, location, {
      configuration: config,
      frankenStructure,
    });
  }
  return total;
}

export function validateLocationArmor(
  tonnage: number,
  location: string,
  front: number,
  rear: number = 0,
  options?: IBattleMechArmorLimitOptions,
): { isValid: boolean; errors: string[] } {
  const errors: string[] = [];
  const maxArmor = getMaxArmorForLocation(tonnage, location, options);
  const total = front + rear;
  if (total > maxArmor) {
    errors.push(`${location} armor (${total}) exceeds maximum (${maxArmor})`);
  }
  if (front < 0) {
    errors.push(`${location} front armor cannot be negative`);
  }
  if (rear < 0) {
    errors.push(`${location} rear armor cannot be negative`);
  }
  const normalizedLocation = location.toLowerCase();
  if (normalizedLocation.includes('torso') && rear > 0) {
    // Rear armor is allowed for torso locations
  } else if (rear > 0) {
    errors.push(`${location} does not support rear armor`);
  }
  return { isValid: errors.length === 0, errors };
}
