/**
 * DurableMatchStore capability compose. These methods use the campaign database,
 * where the branch, participant and cursor tables live, not the match file the
 * store itself opens.
 */

import type Database from 'better-sqlite3';

import type {
  EventHistoryBranchStatus,
  IEventHistoryBranch,
  IEventHistoryStreamRef,
} from '@/lib/events/journal/EventHistoryBranchContract';
import type {
  ICampaignSessionParticipantPort,
  IEventHistoryBranchPort,
  IHistoryBranchStoreReadiness,
  IParticipantDeliveryCursorPort,
} from '@/lib/events/storeCapabilityPorts';

import { bindSqliteSessionPorts } from '@/lib/campaign/sync/journalCapabilityPorts';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

/**
 * The campaign database itself, for writers that need one transaction over
 * several of its tables, which no narrow port can express.
 */
export interface ICapabilityDatabaseHandle {
  capabilityDatabase(): Database.Database;
}

type CapabilityTarget = Partial<
  IEventHistoryBranchPort &
    IHistoryBranchStoreReadiness &
    ICapabilityDatabaseHandle &
    ICampaignSessionParticipantPort &
    IParticipantDeliveryCursorPort
>;

export function bindDurableCapabilityPorts(
  store: CapabilityTarget,
  options: { readonly capabilityDb?: () => Database.Database },
): void {
  const customCapabilityDb = options.capabilityDb;
  const getCapabilityDb =
    customCapabilityDb ?? (() => getSQLiteService().getDatabase());
  // Lazy: existing DurableMatchStore tests never initialize
  // SQLiteService, and must not start doing so just because the
  // methods now exist. The readiness probe is how a caller learns that
  // the default getter would throw instead of opening campaign tables.
  const isCapabilityDbAvailable = (): boolean =>
    customCapabilityDb !== undefined || getSQLiteService().isInitialized();
  let branches: SQLiteEventHistoryBranchStore | undefined;
  const branchStore = (): SQLiteEventHistoryBranchStore => {
    if (branches === undefined) {
      // Default seam stays production/disabled, same as the shipped store.
      branches = new SQLiteEventHistoryBranchStore(getCapabilityDb());
    }
    return branches;
  };
  Object.assign(store, {
    isCapabilityDbAvailable,
    capabilityDatabase: getCapabilityDb,
    readBranch: (stream: IEventHistoryStreamRef, branchId: string) =>
      branchStore().readBranch(stream, branchId),
    requireBranch: (stream: IEventHistoryStreamRef, branchId: string) =>
      branchStore().requireBranch(stream, branchId),
    readEffectiveHead: (stream: IEventHistoryStreamRef) =>
      branchStore().readEffectiveHead(stream),
    requireEffectiveHead: (stream: IEventHistoryStreamRef) =>
      branchStore().requireEffectiveHead(stream),
    createBranch: (branch: IEventHistoryBranch) =>
      branchStore().createBranch(branch),
    transitionBranchStatus: (
      stream: IEventHistoryStreamRef,
      branchId: string,
      to: EventHistoryBranchStatus,
    ) => branchStore().transitionBranchStatus(stream, branchId, to),
  });
  bindSqliteSessionPorts(store, getCapabilityDb);
}
