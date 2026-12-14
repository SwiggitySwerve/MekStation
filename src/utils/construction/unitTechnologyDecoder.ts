/**
 * Pure unit technology identity decoder and compound/simple level owner.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - MtfFile.java:828-909 (setTechLevel)
 * - BLKFile.java:654-742 (setTechLevel)
 * - BuildingBlock.java:108-120,206-291 (trim & scalar block reads)
 * - SimpleTechLevel.java:46-51,98-122 (compound <-> simple conversions)
 * - TechConstants.java:57-71,90-94,394-399 (T_* codes and isClan)
 * - Entity.java:1978-1983,2001-2008 (isClan, getTechBase, isMixedTech)
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/serialization-formats/spec.md
 */

import {
  parseJavaInt,
  trimBlkWhitespace,
} from '@/services/conversion/BlkParserService.helpers';
import { javaTrim } from '@/services/conversion/MTFParser.types';
import {
  ALL_RULES_LEVELS,
  RULES_LEVEL_ORDER,
  RulesLevel,
} from '@/types/enums/RulesLevel';
import { TechBase, isValidTechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const BARE_IS_INTRODUCTORY_YEAR = 3025;

/** Source rules level beyond the 4-member editor RulesLevel enum (MtfFile/BLK Level 5). */
export const UNOFFICIAL_RULES_LEVEL = 'Unofficial' as const;

export type SourceRulesLevel = RulesLevel | typeof UNOFFICIAL_RULES_LEVEL;

/** Legal per-entity TechConstants.T_* values (TechConstants.java:57-71). */
export type CompoundTechLevel = 0 | 1 | 2 | 5 | 6 | 7 | 8 | 9 | 10;

/** SimpleTechLevel ordinal 0..4 (SimpleTechLevel.java:46-51; TechConstants.java:90-94). */
export type SimpleRulesOrdinal = 0 | 1 | 2 | 3 | 4;

export const ALL_SOURCE_RULES_LEVELS: readonly SourceRulesLevel[] =
  Object.freeze([...ALL_RULES_LEVELS, UNOFFICIAL_RULES_LEVEL]);

export const SOURCE_RULES_LEVEL_ORDER: Readonly<
  Record<SourceRulesLevel, SimpleRulesOrdinal>
> = Object.freeze({
  [RulesLevel.INTRODUCTORY]: RULES_LEVEL_ORDER[RulesLevel.INTRODUCTORY] as 0,
  [RulesLevel.STANDARD]: RULES_LEVEL_ORDER[RulesLevel.STANDARD] as 1,
  [RulesLevel.ADVANCED]: RULES_LEVEL_ORDER[RulesLevel.ADVANCED] as 2,
  [RulesLevel.EXPERIMENTAL]: RULES_LEVEL_ORDER[RulesLevel.EXPERIMENTAL] as 3,
  [UNOFFICIAL_RULES_LEVEL]: 4,
});

export const ALL_COMPOUND_TECH_LEVELS: readonly CompoundTechLevel[] =
  Object.freeze([0, 1, 2, 5, 6, 7, 8, 9, 10]);

const COMPOUND_TECH_LEVEL_SET: ReadonlySet<number> = new Set(
  ALL_COMPOUND_TECH_LEVELS,
);

export interface IUnitTechnologyIdentity {
  /** Entity.isClan() side (Entity.java:1978-1983, 2001-2003). */
  readonly chassisTechBase: TechBase;
  readonly rulesLevel: SourceRulesLevel;
  readonly isMixedTech: boolean;
}

export class UnitTechnologyDecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnitTechnologyDecodeError';
  }
}

interface IMtfTechBaseSpec {
  readonly chassisTechBase: TechBase;
  readonly isMixedTech: boolean;
  readonly allowsIntroductory: boolean;
}

