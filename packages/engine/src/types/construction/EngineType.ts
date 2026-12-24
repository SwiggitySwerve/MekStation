/**
 * Engine Type Definitions
 *
 * Defines all standard BattleTech engine types with their characteristics.
 */

import { RulesLevel } from '../enums/RulesLevel';
import { TechBase } from '../enums/TechBase';

/**
 * Engine type enumeration
 */
export enum EngineType {
  STANDARD = 'Standard Fusion',
  XL_IS = 'XL Engine (IS)',
  XL_CLAN = 'XL Engine (Clan)',
  LIGHT = 'Light Engine',
  /** Inner Sphere side; mek editor and combat state name the Clan side below. */
  XXL = 'XXL Engine',
  XXL_CLAN = 'XXL Engine (Clan)',
  COMPACT = 'Compact Engine',
  ICE = 'Internal Combustion',
  FUEL_CELL = 'Fuel Cell',
  FISSION = 'Fission',
}

/**
 * Engines only vehicles carry: MegaMek 48fcb2f6 Engine.NONE (8), STEAM (10)
 * and BATTERY (11) (Engine.java:100-103). Kept out of EngineType, which Mek
 * construction tables index exhaustively.
 */
export enum VehicleOnlyEngineType {
  NONE = 'None',
  STEAM = 'Steam',
  BATTERY = 'Battery',
}

/** Engine identity a vehicle can hold. */
export type VehicleEngineType = EngineType | VehicleOnlyEngineType;

/**
 * Engine types MegaMek 48fcb2f6 Engine.isFusion treats as non-fusion
 * (Engine.java:361-365). Every other engine, including one this table does
 * not recognise, is fusion.
 */
export const NON_FUSION_ENGINE_TYPES: ReadonlySet<VehicleEngineType> = new Set([
  EngineType.ICE,
  EngineType.FUEL_CELL,
  EngineType.FISSION,
  VehicleOnlyEngineType.NONE,
  VehicleOnlyEngineType.STEAM,
  VehicleOnlyEngineType.BATTERY,
]);

/** Engine.isFusion (Engine.java:352-365) at MegaMek 48fcb2f6. */
export function isFusionEngineType(engineType: VehicleEngineType): boolean {
  return !NON_FUSION_ENGINE_TYPES.has(engineType);
}

/**
 * Engine definition with all characteristics
 */
export interface EngineDefinition {
  readonly type: EngineType;
  readonly name: string;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  /** Weight multiplier compared to standard fusion (1.0 = standard) */
  readonly weightMultiplier: number;
  /** Slots required in center torso (base, before rating brackets) */
  readonly ctSlots: number;
  /**
   * Slots required in each side torso of a standard chassis (0 for CT-only
   * engines). Read it through getEngineSideTorsoSlots.
   */
  readonly sideTorsoSlots: number;
  /** Can support fusion-powered equipment */
  readonly isFusion: boolean;
  /** Supports integral heat sinks */
  readonly supportsIntegralHeatSinks: boolean;
  /** Introduction year */
  readonly introductionYear: number;
}

/**
 * All engine type definitions
 */
export const ENGINE_DEFINITIONS: readonly EngineDefinition[] = [
  {
    type: EngineType.STANDARD,
    name: 'Standard Fusion',
    techBase: TechBase.INNER_SPHERE, // Available to both, but use IS as base
    rulesLevel: RulesLevel.INTRODUCTORY,
    weightMultiplier: 1.0,
    ctSlots: 6,
    sideTorsoSlots: 0,
    isFusion: true,
    supportsIntegralHeatSinks: true,
    introductionYear: 2020,
  },
  {
    type: EngineType.XL_IS,
    name: 'XL Engine (IS)',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weightMultiplier: 0.5,
    ctSlots: 6,
    sideTorsoSlots: 3,
    isFusion: true,
    supportsIntegralHeatSinks: true,
    introductionYear: 2579,
  },
  {
    type: EngineType.XL_CLAN,
    name: 'XL Engine (Clan)',
    techBase: TechBase.CLAN,
    rulesLevel: RulesLevel.STANDARD,
    weightMultiplier: 0.5,
    ctSlots: 6,
    sideTorsoSlots: 2,
    isFusion: true,
    supportsIntegralHeatSinks: true,
    introductionYear: 2824,
  },
  {
    type: EngineType.LIGHT,
    name: 'Light Engine',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weightMultiplier: 0.75,
    ctSlots: 6,
    sideTorsoSlots: 2,
    isFusion: true,
    supportsIntegralHeatSinks: true,
    introductionYear: 3062,
  },
  {
    type: EngineType.XXL,
    name: 'XXL Engine',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    // MegaMek 48fcb2f6 Engine.java divides by three before weight rounding.
    weightMultiplier: 1 / 3,
    ctSlots: 6,
    sideTorsoSlots: 6,
    isFusion: true,
    supportsIntegralHeatSinks: true,
    introductionYear: 3055,
  },
  {
    type: EngineType.XXL_CLAN,
    name: 'XXL Engine (Clan)',
    techBase: TechBase.CLAN,
    rulesLevel: RulesLevel.EXPERIMENTAL,
    weightMultiplier: 1 / 3,
    ctSlots: 6,
    sideTorsoSlots: 4,
    isFusion: true,
    supportsIntegralHeatSinks: true,
    introductionYear: 3055,
  },
  {
    type: EngineType.COMPACT,
    name: 'Compact Engine',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightMultiplier: 1.5,
    ctSlots: 3,
    sideTorsoSlots: 0,
    isFusion: true,
    supportsIntegralHeatSinks: true,
    introductionYear: 3068,
  },
  {
    type: EngineType.ICE,
    name: 'Internal Combustion',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    weightMultiplier: 2.0,
    ctSlots: 6,
    sideTorsoSlots: 0,
    isFusion: false,
    supportsIntegralHeatSinks: false,
    introductionYear: 1950,
  },
  {
    type: EngineType.FUEL_CELL,
    name: 'Fuel Cell',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightMultiplier: 1.2,
    ctSlots: 6,
    sideTorsoSlots: 0,
    isFusion: false,
    supportsIntegralHeatSinks: false,
    introductionYear: 2470,
  },
  {
    type: EngineType.FISSION,
    name: 'Fission',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    weightMultiplier: 1.75,
    ctSlots: 6,
    sideTorsoSlots: 0,
    isFusion: false,
    supportsIntegralHeatSinks: false,
    introductionYear: 2470,
  },
] as const;

