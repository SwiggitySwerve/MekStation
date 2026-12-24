/**
 * Pure projection from a capital ship unit contract (`DropShip`, `JumpShip`,
 * `WarShip`, `Space Station`) into a native `IBlkDocument` for shared
 * `validateAerospaceSource` / `measureBlkSourceMass` construction checks.
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `BLKDropshipFile.java:67-245`
 *   - `BLKJumpshipFile.java:71-265`
 *   - `BLKWarshipFile.java:72-299`
 *   - `BLKSpaceStationFile.java:71-257`
 *   - `BLKFile.java:654-742,1950-1959`
 *   - `Jumpship.java:89-118`, `Warship.java:65-74`, `SpaceStation.java:70-71`
 */
import type { IUnitContract } from '@/types/contracts';

import { TechBase } from '@/types/enums/TechBase';
import { ARMOR_IDENTITY_ROWS } from '@/types/formats/ArmorIdentity';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import armorOrder from '@/types/formats/blk-aerospace-armor.json';
import blkArmorCodes from '@/types/formats/blk-armor-codes.json';
import {
  BLK_UNIT_TYPE_MAP,
  type IBlkDocument,
} from '@/types/formats/BlkFormat';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { validateAerospaceSource } from '@/utils/construction/aerospace/sourceValidation';
import { entryAt } from '@/utils/indexed';

type CapitalUnitType =
  | UnitType.DROPSHIP
  | UnitType.JUMPSHIP
  | UnitType.WARSHIP
  | UnitType.SPACE_STATION;

const CAPITAL_UNIT_TYPES: ReadonlySet<UnitType> = new Set([
  UnitType.DROPSHIP,
  UnitType.JUMPSHIP,
  UnitType.WARSHIP,
  UnitType.SPACE_STATION,
]);

/** Single-owner BLK `<UnitType>` tag lookup derived from `BLK_UNIT_TYPE_MAP`. */
const BLK_UNIT_TYPE_BY_ENUM: Readonly<Partial<Record<UnitType, string>>> =
  Object.fromEntries(
    Object.entries(BLK_UNIT_TYPE_MAP)
      .filter(([, unitType]) => CAPITAL_UNIT_TYPES.has(unitType))
      .map(([blkTag, unitType]) => [unitType, blkTag]),
  );

/**
 * Single-owner capital/aerospace armor tag -> BLK `armor_type` code table
 * derived from `ARMOR_IDENTITY_ROWS` (`BLK:aerospace`) + `blk-armor-codes.json`.
 */
function buildCapitalArmorCodes(): Readonly<Record<string, number>> {
  const codeByAerospaceTag = new Map<string, number>();
  for (const [rawCode, tag] of Object.entries(blkArmorCodes)) {
    const code = Number(rawCode);
    if (tag === 'STANDARD' && code === 0) {
      codeByAerospaceTag.set(tag, code);
    } else if (tag !== 'STANDARD' && !codeByAerospaceTag.has(tag)) {
      codeByAerospaceTag.set(tag, code);
    }
  }
  const out: Record<string, number> = { STANDARD: 0 };
  for (const row of ARMOR_IDENTITY_ROWS) {
    if (row.family !== 'BLK:aerospace') continue;
    const code = codeByAerospaceTag.get(row.tag);
    if (code !== undefined) {
      out[row.tag] = code;
    }
  }
  return Object.freeze(out);
}

export const ARMOR_CODES: Readonly<Record<string, number>> =
  buildCapitalArmorCodes();

/** Pinned 6-arc capital BLK `<armor>` order (`Jumpship.java:99-104`, `BLKJumpshipFile.java:229-235`). */
export const CAPITAL_ARMOR_ARCS: readonly string[] = [
  'NOSE',
  'FRONT_LEFT_SIDE',
  'FRONT_RIGHT_SIDE',
  'AFT',
  'AFT_LEFT_SIDE',
  'AFT_RIGHT_SIDE',
];

/** Contract equipment arc enum -> MegaMek BLK `<Location> Equipment` prefix. */
export const CONTRACT_ARC_TO_BLK_LOCATION: Readonly<Record<string, string>> = {
  NOSE: 'Nose',
  LEFT_SIDE: 'Left Side',
  RIGHT_SIDE: 'Right Side',
  AFT: 'Aft',
  HULL: 'Hull',
  FRONT_LEFT_SIDE: 'Left Front Side',
  FRONT_RIGHT_SIDE: 'Right Front Side',
  AFT_LEFT_SIDE: 'Aft Left Side',
  AFT_RIGHT_SIDE: 'Aft Right Side',
  LEFT_BROADSIDE: 'Left Broadsides',
  RIGHT_BROADSIDE: 'Right Broadsides',
};

