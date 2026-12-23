/**
 * Platoon Composition Utilities
 *
 * Derives default compositions, movement points, and effective trooper
 * counts from motive type per TechManual tables.
 *
 * @spec openspec/changes/add-infantry-construction/specs/infantry-unit-system/spec.md
 */

import type { IInfantry } from '@/types/unit/PersonnelInterfaces';

import { readBlkFieldLines } from '@/services/conversion/blkConstructionFields';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  InfantryMotive,
  IPlatoonComposition,
  IInfantryMP,
  IInfantryMotiveProfile,
  INFANTRY_MOTIVE_PROFILES,
  PLATOON_DEFAULTS,
  MOTIVE_MP,
} from '@/types/unit/InfantryInterfaces';

import { infantryProstheticDamage } from './infantryBVFactors';
import {
  findInfantrySampleMountByName,
  getInfantryMountMovementTuple,
  parseInfantryMount,
} from './infantryMounts';
import { getInfantryBVWeapon } from './infantryWeaponResolver';

// ============================================================================
// Composition helpers
// ============================================================================

/**
 * Return the TechManual default composition for a given motive type.
 * Callers may override individual fields after calling this.
 */
export function getDefaultComposition(
  motive: InfantryMotive,
): IPlatoonComposition {
  return PLATOON_DEFAULTS[motive];
}

/**
 * Calculate total trooper count from a composition.
 */
export function totalTroopers(composition: IPlatoonComposition): number {
  return composition.squads * composition.troopersPerSquad;
}

/**
 * Return movement points derived from motive type.
 * The store may store these as editable overrides; this is the canonical
 * source of truth before any override.
 */
export function getMotiveMP(motive: InfantryMotive): IInfantryMP {
  return MOTIVE_MP[motive];
}

/**
 * Return the full construction profile for a motive.
 */
export function getMotiveProfile(
  motive: InfantryMotive,
): IInfantryMotiveProfile {
  return INFANTRY_MOTIVE_PROFILES[motive];
}

/**
 * Map construction-layer motive to the legacy squad motion enum.
 */
export function squadMotionTypeForMotive(
  motive: InfantryMotive,
): SquadMotionType {
  switch (motive) {
    case InfantryMotive.FOOT:
      return SquadMotionType.FOOT;
    case InfantryMotive.JUMP:
      return SquadMotionType.JUMP;
    case InfantryMotive.MOTORIZED:
      return SquadMotionType.MOTORIZED;
    case InfantryMotive.MECHANIZED_TRACKED:
      return SquadMotionType.TRACKED;
    case InfantryMotive.MECHANIZED_WHEELED:
      return SquadMotionType.WHEELED;
    case InfantryMotive.MECHANIZED_HOVER:
      return SquadMotionType.HOVER;
    case InfantryMotive.MECHANIZED_VTOL:
      return SquadMotionType.VTOL;
  }
}

// ============================================================================
// Effective trooper helpers
// ============================================================================

/**
 * Calculate how many troopers are available to fire personal weapons,
 * accounting for field gun crew.
 *
 * @param platoonStrength - total troopers in the platoon
 * @param fieldGunCrew - troopers assigned to field gun operation (0 if none)
 */
export function effectiveFiringTroopers(
  platoonStrength: number,
  fieldGunCrew: number,
): number {
  return Math.max(0, platoonStrength - fieldGunCrew);
}

/**
 * Default secondary count per squad when an editor item is selected.
 * Preserve explicit imported counts. MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
 * BLKInfantryFile.java:114-116, ConvInfantry.java:1523-1552.
 *
 * @param troopersPerSquad - size of one squad
 * @param ratio - 1 per N troopers from weapon table entry
 */
export function secondaryWeaponCount(
  troopersPerSquad: number,
  ratio: number,
): number {
  if (ratio <= 0) return 0;
  return Math.floor(troopersPerSquad / ratio);
}

// ============================================================================
// Motive compatibility
// ============================================================================

/**
 * Motives that allow field guns (Foot and Motorized).
 * Jump and all Mechanized subtypes may NOT crew field guns per TW rules.
 */
export const FIELD_GUN_ALLOWED_MOTIVES = new Set<InfantryMotive>([
  InfantryMotive.FOOT,
  InfantryMotive.MOTORIZED,
]);

/**
 * Motives that allow heavy primary weapons.
 * Mechanized and Motorized platoons can operate support-weight weapons.
 */
export const HEAVY_WEAPON_MOTIVES = new Set<InfantryMotive>([
  InfantryMotive.MOTORIZED,
  InfantryMotive.MECHANIZED_TRACKED,
  InfantryMotive.MECHANIZED_WHEELED,
  InfantryMotive.MECHANIZED_HOVER,
  InfantryMotive.MECHANIZED_VTOL,
]);

