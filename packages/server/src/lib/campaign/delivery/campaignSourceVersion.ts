import type Database from 'better-sqlite3';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { checkCampaign } from '@/lib/campaign/authority/campaignHealth';
import { isCampaignSourceHere } from '@/lib/campaign/authority/localCampaignSource';
import { readCampaign } from '@/services/campaignPersistence/CampaignReads';
import { readCampaignRowVersion } from '@/services/campaignPersistence/campaignRows';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { databaseVersion } from '@/services/persistence/sqliteSchema';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

interface ISource {
  readonly instanceId: string;
  readonly version: number;
}

interface IVerified {
  readonly stamp: string;
  readonly sources: Map<string, ISource>;
}

// The row counter drives the write guard. An inconsistent envelope cannot
// serve as a cursor or as evidence of a successful write.
export function hasSavedCampaignVersion(
  db: Database.Database,
  record: SerializedCampaign,
): boolean {
  return (
    Number.isSafeInteger(record.version) &&
    record.version > 0 &&
    readCampaignRowVersion(db, record.campaignId) === record.version
  );
}

// An idle poll and its next timeout should not hydrate the campaign or scan
// its journal. A write through this handle or another invalidates the proof.
const verified = new WeakMap<Database.Database, IVerified>();

export function campaignSourceVersion(id: string): ISource | 403 | 404 | 409 {
  const db = getSQLiteService().getDatabase();
  return db.transaction((): ISource | 403 | 404 | 409 => {
    const stamp = databaseVersion(db);
    let checked = verified.get(db);
    if (checked?.stamp !== stamp) {
      checked = { stamp, sources: new Map() };
      verified.set(db, checked);
    }
    const cached = checked.sources.get(id);
    if (cached) return cached;
    if (findSoloWorkspace(db, id)) return 403;
    const read = readCampaign(id, db);
    if (read.kind === 'not_found') return 404;
    if (read.kind !== 'ok') return 409;
    const { record } = read;
    if (record.campaignId !== id || !isCampaignSourceHere(db, record))
      return 403;
    if (!hasSavedCampaignVersion(db, record) || checkCampaign(id, db).damage)
      return 409;
    const source = { instanceId: record.instanceId, version: record.version };
    checked.sources.set(id, source);
    return source;
  })();
}
