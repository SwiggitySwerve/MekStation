import type Database from 'better-sqlite3';

/** Deletes a unit's stored versions except the `keep` newest. */
export function pruneUnitVersions(
  db: Database.Database,
  unitId: string,
  keep: number,
): void {
  db.prepare(`
    DELETE FROM unit_versions
    WHERE unit_id = ?
    AND version NOT IN (
      SELECT version FROM unit_versions
      WHERE unit_id = ?
      ORDER BY version DESC
      LIMIT ?
    )
  `).run(unitId, unitId, keep);
}
