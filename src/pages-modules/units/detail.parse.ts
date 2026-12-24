/**
 * Custom unit detail - saved-shape mapping.
 *
 * Maps the persisted custom unit payload (`ISerializedUnit`, as returned in
 * `parsedData` by GET /api/units/custom/:id) onto the unit the detail pages
 * draw, and onto the fields the comparison reads. Legacy/alternate field names
 * are still honored so older saved units keep rendering.
 *
 * Browser-safe: no SQLite / server imports.
 */

import type { WeightClass } from '@/types/enums/WeightClass';
import type { IUnitDetails } from '@/types/pages';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getSavedUnitWeightClassFromData } from '@/services/units/customUnitMetadata';
import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { isUnitFamily } from '@/types/unit/UnitIndex';
import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { getEquipmentById } from '@/utils/equipment/equipmentAggregation';

import type { UnitData } from './detail.types';

export interface IDetailEquipmentRow {
  readonly name: string;
  readonly location: string;
}

export interface IParsedUnitFields extends Readonly<
  Pick<IUnitContract, 'quirks' | 'weaponQuirks'>
> {
  readonly engine?: { type?: string; rating?: number };
  readonly movement?: {
    walkMP?: number;
    runMP?: number;
    jumpMP?: number;
    /** A vehicle cruises and flanks where a 'Mech walks and runs. */
    cruiseMP?: number;
    flankMP?: number;
  };
  readonly armor?: Record<string, number>;
  readonly totalArmor?: number;
  readonly equipment?: IDetailEquipmentRow[];
  readonly heatSinks?: { type?: string; total?: number };
  readonly structure?: { type?: string };
  readonly role?: string;
}

type Dict = Record<string, unknown>;

function asDict(value: unknown): Dict | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Dict)
    : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

