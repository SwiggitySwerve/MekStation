import type Database from 'better-sqlite3';

import { tableExists } from '../persistence/sqliteSchema';

/**
 * Matches a record's present digest against the one saved at creation by
 * `noteProvisional`. A missing mark, a withdrawal or an empty digest proves
 * nothing. Prepare the read once for the force and all its pilots.
 */
export function readProvisionalCreationProof(db: Database.Database) {
  const match = tableExists(db, 'provisional_records')
    ? db.prepare(
        'SELECT 1 FROM provisional_records WHERE id = ? AND kind = ? AND digest = ?',
      )
    : undefined;
  return (
    kind: 'force' | 'pilot',
    id: string,
    digest: string | undefined,
  ): boolean => !!digest && !!match?.get(id, kind, digest);
}
