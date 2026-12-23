import {
  isLamUnitType,
  isMekFamilyUnitTypeKey,
  isMekUnitType,
  isQuadMekStandUpUnitType,
  isQuadVeeUnitType,
  isTripodMekUnitType,
} from '@/utils/unit/mekUnitTypeTokens';

import {
  booleanField,
  normalizedKey,
  normalizedStringFields,
  numberField,
  recordField,
  stringField,
} from './CompendiumAdapter.fields';

export {
  isLamUnitType,
  isMekUnitType,
  isQuadMekStandUpUnitType,
  isQuadVeeUnitType,
  isTripodMekUnitType,
};

const UNIT_TYPE_IDENTITY_FIELDS = [
  'unitType',
  'blkUnitType',
  'rawUnitType',
  'sourceUnitType',
  'megamekUnitType',
  'entityType',
  'configuration',
  'mechConfiguration',
  'mekConfiguration',
  'chassisConfiguration',
  'chassisType',
] as const;

export function normalizedUnitTypeKeys(
  unitData: Record<string, unknown>,
): readonly string[] {
  const movement = recordField(unitData.movement);
  return Array.from(
    new Set([
      ...normalizedStringFields(unitData, ...UNIT_TYPE_IDENTITY_FIELDS),
      ...normalizedStringFields(movement, ...UNIT_TYPE_IDENTITY_FIELDS),
    ]),
  );
}

/** Legacy represented entities use enum keys or movement descriptors with
 * an explicit allocation. Native contract discriminants take precedence. */
export function isRepresentedUnitType(unitType: string): boolean {
  const key = normalizedKey(unitType);
  return (
    isMekFamilyUnitTypeKey(key) ||
    isVtolUnitType(key) ||
    isLargeTankUnitType(key) ||
    isConventionalInfantryUnitType(key) ||
    ['VEHICLE', 'BATTLE_ARMOR', 'PROTOMECH'].includes(unitType)
  );
}

export function isLargeTankUnitType(key: string): boolean {
  return key === 'superheavytank' || key === 'largesupporttank';
}

export type MekChassisIdentity =
  | 'biped'
  | 'quad'
  | 'quadvee'
  | 'tripod'
  | 'lam';

function primaryUnitTypeKey(unitData: Record<string, unknown>): string {
  return normalizedKey(
    stringField(
      unitData,
      'unitType',
      'blkUnitType',
      'rawUnitType',
      'sourceUnitType',
      'megamekUnitType',
      'entityType',
    ),
  );
}

/**
 * Single typed owner for definitive BattleMech chassis identity from unit
 * definition data (pinned MegaMek `48fcb2f64`: `QuadMek.java:53,631`,
 * `QuadVee.java:58,575-577`, `TripodMek.java:111-113`).
 *
 * Returns `undefined` for non-Mek families (Vehicle, Aerospace, BattleArmor
 * including `chassisType: 'QUAD'`, Infantry, ProtoMech including `isQuad: true`)
 * and for minimal synthetic records lacking both a Mek `unitType` and explicit
 * Mek chassis tokens.
 */
export function mekChassisIdentityFromUnitData(
  unitData: Record<string, unknown>,
): MekChassisIdentity | undefined {
  const primaryType = primaryUnitTypeKey(unitData);
  if (primaryType.length > 0 && !isMekFamilyUnitTypeKey(primaryType)) {
    return undefined;
  }

  const keys = normalizedUnitTypeKeys(unitData);
  if (booleanField(unitData, 'isQuadVee') || keys.some(isQuadVeeUnitType)) {
    return 'quadvee';
  }
  if (
    booleanField(unitData, 'isTripod', 'isTripodMek') ||
    keys.some(isTripodMekUnitType)
  ) {
    return 'tripod';
  }
  if (keys.some(isLamUnitType)) {
    return 'lam';
  }
  if (
    booleanField(unitData, 'isQuad', 'isQuadMek') ||
    keys.some(isQuadMekStandUpUnitType)
  ) {
    return 'quad';
  }
  return primaryType.length > 0 ? 'biped' : undefined;
}

