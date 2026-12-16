/**
 * Infantry Construction Validation Rules (VAL-INF-*)
 *
 * Each exported function validates one rule group and returns a list of
 * error strings (empty = passes). Rule IDs match the spec registry.
 *
 * Rule IDs:
 *   VAL-INF-PLATOON   — platoon size 5–30
 *   VAL-INF-MOTIVE    — motive × platoon size compatibility
 *   VAL-INF-ARMOR-KIT — armor kit × motive compatibility
 *   VAL-INF-WEAPON    — primary weapon × motive legality
 *   VAL-INF-FIELD-GUN — field gun crew vs. platoon size
 *   VAL-INF-ANTI-MECH — anti-mech training × motive legality
 *
 * @spec openspec/changes/add-infantry-construction/specs/infantry-unit-system/spec.md
 */

import { STANDARD_ARTILLERY } from '@/types/equipment/ArtilleryTypes';
import {
  ANTI_MECH_ELIGIBLE_MOTIVES,
  InfantryArmorKitType,
  InfantryMotive,
  IInfantryFieldGun,
  PLATOON_DEFAULTS,
  PLATOON_MAX_TROOPERS,
  PLATOON_MIN_TROOPERS,
  SNEAK_ARMOR_KITS,
  SNEAK_ELIGIBLE_MOTIVES,
  VTOL_MAX_TROOPERS,
} from '@/types/unit/InfantryInterfaces';
import { type IInfantry } from '@/types/unit/PersonnelInterfaces';

import { getEquipmentEntry } from '../equipmentBVResolver';
import {
  deriveFieldGunCrewCount,
  findFieldGunById,
  totalFieldGunCrew,
} from './fieldGuns';
import {
  INFANTRY_BEAST_SIZE_SPECS,
  findInfantrySampleMountByName,
  parseInfantryMount,
} from './infantryMounts';
import {
  FIELD_GUN_ALLOWED_MOTIVES,
  HEAVY_WEAPON_MOTIVES,
  totalTroopers as calculateTotalTroopers,
} from './platoonComposition';

// ============================================================================
// Individual rule validators
// ============================================================================

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function getMalformedPlatoonSizeError(
  totalTroopers: number,
): string | undefined {
  if (!isWholeNumber(totalTroopers)) {
    return `[VAL-INF-PLATOON] platoon size must be a whole number, got ${String(totalTroopers)}`;
  }
  return undefined;
}

/**
 * VAL-INF-PLATOON: platoon size must be between 5 and 30 troopers.
 */
export function validatePlatoonSize(totalTroopers: number): string[] {
  const malformed = getMalformedPlatoonSizeError(totalTroopers);
  if (malformed) return [malformed];

  const errors: string[] = [];
  if (totalTroopers < PLATOON_MIN_TROOPERS) {
    errors.push(
      `[VAL-INF-PLATOON] platoon size ${totalTroopers} is below minimum ${PLATOON_MIN_TROOPERS}`,
    );
  }
  if (totalTroopers > PLATOON_MAX_TROOPERS) {
    errors.push(
      `[VAL-INF-PLATOON] platoon size ${totalTroopers} exceeds maximum ${PLATOON_MAX_TROOPERS}`,
    );
  }
  return errors;
}

/**
 * Warning companion for VAL-INF-PLATOON.
 *
 * Custom platoon sizes in the supported 1-30 construction range are allowed,
 * but the UI/validators should flag when the size diverges from the motive's
 * TechManual default.
 */
export function validatePlatoonDefaultWarning(
  motive: InfantryMotive,
  totalTrooperCount: number,
): string[] {
  if (
    !isWholeNumber(totalTrooperCount) ||
    totalTrooperCount < 1 ||
    totalTrooperCount > PLATOON_MAX_TROOPERS
  ) {
    return [];
  }

  const defaultTotal = calculateTotalTroopers(PLATOON_DEFAULTS[motive]);
  if (totalTrooperCount === defaultTotal) {
    return [];
  }

  return [
    `[VAL-INF-PLATOON] platoon size ${totalTrooperCount} differs from ${motive} default ${defaultTotal}`,
  ];
}

/**
 * VAL-INF-MOTIVE: motive-specific platoon size constraints.
 * Currently enforces the VTOL cap of 10 troopers.
 */
export function validateMotiveCompatibility(
  motive: InfantryMotive,
  totalTroopers: number,
): string[] {
  const malformed = getMalformedPlatoonSizeError(totalTroopers);
  if (malformed) return [malformed];

  const errors: string[] = [];
  if (
    motive === InfantryMotive.MECHANIZED_VTOL &&
    totalTroopers > VTOL_MAX_TROOPERS
  ) {
    errors.push(
      `[VAL-INF-MOTIVE] VTOL motive supports up to ${VTOL_MAX_TROOPERS} troopers, got ${totalTroopers}`,
    );
  }
  return errors;
}

