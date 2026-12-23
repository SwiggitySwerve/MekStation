/**
 * Battle Armor Weight Class — Single TypeScript Owner
 *
 * One authoritative numeric code <-> label table shared across both existing
 * string enum facades (`BAWeightClass` in `BattleArmorInterfaces.ts` and
 * `BattleArmorWeightClass` in `PersonnelInterfaces.ts`) and BLK / handler /
 * construction consumers.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/units/EntityWeightClass.java:48-52,77`
 *   (`WEIGHT_ULTRA_LIGHT = 0` .. `WEIGHT_ASSAULT = 4`, `BAWeightLimits`)
 * - `megamek/src/megamek/common/loaders/BLKBattleArmorFile.java:86-90`
 *   (`<weightclass>` integer `0..4`)
 */

import { WeightClass } from '@/types/enums/WeightClass';
import {
  BAWeightClass,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';

/** Canonical MegaMek Battle Armor weight-class numeric code (`0..4`). */
export type BattleArmorWeightClassCode = 0 | 1 | 2 | 3 | 4;

/** Union of both existing Battle Armor weight-class string enum facades. */
export type BattleArmorWeightClassLabel =
  | BAWeightClass
  | BattleArmorWeightClass;

export interface BattleArmorWeightClassEntry {
  readonly code: BattleArmorWeightClassCode;
  readonly unitWeightClass: WeightClass;
  readonly catalogToken: string;
  readonly baWeightClass: BAWeightClass;
  readonly personnelWeightClass: BattleArmorWeightClass;
}

/** Minimum and maximum legal MegaMek `<weightclass>` codes (`EntityWeightClass.java:48-52`). */
export const BATTLE_ARMOR_WEIGHT_CLASS_MIN_CODE: BattleArmorWeightClassCode = 0;
export const BATTLE_ARMOR_WEIGHT_CLASS_MAX_CODE: BattleArmorWeightClassCode = 4;

/** Default fallback code (Medium) used by callers that normalize unknown/missing values. */
export const BATTLE_ARMOR_DEFAULT_WEIGHT_CLASS_CODE: BattleArmorWeightClassCode = 2;

/**
 * Single authoritative Battle Armor weight-class code <-> label table.
 * Ordered ascending from PA(L) (0) through Assault (4).
 */
export const BATTLE_ARMOR_WEIGHT_CLASS_TABLE: readonly BattleArmorWeightClassEntry[] =
  [
    {
      code: 0,
      unitWeightClass: WeightClass.ULTRALIGHT,
      catalogToken: 'PAL',
      baWeightClass: BAWeightClass.PA_L,
      personnelWeightClass: BattleArmorWeightClass.PA_L,
    },
    {
      code: 1,
      unitWeightClass: WeightClass.LIGHT,
      catalogToken: 'LIGHT',
      baWeightClass: BAWeightClass.LIGHT,
      personnelWeightClass: BattleArmorWeightClass.LIGHT,
    },
    {
      code: 2,
      unitWeightClass: WeightClass.MEDIUM,
      catalogToken: 'MEDIUM',
      baWeightClass: BAWeightClass.MEDIUM,
      personnelWeightClass: BattleArmorWeightClass.MEDIUM,
    },
    {
      code: 3,
      unitWeightClass: WeightClass.HEAVY,
      catalogToken: 'HEAVY',
      baWeightClass: BAWeightClass.HEAVY,
      personnelWeightClass: BattleArmorWeightClass.HEAVY,
    },
    {
      code: 4,
      unitWeightClass: WeightClass.ASSAULT,
      catalogToken: 'ASSAULT',
      baWeightClass: BAWeightClass.ASSAULT,
      personnelWeightClass: BattleArmorWeightClass.ASSAULT,
    },
  ] as const;

const ENTRY_BY_CODE: ReadonlyMap<number, BattleArmorWeightClassEntry> = new Map(
  BATTLE_ARMOR_WEIGHT_CLASS_TABLE.map((entry) => [entry.code, entry]),
);

const ENTRY_BY_LABEL: ReadonlyMap<string, BattleArmorWeightClassEntry> =
  new Map<string, BattleArmorWeightClassEntry>(
    BATTLE_ARMOR_WEIGHT_CLASS_TABLE.flatMap((entry) => [
      [entry.baWeightClass, entry],
      [entry.personnelWeightClass, entry],
    ]),
  );

const ENTRY_BY_TOKEN = new Map(
  BATTLE_ARMOR_WEIGHT_CLASS_TABLE.map((entry) => [entry.catalogToken, entry]),
);

/** Catalog booleans and squad tonnage have no bearing on the suit class.
 * BattleArmor.java:1200-1207 and EntityWeightClass.java:48-52 (48fcb2f64).
 */
export function getBattleArmorUnitWeightClass(
  value: unknown,
): WeightClass | undefined {
  if (typeof value !== 'string') return undefined;
  return (ENTRY_BY_LABEL.get(value) ?? catalogClassEntry(value))
    ?.unitWeightClass;
}

function catalogClassEntry(
  token: string,
): BattleArmorWeightClassEntry | undefined {
  return ENTRY_BY_TOKEN.get(token === 'PA_L' ? 'PAL' : token);
}

export function parseBattleArmorCatalogWeightClass(
  value: unknown,
): BattleArmorWeightClass | undefined {
  return typeof value === 'string'
    ? catalogClassEntry(value)?.personnelWeightClass
    : undefined;
}

export function toBattleArmorCatalogWeightClassToken(
  value: BattleArmorWeightClassLabel,
): string {
  const entry = ENTRY_BY_LABEL.get(value);
  if (!entry) throw new Error('Unknown Battle Armor weight class');
  return entry.catalogToken;
}

/** Type guard for canonical Battle Armor `<weightclass>` integer codes `0..4`. */
export function isBattleArmorWeightClassCode(
  code: number,
): code is BattleArmorWeightClassCode {
  return ENTRY_BY_CODE.has(code);
}

/**
 * Resolve either `BAWeightClass` or `BattleArmorWeightClass` (or a runtime
 * string) to its MegaMek integer code (`0..4`), or `undefined` when unknown.
 */
export function battleArmorWeightClassToCode(
  weightClass: BattleArmorWeightClassLabel | string,
): BattleArmorWeightClassCode | undefined {
  return ENTRY_BY_LABEL.get(weightClass)?.code;
}

/** Resolve a MegaMek `<weightclass>` integer code (`0..4`) to `BAWeightClass`. */
export function battleArmorCodeToBAWeightClass(
  code: BattleArmorWeightClassCode,
): BAWeightClass;
export function battleArmorCodeToBAWeightClass(
  code: number,
): BAWeightClass | undefined;
export function battleArmorCodeToBAWeightClass(
  code: number,
): BAWeightClass | undefined {
  return ENTRY_BY_CODE.get(code)?.baWeightClass;
}

/** Resolve a MegaMek `<weightclass>` integer code (`0..4`) to `BattleArmorWeightClass`. */
export function battleArmorCodeToPersonnelWeightClass(
  code: BattleArmorWeightClassCode,
): BattleArmorWeightClass;
export function battleArmorCodeToPersonnelWeightClass(
  code: number,
): BattleArmorWeightClass | undefined;
export function battleArmorCodeToPersonnelWeightClass(
  code: number,
): BattleArmorWeightClass | undefined {
  return ENTRY_BY_CODE.get(code)?.personnelWeightClass;
}

/** Normalize either Battle Armor weight-class enum facade to `BAWeightClass`. */
export function toBAWeightClass(
  weightClass: BattleArmorWeightClassLabel | string,
): BAWeightClass | undefined {
  return ENTRY_BY_LABEL.get(weightClass)?.baWeightClass;
}

/** Normalize either Battle Armor weight-class enum facade to `BattleArmorWeightClass`. */
export function toPersonnelBattleArmorWeightClass(
  weightClass: BattleArmorWeightClassLabel | string,
): BattleArmorWeightClass | undefined {
  return ENTRY_BY_LABEL.get(weightClass)?.personnelWeightClass;
}

/**
 * Maximum armor points per trooper for either weight-class enum facade.
 * Reads the single authoritative `BA_WEIGHT_CLASS_LIMITS` table
 * (`BattleArmor.java:1592-1600`, `TestBattleArmor.java:576-588`: 2/6/10/14/18).
 */
export function getBattleArmorMaxArmorPoints(
  weightClass: BattleArmorWeightClassLabel | string,
): number | undefined {
  const baClass = toBAWeightClass(weightClass);
  return baClass === undefined
    ? undefined
    : BA_WEIGHT_CLASS_LIMITS[baClass].maxArmorPoints;
}
