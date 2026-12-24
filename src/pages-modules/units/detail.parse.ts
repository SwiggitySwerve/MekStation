/**
 * Custom unit detail - saved-shape mapping.
 *
 * Maps the persisted custom unit payload (`ISerializedUnit`, as returned in
 * `parsedData` by GET /api/units/custom/:id) onto the fields the detail page
 * renders. Legacy/alternate field names are still honored so older saved units
 * keep rendering.
 *
 * Browser-safe: no SQLite / server imports.
 */

import type { WeightClass } from '@/types/enums/WeightClass';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getSavedUnitWeightClassFromData } from '@/services/units/customUnitMetadata';
import { UnitContract, type IUnitContract } from '@/types/contracts';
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

function parseArmor(
  parsed: Dict,
): Pick<IParsedUnitFields, 'armor' | 'totalArmor'> {
  const allocation =
    asDict(asDict(parsed.armor)?.allocation) ??
    asDict(asDict(parsed.armor)?.byLocation) ??
    asDict(parsed.armorAllocation);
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

function parseEquipment(raw: unknown): IDetailEquipmentRow[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.map((entry) => {
    const item = asDict(entry) ?? {};
    const id =
      typeof item.id === 'string'
        ? item.id
        : typeof item.equipmentId === 'string'
          ? item.equipmentId
          : '';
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
