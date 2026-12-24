/**
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587` chassis, system,
 * structure, armor, and TechConstants display facts for large/advanced
 * aerospace technology evaluation (`SmallCraft`, `DropShip`, `JumpShip`,
 * `WarShip`, `SpaceStation`).
 *
 * Delegates all armor progressions directly to `@/types/construction/ArmorIntroduction`
 * and rules-level/compound conversions to `../unitTechnology` — zero copied
 * armor or equipment tables.
 */

import {
  JAVA_DATE_ES,
  JAVA_PATCHWORK_ARMOR_CODE,
  getJavaArmorTechProgression,
  resolveTechProgressionIntroDate,
  type JavaArmorTechProgression,
  type JavaSideProgression,
} from '@/types/construction/ArmorIntroduction';
import { isSupportBarArmorCode } from '@/types/construction/SupportArmorCodes';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';

import type {
  AdvancedAerospaceTechBase,
  AdvancedAerospaceTechFamily,
} from './advancedTechnology.types';

import {
  SOURCE_RULES_LEVEL_ORDER,
  toCompoundTechLevel,
  UNOFFICIAL_RULES_LEVEL,
  type CompoundTechLevel,
  type SimpleRulesOrdinal,
  type SourceRulesLevel,
} from '../unitTechnology';
import { DATE_NONE } from '../validationYear';

/** Uniform internal fact representation for chassis, system, and armor TAs. */
export interface ISystemTechComponentFact {
  readonly name: string;
  readonly techBase: AdvancedAerospaceTechBase;
  readonly introIS: number;
  readonly introClan: number;
  readonly minRulesLevelIS: SimpleRulesOrdinal;
  readonly minRulesLevelClan: SimpleRulesOrdinal;
  readonly minRulesLevelAny: SimpleRulesOrdinal;
  readonly staticTechLevel: SimpleRulesOrdinal;
}

interface ISystemProgressionSpec {
  readonly name: string;
  readonly techBase: AdvancedAerospaceTechBase;
  readonly staticTechLevel: SimpleRulesOrdinal;
  readonly is?: JavaSideProgression;
  readonly clan?: JavaSideProgression;
}

const ap = (year: number) => ({ year, approximate: true as const });
const ex = (year: number) => ({ year });

/**
 * Derive `ITechnology.findMinimumRulesLevel(clan)` (`ITechnology.java:185-197`)
 * from a single side's `JavaSideProgression` + `staticTechLevel`.
 */
function minRulesLevelForSide(
  side: JavaSideProgression | undefined,
  staticTechLevel: SimpleRulesOrdinal,
): SimpleRulesOrdinal {
  if (!side) return 4;
  if (side.common && side.common.year > 0) {
    return staticTechLevel === 0 ? 0 : 1;
  }
  if (side.production && side.production.year > 0) {
    return 2;
  }
  if (side.prototype && side.prototype.year > 0) {
    return 3;
  }
  return 4;
}

/**
 * Derive `ITechnology.findMinimumRulesLevel()` (`ITechnology.java:204-216`)
 * across both sides (universe-wide, used on mixed-tech units).
 */
function minRulesLevelAnySide(
  isSide: JavaSideProgression | undefined,
  clanSide: JavaSideProgression | undefined,
  staticTechLevel: SimpleRulesOrdinal,
): SimpleRulesOrdinal {
  const hasCommon =
    (isSide?.common !== undefined && isSide.common.year > 0) ||
    (clanSide?.common !== undefined && clanSide.common.year > 0);
  if (hasCommon) {
    return staticTechLevel === 0 ? 0 : 1;
  }
  const hasProd =
    (isSide?.production !== undefined && isSide.production.year > 0) ||
    (clanSide?.production !== undefined && clanSide.production.year > 0);
  if (hasProd) {
    return 2;
  }
  const hasProto =
    (isSide?.prototype !== undefined && isSide.prototype.year > 0) ||
    (clanSide?.prototype !== undefined && clanSide.prototype.year > 0);
  if (hasProto) {
    return 3;
  }
  return 4;
}

