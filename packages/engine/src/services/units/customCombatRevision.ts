import type { IVersionRecord } from '@/types/persistence/UnitPersistence';

import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';

type RevisionRow = Pick<IVersionRecord, 'unitId' | 'version' | 'data'>;

export function matchesCustomRevision(
  row: Pick<RevisionRow, 'unitId' | 'version'>,
  id: string,
  version: number,
): boolean {
  return (
    isSavedDesignVersion(version) &&
    row.unitId === id &&
    row.version === version
  );
}

/** The submitted bytes can still carry the editor tab id. The version row
 * owns library identity. Leave the historical record itself untouched. */
export function readCustomRevisionData(
  row: RevisionRow | null,
  id: string,
  version: number,
): Record<string, unknown> | null {
  if (!row || !matchesCustomRevision(row, id, version)) return null;
  try {
    const value: unknown = JSON.parse(row.data);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return null;
    return { ...value, id };
  } catch {
    return null;
  }
}
