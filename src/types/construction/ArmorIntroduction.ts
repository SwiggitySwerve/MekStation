/**
 * Authoritative armor technology progressions and introduction dates for all
 * MegaMek source armor codes (EquipmentType.T_ARMOR_* 0..51).
 *
 * Pinned reference: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - megamek/src/megamek/common/equipment/ArmorType.java
 * - megamek/src/megamek/common/equipment/EquipmentType.java:84-136,1081-1089
 * - megamek/src/megamek/common/equipment/MiscType.java:9960-9980
 * - megamek/src/megamek/common/TechAdvancement.java:95,691-699,720-735,745-789
 * - megamek/src/megamek/common/interfaces/ITechnology.java:53-55
 * - megamek/src/megamek/common/units/Entity.java:1819-1829,1884-1886,1906-1918
 * - megamek/src/megamek/common/units/ProtoMek.java:345-355
 * - megamek/src/megamek/common/verifier/TestEntity.java:1512-1554
 *
 * @spec openspec/specs/armor-system/spec.md
 */

import { RulesLevel } from '../enums/RulesLevel';
import {
  JAVA_SV_BAR_MAX_CODE,
  isSupportBarRating,
  isSupportBarArmorCode,
  barArmorTypeCode,
} from './SupportArmorCodes';

/** ITechnology.java:54 (pre-spaceflight baseline). */
export const JAVA_DATE_PS = 1950;
/** ITechnology.java:55 (early spaceflight baseline). */
export const JAVA_DATE_ES = 2100;
/** TechAdvancement.java:95 (approximate non-extinction phases shift 5 years earlier). */
export const JAVA_APPROXIMATE_MARGIN = 5;
/** EquipmentType.java:92 (T_ARMOR_PATCHWORK). */
export const JAVA_PATCHWORK_ARMOR_CODE = 7;
/** MegaMek 48fcb2f64 EquipmentType.java:124 (T_ARMOR_PRIMITIVE_FIGHTER). */
export const JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE = 39;
export {
  JAVA_SV_BAR_MIN_CODE,
  JAVA_SV_BAR_MAX_CODE,
} from './SupportArmorCodes';

export type JavaArmorTechBase = 'IS' | 'CLAN' | 'ALL';

export interface JavaPhaseDate {
  readonly year: number;
  readonly approximate?: true;
}

/** One side (IS or Clan) of a MegaMek TechAdvancement progression. Absent phases are DATE_NONE (-1). */
export interface JavaSideProgression {
  readonly prototype?: JavaPhaseDate;
  readonly production?: JavaPhaseDate;
  readonly common?: JavaPhaseDate;
}

export interface JavaArmorTechProgression {
  readonly code: number;
  readonly name: string;
  readonly internalName: string;
  readonly isClanVariant: boolean;
  readonly techBase: JavaArmorTechBase;
  readonly staticTechLevel: RulesLevel;
  readonly is?: JavaSideProgression;
  readonly clan?: JavaSideProgression;
}

export interface JavaArmorIntroductionResult {
  readonly name: string;
  readonly year: number;
}

type PhaseInput = number | JavaPhaseDate | null;
const ap = (year: number): JavaPhaseDate => ({ year, approximate: true });
const toPhase = (v?: PhaseInput): JavaPhaseDate | undefined =>
  v == null ? undefined : typeof v === 'number' ? { year: v } : v;

const p = (
  proto?: PhaseInput,
  prod?: PhaseInput,
  common?: PhaseInput,
): JavaSideProgression => ({
  prototype: toPhase(proto),
  production: toPhase(prod),
  common: toPhase(common),
});

function effectivePhaseYear(phase?: JavaPhaseDate): number | undefined {
  if (!phase || phase.year <= 0) return undefined;
  return phase.approximate ? phase.year - JAVA_APPROXIMATE_MARGIN : phase.year;
}

function earliestPhaseYear(
  a?: JavaPhaseDate,
  b?: JavaPhaseDate,
): number | undefined {
  const ya = effectivePhaseYear(a);
  const yb = effectivePhaseYear(b);
  return ya !== undefined && yb !== undefined ? Math.min(ya, yb) : (ya ?? yb);
}

/**
 * Resolve the effective introduction year of a TechAdvancement progression.
 * Matches TechAdvancement.java:691-699,720-735 (single side) and :745-789
 * (mixed tech: earliest prototype across sides if > 0, else production, else common).
 */