function buildSystemFact(
  spec: ISystemProgressionSpec,
): ISystemTechComponentFact {
  const introIS =
    resolveTechProgressionIntroDate({ is: spec.is }, false, false) ?? DATE_NONE;
  const introClan =
    resolveTechProgressionIntroDate({ clan: spec.clan }, true, false) ??
    DATE_NONE;
  return {
    name: spec.name,
    techBase: spec.techBase,
    introIS,
    introClan,
    minRulesLevelIS: minRulesLevelForSide(spec.is, spec.staticTechLevel),
    minRulesLevelClan: minRulesLevelForSide(spec.clan, spec.staticTechLevel),
    minRulesLevelAny: minRulesLevelAnySide(
      spec.is,
      spec.clan,
      spec.staticTechLevel,
    ),
    staticTechLevel: spec.staticTechLevel,
  };
}

// ---------------------------------------------------------------------------
// Pinned Chassis TechAdvancement specs (MegaMek 48fcb2f64)
// Note: TechAdvancement.setISApproximate (TechAdvancement.java:243-254) marks
// ONLY IS phases approximate, whereas setApproximate (:421-425) marks both.
// ---------------------------------------------------------------------------

/** `SmallCraft.TA_SM_CRAFT` (`SmallCraft.java:100-107`). */
const TA_SMALL_CRAFT = buildSystemFact({
  name: 'Small Craft',
  techBase: 'ALL',
  staticTechLevel: 1,
  is: { production: ap(2350), common: ex(2400) },
  clan: { production: ex(2350), common: ex(2400) },
});

/** `SmallCraft.TA_SM_CRAFT_PRIMITIVE` (`SmallCraft.java:108-126`). */
const TA_SMALL_CRAFT_PRIMITIVE = buildSystemFact({
  name: 'Primitive Small Craft',
  techBase: 'IS',
  staticTechLevel: 1,
  is: { prototype: ex(JAVA_DATE_ES), production: ap(2200) },
});

/** `Dropship.TA_DROPSHIP` (`Dropship.java:418-425`). */
const TA_DROPSHIP = buildSystemFact({
  name: 'DropShip',
  techBase: 'ALL',
  staticTechLevel: 1,
  is: { production: ap(2470), common: ex(2490) },
  clan: { production: ex(2470), common: ex(2490) },
});

/** `Dropship.TA_DROPSHIP_PRIMITIVE` (`Dropship.java:426-434`). */
const TA_DROPSHIP_PRIMITIVE = buildSystemFact({
  name: 'Primitive DropShip',
  techBase: 'IS',
  staticTechLevel: 1,
  is: { prototype: ex(JAVA_DATE_ES), production: ap(2200) },
});

/** `Jumpship.TA_JUMPSHIP` (`Jumpship.java:221-231`). */
const TA_JUMPSHIP = buildSystemFact({
  name: 'JumpShip',
  techBase: 'ALL',
  staticTechLevel: 2,
  is: { production: ap(2300) },
  clan: { production: ex(2300) },
});

/** `Jumpship.TA_JUMPSHIP_PRIMITIVE` (`Jumpship.java:232-244`; reused by `Warship.java:101`). */
const TA_JUMPSHIP_PRIMITIVE = buildSystemFact({
  name: 'Primitive JumpShip',
  techBase: 'IS',
  staticTechLevel: 2,
  is: { prototype: ap(2100), production: ap(2200) },
});

/** `Warship.TA_WARSHIP` (`Warship.java:90-96`). */
const TA_WARSHIP = buildSystemFact({
  name: 'WarShip',
  techBase: 'ALL',
  staticTechLevel: 2,
  is: { prototype: ap(2295), production: ex(2305) },
  clan: { prototype: ap(2295), production: ex(2305) },
});

/** `SpaceStation.TA_SPACE_STATION` (`SpaceStation.java:74-78`). */
const TA_SPACE_STATION = buildSystemFact({
  name: 'Space Station',
  techBase: 'ALL',
  staticTechLevel: 2,
  is: { prototype: ex(JAVA_DATE_ES), production: ex(JAVA_DATE_ES) },
  clan: { prototype: ex(JAVA_DATE_ES), production: ex(JAVA_DATE_ES) },
});

