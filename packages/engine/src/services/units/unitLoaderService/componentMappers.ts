/**
 * Unit Loader Service - Component Type Mappers
 *
 * Functions for mapping string values from serialized units to typed enums.
 */

import type { IUnitContract } from '@/types/contracts';
import type { UnitFamily } from '@/types/unit/UnitIndex';
import type { IUnitPublicationSource } from '@/types/unit/UnitPublication';

import {
  IArmorAllocation,
  createEmptyArmorAllocation,
} from '@/types/construction/ArmorAllocation';
import {
  ArmorTypeEnum,
  getNativeArmorType,
} from '@/types/construction/ArmorType';
import {
  CockpitType,
  getNativeCockpitType,
} from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType, getNativeGyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import {
  InternalStructureType,
  mapSerializedStructureType,
} from '@/types/construction/InternalStructureType';
import {
  TechBaseMode,
  type IUnitTechBaseIdentity,
  resolveUnitChassisTechBase,
  pickUnitTechBaseIdentity,
} from '@/types/construction/TechBaseConfiguration';
import { RULES_LEVEL_TAGS, RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { ARMOR_IDENTITY_ROWS } from '@/types/formats/ArmorIdentity';
import { getEraForYear } from '@/types/temporal/Era';

type RawArmorValue = number | { front: number; rear: number };
type RearArmorField = 'centerTorsoRear' | 'leftTorsoRear' | 'rightTorsoRear';

const ENGINE_TYPE_BY_NORMALIZED_VALUE: Readonly<Record<string, EngineType>> = {
  FUSION: EngineType.STANDARD,
  STANDARD: EngineType.STANDARD,
  STANDARDFUSION: EngineType.STANDARD,
  XLIS: EngineType.XL_IS,
  XLENGINEIS: EngineType.XL_IS,
  XLCLAN: EngineType.XL_CLAN,
  CLANXL: EngineType.XL_CLAN,
  XLENGINECLAN: EngineType.XL_CLAN,
  LIGHT: EngineType.LIGHT,
  LIGHTENGINE: EngineType.LIGHT,
  XXL: EngineType.XXL,
  XXLENGINE: EngineType.XXL,
  // A bare XXL token names no side: mek state adds it from the engine's component
  // tech base (resolveXXLEngineSide); vehicles and aerospace keep their own flag.
  // The normalizer keeps parentheses.
  'XXLENGINE(CLAN)': EngineType.XXL_CLAN,
  'XXLENGINE(IS)': EngineType.XXL,
  COMPACT: EngineType.COMPACT,
  COMPACTENGINE: EngineType.COMPACT,
  ICE: EngineType.ICE,
  INTERNALCOMBUSTION: EngineType.ICE,
  FUELCELL: EngineType.FUEL_CELL,
  FISSION: EngineType.FISSION,
};

const ENGINE_TYPE_VALUES: ReadonlySet<string> = new Set(
  Object.values(EngineType),
);
const ARMOR_TYPE_VALUES: ReadonlySet<string> = new Set(
  Object.values(ArmorTypeEnum),
);
const HEAT_SINK_TYPE_VALUES: ReadonlySet<string> = new Set(
  Object.values(HeatSinkType),
);

export const REAR_ARMOR_FIELD_BY_LOCATION: Readonly<
  Partial<Record<MechLocation, RearArmorField>>
> = {
  [MechLocation.CENTER_TORSO]: 'centerTorsoRear',
  [MechLocation.LEFT_TORSO]: 'leftTorsoRear',
  [MechLocation.RIGHT_TORSO]: 'rightTorsoRear',
};

/**
 * Map engine type string to EngineType enum. An EngineType value is returned
 * unchanged: it already encodes the tech base, so techBase is not consulted.
 */
export function mapEngineType(typeStr: string, techBase: TechBase): EngineType {
  if (ENGINE_TYPE_VALUES.has(typeStr)) return typeStr as EngineType;
  const normalized = typeStr.toUpperCase().replace(/[_\s-]/g, '');

  if (normalized === 'XL' || normalized === 'XLENGINE') {
    return techBase === TechBase.CLAN ? EngineType.XL_CLAN : EngineType.XL_IS;
  }

  return ENGINE_TYPE_BY_NORMALIZED_VALUE[normalized] ?? EngineType.STANDARD;
}

/**
 * Map gyro type string to GyroType enum
 */
export function mapGyroType(typeStr: string): GyroType {
  const native = getNativeGyroType(typeStr);
  if (native) return native;
  const normalized = typeStr.toUpperCase().replace(/[_\s-]/g, '');

  if (normalized === 'XL' || normalized === 'XLGYRO') {
    return GyroType.XL;
  }
  if (normalized === 'COMPACT' || normalized === 'COMPACTGYRO') {
    return GyroType.COMPACT;
  }
  if (
    normalized === 'HEAVYDUTY' ||
    normalized === 'HEAVYDUTYGYRO' ||
    normalized === 'HD'
  ) {
    return GyroType.HEAVY_DUTY;
  }
  if (normalized === 'SUPERHEAVY' || normalized === 'SUPERHEAVYGYRO') {
    return GyroType.SUPERHEAVY;
  }

  return GyroType.STANDARD;
}

/**
 * Map structure type string to InternalStructureType enum
 */
export function mapStructureType(
  typeStr: string,
  techBase: TechBase,
): InternalStructureType {
  return mapSerializedStructureType(typeStr, techBase);
}

/**
 * Map cockpit type string to CockpitType enum
 */
export function mapCockpitType(typeStr: string): CockpitType {
  return getNativeCockpitType(typeStr) ?? CockpitType.STANDARD;
}

/**
 * Map heat sink type string to HeatSinkType enum. A HeatSinkType value is
 * returned unchanged.
 */
export function mapHeatSinkType(typeStr: string): HeatSinkType {
  if (HEAT_SINK_TYPE_VALUES.has(typeStr)) return typeStr as HeatSinkType;
  const normalized = typeStr.toUpperCase().replace(/[_\s-]/g, '');

  if (
    normalized === 'DOUBLE' ||
    normalized === 'DOUBLEIS' ||
    normalized === 'DHS'
  ) {
    return HeatSinkType.DOUBLE_IS;
  }
  if (normalized === 'DOUBLECLAN') {
    return HeatSinkType.DOUBLE_CLAN;
  }
  if (normalized === 'LASER') {
    return HeatSinkType.LASER;
  }
  if (normalized === 'COMPACT') {
    return HeatSinkType.COMPACT;
  }

  return HeatSinkType.SINGLE;
}

/**
 * Map armor type string to ArmorTypeEnum. An ArmorTypeEnum value is returned
 * unchanged: it already encodes the tech base, so techBase is not consulted.
 */
export function resolveArmorType(
  typeStr: string,
  techBase: TechBase,
): ArmorTypeEnum | undefined {
  if (ARMOR_TYPE_VALUES.has(typeStr)) return typeStr as ArmorTypeEnum;
  const native = getNativeArmorType(typeStr);
  if (native) return native;
  const normalized = typeStr.toUpperCase().replace(/[_\s-]/g, '');

  if (normalized === ArmorTypeEnum.STANDARD.toUpperCase()) {
    return ArmorTypeEnum.STANDARD;
  }

  if (normalized === 'FERROFIBROUS' || normalized === 'FERRO') {
    return techBase === TechBase.CLAN
      ? ArmorTypeEnum.FERRO_FIBROUS_CLAN
      : ArmorTypeEnum.FERRO_FIBROUS_IS;
  }
  if (normalized === 'FERROFIBROUSIS') {
    return ArmorTypeEnum.FERRO_FIBROUS_IS;
  }
  if (normalized === 'FERROFIBROUSCLAN') {
    return ArmorTypeEnum.FERRO_FIBROUS_CLAN;
  }
  if (normalized === 'LIGHTFERRO' || normalized === 'LIGHTFERROFIBROUS') {
    return ArmorTypeEnum.LIGHT_FERRO;
  }
  if (normalized === 'HEAVYFERRO' || normalized === 'HEAVYFERROFIBROUS') {
    return ArmorTypeEnum.HEAVY_FERRO;
  }
  if (normalized === 'STEALTH') {
    return ArmorTypeEnum.STEALTH;
  }
  if (normalized === 'REACTIVE') {
    return ArmorTypeEnum.REACTIVE;
  }
  if (normalized === 'REFLECTIVE' || normalized === 'LASERREFLECTIVE') {
    return ArmorTypeEnum.REFLECTIVE;
  }
  if (normalized === 'HARDENED') {
    return ArmorTypeEnum.HARDENED;
  }
  if (normalized === 'FERROLAMELLOR') {
    return ArmorTypeEnum.FERRO_LAMELLOR;
  }
  if (normalized === 'BALLISTICREINFORCED') {
    return ArmorTypeEnum.BALLISTIC_REINFORCED;
  }
  // The facade retains the existing Standard fallback for unresolved identities.

  return undefined;
}

/** Preserve the existing fallback; diagnostics read the same resolution result. */
export function mapArmorType(
  typeStr: string,
  techBase: TechBase,
): ArmorTypeEnum {
  return resolveArmorType(typeStr, techBase) ?? ArmorTypeEnum.STANDARD;
}

/**
 * Map tech base string to TechBase enum
 */
export function mapTechBase(techBaseStr: string): TechBase {
  const normalized = techBaseStr.toUpperCase().replace(/[_\s-]/g, '');

  if (normalized === 'CLAN') {
    return TechBase.CLAN;
  }
  if (normalized === 'MIXED') {
    return TechBase.INNER_SPHERE; // Mixed defaults to IS base
  }

  return TechBase.INNER_SPHERE;
}

/**
 * Map unit tech base string to TechBaseMode.
 * Mixed tech applies at the unit level (TechBaseMode), while components remain binary (TechBase).
 */
export function mapTechBaseMode(techBaseStr: string): TechBaseMode {
  const normalized = techBaseStr.toUpperCase().replace(/[_\s-]/g, '');

  if (normalized === 'CLAN') {
    return TechBaseMode.CLAN;
  }
  if (normalized === 'MIXED') {
    return TechBaseMode.MIXED;
  }

  return TechBaseMode.INNER_SPHERE;
}

/** Plain definition facts that can state a component's technology side. */
interface IComponentTechSideSource {
  readonly techBase?: unknown;
  readonly componentTechBases?: Readonly<Partial<Record<string, unknown>>>;
  readonly engine?: { readonly type?: unknown };
}

/**
 * The technology side a definition states for one component (rows 2.1.3,
 * 2.1.5). A stated `componentTechBases` side wins; a pure definition's own tech
 * base answers otherwise. A Mixed definition that states no side is unknown
 * (`undefined`), never Inner Sphere: the converter states every Mixed side the
 * pinned loaders derive (MegaMek 48fcb2f64 BLKFile.java:1951-1958,
 * MtfFile.java:387-392), so absence is not evidence.
 */
export function resolveDefinitionComponentTechBase(
  definition: IComponentTechSideSource,
  component: 'armor' | 'engine',
): TechBase | undefined {
  const stated = definition.componentTechBases?.[component];
  if (stated === 'CLAN') return TechBase.CLAN;
  if (stated === 'INNER_SPHERE') return TechBase.INNER_SPHERE;
  const techBase = String(definition.techBase ?? 'INNER_SPHERE');
  return mapTechBaseMode(techBase) === TechBaseMode.MIXED
    ? undefined
    : mapTechBase(techBase);
}

/**
 * BLKFile.java:501-525,1950-1958 and ArmorType.java:96-101,834-849,895-915
 * (MegaMek 48fcb2f64). Uniform BLK codes 2 and 3 carry their side in the
 * level. Explicit editor tags keep their side even on an opposite chassis.
 * MTF source spellings continue to use their own vocabulary.
 */
export function resolveBlkArmorIdentity(
  tag: string,
  armorTechBase: TechBase,
): ArmorTypeEnum | undefined {
  switch (tag.trim().toUpperCase()) {
    case 'REACTIVE':
      return armorTechBase === TechBase.CLAN
        ? ArmorTypeEnum.REACTIVE_CLAN
        : ArmorTypeEnum.REACTIVE;
    case 'REACTIVE_CLAN':
      return ArmorTypeEnum.REACTIVE_CLAN;
    case 'REFLECTIVE':
      return armorTechBase === TechBase.CLAN
        ? ArmorTypeEnum.REFLECTIVE_CLAN
        : ArmorTypeEnum.REFLECTIVE;
    case 'REFLECTIVE_CLAN':
      return ArmorTypeEnum.REFLECTIVE_CLAN;
    default:
      return resolveArmorType(tag, armorTechBase);
  }
}

/** A BLK armor tag whose material depends on the selected tech side. */
export function isSideDependentArmorTag(tag: string): boolean {
  return (
    resolveBlkArmorIdentity(tag, TechBase.INNER_SPHERE) !==
    resolveBlkArmorIdentity(tag, TechBase.CLAN)
  );
}

let sidedArmorTypes: ReadonlyMap<ArmorTypeEnum, TechBase> | undefined;

/**
 * The side an editor armor type stands for when it is one half of an Inner
 * Sphere/Clan pair (a side-dependent tag resolves to it); otherwise none, so a
 * side-neutral armor never acquires an invented side.
 */
export function sidedArmorTechBase(
  armorType: ArmorTypeEnum,
): TechBase | undefined {
  sidedArmorTypes ??= new Map(
    ARMOR_IDENTITY_ROWS.filter((row) =>
      isSideDependentArmorTag(row.tag),
    ).flatMap((row) => [
      [
        resolveBlkArmorIdentity(row.tag, TechBase.INNER_SPHERE)!,
        TechBase.INNER_SPHERE,
      ],
      [resolveBlkArmorIdentity(row.tag, TechBase.CLAN)!, TechBase.CLAN],
    ]),
  );
  return sidedArmorTypes.get(armorType);
}

/**
 * A mek's engine side. Precedence: an engine token that names a side wins
 * (`mapEngineType`: CLAN_XL is Clan; XL takes the unit side, Inner Sphere on a
 * Mixed mek, where the converter writes XL only for an Inner Sphere engine
 * line, `battlemech.test.ts`); then the stated component side; then a
 * pure mek's tech base. A Mixed mek that states neither is unknown and this
 * returns `undefined`. Today its only caller, `deriveComponentTechBases`, falls
 * back to the binary editor default (Inner Sphere); C1's Stage A BV consumer is
 * the planned reader of unknown (see RULES.md, "Mixed Tech component sides").
 */
export function resolveMechEngineTechBase(
  definition: IComponentTechSideSource,
): TechBase | undefined {
  const token = definition.engine?.type;
  if (typeof token === 'string') {
    const engineType = mapEngineType(
      token,
      mapTechBase(String(definition.techBase ?? 'INNER_SPHERE')),
    );
    if (engineType === EngineType.XL_CLAN || engineType === EngineType.XXL_CLAN)
      return TechBase.CLAN;
    if (engineType === EngineType.XL_IS) return TechBase.INNER_SPHERE;
  }
  return resolveDefinitionComponentTechBase(definition, 'engine');
}

/**
 * Preserve unit identity after the existing component projection, including
 * saved binary editor snapshots. MegaMek 48fcb2f64 BLKFile.setTechLevel keeps
 * Mixed mode and chassis side separately; a binary fallback is not evidence.
 */
export function mapUnitTechBaseIdentity(
  family: UnitFamily,
  definition: IUnitContract,
): IUnitTechBaseIdentity & { readonly techBase?: TechBase } {
  if (
    mapTechBaseMode(definition.techBase ?? 'INNER_SPHERE') !==
    TechBaseMode.MIXED
  )
    return {};
  const chassisTechBase = resolveUnitChassisTechBase(family, definition);
  return {
    ...pickUnitTechBaseIdentity({
      techBaseMode: TechBaseMode.MIXED,
      chassisTechBase,
    }),
    ...(chassisTechBase === undefined ? {} : { techBase: chassisTechBase }),
  };
}

/**
 * Map rules level string to RulesLevel enum
 */
export function mapRulesLevel(levelStr: string): RulesLevel {
  const normalized = levelStr.toUpperCase().replace(/[_\s-]/g, '');

  if (normalized === 'INTRODUCTORY' || normalized === 'INTRO') {
    return RulesLevel.INTRODUCTORY;
  }
  if (normalized === 'ADVANCED') {
    return RulesLevel.ADVANCED;
  }
  // Unofficial has no level of its own here; the loaded tag keeps it for
  // saving and export (EnumParserRegistry reads it the same way).
  if (normalized === 'EXPERIMENTAL' || normalized === 'UNOFFICIAL') {
    return RulesLevel.EXPERIMENTAL;
  }
  // ERA is mapped to ADVANCED for now

  return RulesLevel.STANDARD;
}

export function mapUnitPublication(
  definition: Pick<
    IUnitContract,
    'year' | 'rulesLevel' | 'era' | 'role' | 'source'
  >,
  defaultYear: number,
): IUnitPublicationSource & {
  readonly year: number;
  readonly rulesLevel: RulesLevel;
} {
  const year = definition.year ?? defaultYear;
  const rulesLevel = mapRulesLevel(definition.rulesLevel ?? 'STANDARD');
  const era = definition.era;
  const rulesTag = definition.rulesLevel;
  const hasEra =
    typeof era === 'string' &&
    era.trim() &&
    definition.year !== undefined &&
    era !== getEraForYear(year);
  const hasRulesTag =
    typeof rulesTag === 'string' &&
    rulesTag.trim() &&
    rulesTag !== RULES_LEVEL_TAGS[rulesLevel];
  const sourcePublication = {
    ...(hasEra ? { year, era } : {}),
    ...(hasRulesTag ? { rulesLevel, rulesTag } : {}),
    ...(definition.role ? { role: definition.role } : {}),
    ...(definition.source ? { source: definition.source } : {}),
  };
  return {
    year,
    rulesLevel,
    ...(Object.keys(sourcePublication).length > 0 ? { sourcePublication } : {}),
  };
}

/**
 * Map MechLocation string to MechLocation enum
 */
export function mapMechLocation(locationStr: string): MechLocation | undefined {
  const normalized = locationStr.toUpperCase().replace(/[_\s-]/g, '');

  const locationMap: Record<string, MechLocation> = {
    // Universal locations
    HEAD: MechLocation.HEAD,
    HD: MechLocation.HEAD,
    CENTERTORSO: MechLocation.CENTER_TORSO,
    CT: MechLocation.CENTER_TORSO,
    LEFTTORSO: MechLocation.LEFT_TORSO,
    LT: MechLocation.LEFT_TORSO,
    RIGHTTORSO: MechLocation.RIGHT_TORSO,
    RT: MechLocation.RIGHT_TORSO,
    // Biped/Tripod/LAM arm locations
    LEFTARM: MechLocation.LEFT_ARM,
    LA: MechLocation.LEFT_ARM,
    RIGHTARM: MechLocation.RIGHT_ARM,
    RA: MechLocation.RIGHT_ARM,
    // Biped/Tripod/LAM leg locations
    LEFTLEG: MechLocation.LEFT_LEG,
    LL: MechLocation.LEFT_LEG,
    RIGHTLEG: MechLocation.RIGHT_LEG,
    RL: MechLocation.RIGHT_LEG,
    // Tripod center leg
    CENTERLEG: MechLocation.CENTER_LEG,
    CL: MechLocation.CENTER_LEG,
    // Quad/QuadVee leg locations
    FRONTLEFTLEG: MechLocation.FRONT_LEFT_LEG,
    FLL: MechLocation.FRONT_LEFT_LEG,
    FRONTRIGHTLEG: MechLocation.FRONT_RIGHT_LEG,
    FRL: MechLocation.FRONT_RIGHT_LEG,
    REARLEFTLEG: MechLocation.REAR_LEFT_LEG,
    RLL: MechLocation.REAR_LEFT_LEG,
    REARRIGHTLEG: MechLocation.REAR_RIGHT_LEG,
    RRL: MechLocation.REAR_RIGHT_LEG,
  };

  return locationMap[normalized];
}

/**
 * Set armor value for a specific location in IArmorAllocation
 */
function setArmorValue(
  result: IArmorAllocation,
  location: MechLocation,
  value: number,
): void {
  result[location] = value;
}

function isSplitArmorValue(value: unknown): value is {
  front: number;
  rear: number;
} {
  return (
    typeof value === 'object' &&
    value !== null &&
    'front' in value &&
    'rear' in value
  );
}

function setRearArmorValue(
  result: IArmorAllocation,
  location: MechLocation,
  value: number,
): void {
  const field = REAR_ARMOR_FIELD_BY_LOCATION[location];
  if (!field) {
    return;
  }

  result[field] = value;
}

function applyArmorAllocationEntry(
  result: IArmorAllocation,
  locationKey: string,
  value: RawArmorValue,
): void {
  const location = mapMechLocation(locationKey);
  if (location === undefined) {
    return;
  }

  if (typeof value === 'number') {
    setArmorValue(result, location, value);
    return;
  }

  if (!isSplitArmorValue(value)) {
    return;
  }

  setArmorValue(result, location, value.front);
  setRearArmorValue(result, location, value.rear);
}

/**
 * Map armor allocation from JSON format to IArmorAllocation
 */
export function mapArmorAllocation(
  allocation: Record<string, RawArmorValue> | undefined,
): IArmorAllocation {
  if (!allocation) {
    return createEmptyArmorAllocation();
  }

  const result = createEmptyArmorAllocation();

  for (const [locationKey, value] of Object.entries(allocation)) {
    applyArmorAllocationEntry(result, locationKey, value);
  }

  return result;
}