export function resolveTechProgressionIntroDate(
  progression: {
    readonly is?: JavaSideProgression;
    readonly clan?: JavaSideProgression;
  },
  clanUnit: boolean,
  mixed: boolean,
): number | undefined {
  if (mixed) {
    return (
      earliestPhaseYear(
        progression.is?.prototype,
        progression.clan?.prototype,
      ) ??
      earliestPhaseYear(
        progression.is?.production,
        progression.clan?.production,
      ) ??
      earliestPhaseYear(progression.is?.common, progression.clan?.common)
    );
  }
  const s = clanUnit ? progression.clan : progression.is;
  if (!s) return undefined;
  return (
    effectivePhaseYear(s.prototype) ??
    effectivePhaseYear(s.production) ??
    effectivePhaseYear(s.common)
  );
}

const I = RulesLevel.INTRODUCTORY;
const S = RulesLevel.STANDARD;
const A = RulesLevel.ADVANCED;
const E = RulesLevel.EXPERIMENTAL;
const PS = JAVA_DATE_PS;
const ES = JAVA_DATE_ES;

/** Entity.TA_PATCHWORK_ARMOR (Entity.java:1819-1829,1884-1886). */
const PATCHWORK_ENTITY_PROGRESSION = {
  name: 'Patchwork',
  is: p(PS, ap(3080)),
  clan: p(PS, ap(3080)),
} as const;

/**
 * MiscType.createIndustrialStructure (MiscType.java:9960-9980).
 * EquipmentType.get("IS/Clan Industrial") resolves here instead of
 * ArmorType.createIndustrialArmor, so TestEntity.hasIncorrectIntroYear checks 2300.
 */
const INDUSTRIAL_STRUCTURE_COLLISION = {
  name: 'Industrial',
  is: p(2300, 2350, 2490),
  clan: p(2300, 2350, 2490),
} as const;

const BAR_2_4 = p(PS, PS, PS);
const BAR_5_6 = p(ES, ES, ES);
const BAR_7 = p(ap(2250), ap(2300), 2305);
const BAR_8_10 = p(ap(2420), 2430, 2435);

// Compact spec: [code, name, techBase, staticTL, isProg?, clanProg?, internalNameOverride?]
// Default internalName is `${techBase === 'CLAN' ? 'Clan' : 'IS'} ${name}`.
type Spec = readonly [
  number,
  string,
  JavaArmorTechBase,
  RulesLevel,
  JavaSideProgression | null,
  JavaSideProgression | null,
  string?,
];

const ALL_SAME = null; // When techBase === 'ALL' and clanProg is null, clan mirrors isProg.

/**
 * Exact ArmorType.initializeTypes() entries (ArmorType.java:122-194), excluding
 * T_ARMOR_UNKNOWN (-1). Order matches ArmorType.addArmorType(:197-210): a Clan
 * variant after an ALL-techBase IS variant (codes 1, 12, 28) overwrites Clan lookup.
 */