/** `SpaceStation.TA_SPACE_STATION_KF_ADAPTER` (`SpaceStation.java:80-86,133-135`). */
const TA_SPACE_STATION_KF_ADAPTER = buildSystemFact({
  name: 'Space Station (K-F Adapter)',
  techBase: 'ALL',
  staticTechLevel: 2,
  is: { prototype: ex(2350), production: ex(2375) },
  clan: { prototype: ex(2350), production: ex(2375) },
});

/** `SpaceStation.TA_SPACE_STATION_MODULAR` (`SpaceStation.java:88-93,129-131`). */
const TA_SPACE_STATION_MODULAR = buildSystemFact({
  name: 'Modular Space Station',
  techBase: 'ALL',
  staticTechLevel: 2,
  is: { prototype: ex(2565), production: ex(2585) },
  clan: { prototype: ex(2565), production: ex(2585) },
});

/** `SpaceStation.MODULAR_MINIMUM_WEIGHT` (`SpaceStation.java:46,130`). */
const SPACE_STATION_MODULAR_MIN_WEIGHT = 100000;

export function resolveLargeAerospaceChassisFact(params: {
  readonly family: AdvancedAerospaceTechFamily;
  readonly isPrimitive: boolean;
  readonly isModularOrKFAdapter: boolean;
  readonly tonnage: number;
}): ISystemTechComponentFact {
  switch (params.family) {
    case 'smallCraft':
      return params.isPrimitive ? TA_SMALL_CRAFT_PRIMITIVE : TA_SMALL_CRAFT;
    case 'dropShip':
      return params.isPrimitive ? TA_DROPSHIP_PRIMITIVE : TA_DROPSHIP;
    case 'jumpShip':
      return params.isPrimitive ? TA_JUMPSHIP_PRIMITIVE : TA_JUMPSHIP;
    case 'warShip':
      return params.isPrimitive ? TA_JUMPSHIP_PRIMITIVE : TA_WARSHIP;
    case 'spaceStation':
      if (!params.isModularOrKFAdapter) return TA_SPACE_STATION;
      return params.tonnage > SPACE_STATION_MODULAR_MIN_WEIGHT
        ? TA_SPACE_STATION_MODULAR
        : TA_SPACE_STATION_KF_ADAPTER;
  }
}

// ---------------------------------------------------------------------------
// Pinned System TechAdvancement specs (MegaMek 48fcb2f64)
// ---------------------------------------------------------------------------

/** `Engine.STANDARD_FUSION_TA` (`Engine.java:808-813`) for placeholder `new Engine(400, 0, 0)`. */
export const TA_PLACEHOLDER_ENGINE = buildSystemFact({
  name: '400 Fusion',
  techBase: 'ALL',
  staticTechLevel: 0,
  is: {
    prototype: ex(JAVA_DATE_ES),
    production: ex(JAVA_DATE_ES),
    common: ap(2300),
  },
  clan: {
    prototype: ex(JAVA_DATE_ES),
    production: ex(JAVA_DATE_ES),
    common: ap(2300),
  },
});

/** `Aero.COCKPIT_TA[COCKPIT_STANDARD]` (`Aero.java:340-355`). */
export const TA_STANDARD_AERO_COCKPIT = buildSystemFact({
  name: 'Standard Cockpit',
  techBase: 'ALL',
  staticTechLevel: 1,
  is: { prototype: ap(2460), production: ex(2470), common: ex(2491) },
  clan: { prototype: ap(2460), production: ex(2470), common: ex(2491) },
});

/** `Dropship.getCollarTA()` (`Dropship.java:187-198,444-446`). */
export const TA_DROPSHIP_COLLAR = buildSystemFact({
  name: 'Docking Collar',
  techBase: 'ALL',
  staticTechLevel: 1,
  is: { prototype: ex(2458), production: ex(2470), common: ex(2500) },
  clan: { prototype: ex(2458), production: ex(2470), common: ex(2500) },
});