/**
 * Get engine definition by type
 */
export function getEngineDefinition(
  type: EngineType,
): EngineDefinition | undefined {
  return ENGINE_DEFINITIONS.find((def) => def.type === type);
}

/**
 * Slots an engine takes in each side torso; a superheavy takes half, rounded up
 * (MegaMek 48fcb2f64 Engine.java:650-687, getSideTorsoCriticalSlots).
 */
export function getEngineSideTorsoSlots(
  type: EngineType,
  superheavy = false,
): number {
  const slots = getEngineDefinition(type)?.sideTorsoSlots ?? 0;
  return superheavy ? Math.ceil(slots / 2) : slots;
}

/** Either side of the XXL engine. */
export function isXXLEngineType(type: VehicleEngineType | undefined): boolean {
  return type === EngineType.XXL || type === EngineType.XXL_CLAN;
}

/**
 * The XXL engine of the given side; every other engine is returned unchanged.
 * Unit files and older drafts write one XXL name for both sides and state the
 * side as the engine's component tech base.
 */
export function resolveXXLEngineSide(
  type: EngineType,
  engineTechBase: TechBase,
): EngineType {
  if (!isXXLEngineType(type)) return type;
  return engineTechBase === TechBase.CLAN
    ? EngineType.XXL_CLAN
    : EngineType.XXL;
}

/**
 * Get all engine definitions for a tech base
 */
export function getEnginesForTechBase(techBase: TechBase): EngineDefinition[] {
  return ENGINE_DEFINITIONS.filter(
    (def) =>
      def.techBase === techBase || def.techBase === TechBase.INNER_SPHERE,
  );
}

interface JavaEngineDates {
  readonly is?: number;
  readonly clan?: number;
}
const both = (year: number): JavaEngineDates => ({ is: year, clan: year });

/**
 * Engine introduction dates MegaMek 48fcb2f6 uses in the intro-year check
 * (TestEntity.hasIncorrectIntroYear:1594-1607), per BLK engine identity
 * (blkEngineName, BLKFile.java:80-93) and Engine.getTechAdvancement's variant
 * (Engine.java:1016-1099): Clan flag, and Large for a rating above 400 (:259).
 * TechAdvancement.getIntroductionDate:691-699 takes the prototype date, else
 * production, five years earlier when approximate (:720-735); DATE_ES 2100 and
 * DATE_PS 1950 (ITechnology.java:54-55). Combat-vehicle engines only: support
 * engines (SUPPORT_VEE_ENGINE) are not here, and NONE has no engine (hasEngine).
 */