const SPECS: readonly Spec[] = [
  // :355-382 Standard
  [
    0,
    'Standard',
    'ALL',
    I,
    p(ap(2460), 2470, 2470),
    ALL_SAME,
    'Standard Armor',
  ],
  // :384-453 Ferro-Fibrous (IS & Clan)
  [1, 'Ferro-Fibrous', 'ALL', S, p(2557, 2571, 3055), p(2557, 2571, ap(2820))],
  [1, 'Ferro-Fibrous', 'CLAN', S, null, p(ap(2820), ap(2825), 2830)],
  // :455-543 Light/Heavy/Prototype Ferro-Fibrous
  [5, 'Light Ferro-Fibrous', 'IS', S, p(ap(3055), 3067, 3070), null],
  [6, 'Heavy Ferro-Fibrous', 'IS', S, p(ap(3056), 3069, 3070), null],
  [9, 'Ferro-Fibrous Prototype', 'IS', S, p(ap(2557)), null],
  // :545-667 Aerospace Ferro-Aluminum variants
  [19, 'Ferro-Aluminum', 'IS', S, p(2557, 2571, 3055), null],
  [19, 'Ferro-Aluminum', 'CLAN', S, null, p(ap(2820), ap(2825), 2830)],
  [21, 'Light Ferro-Aluminum', 'IS', S, p(ap(3055), 3067, 3070), null],
  [20, 'Heavy Ferro-Aluminum', 'IS', S, p(ap(3056), 3069, 3070), null],
  [27, 'Prototype Ferro-Aluminum', 'IS', S, p(ap(2557)), null],
  // :669-742 Commercial, Industrial, Heavy Industrial
  [
    10,
    'Commercial',
    'ALL',
    S,
    p(ap(2290), ap(2300), 2310),
    ALL_SAME,
    'Commercial',
  ],
  [
    14,
    'Industrial',
    'ALL',
    S,
    p(ap(2430), ap(2439), ap(2439)),
    ALL_SAME,
    'Industrial Armor',
  ],
  [15, 'Heavy Industrial', 'ALL', S, p(2460, ap(2470), 2470), ALL_SAME],
  // :789-951 Reactive, Reflective, Hardened
  [2, 'Reactive', 'IS', A, p(3063, ap(3081)), null],
  [2, 'Reactive', 'CLAN', A, null, p(3065, ap(3081))],
  [3, 'Reflective', 'IS', A, p(3058, ap(3080)), null],
  [3, 'Reflective', 'CLAN', A, null, p(3061, ap(3080))],
  [4, 'Hardened', 'ALL', A, p(3047, ap(3081)), p(3061, ap(3081))],
  // :953-1166 Stealth, Ferro-Lamellor, Impact/Heat/APA/Ballistic-Reinforced
  [8, 'Stealth', 'IS', S, p(ap(3051), 3063, 3072), null],
  [22, 'Vehicular Stealth', 'IS', S, p(null, 3067, ap(3084)), null],
  [16, 'Ferro-Lamellor', 'CLAN', A, null, p(3070, 3109)],
  [25, 'Impact-Resistant', 'IS', A, p(ap(3090), 3103), null],
  [24, 'Heat-Dissipating', 'ALL', A, p(ap(3115), 3123), p(ap(3115), 3126)],
  [23, 'Anti-Penetrative Ablation', 'IS', A, p(ap(3100), 3114), null],
  [26, 'Ballistic-Reinforced', 'IS', A, p(ap(3120), 3131), null],
  // :744-787 Primitive & Primitive Fighter
  [17, 'Primitive', 'IS', S, p(ES, ap(2290), ap(2315)), null],
  [
    JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE,
    'Primitive Fighter',
    'IS',
    A,
    p(ES, ap(2300), ap(2315)),
    null,
  ],
  // :1837-2063 Support Vehicle BAR 2..10
  [43, 'BAR 2 Armor', 'ALL', S, BAR_2_4, ALL_SAME, 'BAR 2 Armor'],
  [44, 'BAR 3 Armor', 'ALL', S, BAR_2_4, ALL_SAME, 'BAR 3 Armor'],
  [45, 'BAR 4 Armor', 'ALL', S, BAR_2_4, ALL_SAME, 'BAR 4 Armor'],
  [46, 'BAR 5 Armor', 'ALL', S, BAR_5_6, ALL_SAME, 'BAR 5 Armor'],
  [47, 'BAR 6 Armor', 'ALL', S, BAR_5_6, ALL_SAME, 'BAR 6 Armor'],
  [48, 'BAR 7 Armor', 'ALL', S, BAR_7, ALL_SAME, 'BAR 7 Armor'],
  [49, 'BAR 8 Armor', 'ALL', S, BAR_8_10, ALL_SAME, 'BAR 8 Armor'],
  [50, 'BAR 9 Armor', 'ALL', S, BAR_8_10, ALL_SAME, 'BAR 9 Armor'],
  [51, 'BAR 10 Armor', 'ALL', S, BAR_8_10, ALL_SAME, 'BAR 10 Armor'],
  // :1170-1374 Large Craft / Aerospace armors
  [41, 'Standard Aerospace', 'IS', S, p(ap(2460), 2470, 2470), null],
  [41, 'Standard Aerospace', 'CLAN', S, null, p(null, null, 2470)],
  [13, 'Improved Ferro-Aluminum', 'IS', A, p(ap(2500), ap(2520)), null],
  [13, 'Improved Ferro-Aluminum', 'CLAN', A, null, p(2500, ap(2520))],
  [11, 'Ferro-Carbide', 'IS', A, p(ap(2550), 2570), null],
  [11, 'Ferro-Carbide', 'CLAN', A, null, p(ap(2550), 2570)],
  [12, 'Lamellor Ferro-Carbide', 'ALL', A, p(ap(2600), 2615), ALL_SAME],
  [12, 'Lamellor Ferro-Carbide', 'CLAN', A, null, p(ap(2600), 2615)],
  [40, 'Primitive Aerospace', 'IS', S, p(ES, ap(2300), ap(2315)), null],
  // :1376-1419 ProtoMek armors (42 uses ProtoMek.java:345-355 TA_STANDARD_PROTOMEK)
  [
    42,
    'Standard ProtoMech',
    'CLAN',
    S,
    null,
    p(ap(3055), 3059, 3060),
    'Standard ProtoMech',
  ],
  [18, 'Electric Discharge ProtoMech', 'CLAN', E, null, p(ap(3071))],
  // :1421-1835 Battle Armor armors (17 IS+Clan variants; :1544 adds Clan alias on 34)
  [
    28,
    'BA Standard (Basic)',
    'ALL',
    S,
    p(ap(2680), null, ap(3054)),
    p(ap(2680), 2868, 3054),
  ],
  [28, 'BA Standard (Basic)', 'CLAN', S, null, p(null, ap(2868), 3054)],
  [29, 'BA Standard (Prototype)', 'IS', E, p(3050), null],
  [30, 'BA Advanced', 'IS', S, p(null, 3057, 3060), null],
  [31, 'BA Stealth (Basic)', 'IS', S, p(ap(2700), 2710, 3054), null],
  [31, 'BA Stealth (Basic)', 'CLAN', S, null, p(null, null, 3054)],
  [32, 'BA Stealth (Standard)', 'IS', S, p(ap(2710), 2720, 3055), null],
  [32, 'BA Stealth (Standard)', 'CLAN', S, null, p(null, null, 3055)],
  [33, 'BA Stealth (Improved)', 'IS', S, p(ap(3055), 3057, 3059), null],
  [33, 'BA Stealth (Improved)', 'CLAN', S, null, p(null, 3058, 3059)],
  [34, 'BA Stealth (Prototype)', 'IS', S, p(3050, 3052, 3054), null],
  [35, 'BA Fire Resistant', 'CLAN', S, null, p(ap(3052), 3058, 3065)],
  [36, 'BA Mimetic', 'IS', S, p(ap(3058), 3061, 3065), null],
  [37, 'BA Laser Reflective (Reflec/Glazed)', 'IS', A, p(3074, ap(3110)), null],
  [
    37,
    'BA Laser Reflective (Reflec/Glazed)',
    'CLAN',
    A,
    null,
    p(3074, ap(3110)),
  ],
  [38, 'BA Reactive (Blazer)', 'IS', A, p(3075, ap(3110)), null],
  [38, 'BA Reactive (Blazer)', 'CLAN', A, null, p(3075, ap(3110))],
  // :2066-2084 Patchwork
  [
    JAVA_PATCHWORK_ARMOR_CODE,
    'Patchwork',
    'ALL',
    A,
    p(PS, 3075, ap(3080)),
    ALL_SAME,
    'Patchwork',
  ],
];