/** `Entity.TA_MIXED_TECH` (`Entity.java:1836-1846,1920-1922`). */
export const TA_MIXED_TECH = buildSystemFact({
  name: 'Mixed Tech',
  techBase: 'ALL',
  staticTechLevel: 1,
  is: { production: ap(3050), common: ap(3082) },
  clan: { production: ap(2820), common: ap(3082) },
});

/** `Entity.TA_ARMORED_COMPONENT` (`Entity.java:1848-1865,1731-1734,5100-5102`). */
export const TA_ARMORED_COMPONENT = buildSystemFact({
  name: 'Armored Component',
  techBase: 'ALL',
  staticTechLevel: 2,
  is: { prototype: ex(3061), production: ap(3082) },
  clan: { prototype: ex(3061), production: ap(3082) },
});

/** `EquipmentType.TA_STANDARD_STRUCTURE` (`EquipmentType.java:1139-1149`). */
export const TA_STANDARD_STRUCTURE = buildSystemFact({
  name: 'Standard Structure',
  techBase: 'ALL',
  staticTechLevel: 0,
  is: { prototype: ap(2430), production: ex(2439), common: ex(2505) },
  clan: { prototype: ap(2430), production: ex(2439), common: ex(2505) },
});

/** `EquipmentType.TA_NONE` (`EquipmentType.java:1150-1153,1159-1163`). */
export const TA_NONE_STRUCTURE = buildSystemFact({
  name: 'None',
  techBase: 'ALL',
  staticTechLevel: 0,
});

/** `EquipmentType.T_ARMOR_AEROSPACE` (`EquipmentType.java:126`). */
const T_ARMOR_AEROSPACE_CODE = 41;
/** `Dropship.COLLAR_NO_BOOM` (`Dropship.java:120`). */
export const DROPSHIP_COLLAR_NO_BOOM = 2;

/** `MiscType.createIndustrialStructure` collision for `armor_type == 14` (`ArmorIntroduction.ts:144-148`). */
const TA_INDUSTRIAL_STRUCTURE_COLLISION = buildSystemFact({
  name: 'Industrial',
  techBase: 'ALL',
  staticTechLevel: 1,
  is: { prototype: ex(2300), production: ex(2350), common: ex(2490) },
  clan: { prototype: ex(2300), production: ex(2350), common: ex(2490) },
});

export interface IResolvedLargeAerospaceArmorFact {
  readonly armorCode: number;
  readonly rawArmorClan: boolean;
  readonly normalizedArmorClan: boolean;
  readonly compositeFact: ISystemTechComponentFact;
  /**
   * Result of `EquipmentType.get(EquipmentType.getArmorTypeName(code, clan))`
   * (`TestEntity.java:1396-1397,1424`). `undefined` when Java returns `null`.
   */
  readonly stage2Fact?: ISystemTechComponentFact;
  readonly stage2ArmorTypeName: string;
}

function armorProgressionToSystemFact(
  progression: JavaArmorTechProgression,
): ISystemTechComponentFact {
  const staticLevel = SOURCE_RULES_LEVEL_ORDER[progression.staticTechLevel];
  return buildSystemFact({
    name: progression.name,
    techBase: progression.techBase,
    staticTechLevel: staticLevel,
    is: progression.is,
    clan: progression.clan,
  });
}

/**
 * Resolve uniform large-aerospace armor technology facts via
 * `@/types/construction/ArmorIntroduction` (`BLKFile.java:1950-1995`,
 * `Entity.java:1916-1918`, `TestEntity.java:1395-1451`).
 */