/**
 * VAL-INF-ARMOR-KIT: armor kit must be compatible with the motive.
 * Sneak suits require Foot motive.
 */
export function validateArmorKit(
  motive: InfantryMotive,
  armorKit: InfantryArmorKitType,
): string[] {
  const errors: string[] = [];
  if (SNEAK_ARMOR_KITS.has(armorKit) && !SNEAK_ELIGIBLE_MOTIVES.has(motive)) {
    errors.push(
      `[VAL-INF-ARMOR-KIT] Sneak suits require Foot motive, got ${motive}`,
    );
  }
  return errors;
}

/**
 * VAL-INF-WEAPON: heavy primary weapons require Mechanized or Motorized motive.
 *
 * @param isPrimaryHeavy - whether the selected primary weapon is flagged isHeavy
 */
export function validatePrimaryWeapon(
  motive: InfantryMotive,
  isPrimaryHeavy: boolean,
): string[] {
  const errors: string[] = [];
  if (isPrimaryHeavy && !HEAVY_WEAPON_MOTIVES.has(motive)) {
    errors.push(
      `[VAL-INF-WEAPON] heavy primary weapon requires Mechanized or Motorized motive, got ${motive}`,
    );
  }
  return errors;
}

/**
 * VAL-INF-FIELD-GUN: field guns require Foot or Motorized motive, and crew
 * must be strictly less than platoon size (at least one trooper fires personally).
 */
export function validateFieldGuns(
  motive: InfantryMotive,
  totalTroopers: number,
  fieldGuns: readonly IInfantryFieldGun[],
): string[] {
  const errors: string[] = [];
  if (fieldGuns.length === 0) return errors;

  if (!FIELD_GUN_ALLOWED_MOTIVES.has(motive)) {
    errors.push(
      `[VAL-INF-FIELD-GUN] field guns are not allowed for ${motive} motive (Foot and Motorized only)`,
    );
  }

  for (const gun of fieldGuns) {
    const weaponId = gun.weaponId || gun.equipmentId;
    const catalogEntry = findFieldGunById(weaponId);
    if (!catalogEntry) {
      errors.push(
        `[VAL-INF-FIELD-GUN] field gun ${weaponId} is not in the approved list`,
      );
      if (!isWholeNumber(gun.crewCount) || gun.crewCount < 1) {
        errors.push(
          `[VAL-INF-FIELD-GUN] field gun ${weaponId} crew must be a positive whole number, got ${String(gun.crewCount)}`,
        );
      }
      continue;
    }

    const derivedCrew = deriveFieldGunCrewCount(weaponId);
    if (
      !isWholeNumber(gun.crewCount) ||
      gun.crewCount < 1 ||
      (derivedCrew !== undefined && gun.crewCount !== derivedCrew)
    ) {
      errors.push(
        `[VAL-INF-FIELD-GUN] field gun ${weaponId} crew must be ${derivedCrew}, got ${gun.crewCount}`,
      );
    }
  }

  const malformedPlatoonSize = getMalformedPlatoonSizeError(totalTroopers);
  if (malformedPlatoonSize) {
    errors.push(malformedPlatoonSize);
    return errors;
  }

  const crew = totalFieldGunCrew(fieldGuns);
  if (isWholeNumber(crew) && crew >= totalTroopers) {
    errors.push(
      `[VAL-INF-FIELD-GUN] field gun crew (${crew}) must be less than platoon size (${totalTroopers})`,
    );
  }
  return errors;
}

/**
 * VAL-INF-ANTI-MECH: anti-mech training is only valid for Foot, Jump,
 * and Mechanized motives. Motorized is explicitly excluded.
 */
export function validateAntiMechTraining(
  motive: InfantryMotive,
  hasAntiMechTraining: boolean,
): string[] {
  const errors: string[] = [];
  if (hasAntiMechTraining && !ANTI_MECH_ELIGIBLE_MOTIVES.has(motive)) {
    errors.push(
      `[VAL-INF-ANTI-MECH] anti-mech training requires Foot, Jump, or Mechanized motive, got ${motive}`,
    );
  }
  return errors;
}

// ============================================================================
// Rule registry
// ============================================================================

