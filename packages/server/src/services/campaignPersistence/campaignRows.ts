/** Lightweight SQLite query for stored campaign rows without loading serializers. */
import type Database from 'better-sqlite3';

import { getSQLiteService } from '@/services/persistence/SQLiteService';

export interface IStoredCampaignRow {
  readonly id: string;
  readonly name: string;
  readonly payload: string;
}

export function readCampaignRows(
  db: Database.Database = getSQLiteService().getDatabase(),
): readonly IStoredCampaignRow[] {
  return db
    .prepare('SELECT id, name, payload FROM campaigns ORDER BY saved_at DESC')
    .all() as IStoredCampaignRow[];
}