export function resolveLargeAerospaceArmorFact(params: {
  readonly rawArmorCode: number;
  readonly rawArmorClan: boolean;
  readonly unitClan: boolean;
  readonly isMixedTech: boolean;
}):
  | { readonly ok: true; readonly armor: IResolvedLargeAerospaceArmorFact }
  | { readonly ok: false; readonly reason: string } {
  const armorCode =
    params.rawArmorCode === 0 ? T_ARMOR_AEROSPACE_CODE : params.rawArmorCode;
  if (armorCode === JAVA_PATCHWORK_ARMOR_CODE) {
    return {
      ok: false,
      reason:
        'Patchwork armor (armor_type 7) is unsupported on large/advanced aerospace units (SmallCraft.java:953; Jumpship.java:1270)',
    };
  }
  const initialProg = getJavaArmorTechProgression(
    armorCode,
    params.rawArmorClan,
  );
  if (!initialProg) {
    return {
      ok: false,
      reason: `Unsupported armor_type code ${armorCode} (not in pinned MegaMek ArmorType table)`,
    };
  }

  // BLKFile.java:1965-1995 (normalizeAllTechBaseArmor): non-mixed ALL-tech-base
  // armor normalizes its armorTechLevel to match the unit's side.
  const normalizedArmorClan =
    !params.isMixedTech && initialProg.techBase === 'ALL'
      ? params.unitClan
      : params.rawArmorClan;
  const effectiveProg =
    normalizedArmorClan === params.rawArmorClan
      ? initialProg
      : (getJavaArmorTechProgression(armorCode, normalizedArmorClan) ??
        initialProg);

  const compositeFact = armorProgressionToSystemFact(effectiveProg);
  // EquipmentType.getArmorTypeName(code, clan) (`EquipmentType.java:1086-1089`).
  const stage2ArmorTypeName = `${normalizedArmorClan ? 'Clan ' : 'IS '}${effectiveProg.name}`;

  let stage2Fact: ISystemTechComponentFact | undefined;
  if (!isSupportBarArmorCode(armorCode)) {
    if (armorCode === 14) {
      stage2Fact = TA_INDUSTRIAL_STRUCTURE_COLLISION;
    } else {
      const directMatch = normalizedArmorClan
        ? effectiveProg.techBase === 'CLAN' ||
          effectiveProg.techBase === 'ALL' ||
          armorCode === 34
        : effectiveProg.techBase === 'IS' || effectiveProg.techBase === 'ALL';
      if (directMatch) {
        stage2Fact = compositeFact;
      }
    }
  }

  return {
    ok: true,
    armor: {
      armorCode,
      rawArmorClan: params.rawArmorClan,
      normalizedArmorClan,
      compositeFact,
      ...(stage2Fact ? { stage2Fact } : {}),
      stage2ArmorTypeName,
    },
  };
}

const ORDINAL_TO_SOURCE_LEVEL: Readonly<
  Record<SimpleRulesOrdinal, SourceRulesLevel>
> = [
  RulesLevel.INTRODUCTORY,
  RulesLevel.STANDARD,
  RulesLevel.ADVANCED,
  RulesLevel.EXPERIMENTAL,
  UNOFFICIAL_RULES_LEVEL,
];

/** Exact `TechConstants.getLevelDisplayableName` (`TechConstants.java:124-135`, `messages.properties`). */
const COMPOUND_TECH_DISPLAY_NAMES: Readonly<Record<CompoundTechLevel, string>> =
  {
    0: 'IS Introductory Box Set',
    1: 'IS TW non-box set',
    2: 'Clan TW',
    5: 'IS advanced',
    6: 'Clan advanced',
    7: 'IS experimental',
    8: 'Clan experimental',
    9: 'IS unofficial',
    10: 'Clan unofficial',
  };

export function formatCompoundTechLevelName(level: CompoundTechLevel): string {
  return COMPOUND_TECH_DISPLAY_NAMES[level];
}

/** Exact `TechConstants.convertFromSimpleLevel(simple, isClan)` (`TechConstants.java:191-227`). */
export function convertSimpleOrdinalToCompoundLevel(
  ordinal: SimpleRulesOrdinal,
  isClan: boolean,
): CompoundTechLevel {
  if (ordinal === 0) return 0;
  return toCompoundTechLevel({
    chassisTechBase: isClan ? TechBase.CLAN : TechBase.INNER_SPHERE,
    rulesLevel: ORDINAL_TO_SOURCE_LEVEL[ordinal],
  });
}