/** `'medium-laser'` -> `'Medium Laser'` readable fallback for unknown ids. */
function humanizeEquipmentId(id: string): string {
  return id
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function resolveEquipmentName(id: string): string {
  return (
    getEquipmentLookupService().getById(id)?.name ??
    getEquipmentById(id)?.name ??
    humanizeEquipmentId(id)
  );
}

function parseMovement(
  raw: unknown,
  armorType: unknown,
): IParsedUnitFields['movement'] {
  const movement = asDict(raw);
  if (!movement) return undefined;
  const walkMP = asNumber(movement.walk) ?? asNumber(movement.walkMP);
  const jumpMP = asNumber(movement.jump) ?? asNumber(movement.jumpMP);
  const runMP =
    asNumber(movement.runMP) ??
    (walkMP !== undefined
      ? calculateRunMP(
          walkMP,
          typeof armorType === 'string' ? armorType : undefined,
        )
      : undefined);
  const cruiseMP = asNumber(movement.cruiseMP);
  const flankMP = asNumber(movement.flankMP);
  return {
    walkMP,
    runMP,
    jumpMP,
    ...(cruiseMP !== undefined && { cruiseMP }),
    ...(flankMP !== undefined && { flankMP }),
  };
}

function armorPoints(value: unknown): number {
  const numeric = asNumber(value);
  if (numeric !== undefined) return numeric;
  const sides = asDict(value);
  return (asNumber(sides?.front) ?? 0) + (asNumber(sides?.rear) ?? 0);
}

/** The armor by location, under any of the names it has been saved with. */
function armorAllocation(parsed: Dict): Dict | undefined {
  return (
    asDict(asDict(parsed.armor)?.allocation) ??
    asDict(asDict(parsed.armor)?.byLocation) ??
    asDict(parsed.armorAllocation)
  );
}

function parseArmor(
  parsed: Dict,
): Pick<IParsedUnitFields, 'armor' | 'totalArmor'> {
  const allocation = armorAllocation(parsed);
  if (!allocation) {
    return { totalArmor: asNumber(parsed.totalArmorPoints) };
  }
  const armor: Record<string, number> = {};
  let total = 0;
  for (const [location, value] of Object.entries(allocation)) {
    const points = armorPoints(value);
    armor[location] = points;
    total += points;
  }
  return { armor, totalArmor: asNumber(parsed.totalArmorPoints) ?? total };
}

function equipmentId(item: Dict): string {
  if (typeof item.id === 'string') return item.id;
  return typeof item.equipmentId === 'string' ? item.equipmentId : '';
}

function parseEquipment(raw: unknown): IDetailEquipmentRow[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map((entry) => {
    const item = asDict(entry) ?? {};
    const id = equipmentId(item);
    const name =
      typeof item.name === 'string' && item.name
        ? item.name
        : id
          ? resolveEquipmentName(id)
          : 'Unknown equipment';
    return {
      name,
      location: typeof item.location === 'string' ? item.location : '',
    };
  });
}

function parseHeatSinks(raw: unknown): IParsedUnitFields['heatSinks'] {
  const heatSinks = asDict(raw);
  if (!heatSinks) return undefined;
  return {
    type: typeof heatSinks.type === 'string' ? heatSinks.type : undefined,
    total: asNumber(heatSinks.count) ?? asNumber(heatSinks.total),
  };
}

export function parseUnitFields(unit: UnitData): IParsedUnitFields {
  const parsed = unit.parsedData ?? {};
  const weaponQuirks = UnitContract.options[0].shape.weaponQuirks.safeParse(
    parsed.weaponQuirks,
  );
  return {
    engine: asDict(parsed.engine) as IParsedUnitFields['engine'],
    structure: asDict(parsed.structure) as IParsedUnitFields['structure'],
    movement: parseMovement(parsed.movement, asDict(parsed.armor)?.type),
    ...parseArmor(parsed),
    equipment: parseEquipment(parsed.equipment),
    heatSinks: parseHeatSinks(parsed.heatSinks),
    quirks: Array.isArray(parsed.quirks)
      ? (parsed.quirks as string[])
      : undefined,
    weaponQuirks: weaponQuirks.success ? weaponQuirks.data : undefined,
    role:
      typeof parsed.role === 'string'
        ? parsed.role
        : (asDict(parsed.metadata)?.role as string | undefined),
  };
}

/** The family the saved document states, else the one of its unit type. */
export function savedUnitFamily(unit: UnitData): UnitFamily {
  const family = unit.parsedData?.family;
  return isUnitFamily(family)
    ? family
    : (getFamilyForUnitType(unit.unitType) ?? 'battlemechs');
}

/**
 * A saved unit in the shape of a stock one, for the cards both pages share.
 * The saved document has that shape already; only its older names differ.
 */
export function savedUnitDetails(unit: UnitData): IUnitDetails {
  const parsed: Dict = unit.parsedData ?? {};
  const { movement, heatSinks, quirks, weaponQuirks } = parseUnitFields(unit);
  const armor = asDict(parsed.armor);
  const allocation = armorAllocation(parsed);
  return {
    ...parsed,
    id: unit.id,
    tonnage: unit.tonnage,
    unitType: unit.unitType,
    // The document says Mixed where the record's own field has one side.
    techBase:
      typeof parsed.techBase === 'string' ? parsed.techBase : unit.techBase,
    era: unit.era,
    rulesLevel: unit.rulesLevel,
    movement: movement && {
      ...asDict(parsed.movement),
      walk: movement.walkMP,
      jump: movement.jumpMP,
    },
    armor:
      armor || allocation
        ? ({ ...armor, allocation } as IUnitDetails['armor'])
        : undefined,
    heatSinks: heatSinks && {
      type: heatSinks.type ?? '',
      count: heatSinks.total ?? 0,
    },
    equipment: Array.isArray(parsed.equipment)
      ? parsed.equipment.map((entry) => {
          const item = asDict(entry) ?? {};
          return {
            ...item,
            id: equipmentId(item) || 'Unknown equipment',
            location: typeof item.location === 'string' ? item.location : '',
          };
        })
      : undefined,
    quirks: quirks && [...quirks],
    weaponQuirks,
  };
}

/**
 * The API record has no weight class column (despite the UnitData type), so
 * derive it from the family's saved construction facts when missing.
 */
export function resolveWeightClass(unit: UnitData): WeightClass {
  return (
    unit.weightClass ??
    getSavedUnitWeightClassFromData(
      unit.tonnage,
      unit.unitType,
      unit.parsedData,
    )
  );
}
