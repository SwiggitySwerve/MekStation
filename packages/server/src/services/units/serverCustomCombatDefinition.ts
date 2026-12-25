/**
 * Server-side custom combat construction reader.
 *
 * Identity authority is the SQLite unit row. Embedded payload ids are replaced
 * with `record.id` before parsing so a forged inner id cannot select another
 * design. Chassis and variant are likewise taken from the row.
 */

import { createHash } from 'node:crypto';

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
import {
  formatUnitReference,
  parseUnitReference,
} from '@/types/unit/UnitIndex';

export function readServerCustomCombatDefinition(
  id: string,
): CustomCombatSnapshot | null {
  const record = readLibraryRecord(id);
  return record && parseLibraryRecord(record, id);
}

/** What the combat check reads from a saved design's row. */
type LibraryRecord = Pick<
  ICustomUnitRecord,
  'id' | 'chassis' | 'variant' | 'data'
>;

function parseLibraryRecord(
  record: LibraryRecord,
  id: string,
): CustomCombatSnapshot | null {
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

/** The row `id` names: `listed` when that is the one, else read from the library. */
function readLibraryRecord(
  id: string,
  listed?: LibraryRecord,
): LibraryRecord | null {
  if (!isCustomCombatId(id)) return null;
  const libraryId = parseUnitReference(id).id;
  const record =
    listed?.id === libraryId ? listed : getUnitRepository().getById(libraryId);
  return record && record.id === libraryId && isCustomCombatId(record.id)
    ? record
    : null;
}

function parseLibraryPayload(
  record: LibraryRecord,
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
 * The answers of the last listing: a design's combat reference, or null when
 * combat refuses it. The key holds everything the check reads from the row,
 * not its version: a restored database can hold another design under the same
 * id, version and date.
 */
let lastVerdicts = new Map<string, string | null>();

function verdictKey(id: string, record: LibraryRecord): string {
  const content = createHash('sha256').update(record.data).digest('base64');
  return JSON.stringify([id, record.chassis, record.variant, content]);
}

/** Combat references of the saved designs that a battle accepts. */
export function listServerCustomCombatRefs(): string[] {
  const verdicts = new Map<string, string | null>();
  for (const listed of getUnitRepository().listWithData()) {
    const { id } = listed;
    const record = readLibraryRecord(id, listed);
    if (!record) continue;
    const key = verdictKey(id, record);
    let ref = lastVerdicts.get(key);
    if (ref === undefined) {
      const snapshot = parseLibraryRecord(record, id);
      ref =
        snapshot &&
        formatUnitReference(id, customCombatSnapshotFamily(snapshot));
    }
    verdicts.set(key, ref);
  }
  // Only the designs just listed are kept, so deleted ones do not pile up.
  lastVerdicts = verdicts;
  return Array.from(verdicts.values()).filter((ref) => ref !== null);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