// MegaMek 48fcb2f64 MtfFile.java:830-908 (equalsIgnoreCase).
const MTF_TECH_BASE_SPECS: ReadonlyMap<string, IMtfTechBaseSpec> = new Map([
  [
    'inner sphere',
    {
      chassisTechBase: TechBase.INNER_SPHERE,
      isMixedTech: false,
      allowsIntroductory: true,
    },
  ],
  [
    'clan',
    {
      chassisTechBase: TechBase.CLAN,
      isMixedTech: false,
      allowsIntroductory: false,
    },
  ],
  [
    'mixed (is chassis)',
    {
      chassisTechBase: TechBase.INNER_SPHERE,
      isMixedTech: true,
      allowsIntroductory: false,
    },
  ],
  [
    'mixed (clan chassis)',
    {
      chassisTechBase: TechBase.CLAN,
      isMixedTech: true,
      allowsIntroductory: false,
    },
  ],
]);

const MTF_NUMERIC_RULES_LEVELS: ReadonlyMap<number, SourceRulesLevel> = new Map<
  number,
  SourceRulesLevel
>([
  [1, RulesLevel.INTRODUCTORY],
  [2, RulesLevel.STANDARD],
  [3, RulesLevel.ADVANCED],
  [4, RulesLevel.EXPERIMENTAL],
  [5, UNOFFICIAL_RULES_LEVEL],
]);

function makeIdentity(
  chassisTechBase: TechBase,
  rulesLevel: SourceRulesLevel,
  isMixedTech: boolean,
): IUnitTechnologyIdentity {
  return { chassisTechBase, rulesLevel, isMixedTech };
}

// MegaMek 48fcb2f64 BLKFile.java:676-735 (case-sensitive switch; bare "IS" is year-dependent).
const BLK_STATIC_TECH_TYPES: ReadonlyMap<string, IUnitTechnologyIdentity> =
  new Map([
    [
      'IS Level 1',
      makeIdentity(TechBase.INNER_SPHERE, RulesLevel.INTRODUCTORY, false),
    ],
    [
      'IS Level 2',
      makeIdentity(TechBase.INNER_SPHERE, RulesLevel.STANDARD, false),
    ],
    [
      'IS Level 3',
      makeIdentity(TechBase.INNER_SPHERE, RulesLevel.ADVANCED, false),
    ],
    [
      'IS Level 4',
      makeIdentity(TechBase.INNER_SPHERE, RulesLevel.EXPERIMENTAL, false),
    ],
    [
      'IS Level 5',
      makeIdentity(TechBase.INNER_SPHERE, UNOFFICIAL_RULES_LEVEL, false),
    ],
    ['Clan', makeIdentity(TechBase.CLAN, RulesLevel.STANDARD, false)],
    ['Clan Level 2', makeIdentity(TechBase.CLAN, RulesLevel.STANDARD, false)],
    ['Clan Level 3', makeIdentity(TechBase.CLAN, RulesLevel.ADVANCED, false)],
    [
      'Clan Level 4',
      makeIdentity(TechBase.CLAN, RulesLevel.EXPERIMENTAL, false),
    ],
    [
      'Clan Level 5',
      makeIdentity(TechBase.CLAN, UNOFFICIAL_RULES_LEVEL, false),
    ],
    [
      'Mixed (IS Chassis)',
      makeIdentity(TechBase.INNER_SPHERE, RulesLevel.STANDARD, true),
    ],
    [
      'Mixed (IS Chassis) Advanced',
      makeIdentity(TechBase.INNER_SPHERE, RulesLevel.ADVANCED, true),
    ],
    [
      'Mixed (IS Chassis) Experimental',
      makeIdentity(TechBase.INNER_SPHERE, RulesLevel.EXPERIMENTAL, true),
    ],
    [
      'Mixed (IS Chassis) Unofficial',
      makeIdentity(TechBase.INNER_SPHERE, UNOFFICIAL_RULES_LEVEL, true),
    ],
    [
      'Mixed (Clan Chassis)',
      makeIdentity(TechBase.CLAN, RulesLevel.STANDARD, true),
    ],
    [
      'Mixed (Clan Chassis) Advanced',
      makeIdentity(TechBase.CLAN, RulesLevel.ADVANCED, true),
    ],
    [
      'Mixed (Clan Chassis) Experimental',
      makeIdentity(TechBase.CLAN, RulesLevel.EXPERIMENTAL, true),
    ],
    [
      'Mixed (Clan Chassis) Unofficial',
      makeIdentity(TechBase.CLAN, UNOFFICIAL_RULES_LEVEL, true),
    ],
  ]);