// Mirrors ArmorType.addArmorType (ArmorType.java:202-209)
const ARMOR_LOOKUP_IS = new Map<number, JavaArmorTechProgression>();
const ARMOR_LOOKUP_CLAN = new Map<number, JavaArmorTechProgression>();
for (const [
  code,
  name,
  techBase,
  staticTechLevel,
  isP,
  clanP,
  internal,
] of SPECS) {
  const is = isP ?? undefined;
  const clan = clanP ?? (techBase === 'ALL' ? is : undefined);
  const entry: JavaArmorTechProgression = {
    code,
    name,
    internalName: internal ?? `${techBase === 'CLAN' ? 'Clan' : 'IS'} ${name}`,
    isClanVariant: techBase === 'CLAN',
    techBase,
    staticTechLevel,
    ...(is ? { is } : {}),
    ...(clan ? { clan } : {}),
  };
  if (techBase === 'IS' || techBase === 'ALL') ARMOR_LOOKUP_IS.set(code, entry);
  if (techBase === 'CLAN' || techBase === 'ALL')
    ARMOR_LOOKUP_CLAN.set(code, entry);
}

const isSupportedArmorCode = (code: number): boolean =>
  Number.isInteger(code) && code >= 0 && code <= JAVA_SV_BAR_MAX_CODE;

/**
 * Resolve the pinned MegaMek ArmorType progression matching ArmorType.of(code, clanArmor)
 * (ArmorType.java:70-82), including its opposite-side fallback when only one side exists.
 * Returns undefined for unsupported/unknown armor codes (including -1 / T_ARMOR_UNKNOWN).
 */
