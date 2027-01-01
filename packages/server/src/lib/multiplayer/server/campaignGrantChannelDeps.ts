/**
 * SQLite wiring for the grant campaign channel.
 *
 * Builds projection deps from the process SQLite handle. Clocks are
 * injected by the caller; this module never reads the system clock.
 */

import type { CampaignGrantClock } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';

import { CampaignGrantMembershipSource } from '@/lib/campaign/delivery/CampaignGrantMembershipSource';
import { SharedGrantNumbering } from '@/lib/campaign/delivery/sharedGrantNumbering';
import { SQLiteCampaignGrantStore } from '@/lib/campaign/grants/SQLiteCampaignGrantStore';
import { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { SQLiteDeliveryEpochStore } from '@/lib/multiplayer/server/delivery/SQLiteDeliveryEpochStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import type { ICampaignGrantChannelDeps } from './handleCampaignGrantJoin';

export interface ICreateCampaignGrantChannelDepsArgs {
  readonly clock: CampaignGrantClock;
}

/**
 * Opens grant, membership, journal, and delivery-epoch adapters on the
 * borrowed process database. Throws when SQLite is not initialized so
 * the join handler can map that to an infrastructure close.
 */
export function createCampaignGrantChannelDepsFromSqlite(
  args: ICreateCampaignGrantChannelDepsArgs,
): ICampaignGrantChannelDeps {
  const db = getSQLiteService().getDatabase();
  const grantStore = new SQLiteCampaignGrantStore(db);
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(
    db,
    args.clock,
  );
  const membership = new CampaignGrantMembershipSource(
    grantStore,
    args.clock,
    new SharedGrantNumbering(db, journal),
  );
  const deliveryStore = new SQLiteDeliveryEpochStore(db, args.clock);
  return {
    nowMs: () => Date.parse(args.clock()),
    nowIso: args.clock,
    // Acknowledgements write to the SAME borrowed handle as delivery - no
    // second connection with its own view of an in-flight transaction.
    database: () => db,
    projectDeps: {
      grantStore,
      viewerResolver: new AuthorizedViewerResolver(membership),
      journal,
      deliveryStore,
      clock: args.clock,
    },
  };
}

/**
 * Binds the consuming-device replica store to the same process database
 * the grant channel uses. Throws when SQLite is not initialized.
 */
export function createCampaignReplicaStoreFromSqlite(
  clock: CampaignGrantClock,
): SQLiteCampaignReplicaStore {
  return new SQLiteCampaignReplicaStore(
    getSQLiteService().getDatabase(),
    clock,
  );
}