const COMPOUND_TO_SIMPLE_LEVEL: ReadonlyMap<
  CompoundTechLevel,
  SourceRulesLevel
> = new Map<CompoundTechLevel, SourceRulesLevel>([
  [0, RulesLevel.INTRODUCTORY],
  [1, RulesLevel.STANDARD],
  [2, RulesLevel.STANDARD],
  [5, RulesLevel.ADVANCED],
  [6, RulesLevel.ADVANCED],
  [7, RulesLevel.EXPERIMENTAL],
  [8, RulesLevel.EXPERIMENTAL],
  [9, UNOFFICIAL_RULES_LEVEL],
  [10, UNOFFICIAL_RULES_LEVEL],
]);

/**
 * Exact MtfFile.java:828-909 decoding.
 * Case-insensitive tech base matching with Java String.trim and Integer.parseInt;
 * throws UnitTechnologyDecodeError on bare "Mixed", unknown values, or level 1
 * on Clan/Mixed chassis.
 */
export function decodeMtfUnitTechnology(
  techBase: string,
  rulesLevel: string,
): IUnitTechnologyIdentity {
  if (typeof techBase !== 'string') {
    throw new UnitTechnologyDecodeError(
      `Invalid MTF tech base: expected string, got ${typeof techBase}`,
    );
  }
  const trimmedBase = javaTrim(techBase);
  const lowerBase = trimmedBase.toLowerCase();
  if (lowerBase === 'mixed') {
    throw new UnitTechnologyDecodeError(
      'Unsupported MTF tech base: "Mixed" is not allowed by itself; specify "Mixed (IS Chassis)" or "Mixed (Clan Chassis)"',
    );
  }
  const spec = MTF_TECH_BASE_SPECS.get(lowerBase);
  if (!spec) {
    throw new UnitTechnologyDecodeError(
      `Unsupported MTF tech base: ${JSON.stringify(trimmedBase)}`,
    );
  }

  if (typeof rulesLevel !== 'string') {
    throw new UnitTechnologyDecodeError(
      `Invalid MTF rules level: expected string, got ${typeof rulesLevel}`,
    );
  }
  const trimmedLevel = javaTrim(rulesLevel);
  const parsedLevel = parseJavaInt(trimmedLevel);
  if (parsedLevel === undefined) {
    throw new UnitTechnologyDecodeError(
      `Invalid MTF rules level: ${JSON.stringify(rulesLevel)}`,
    );
  }
  const mappedLevel = MTF_NUMERIC_RULES_LEVELS.get(parsedLevel);
  if (
    mappedLevel === undefined ||
    (parsedLevel === 1 && !spec.allowsIntroductory)
  ) {
    throw new UnitTechnologyDecodeError(
      `Unsupported MTF rules level ${JSON.stringify(trimmedLevel)} for tech base ${JSON.stringify(trimmedBase)}`,
    );
  }

  return {
    chassisTechBase: spec.chassisTechBase,
    rulesLevel: mappedLevel,
    isMixedTech: spec.isMixedTech,
  };
}

/**
 * Exact BLKFile.java:654-742 decoding.
 * Case-sensitive `<type>` switch with Java String.trim (BuildingBlock.java:113),
 * bare "IS" year==3025 -> Introductory default, bare "Clan" -> Standard,
 * Mixed IS/Clan chassis variants, and Level 5 / Unofficial.
 */