/** All VAL-INF rule IDs registered by this module. */
export const INF_VALIDATION_RULE_IDS = [
  'VAL-INF-PLATOON',
  'VAL-INF-MOTIVE',
  'VAL-INF-ARMOR-KIT',
  'VAL-INF-WEAPON',
  'VAL-INF-FIELD-GUN',
  'VAL-INF-ANTI-MECH',
] as const;

export type InfValidationRuleId = (typeof INF_VALIDATION_RULE_IDS)[number];

// ============================================================================
// Composite validator
// ============================================================================

/** Input shape for the full infantry construction validation pass. */
export interface InfantryValidationInput {
  motive: InfantryMotive;
  totalTroopers: number;
  armorKit: InfantryArmorKitType;
  /** Whether the selected primary weapon is flagged as a heavy weapon */
  isPrimaryHeavy: boolean;
  fieldGuns: readonly IInfantryFieldGun[];
  hasAntiMechTraining: boolean;
}

/** Aggregate result returned by validateInfantryConstruction. */
export interface InfantryValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Run all VAL-INF-* rules in a single pass and return the aggregated result.
 */
export function validateInfantryConstruction(
  input: InfantryValidationInput,
): InfantryValidationResult {
  const errors = Array.from(
    new Set([
      ...validatePlatoonSize(input.totalTroopers),
      ...validateMotiveCompatibility(input.motive, input.totalTroopers),
      ...validateArmorKit(input.motive, input.armorKit),
      ...validatePrimaryWeapon(input.motive, input.isPrimaryHeavy),
      ...validateFieldGuns(input.motive, input.totalTroopers, input.fieldGuns),
      ...validateAntiMechTraining(input.motive, input.hasAntiMechTraining),
    ]),
  );
  const warnings = validatePlatoonDefaultWarning(
    input.motive,
    input.totalTroopers,
  );

  return { isValid: errors.length === 0, errors, warnings };
}

/** Construction limits resolved by `validateInfantrySource`: squad size,
 * squad count, platoon strength and secondary weapons per squad
 * (`maxSecondaryWeapons`, TestInfantry.java:365-394 at MegaMek 48fcb2f64).
 * `motionType` is the BLK `motion_type` declaration, `spec` the BLK
 * specialization mask and `augment` the augmentation tokens.
 */
export interface InfantryConstructionLimits {
  readonly maxSquadSize: number;
  readonly maxSquadCount: number;
  readonly maxPlatoonStrength: number;
  readonly maxSecondaryWeapons: number;
}

export function resolveInfantryConstructionLimits(
  motionType: string,
  spec: number,
  augment: readonly string[],
): InfantryConstructionLimits {
  const mode = motionType.toLowerCase();
  const mounted = mode.startsWith('beast:');
  const vtol = /^(vtol|microcopter|microlite)$/.test(mode);
  const scuba = mode.includes('scuba');
  const alt = mode === 'microlite' || mode === 'motorized scuba';
  const motiveLimits: Record<
    string,
    readonly [number, number, number, number]
  > = {
    hover: [5, 4, 20, 2],
    submarine: [5, 4, 20, 2],
    wheeled: [6, 4, 24, 2],
    tracked: [7, 4, 28, 2],
  };
  // Squad size/count, platoon strength, secondary weapons per squad.
  const mount = mounted
    ? (parseInfantryMount(motionType) ??
      findInfantrySampleMountByName(mode.slice(6)))
    : undefined;
  const mountSpec = mount ? INFANTRY_BEAST_SIZE_SPECS[mount.size] : undefined;
  const [squad, ...limits] = mounted
    ? mount && mountSpec
      ? [
          mountSpec.troopsPerCreature === 1 ? 10 : mountSpec.troopsPerCreature,
          mount.size === 'LARGE' ? 5 : mountSpec.creaturesPerPlatoon,
          mountSpec.creaturesPerPlatoon * mountSpec.troopsPerCreature,
          mountSpec.supportWeaponsPerCreature,
        ]
      : [10, 5, 21, 0]
    : vtol
      ? [alt ? 2 : 4, 4, alt ? 8 : 16, alt ? 0 : 1]
      : scuba
        ? [alt ? 6 : 10, alt ? 2 : 4, alt ? 12 : 30, alt ? 2 : 1]
        : (motiveLimits[mode] ?? [10, 5, 30, 2]);
  let [count, strength, weapons] = limits;
  if (!mounted) {
    if (spec & 191) count = Math.min(count, 2); // combat engineers | mountain
    if (spec & 512) count = Math.min(count, 3); // paratroops
    if (spec & 64) count = Math.min(count, 4); // marines
  }
  if (spec & 191) strength = Math.min(strength, 20);
  if (spec & 63) weapons = 0;
  if (spec & 384) weapons = 1; // mountain | paramedics
  weapons += ['dermal_armor', 'tsm_implant'].filter((a) =>
    augment.includes(a),
  ).length;
  return {
    maxSquadSize: squad,
    maxSquadCount: count,
    maxPlatoonStrength: strength,
    maxSecondaryWeapons: weapons,
  };
}

