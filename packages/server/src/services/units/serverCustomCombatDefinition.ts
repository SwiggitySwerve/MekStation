/**
 * Server-side custom combat construction reader.
 *
 * Identity authority is the SQLite unit row. Embedded payload ids are replaced
 * with `record.id` before parsing so a forged inner id cannot select another
 * design. Chassis and variant are likewise taken from the row.
 */

import type { CustomCombatSnapshot } from '@/types/contracts/CustomCombatSnapshot';
import type { ICustomUnitRecord } from '@/types/persistence/UnitPersistence';

import {
  parseCustomCombatDefinition,
  isCustomCombatReference as isCustomCombatId,
} from '@/services/units/customCombatDefinition';
import { readCustomRevisionData } from '@/services/units/customCombatRevision';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { getVersionRepository } from '@/services/units/VersionRepository';
import { customCombatSnapshotFamily } from '@/types/contracts/CustomCombatSnapshot';
import { vehicleBattleRefusal } from '@/types/unit/CombatUnitFamily';
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';
import { contractVehicleToBVUnit } from '@/utils/construction/contractBVUnitAdapter';

export function readServerCustomCombatDefinition(
  id: string,
): CustomCombatSnapshot | null {
  const record = readLibraryRecord(id);
  if (!record) return null;
  try {
    const data: unknown = JSON.parse(record.data);
    if (!isRecord(data)) return null;
    return parseLibraryPayload(record, data, id);
  } catch {
    return null;
  }
}

/**
 * The exact saved revision a campaign unit was assigned. Never falls back
 * to the latest save: a missing, mismatched or unreadable revision is null.
 */
export function readServerCustomCombatDefinitionVersion(
  id: string,
  version: number,
): CustomCombatSnapshot | null {
  const record = readLibraryRecord(id);
  if (!record) return null;
  const data = readCustomRevisionData(
    getVersionRepository().getVersion(record.id, version),
    record.id,
    version,
  );
  if (!data) return null;
  try {
    return parseLibraryPayload(record, data, id);
  } catch {
    return null;
  }
}

function readLibraryRecord(id: string): ICustomUnitRecord | null {
  if (!isCustomCombatId(id)) return null;
  const libraryId = parseUnitReference(id).id;
  const record = getUnitRepository().getById(libraryId);
  return record && record.id === libraryId && isCustomCombatId(record.id)
    ? record
    : null;
}

function parseLibraryPayload(
  record: ICustomUnitRecord,
  data: Record<string, unknown>,
  id: string,
): CustomCombatSnapshot | null {
  return parseCustomCombatDefinition(
    {
      ...data,
      id: record.id,
      chassis: record.chassis,
      variant: record.variant,
    },
    id,
  );
}

/**
 * Why no battle can use this construction although it reads correctly: a
 * vehicle with six armor sides. Undefined for every design that can fight.
 */
export function customCombatBattleRefusal(
  snapshot: CustomCombatSnapshot,
): string | undefined {
  if (!('family' in snapshot) || snapshot.family !== 'vehicles')
    return undefined;
  return vehicleBattleRefusal(
    `${snapshot.chassis} ${snapshot.variant ?? ''}`.trim(),
    contractVehicleToBVUnit(snapshot).armorByLocation,
  );
}

/** Combat references of the saved designs that a battle accepts. */
export function listServerCustomCombatRefs(): string[] {
  return getUnitRepository()
    .list()
    .flatMap((row) => {
      const snapshot = readServerCustomCombatDefinition(row.id);
      return snapshot && !customCombatBattleRefusal(snapshot)
        ? [formatUnitReference(row.id, customCombatSnapshotFamily(snapshot))]
        : [];
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