export function decodeBlkUnitTechnology(
  type: string,
  year: number,
): IUnitTechnologyIdentity {
  if (
    typeof year !== 'number' ||
    !Number.isInteger(year) ||
    year < INT32_MIN ||
    year > INT32_MAX
  ) {
    throw new UnitTechnologyDecodeError(
      `Invalid BLK year: ${String(year)} (expected 32-bit integer)`,
    );
  }
  if (typeof type !== 'string') {
    throw new UnitTechnologyDecodeError(
      `Invalid BLK tech type: expected string, got ${typeof type}`,
    );
  }

  const trimmedType = trimBlkWhitespace(type);
  if (trimmedType === 'IS') {
    return {
      chassisTechBase: TechBase.INNER_SPHERE,
      rulesLevel:
        year === BARE_IS_INTRODUCTORY_YEAR
          ? RulesLevel.INTRODUCTORY
          : RulesLevel.STANDARD,
      isMixedTech: false,
    };
  }
  if (trimmedType === 'Mixed') {
    throw new UnitTechnologyDecodeError(
      'Unsupported BLK tech type: "Mixed" is not allowed by itself; specify "Mixed (IS Chassis)" or "Mixed (Clan Chassis)"',
    );
  }

  const entry = BLK_STATIC_TECH_TYPES.get(trimmedType);
  if (!entry) {
    throw new UnitTechnologyDecodeError(
      `Unsupported BLK tech type: ${JSON.stringify(trimmedType)}`,
    );
  }
  return { ...entry };
}

export function isCompoundTechLevel(
  value: unknown,
): value is CompoundTechLevel {
  return typeof value === 'number' && COMPOUND_TECH_LEVEL_SET.has(value);
}

/**
 * Maps `(chassisTechBase, rulesLevel)` to its TechConstants.T_* integer
 * (SimpleTechLevel.java:98-106; TechConstants.java:57-71).
 * Rejects `(TechBase.CLAN, RulesLevel.INTRODUCTORY)` because no Clan Introductory
 * entity compound level exists (MtfFile.java:850-866; BLKFile.java:691-703;
 * Entity.java:1978-1983).
 */
export function toCompoundTechLevel(
  identity: Pick<IUnitTechnologyIdentity, 'chassisTechBase' | 'rulesLevel'>,
): CompoundTechLevel {
  if (!identity || !isValidTechBase(identity.chassisTechBase)) {
    throw new UnitTechnologyDecodeError(
      `Invalid chassisTechBase: ${JSON.stringify(identity?.chassisTechBase)}`,
    );
  }
  const clan = identity.chassisTechBase === TechBase.CLAN;
  switch (identity.rulesLevel) {
    case RulesLevel.INTRODUCTORY:
      if (clan) {
        throw new UnitTechnologyDecodeError(
          'Invalid technology identity: Clan chassis cannot have Introductory rules level',
        );
      }
      return 0;
    case RulesLevel.STANDARD:
      return clan ? 2 : 1;
    case RulesLevel.ADVANCED:
      return clan ? 6 : 5;
    case RulesLevel.EXPERIMENTAL:
      return clan ? 8 : 7;
    case UNOFFICIAL_RULES_LEVEL:
      return clan ? 10 : 9;
    default:
      throw new UnitTechnologyDecodeError(
        `Invalid SourceRulesLevel: ${JSON.stringify(identity.rulesLevel)}`,
      );
  }
}

/** Exact SimpleTechLevel.convertCompoundToSimple (SimpleTechLevel.java:114-122) for entity levels. */
export function toSimpleRulesLevel(level: CompoundTechLevel): SourceRulesLevel {
  if (!isCompoundTechLevel(level)) {
    throw new UnitTechnologyDecodeError(
      `Unsupported compound tech level: ${String(level)}`,
    );
  }
  return COMPOUND_TO_SIMPLE_LEVEL.get(level)!;
}

/** Exact SimpleTechLevel.convertCompoundToSimple(level).ordinal() (SimpleTechLevel.java:46-51,114-122). */
export function toSimpleRulesOrdinal(
  level: CompoundTechLevel,
): SimpleRulesOrdinal {
  return SOURCE_RULES_LEVEL_ORDER[toSimpleRulesLevel(level)];
}

/**
 * Derives Entity.getTechBase() / Entity.isClan() side from a compound level
 * (Entity.java:1978-1983,2001-2003; TechConstants.java:394-399), reusing the
 * shared ArmorTechSide.isClanTechLevel owner.
 */
export function toChassisTechBase(level: CompoundTechLevel): TechBase {
  if (!isCompoundTechLevel(level)) {
    throw new UnitTechnologyDecodeError(
      `Unsupported compound tech level: ${String(level)}`,
    );
  }
  return isClanTechLevel(level) ? TechBase.CLAN : TechBase.INNER_SPHERE;
}