function javaEngineDates(
  blkName: string,
  clanEngine: boolean,
  large: boolean,
): JavaEngineDates | undefined {
  switch (blkName) {
    case 'ICE': // LARGE_ICE_TA :831 (production 2630); STANDARD_ICE_TA :824 (DATE_ES)
      return large ? both(2630) : both(2100);
    case 'FUSION': // LARGE_FUSION_TA :815; STANDARD_FUSION_TA :808 (DATE_ES)
      return large ? both(2630) : both(2100);
    case 'XL': // CLAN_XL_TA :876 (2824 approx), LARGE_CLAN_XL_TA :895 (2850 approx),
      // IS_XL_TA :867, LARGE_IS_XL_TA :885 (2635 approx)
      if (clanEngine) return large ? { clan: 2845 } : { clan: 2819 };
      return large ? { is: 2630 } : { is: 2556 };
    case 'XXL': // CLAN_XXL_TA :913, LARGE_CLAN_XXL_TA :931, IS_XXL_TA :904, LARGE_IS_XXL_TA :922
      if (clanEngine) return large ? { clan: 2630 } : { clan: 3030 };
      return large ? { is: 2630 } : { is: 3055 };
    case 'FUEL_CELL': // FUEL_CELL_TA :948 (2300 approx)
      return both(2295);
    case 'LIGHT': // LARGE_LIGHT_FUSION_TA :849 (3064 approx); LIGHT_FUSION_TA :840 (3055 approx)
      return large ? { is: 3059 } : { is: 3050 };
    case 'COMPACT': // COMPACT_FUSION_TA :858 (3060 approx)
      return { is: 3055 };
    case 'FISSION': // FISSION_TA :940
      return both(2470);
    case 'MAGLEV': // SUPPORT_MAGLEV_TA :999 (DATE_ES)
      return both(2100);
    case 'STEAM': // SUPPORT_STEAM_TA :957 (DATE_PS)
    case 'BATTERY': // SUPPORT_BATTERY_TA :969
    case 'SOLAR': // SUPPORT_SOLAR_TA :981
    case 'EXTERNAL': // SUPPORT_EXTERNAL_TA :1011 (common DATE_PS)
      return both(1950);
    default:
      return undefined;
  }
}

/** Engine.TYPE_KEYS:109-112 with messages.properties:196-215 names. */
const JAVA_ENGINE_NAMES: Readonly<Record<string, string>> = {
  ICE: ' ICE',
  FUSION: ' Fusion',
  XL: ' XL',
  XXL: ' XXL',
  FUEL_CELL: ' Fuel Cell',
  LIGHT: ' Light',
  COMPACT: ' Compact',
  FISSION: ' Fission',
  MAGLEV: ' MagLev',
  STEAM: ' Steam',
  BATTERY: ' Battery',
  SOLAR: ' Solar',
  EXTERNAL: ' External',
};

/** MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, Engine.java:518-528.
 * Support designs use supportEngineInfo with no rating prefix.
 */
export function javaShortEngineName(
  blkName: string,
  rating: number,
): string | undefined {
  const typeName = JAVA_ENGINE_NAMES[blkName];
  return typeName ? `${rating}${typeName}` : undefined;
}

/**
 * The Java intro date and short name ("10 Fusion", Engine.getShortEngineName
 * :518-528) of a BLK engine, or undefined when it has no date for the unit's
 * side. A mixed-tech unit takes the earliest side (hasIncorrectIntroYear:1597-1599).
 */
export function javaEngineIntroduction(
  blkName: string,
  rating: number,
  clanEngine: boolean,
  clanUnit: boolean,
  mixed: boolean,
): { readonly name: string; readonly year: number } | undefined {
  const dates = javaEngineDates(blkName, clanEngine, rating > 400);
  const name = javaShortEngineName(blkName, rating);
  if (!dates || !name) return undefined;
  const sides = [dates.is, dates.clan].filter(
    (year): year is number => year !== undefined,
  );
  const year = mixed
    ? sides.length > 0
      ? Math.min(...sides)
      : undefined
    : clanUnit
      ? dates.clan
      : dates.is;
  return year === undefined ? undefined : { name, year };
}

/** How a BLK file names a 'Mech's engine; an XL or XXL name states its side apart. */
const BLK_NAMES: Readonly<Record<EngineType, string>> = {
  [EngineType.STANDARD]: 'FUSION',
  [EngineType.XL_IS]: 'XL',
  [EngineType.XL_CLAN]: 'XL',
  [EngineType.LIGHT]: 'LIGHT',
  [EngineType.XXL]: 'XXL',
  [EngineType.XXL_CLAN]: 'XXL',
  [EngineType.COMPACT]: 'COMPACT',
  [EngineType.ICE]: 'ICE',
  [EngineType.FUEL_CELL]: 'FUEL_CELL',
  [EngineType.FISSION]: 'FISSION',
};

/**
 * The year a 'Mech's engine is introduced, by its rating: an engine above 400
 * has dates of its own. Undefined when the unit's side has no date for it.
 */
export function getMechEngineIntroductionYear(
  type: EngineType,
  rating: number,
  clanUnit: boolean,
  mixed: boolean,
): number | undefined {
  const clanEngine =
    type === EngineType.XL_CLAN || type === EngineType.XXL_CLAN;
  return javaEngineIntroduction(
    BLK_NAMES[type],
    rating,
    clanEngine,
    clanUnit,
    mixed,
  )?.year;
}