export function getJavaArmorTechProgression(
  code: number,
  clanArmor: boolean,
): JavaArmorTechProgression | undefined {
  if (!isSupportedArmorCode(code)) return undefined;
  const primary = clanArmor
    ? ARMOR_LOOKUP_CLAN.get(code)
    : ARMOR_LOOKUP_IS.get(code);
  return (
    primary ??
    (clanArmor ? ARMOR_LOOKUP_IS.get(code) : ARMOR_LOOKUP_CLAN.get(code))
  );
}

/**
 * ArmorType.of(code, clanArmor) introduction date (Entity.addSystemTechAdvancement:1906-1918
 * -> Entity.getEarliestTechDate(), and direct ArmorType queries including Standard 0, Patchwork 7,
 * Industrial Armor 14 = 2425, and Support Vehicle BAR 2..10 codes 43..51).
 */
export function javaArmorTypeIntroduction(
  code: number,
  clanArmor: boolean,
  clanUnit: boolean,
  mixed: boolean,
): JavaArmorIntroductionResult | undefined {
  const progression = getJavaArmorTechProgression(code, clanArmor);
  if (!progression) return undefined;
  const year = resolveTechProgressionIntroDate(progression, clanUnit, mixed);
  return year === undefined ? undefined : { name: progression.name, year };
}

/**
 * Support Vehicle BAR 2..10 introduction date via ArmorType.svArmor(bar)
 * (ArmorType.java:92-94, :1837-2063). Returns undefined outside integer 2..10.
 */
export function javaSupportVehicleBarArmorIntroduction(
  bar: number,
  clanUnit: boolean,
  mixed: boolean,
): JavaArmorIntroductionResult | undefined {
  if (!isSupportBarRating(bar)) return undefined;
  return javaArmorTypeIntroduction(
    barArmorTypeCode(bar),
    false,
    clanUnit,
    mixed,
  );
}

/**
 * Patchwork armor introduction date from Entity.getPatchworkArmorAdvancement()
 * (Entity.java:1819-1829,1884-1886; TestEntity.hasIncorrectIntroYear:1517-1525).
 */
export function javaPatchworkArmorIntroduction(
  clanUnit: boolean,
  mixed: boolean,
): JavaArmorIntroductionResult | undefined {
  const year = resolveTechProgressionIntroDate(
    PATCHWORK_ENTITY_PROGRESSION,
    clanUnit,
    mixed,
  );
  return year === undefined
    ? undefined
    : { name: PATCHWORK_ENTITY_PROGRESSION.name, year };
}

/**
 * Armor introduction date and display name that MegaMek 48fcb2f6 uses in
 * TestEntity.hasIncorrectIntroYear (TestEntity.java:1512-1554), per BLK armor
 * code (EquipmentType.T_ARMOR_*, EquipmentType.java:85-136) and armor side.
 *
 * Java resolves `EquipmentType.get(EquipmentType.getArmorTypeName(code, clanArmor))`
 * and skips unregistered names: Standard (0), Patchwork (7; use
 * javaPatchworkArmorIntroduction + per-location lookups), SV BAR 2..10 (43..51;
 * use javaArmorTypeIntroduction or javaSupportVehicleBarArmorIntroduction), and
 * unregistered side prefixes (except code 34, which registers "Clan BA Stealth
 * (Prototype)" at ArmorType.java:1544). Code 14 collides with Industrial
 * Structure (MiscType.java:9960-9980, 2300) in EquipmentType.get.
 */
export function javaArmorIntroduction(
  code: number,
  clanArmor: boolean,
  clanUnit: boolean,
  mixed: boolean,
): JavaArmorIntroductionResult | undefined {
  if (!isSupportedArmorCode(code)) return undefined;
  if (
    code === 0 ||
    code === JAVA_PATCHWORK_ARMOR_CODE ||
    isSupportBarArmorCode(code)
  ) {
    return undefined;
  }
  if (code === 14) {
    const year = resolveTechProgressionIntroDate(
      INDUSTRIAL_STRUCTURE_COLLISION,
      clanUnit,
      mixed,
    );
    return year === undefined
      ? undefined
      : { name: INDUSTRIAL_STRUCTURE_COLLISION.name, year };
  }
  const direct = clanArmor
    ? ARMOR_LOOKUP_CLAN.get(code)
    : ARMOR_LOOKUP_IS.get(code);
  const resolved =
    direct ?? (code === 34 && clanArmor ? ARMOR_LOOKUP_IS.get(34) : undefined);
  if (!resolved) return undefined;
  const year = resolveTechProgressionIntroDate(resolved, clanUnit, mixed);
  return year === undefined ? undefined : { name: resolved.name, year };
}