// Pinned MegaMek 48fcb2f64: ConvInfantry.java:1125-1160, 1739-1765,
// 1980-2017, 2093-2103, 2808-2818. Source defaults differ from editor overrides.
export function resolveInfantryOffenseSource(
  tags: Readonly<Record<string, string | string[]>>,
  encumbering: boolean,
): NonNullable<IInfantry['bvOffense']> {
  const values = (key: string) => [tags[key] ?? []].flat();
  // BLKFile.java:253-256 (48fcb2f64) skips empty equipment entries.
  const fieldGunEquipment = readBlkFieldLines(tags, 'Field Guns Equipment');
  const rawMotion = (values('motion_type')[0] ?? 'Leg').trim();
  const mode = rawMotion.toLowerCase();
  const mounted = mode.startsWith('beast:');
  // InfantryMount.java:213-308, ConvInfantry.java:1994-2007,2093-2103 (48fcb2f64).
  const mount = mounted
    ? (parseInfantryMount(rawMotion) ??
      findInfantrySampleMountByName(rawMotion.slice(6)))
    : undefined;
  const implicitScuba = mounted
    ? mount?.movementMode === 'SUBMARINE' || mount?.movementMode === 'INF_UMU'
    : /\b(scuba|umu|inf_umu|submarine)\b/.test(mode);
  const augmentations = values('augmentation');
  const secondary = values('Secondary')[0];
  const specializations = Number(
    tags.specialization ??
      (implicitScuba ? 4096 : 0) |
        (secondary?.toLowerCase() === 'infantrytag' ? 1024 : 0),
  );
  const count = secondary ? Number(tags.secondn ?? 0) : 0;
  const support = secondary ? getInfantryBVWeapon(secondary).support : false;
  const mot: Record<string, InfantryMotive> = {
    motorized: InfantryMotive.MOTORIZED,
    inf_motorized: InfantryMotive.MOTORIZED,
    tracked: InfantryMotive.MECHANIZED_TRACKED,
    wheeled: InfantryMotive.MECHANIZED_WHEELED,
    hover: InfantryMotive.MECHANIZED_HOVER,
  };
  let walk = getMotiveMP(mot[mode] ?? InfantryMotive.FOOT).groundMP;
  let jump = 0;
  if (mode === 'jump' || mode === 'inf_jump')
    jump = getMotiveMP(InfantryMotive.JUMP).jumpMP;
  if (mode === 'microcopter' || mode === 'micro-copter' || mode === 'vtol')
    jump = 5;
  if (mode === 'microlite') jump = 6;
  let umu = 0;
  if (mode === 'scuba' || mode === 'umu' || mode === 'inf_umu') umu = 1;
  if (mode === 'motorized scuba') umu = 2;
  if (mode === 'submarine') {
    walk = 0;
    umu = 3;
  }
  if (mounted) {
    if (!mount)
      throw new Error(`Unsupported infantry source mount: ${rawMotion}`);
    [walk, jump, umu] = getInfantryMountMovementTuple(mount);
  } else {
    if (encumbering) walk = Math.max(walk - 1, 1);
    const burden =
      count > 1 &&
      support &&
      !augmentations.includes('tsm_implant') &&
      !augmentations.includes('dermal_armor') &&
      !(specializations & 1024);
    if (burden && mode !== 'tracked' && mode !== 'jump' && mode !== 'inf_jump')
      walk = Math.max(walk - 1, 0);
    if (burden && mode !== 'submarine') jump = Math.max(jump - 1, 0);
    else if (
      ['microcopter', 'micro-copter', 'microlite', 'vtol'].includes(mode) &&
      count > 0
    )
      jump = Math.max(jump - 1, 0);
    if (
      fieldGunEquipment.some((name) =>
        /arrowiv|longtom|sniper|thumper/i.test(name),
      )
    )
      walk = Math.min(walk, 1);
  }
  return {
    fieldGunEquipment,
    runMP: walk,
    jumpMP: jump,
    umuMP: umu,
    specializations,
    dermalCamoEligible:
      augmentations.includes('dermal_camo_armor') &&
      (mode === 'leg' ||
        mode === 'foot' ||
        mode === 'inf_leg' ||
        mode === 'jump' ||
        mode === 'inf_jump' ||
        (mounted && jump === 0 && umu === 0)),
    prostheticDamage: infantryProstheticDamage(tags, augmentations),
    secondaryShooters: count * Number(tags.squadn ?? 1),
    mp: Math.max(walk, jump, umu),
    antiMek:
      !(
        !mounted &&
        /^(tracked|wheeled|hover|submarine|vtol|microcopter|micro-copter|microlite)$/.test(
          mode,
        )
      ) && !encumbering,
    augmentations,
    prostheticAntiMek: Object.entries(tags).some(
      ([key, name]) =>
        /^(prostheticEnhancement[12]?|extraneousPair[12])$/.test(key) &&
        /grappler|climbing.claws/i.test(String(name)),
    ),
  };
}
