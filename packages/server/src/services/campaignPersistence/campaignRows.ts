/** Lightweight SQLite query for stored campaign rows without loading serializers. */
import type Database from 'better-sqlite3';

import { getSQLiteService } from '@/services/persistence/SQLiteService';

export interface IStoredCampaignRow {
  readonly id: string;
  readonly name: string;
  readonly payload: string;
}

/** The compare-and-swap counter, without reading the serialized state. */
export function readCampaignRowVersion(
  db: Database.Database,
  id: string,
): number | undefined {
  return db
    .prepare('SELECT version FROM campaigns WHERE id = ?')
    .pluck()
    .get(id) as number | undefined;
}

export function readCampaignRows(
  db: Database.Database = getSQLiteService().getDatabase(),
): readonly IStoredCampaignRow[] {
  return db
    .prepare('SELECT id, name, payload FROM campaigns ORDER BY saved_at DESC')
    .all() as IStoredCampaignRow[];
}
