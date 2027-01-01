import type Database from 'better-sqlite3';

import { readCampaignRowVersion } from '@/services/campaignPersistence/campaignRows';
import { logger } from '@/utils/logger';

/**
 * A notification only asks the waiter to read SQLite again. Keep no campaign
 * data or cursor here. Next can bundle PUT and /changes in different graphs.
 */
type Wake = () => void;
const key = Symbol.for('mekstation.campaign.saveNotices');
type NoticeScope = typeof globalThis & { [key]?: Map<string, Set<Wake>> };
const waiting = ((globalThis as NoticeScope)[key] ??= new Map<
  string,
  Set<Wake>
>());

export function subscribeToCampaignSaves(id: string, wake: Wake): () => void {
  const group = waiting.get(id) ?? new Set<Wake>();
  group.add(wake);
  waiting.set(id, group);
  return () => {
    group.delete(wake);
    if (!group.size) waiting.delete(id);
  };
}

/** The writer calls this after its transaction has committed. */
export function announceCampaignSave(id: string): void {
  waiting.get(id)?.forEach((wake) => wake());
}

/**
 * The row writer can run inside the journal's synchronous transaction. Wait
 * for the outer commit and ignore a rollback or an already superseded row.
 * A missing version means deletion. An idle campaign costs no extra query.
 */
export function notifyAfterCampaignWrite(
  db: Database.Database,
  id: string,
  version: number | undefined,
): void {
  if (!waiting.has(id)) return;
  queueMicrotask(() => {
    if (!waiting.has(id) || !db.open || db.inTransaction) return;
    try {
      if (readCampaignRowVersion(db, id) === version) announceCampaignSave(id);
    } catch (error) {
      // A failed hint must not undo a save. Each wait also rereads on timeout.
      logger.warn('[campaign] Could not notify waiting windows', error);
    }
  });
}
