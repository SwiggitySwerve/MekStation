/**
 * Low-level pure normalization and BattleMech-family unit-type token
 * predicates shared by compendium unit-identity adapters and gameplay
 * movement PSR rules.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` references
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `megamek/src/megamek/common/units/QuadMek.java:53,631`
 * - `megamek/src/megamek/common/units/QuadVee.java:58,575-577`
 * - `megamek/src/megamek/common/units/TripodMek.java:111-113`
 */

const MEK_UNIT_TYPES = new Set([
  'battlemech',
  'battlemek',
  'mech',
  'mek',
  'omnimech',
  'omnimek',
  'industrialmech',
  'industrialmek',
]);

const SUPERHEAVY_MEK_UNIT_TYPE_KEYS: ReadonlySet<string> = new Set([
  'superheavymek',
  'superheavymech',
  'superheavybattlemech',
  'superheavybattlemek',
  'superheavytripod',
]);

/** These explicit superheavy names affect stacking and cover only. */
export function isSuperHeavyMekUnitType(key: string): boolean {
  return SUPERHEAVY_MEK_UNIT_TYPE_KEYS.has(key);
}

export function normalizedKey(value: unknown): string {
  return typeof value === 'string'
    ? value.toLowerCase().replace(/[^a-z0-9]+/g, '')
    : '';
}

export function isMekUnitType(unitType: string): boolean {
  return MEK_UNIT_TYPES.has(unitType);
}

export function isLamUnitType(unitType: string): boolean {
  return (
    unitType === 'lam' ||
    unitType === 'landairmek' ||
    unitType === 'landairmech'
  );
}

export function isQuadVeeUnitType(unitType: string): boolean {
  return unitType === 'quadvee';
}

export function isQuadMekStandUpUnitType(unitType: string): boolean {
  switch (unitType) {
    case 'quad':
    case 'quadmech':
    case 'quadmek':
    case 'quadomnimech':
    case 'quadomnimek':
      return true;
    default:
      return false;
  }
}

/**
 * Single owner for detecting Tripod BattleMech unit-type/configuration tokens
 * (MegaMek 48fcb2f64 `TripodMek.java:111-113`).
 */
export function isTripodMekUnitType(unitType: string): boolean {
  switch (unitType) {
    case 'tripod':
    case 'tripodmech':
    case 'tripodmek':
    case 'tripodomnimech':
    case 'tripodomnimek':
      return true;
    default:
      return false;
  }
}

/**
 * Single owner for the union of normalized BattleMech-family unit-type keys
 * (Biped/Standard/Omni/Industrial Mek, LAM, QuadVee, QuadMek, TripodMek).
 */
export function isMekFamilyUnitTypeKey(key: string): boolean {
  return (
    isMekUnitType(key) ||
    isLamUnitType(key) ||
    isQuadVeeUnitType(key) ||
    isQuadMekStandUpUnitType(key) ||
    isTripodMekUnitType(key)
  );
}

/** Legacy units with no type were BattleMechs. */
export function isBattleMechLikeUnitType(
  unitType: string | undefined,
): boolean {
  if (unitType === undefined) return true;
  return isMekFamilyUnitTypeKey(normalizedKey(unitType));
}