const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

function parseSideToken(value: unknown): TechBase | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toUpperCase().replace(/\s+/g, '_');
  if (normalized === 'CLAN') return TechBase.CLAN;
  if (normalized === 'INNER_SPHERE' || normalized === 'IS') {
    return TechBase.INNER_SPHERE;
  }
  return undefined;
}

function rulesLevelNumber(rulesLevel: unknown, clan: boolean): number {
  const normalized =
    typeof rulesLevel === 'string' ? rulesLevel.trim().toUpperCase() : '';
  switch (normalized) {
    case 'INTRODUCTORY':
      return clan ? 2 : 1;
    case 'STANDARD':
      return 2;
    case 'ADVANCED':
      return 3;
    case 'EXPERIMENTAL':
      return 4;
    case 'UNOFFICIAL':
      return 5;
    default:
      return 2;
  }
}

function mixedRulesSuffix(rulesLevel: unknown): string {
  const normalized =
    typeof rulesLevel === 'string' ? rulesLevel.trim().toUpperCase() : '';
  switch (normalized) {
    case 'ADVANCED':
      return ' Advanced';
    case 'EXPERIMENTAL':
      return ' Experimental';
    case 'UNOFFICIAL':
      return ' Unofficial';
    default:
      return '';
  }
}

function resolveCapitalBlkTypeHeader(
  raw: Record<string, unknown>,
  definition: IUnitContract,
  componentTechBases?: Record<string, unknown>,
):
  | { readonly ok: true; readonly type: string }
  | { readonly ok: false; readonly reason: string } {
  if (typeof raw.sourceTechType === 'string' && raw.sourceTechType.trim()) {
    return { ok: true, type: raw.sourceTechType.trim() };
  }
  const rawTechBase =
    typeof definition.techBase === 'string'
      ? definition.techBase.trim().toUpperCase().replace(/\s+/g, '_')
      : '';
  if (rawTechBase === 'MIXED') {
    const chassisSide = parseSideToken(componentTechBases?.chassis);
    if (!chassisSide) {
      return {
        ok: false,
        reason:
          'Mixed-tech capital ship is missing chassis tech base (sourceTechType)',
      };
    }
    const label =
      chassisSide === TechBase.CLAN
        ? 'Mixed (Clan Chassis)'
        : 'Mixed (IS Chassis)';
    return { ok: true, type: `${label}${mixedRulesSuffix(raw.rulesLevel)}` };
  }
  const side = parseSideToken(definition.techBase);
  if (side === TechBase.CLAN) {
    return {
      ok: true,
      type: `Clan Level ${rulesLevelNumber(raw.rulesLevel, true)}`,
    };
  }
  if (side === TechBase.INNER_SPHERE) {
    return {
      ok: true,
      type: `IS Level ${rulesLevelNumber(raw.rulesLevel, false)}`,
    };
  }
  return {
    ok: false,
    reason: `Unsupported capital ship tech base: ${String(definition.techBase)}`,
  };
}

function resolveArmorArray(
  unitType: CapitalUnitType,
  byArc: Record<string, number> | undefined,
): number[] | undefined {
  if (!byArc || typeof byArc !== 'object') return undefined;
  const arcs =
    unitType === UnitType.DROPSHIP ? armorOrder.largeCraft : CAPITAL_ARMOR_ARCS;
  if (
    Object.keys(byArc).length !== arcs.length ||
    arcs.some((arc) => !Object.hasOwn(byArc, arc))
  ) {
    return undefined;
  }
  return arcs.map((arc) => entryAt(byArc, arc));
}

export type CapitalConstructionProjection =
  | { readonly kind: 'absent' }
  | { readonly kind: 'incomplete'; readonly reason: string }
  | { readonly kind: 'document'; readonly document: IBlkDocument };

/**
 * Project a capital ship contract into a native `IBlkDocument` (or an explicit
 * fail-closed diagnostic when required chassis/armor tech facts are missing).
 */