/** Native source rules: TestInfantry:189-273,364-529 at MegaMek 48fcb2f64.
 * Live squad/weapon fields take precedence over source declarations. The source
 * retains motives and field guns which the legacy editor projection cannot express.
 * Secondary crew and prosthetic combinations require additional catalog metadata.
 */
export function validateInfantrySource(unit: IInfantry): string[] {
  const tags = unit.constructionSource ?? {};
  const values = (key: string) => [tags[key] ?? []].flat();
  const {
    maxSquadSize: squad,
    maxSquadCount: count,
    maxPlatoonStrength: strength,
    maxSecondaryWeapons: weapons,
  } = resolveInfantryConstructionLimits(
    String(tags.motion_type ?? unit.motionType),
    unit.bvOffense?.specializations ?? 0,
    unit.bvOffense?.augmentations ?? [],
  );
  const errors: string[] = [];
  if (!isWholeNumber(unit.squadSize) || unit.squadSize < 1)
    errors.push(
      `Invalid squad size: must be a positive whole number, got ${String(unit.squadSize)}`,
    );
  else if (unit.squadSize > squad)
    errors.push(`Maximum squad size is ${squad}`);
  if (!isWholeNumber(unit.numberOfSquads) || unit.numberOfSquads < 1)
    errors.push(
      `Invalid squad count: must be a positive whole number, got ${String(unit.numberOfSquads)}`,
    );
  else if (unit.numberOfSquads > count)
    errors.push(`Maximum squad count is ${count}`);
  if (!isWholeNumber(unit.platoonStrength) || unit.platoonStrength < 1)
    errors.push(
      `Invalid platoon size: must be a positive whole number, got ${String(unit.platoonStrength)}`,
    );
  else if (unit.platoonStrength > strength)
    errors.push(`Maximum platoon size is ${strength}`);
  if (
    !isWholeNumber(unit.secondaryWeaponCount) ||
    unit.secondaryWeaponCount < 0
  )
    errors.push(
      `Invalid secondary weapon count: must be a non-negative whole number, got ${String(unit.secondaryWeaponCount)}`,
    );
  else if (unit.secondaryWeaponCount > weapons)
    errors.push(`Number of secondary weapons exceeds maximum of ${weapons}`);
  if (unit.armorKitCount !== undefined) {
    if (!isWholeNumber(unit.armorKitCount) || unit.armorKitCount < 0)
      errors.push(
        `Invalid armor kit count: must be a non-negative whole number, got ${String(unit.armorKitCount)}`,
      );
    else if (unit.armorKitCount > 1)
      errors.push('Infantry may not have more than one armor kit!');
  }
  const guns = values('Field Guns Equipment').filter(
    (name) => name && !/ammo/i.test(name),
  );
  // Editor documents declare no source list; their parsed guns carry the crew.
  let crew = 0;
  if (!values('Field Guns Equipment').length) {
    for (const gun of unit.fieldGuns) {
      if (!isWholeNumber(gun.crew) || gun.crew < 1) {
        errors.push(
          `Invalid field gun crew for ${gun.equipmentId || gun.name}: must be a positive whole number, got ${String(gun.crew)}`,
        );
      } else {
        crew += gun.crew;
      }
    }
  }
  for (const name of guns) {
    // Legacy catalog cannon IDs contain full-artillery stats. Keep source cannon
    // masses distinct (LongTomCannon:71, SniperCannon:76, ThumperCannon:76).
    const cannon: Record<string, number> = {
      ISLongTomCannon: 20,
      ISSniperCannon: 15,
      ISThumperCannon: 10,
    };
    const artillery = STANDARD_ARTILLERY.find(
      (gun) =>
        gun.id ===
        name.replace(/^IS/, '').toLowerCase().replace('longtom', 'long-tom'),
    );
    const weight =
      cannon[name] ?? artillery?.weight ?? getEquipmentEntry(name)?.weight;
    if (weight === undefined)
      errors.push(`Unresolved field gun construction weight: ${name}`);
    else crew += Math.max(2, Math.ceil(weight));
  }
  if (
    isWholeNumber(unit.platoonStrength) &&
    unit.platoonStrength >= 1 &&
    crew > unit.platoonStrength
  )
    errors.push('Insufficient troopers to operate the field guns!');
  return errors;
}
