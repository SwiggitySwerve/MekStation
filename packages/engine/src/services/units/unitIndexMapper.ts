/**
 * Raw unit index row to IUnitIndexEntry mapper.
 *
 * Shared by the browser (`CanonicalUnitService`) and Node
 * (`NodeCanonicalUnitService`) services so both read an `index.json` row the
 * same way. No fetch, no fs; rows that fail to map are logged and skipped.
 */

import type { ICustomUnitIndexEntry } from '@/types/persistence/UnitPersistence';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { BLK_UNIT_TYPE_MAP } from '@/types/formats/BlkFormat';
import { getUnitEra } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  getAerospaceWeightClass,
  isAerospaceOrCapitalUnitType,
} from '@/utils/construction/aerospace/weightClass';
import {
  getVehicleWeightClass,
  isVehicleUnitType,
} from '@/utils/construction/vehicle/weightClass';
import { logger } from '@/utils/logger';
import { composeUnitName } from '@/utils/unit/composeUnitName';
import { unitTechFields } from '@/utils/unit/unitTechLabel';
import { isValidUnitType } from '@/utils/validation/UnitCategoryMapper';

import type { IUnitIndexEntry } from '../core/types';

import {
  getPersonnelUnitWeightClass,
  getUnitIndexWeightClass,
} from './unitWeightClass';

/** Preserve the saved identity and family when opening a custom library row. */
export function mapCustomUnitIndexEntry(
  unit: ICustomUnitIndexEntry & Pick<IUnitIndexEntry, 'family'>,
): IUnitIndexEntry & { source: 'custom'; currentVersion: number } {
  return {
    ...(unit.family ? { family: unit.family } : {}),
    id: unit.id,
    chassis: unit.chassis,
    variant: unit.variant,
    tonnage: unit.tonnage,
    techBase: unit.techBase,
    ...(unit.isMixedTech ? { isMixedTech: true } : {}),
    era: unit.era,
    weightClass: unit.weightClass,
    unitType: unit.unitType as UnitType,
    name: `${unit.chassis} ${unit.variant}`,
    filePath: '',
    source: 'custom',
    currentVersion: unit.currentVersion,
  };
}

/**
 * Raw unit entry as written in a family `index.json`.
 *
 * `unitType` is absent in the BattleMech index; an absent value means
 * BattleMech. Other families write it explicitly.
 */
export interface RawUnitIndexEntry {
  id: string;
  chassis: string;
  model: string; // This is 'variant' in our system
  /** The Clan's own name for a 'Mech the Inner Sphere named: Timber Wolf. */
  clanName?: string;
  tonnage: number;
  techBase: string;
  year?: number;
  unitType?: string;
  subType?: string;
  /** Support-vehicle rows only: their size class depends on the movement mode. */
  motionType?: string;
  /** Battle Armor suit class when supplied by the family index. */
  weightClass?: string;
  role?: string;
  rulesLevel?: string;
  cost?: number;
  bv?: number;
  path: string;
}

function unitTypeFromRaw(raw: RawUnitIndexEntry): UnitType {
  if (raw.unitType === undefined) return UnitType.BATTLEMECH;
  // Converted catalogs retain BLK wire spellings; the format owner maps them.
  const unitType =
    typeof raw.unitType === 'string' &&
    Object.hasOwn(BLK_UNIT_TYPE_MAP, raw.unitType)
      ? BLK_UNIT_TYPE_MAP[raw.unitType]
      : raw.unitType;
  if (!isValidUnitType(unitType)) {
    throw new Error(
      `Unit index entry "${raw.id}" has unknown unitType "${raw.unitType}"`,
    );
  }
  return unitType;
}

/**
 * A catalog row or file with its model as MegaMek writes it. The 'Mech files
 * say "Unknown" for the 133 designs whose published file leaves the model
 * blank; the player sees and exports only the chassis name.
 */
export function withPublishedModel<Unit extends object>(unit: Unit): Unit {
  return 'model' in unit && unit.model === 'Unknown'
    ? { ...unit, model: '' }
    : unit;
}

/**
 * Map a raw index row to IUnitIndexEntry. Throws on an unknown `unitType`
 * rather than defaulting to BattleMech. Undated rows retain no era label.
 */
export function mapRawIndexEntry(
  raw: RawUnitIndexEntry,
  family: UnitFamily = 'battlemechs',
): IUnitIndexEntry {
  if (!raw || typeof raw.id !== 'string' || typeof raw.path !== 'string') {
    throw new Error('Invalid unit index row');
  }
  const { model } = withPublishedModel(raw);
  const unitType = unitTypeFromRaw(raw);
  if (unitType === UnitType.SUPPORT_VEHICLE && !raw.motionType) {
    throw new Error(`Support vehicle index row "${raw.id}" has no motionType`);
  }
  const weightClass = isAerospaceOrCapitalUnitType(unitType)
    ? getAerospaceWeightClass(raw.tonnage, { unitType, subType: raw.subType })
    : isVehicleUnitType(unitType)
      ? getVehicleWeightClass(raw.tonnage, unitType, raw.motionType ?? '')
      : (getPersonnelUnitWeightClass(unitType, raw.tonnage, raw.weightClass) ??
        getUnitIndexWeightClass(raw.tonnage));
  return {
    ...(family !== 'battlemechs' && { family }),
    id: raw.id,
    name: composeUnitName(raw.chassis, model),
    chassis: raw.chassis,
    variant: model,
    ...(raw.clanName ? { clanName: raw.clanName } : {}),
    tonnage: raw.tonnage,
    ...unitTechFields(raw.techBase),
    era: getUnitEra(raw.year),
    weightClass,
    unitType,
    filePath: `/data/units/${family}/${raw.path}`,
    year: raw.year,
    role: raw.role,
    rulesLevel: raw.rulesLevel,
    cost: raw.cost,
    bv: raw.bv,
  };
}

/**
 * Map every row of an index. A row that fails to map (an unknown `unitType`, a
 * missing `path`, a non-object row) is skipped and logged once with its
 * position and id, so one bad row never empties the catalog.
 */
export function mapRawIndexRows(
  rows: readonly RawUnitIndexEntry[],
  family: UnitFamily = 'battlemechs',
): IUnitIndexEntry[] {
  const entries = mapRowsSkippingFailures(rows, 'unit index row', (raw) =>
    mapRawIndexEntry(raw, family),
  );
  if (rows.length > 0 && entries.length === 0)
    throw new Error(`Canonical ${family} index has no usable rows`);
  return entries;
}

/**
 * Map rows one at a time. A row whose mapping throws is skipped and logged once
 * with its position and id, so one bad row never empties a list. Also used by
 * the custom unit lists (a saved support vehicle the weight-class owner refuses).
 */
export function mapRowsSkippingFailures<Row, Entry>(
  rows: readonly Row[],
  label: string,
  map: (row: Row) => Entry,
): Entry[] {
  const entries: Entry[] = [];
  rows.forEach((row, position) => {
    try {
      entries.push(map(row));
    } catch (error) {
      const id = (row as { id?: unknown } | null)?.id ?? '?';
      const reason = error instanceof Error ? error.message : String(error);
      logger.warn(`Skipping ${label} ${position} "${String(id)}": ${reason}`);
    }
  });
  return entries;
}
