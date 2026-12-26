/**
 * Unit Index and Query Types
 *
 * Domain types for unit search, browsing, and filtering.
 */

import type { TechBase } from '@/types/enums/TechBase';
import type { WeightClass } from '@/types/enums/WeightClass';
import type { Era } from '@/types/temporal/Era';
import type { UnitType } from '@/types/unit/BattleMechInterfaces';
import type { UnitTechLabel } from '@/utils/unit/unitTechLabel';

export const UNIT_FAMILIES = [
  'battlemechs',
  'vehicles',
  'aerospace',
  'capital',
  'battlearmor',
  'infantry',
  'protomechs',
  'gunemplacements',
  'buildings',
  'handheld',
] as const;
export type UnitFamily = (typeof UNIT_FAMILIES)[number];

/**
 * Families a player can look up but use nowhere (docs/OWNER-DECISIONS.md,
 * "Gun emplacements are for look-up only"); buildings and handheld weapons follow
 * the same rule. Every picker, import and battle reads it; the unit list asks
 * for such a family by its name.
 */
const LOOK_UP_ONLY_FAMILIES: readonly UnitFamily[] = [
  'gunemplacements',
  'buildings',
  'handheld',
];
export const LOOK_UP_ONLY_REFUSAL =
  'Gun emplacements, buildings and handheld weapons are for look-up only. Choose another unit.';
export function isLookUpOnlyFamily(family: UnitFamily | undefined): boolean {
  return family !== undefined && LOOK_UP_ONLY_FAMILIES.includes(family);
}
/** Every family that forces, the customizer, compare and battles may offer. */
export const USABLE_UNIT_FAMILIES: readonly UnitFamily[] = UNIT_FAMILIES.filter(
  (family) => !isLookUpOnlyFamily(family),
);
export interface UnitLookupOptions {
  readonly family?: UnitFamily;
  readonly strict?: boolean;
}
export interface UnitIndexOptions extends Omit<UnitLookupOptions, 'family'> {
  /** 'all' is every usable family; it leaves out those for look-up only. */
  readonly family?: UnitFamily | 'all';
}
export function isUnitFamily(value: unknown): value is UnitFamily {
  return UNIT_FAMILIES.some((family) => family === value);
}
export function unitFamilyKey(
  id: string,
  family: UnitFamily = 'battlemechs',
): string {
  return `${family}:${id}`;
}

/** Persistent string references share the family key; legacy bare IDs are Mechs. */
export function formatUnitReference(id: string, family?: UnitFamily): string {
  return family && family !== 'battlemechs' ? unitFamilyKey(id, family) : id;
}

export function parseUnitReference(
  reference: string,
  family?: UnitFamily,
): Pick<IUnitIndexEntry, 'id' | 'family'> {
  const separator = reference.indexOf(':');
  const prefix = reference.slice(0, separator);
  if (separator < 1 || !isUnitFamily(prefix))
    return { id: reference, ...(family ? { family } : {}) };
  if (family && family !== prefix)
    throw new Error('Unit reference family conflicts with requested family');
  const id = reference.slice(separator + 1);
  if (!id) throw new Error('Unit reference requires an id');
  return { id, family: prefix };
}
/** True for a BattleMech's reference, which names no other family. */
export function isBattleMechReference(reference = ''): boolean {
  return !reference.includes(':') || reference.startsWith('battlemechs:');
}
export function matchesUnitFamily(
  unit: { readonly family?: UnitFamily },
  family: UnitFamily | 'all' = 'battlemechs',
): boolean {
  return family === 'all'
    ? !isLookUpOnlyFamily(unit.family)
    : (unit.family ?? 'battlemechs') === family;
}
export function indexFamilies({
  family = 'battlemechs',
}: UnitIndexOptions): readonly UnitFamily[] {
  return family === 'all' ? USABLE_UNIT_FAMILIES : [family];
}

/**
 * Lightweight unit metadata for search and browsing
 */
export interface IUnitIndexEntry {
  readonly family?: UnitFamily;
  readonly id: string;
  readonly name: string;
  readonly chassis: string;
  readonly variant: string;
  /** The Clan's own name for the chassis: Timber Wolf for the Mad Cat. */
  readonly clanName?: string;
  readonly tonnage: number;
  readonly techBase: TechBase;
  /** Present when the design mixes both technologies. */
  readonly isMixedTech?: true;
  /** Absent when the catalog has no usable introduction year. */
  readonly era?: Era;
  readonly weightClass: WeightClass;
  readonly unitType: UnitType;
  readonly filePath: string;
  /** Introduction year */
  readonly year?: number;
  /** Role (e.g., Juggernaut, Scout, Striker) */
  readonly role?: string;
  /** Rules level (INTRODUCTORY, STANDARD, ADVANCED, EXPERIMENTAL) */
  readonly rulesLevel?: string;
  /** C-Bill cost */
  readonly cost?: number;
  /** Battle Value 2.0 */
  readonly bv?: number;
}

/**
 * Query criteria for filtering units
 */
export interface IUnitQueryCriteria {
  readonly family?: UnitFamily;
  readonly techBase?: UnitTechLabel;
  readonly era?: Era;
  readonly weightClass?: WeightClass;
  readonly unitType?: UnitType;
  readonly minTonnage?: number;
  readonly maxTonnage?: number;
}
