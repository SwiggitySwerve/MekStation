/** The campaign list as the collection route serves it. */
import type Database from 'better-sqlite3';

import type { ICampaignListResult } from '@/lib/campaign/persistence/campaignListOmissions';

import { databaseVersion } from '@/services/persistence/sqliteSchema';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { readCampaignRows } from './campaignRows';

interface IKeptList {
  readonly version: string;
  readonly list: ICampaignListResult;
}

const lastList = new WeakMap<Database.Database, IKeptList>();

/**
 * List the stored campaigns. Saying whether a save can be opened takes a full
 * parse and a trial load of every body, so the last answer is kept until
 * anything in this database changes. The host identity and the Solo workspaces
 * the list also shows are in the same database. A write that is still open can
 * be rolled back without a new version, so nothing is kept or reused during one.
 */
export async function readCampaignList(
  db: Database.Database = getSQLiteService().getDatabase(),
): Promise<ICampaignListResult> {
  const settled = !db.inTransaction;
  // Taken before the rows: a write in between only costs one more full read.
  const version = databaseVersion(db);
  const kept = lastList.get(db);
  if (settled && kept?.version === version) return kept.list;

  const rows = readCampaignRows(db);
  const list =
    rows.length === 0
      ? { summaries: [], omitted: [] }
      : (await import('./CampaignReads')).summarizeCampaignRows(rows, db);
  if (settled) lastList.set(db, { version, list });
  return list;
}