export function projectCapitalConstructionDocument(
  definition: IUnitContract,
  tonnage: number,
): CapitalConstructionProjection {
  const raw = definition as Record<string, unknown>;
  if (typeof raw.crew !== 'number' || !Array.isArray(raw.transporters)) {
    return { kind: 'absent' };
  }

  if (typeof definition.chassis !== 'string' || !definition.chassis.trim()) {
    return { kind: 'incomplete', reason: 'Missing capital ship chassis name' };
  }
  if (
    raw.transporters.some((line) => typeof line !== 'string' || !line.trim())
  ) {
    return {
      kind: 'incomplete',
      reason: 'Invalid capital ship transporter line',
    };
  }

  const unitType = definition.unitType as CapitalUnitType;
  const blkUnitType = BLK_UNIT_TYPE_BY_ENUM[unitType];
  if (!blkUnitType) {
    return {
      kind: 'incomplete',
      reason: `Unsupported capital ship unitType: ${String(definition.unitType)}`,
    };
  }

  const componentTechBases =
    raw.componentTechBases && typeof raw.componentTechBases === 'object'
      ? (raw.componentTechBases as Record<string, unknown>)
      : undefined;

  const typeHeader = resolveCapitalBlkTypeHeader(
    raw,
    definition,
    componentTechBases,
  );
  if (!typeHeader.ok) {
    return { kind: 'incomplete', reason: typeHeader.reason };
  }

  const movement = (raw.movement ?? {}) as Record<string, unknown>;
  const armor = (raw.armor ?? {}) as {
    type?: string;
    byArc?: Record<string, number>;
  };
  const armorPoints = resolveArmorArray(unitType, armor.byArc);
  if (!armorPoints) {
    return { kind: 'incomplete', reason: 'Invalid capital ship armor arcs' };
  }
  const sinks = raw.heatSinks as { type: string; count: number } | undefined;
  const equipment = (definition.equipment ?? []) as readonly {
    id: string;
    name?: string;
    location: string;
  }[];

  const equipmentByLocation: Record<string, string[]> = {};
  const rawTags: Record<string, string | string[]> = {
    UnitType: blkUnitType,
  };

  for (const item of equipment) {
    if (!Object.hasOwn(CONTRACT_ARC_TO_BLK_LOCATION, item.location)) {
      return {
        kind: 'incomplete',
        reason: `Unknown equipment location: ${item.location}`,
      };
    }
    const blkLocation = entryAt(CONTRACT_ARC_TO_BLK_LOCATION, item.location);
    (equipmentByLocation[blkLocation] ??= []).push(item.name ?? item.id);
  }
  for (const [blkLocation, lines] of Object.entries(equipmentByLocation)) {
    rawTags[`${blkLocation} Equipment`] = lines;
  }

  // Armor code: omit when absent so MegaMek default (41 Aerospace) applies;
  // fail closed (-1) for explicit unrecognized armor tags.
  const armorType =
    armor.type === undefined ? undefined : (ARMOR_CODES[armor.type] ?? -1);

  let armorTech: number | undefined;
  if (componentTechBases?.armor !== undefined) {
    const armorSide = parseSideToken(componentTechBases.armor);
    if (!armorSide) {
      return {
        kind: 'incomplete',
        reason: `Unsupported capital ship armor tech base: ${String(componentTechBases.armor)}`,
      };
    }
    armorTech = standardArmorTechLevel(armorSide);
    rawTags.armor_tech_level = String(armorTech);
  }

  // Subtype-faithful BLK loader tags (MegaMek 48fcb2f64):
  // - BLKDropshipFile: collartype, originalBuildYear (no kf_core/sail/LF/grav_decks)
  // - BLKJumpshipFile: originalBuildYear, lithium-fusion, sail, grav_decks (ignores kf_core/jump_range/SafeThrust)
  // - BLKWarshipFile: kf_core, jump_range, lithium-fusion, sail, grav_decks, SafeThrust (ignores originalBuildYear)
  // - BLKSpaceStationFile: sail, modular, grav_decks (ignores kf_core/jump_range/lithium-fusion/SafeThrust/originalBuildYear)
  const core = num(raw.driveCoreType);
  if (unitType === UnitType.WARSHIP && core !== undefined) {
    rawTags.kf_core = String(core);
  }
  const jumpRange = num(raw.jumpRange);
  if (unitType === UnitType.WARSHIP && jumpRange !== undefined) {
    rawTags.jump_range = String(jumpRange);
  }
  if (
    (unitType === UnitType.WARSHIP || unitType === UnitType.JUMPSHIP) &&
    raw.hasLFBattery === true
  ) {
    rawTags['lithium-fusion'] = '';
  }
  if (unitType !== UnitType.DROPSHIP && typeof raw.hasSail === 'boolean') {
    rawTags.sail = raw.hasSail ? '1' : '0';
  }
  if (
    unitType !== UnitType.DROPSHIP &&
    Array.isArray(raw.gravDecks) &&
    raw.gravDecks.length > 0
  ) {
    rawTags.grav_decks = (raw.gravDecks as unknown[]).map(String);
  }
  const collarType = num(raw.collarType);
  if (unitType === UnitType.DROPSHIP && collarType !== undefined) {
    rawTags.collartype = String(collarType);
  }
  if (unitType === UnitType.SPACE_STATION && raw.isModular === true) {
    rawTags.modular = '1';
  }

  const originalBuildYear =
    unitType === UnitType.DROPSHIP || unitType === UnitType.JUMPSHIP
      ? num(raw.originalBuildYear)
      : undefined;

  const designType =
    raw.designType === 'MILITARY'
      ? 1
      : raw.designType === 'CIVILIAN'
        ? 0
        : undefined;

  const sinkType =
    sinks?.type === 'DOUBLE' ? 1 : sinks?.type === 'SINGLE' ? 0 : undefined;

  const document: IBlkDocument = {
    blockVersion: 1,
    version: 'MAM0',
    unitType: blkUnitType,
    mappedUnitType: unitType,
    name: definition.chassis,
    model: definition.model ?? '',
    ...(num(raw.mulId) !== undefined ? { mulId: num(raw.mulId) } : {}),
    year: num(raw.year) ?? Number.NaN,
    ...(originalBuildYear !== undefined ? { originalBuildYear } : {}),
    type: typeHeader.type,
    ...(typeof raw.motionType === 'string'
      ? { motionType: raw.motionType }
      : {}),
    tonnage,
    ...(num(movement.safeThrust) !== undefined
      ? { safeThrust: num(movement.safeThrust) }
      : {}),
    ...(sinks?.count !== undefined ? { heatsinks: sinks.count } : {}),
    ...(sinkType !== undefined ? { sinkType } : {}),
    ...(num(raw.fuel) !== undefined ? { fuel: num(raw.fuel) } : {}),
    ...(num(raw.structuralIntegrity) !== undefined
      ? { structuralIntegrity: num(raw.structuralIntegrity) }
      : {}),
    ...(armorType !== undefined ? { armorType } : {}),
    ...(armorTech !== undefined ? { armorTech } : {}),
    armor: armorPoints,
    equipmentByLocation,
    ...(designType !== undefined ? { designType } : {}),
    crew: raw.crew,
    ...(num(raw.officers) !== undefined ? { officers: num(raw.officers) } : {}),
    ...(num(raw.gunners) !== undefined ? { gunners: num(raw.gunners) } : {}),
    ...(num(raw.passengers) !== undefined
      ? { passengers: num(raw.passengers) }
      : {}),
    ...(num(raw.marines) !== undefined ? { marines: num(raw.marines) } : {}),
    ...(num(raw.battleArmor) !== undefined
      ? { battlearmor: num(raw.battleArmor) }
      : {}),
    ...(num(raw.lifeBoats) !== undefined
      ? { lifeBoat: num(raw.lifeBoats) }
      : {}),
    ...(num(raw.escapePods) !== undefined
      ? { escapePod: num(raw.escapePods) }
      : {}),
    transporters: raw.transporters as string[],
    ...(Array.isArray(raw.quirks) ? { quirks: raw.quirks as string[] } : {}),
    rawTags,
  };

  return { kind: 'document', document };
}

/** Convenience accessor returning the projected native BLK document when complete. */
export function buildCapitalConstructionSource(
  definition: IUnitContract,
  tonnage: number,
): IBlkDocument | undefined {
  const projected = projectCapitalConstructionDocument(definition, tonnage);
  return projected.kind === 'document' ? projected.document : undefined;
}

/** Validate a capital ship contract through the single native aerospace/capital owner. */
export function validateCapitalDefinitionConstruction(
  definition: IUnitContract,
  tonnage: number,
): string[] | undefined {
  const projected = projectCapitalConstructionDocument(definition, tonnage);
  if (projected.kind === 'absent') return undefined;
  if (projected.kind === 'incomplete') {
    return [`Construction weight unavailable: ${projected.reason}`];
  }
  return validateAerospaceSource(projected.document);
}