/**
 * True only for inherent non-converting QuadMeks (`QuadMek`, not `QuadVee`,
 * not Quad ProtoMech, not Quad BattleArmor). QuadVees have a moving conversion
 * state (`CONV_MODE_MEK` / `CONV_MODE_VEHICLE`) guarded via `unitHeightProfile`
 * and runtime conversion state instead of an unguarded inherent `isQuad` flag.
 */
export function isQuadMekUnitData(unitData: Record<string, unknown>): boolean {
  return mekChassisIdentityFromUnitData(unitData) === 'quad';
}

export function isQuadVeeUnitData(unitData: Record<string, unknown>): boolean {
  return mekChassisIdentityFromUnitData(unitData) === 'quadvee';
}

/**
 * Single owner for determining whether a unit definition represents a Tripod
 * BattleMech (configuration/unit-type metadata or explicit `isTripod` flag).
 */
export function isTripodUnitData(unitData: Record<string, unknown>): boolean {
  return mekChassisIdentityFromUnitData(unitData) === 'tripod';
}

export function isConventionalInfantryUnitType(unitType: string): boolean {
  return unitType === 'infantry' || unitType === 'conventionalinfantry';
}

export function isVtolUnitType(unitType: string): boolean {
  return unitType === 'vtol' || unitType === 'supportvtol';
}

export function isSmallCraftUnitType(unitType: string): boolean {
  return unitType === 'smallcraft' || unitType === 'smallcrafts';
}

export function isDropshipUnitType(unitType: string): boolean {
  return unitType === 'dropship' || unitType === 'dropships';
}

export function isSuperHeavyRepresentedUnit(
  unitData: Record<string, unknown>,
): boolean {
  const tonnage = numberField(unitData, 'tonnage', 'mass');
  const weightClass = normalizedKey(
    stringField(unitData, 'weightClass', 'weight_class'),
  );
  return (
    booleanField(unitData, 'isSuperheavy', 'isSuperHeavy', 'superheavy') ||
    weightClass === 'superheavy' ||
    (tonnage !== undefined && tonnage > 100)
  );
}

export function isSuperHeavyVtolRepresentedUnit(
  unitData: Record<string, unknown>,
): boolean {
  const tonnage = numberField(unitData, 'tonnage', 'mass');
  const weightClass = normalizedKey(
    stringField(unitData, 'weightClass', 'weight_class'),
  );
  return (
    booleanField(unitData, 'isSuperheavy', 'isSuperHeavy', 'superheavy') ||
    weightClass === 'superheavy' ||
    (tonnage !== undefined && tonnage > 30)
  );
}

export function isAirborneRepresentedUnit(
  unitData: Record<string, unknown>,
): boolean {
  const movement = recordField(unitData.movement);
  const combatState = recordField(unitData.combatState);
  const aerospaceState = recordField(unitData.aerospaceState);
  const altitude =
    numberField(unitData, 'altitude') ??
    numberField(movement, 'altitude') ??
    numberField(combatState, 'altitude') ??
    numberField(aerospaceState, 'altitude');

  return (
    booleanField(unitData, 'isAirborne', 'airborne') ||
    booleanField(movement, 'isAirborne', 'airborne') ||
    booleanField(combatState, 'isAirborne', 'airborne') ||
    booleanField(aerospaceState, 'isAirborne', 'airborne') ||
    (altitude !== undefined && altitude > 0)
  );
}

export function aerospaceShapeFromUnitData(
  unitData: Record<string, unknown>,
): 'aerodyne' | 'spheroid' | undefined {
  const movement = recordField(unitData.movement);
  const shapeKeys = [
    ...normalizedStringFields(
      unitData,
      'motionType',
      'configuration',
      'aerospaceMotionType',
      'shape',
      'aeroShape',
    ),
    ...normalizedStringFields(
      movement,
      'motionType',
      'configuration',
      'aerospaceMotionType',
      'shape',
      'aeroShape',
    ),
  ];
  if (shapeKeys.some((key) => key.includes('spheroid'))) {
    return 'spheroid';
  }
  if (shapeKeys.some((key) => key.includes('aerodyne'))) {
    return 'aerodyne';
  }
  return undefined;
}
