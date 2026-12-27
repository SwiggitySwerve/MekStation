/**
 * Shared SQLite harness for campaign replica store tests.
 * Not a test file; loaded by the suites under this folder.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { IReplicaSyncSocket } from '@/lib/campaign/replica/CampaignReplicaSyncClient';

import {
  CAMPAIGN_REPLICA_STREAM_TYPE,
  campaignReplicaStreamId,
} from '@/lib/campaign/replica/campaignReplicaTypes';
import { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

export const REPLICA_NOW = '2026-08-22T18:00:00.000Z';
export const REPLICA_EVENT_TS = '2026-08-22T16:30:00.000Z';
export const EPOCH_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
export const EPOCH_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
export const CAMPAIGN_ID = 'campaign-replica-alpha';
export const GRANT_ID = 'grant-replica-one';
export const GRANT_ID_B = 'grant-replica-two';

export interface ICampaignReplicaHarness {
  readonly dir: string;
  readonly dbPath: string;
  store: SQLiteCampaignReplicaStore;
}

/**
 * Opens one file-backed SQLite database with journal migrations and a
 * replica store bound to the borrowed handle.
 */
export async function openCampaignReplicaHarness(): Promise<ICampaignReplicaHarness> {
  const dir = await mkdtemp(path.join(tmpdir(), 'campaign-replica-'));
  const dbPath = path.join(dir, 'campaign-replica.db');
  resetSQLiteService();
  return { dir, dbPath, store: openReplicaStore(dbPath) };
}

/** A new store over the database file at this path. */
function openReplicaStore(dbPath: string): SQLiteCampaignReplicaStore {
  getSQLiteService({ path: dbPath }).initialize();
  return new SQLiteCampaignReplicaStore(
    getSQLiteService().getDatabase(),
    () => REPLICA_NOW,
  );
}

/**
 * Closes the process-global SQLite handle and reopens the same file so
 * restart survival can be proven on a fresh store instance.
 */
export async function restartCampaignReplicaHarness(
  harness: ICampaignReplicaHarness,
): Promise<void> {
  resetSQLiteService();
  harness.store = openReplicaStore(harness.dbPath);
}

/** Closes the process-global SQLite handle and deletes the temp dir. */
export async function closeCampaignReplicaHarness(
  harness: ICampaignReplicaHarness,
): Promise<void> {
  resetSQLiteService();
  await rm(harness.dir, { recursive: true, force: true, maxRetries: 3 });
}

/**
 * Builds a FundsChanged delivery item with a unique reason marker.
 */
export function replicaFundsItem(
  campaignId: string,
  sequence: number,
  reason: string,
  balance: number = sequence,
): ICampaignGrantDeliveryItem {
  return {
    deliverySequence: sequence,
    event: {
      type: 'FundsChanged',
      campaignId,
      ts: REPLICA_EVENT_TS,
      authorPlayerId: 'pid-host',
      scope: 'campaign',
      payload: { delta: 0, reason, balance },
    },
  };
}

/**
 * Contiguous FundsChanged items from startSequence through count items.
 */
export function replicaFundsPage(
  campaignId: string,
  startSequence: number,
  count: number,
): readonly ICampaignGrantDeliveryItem[] {
  const items: ICampaignGrantDeliveryItem[] = [];
  for (let index = 0; index < count; index += 1) {
    const sequence = startSequence + index;
    items.push(replicaFundsItem(campaignId, sequence, `FUNDS-${sequence}`));
  }
  return items;
}

/** Counts journal rows for one stream type, optionally one stream id. */
export function countJournalStream(
  streamType: string,
  streamId?: string,
): number {
  const db = getSQLiteService().getDatabase();
  if (streamId === undefined) {
    const row = db
      .prepare(
        `SELECT COUNT(*) AS c FROM event_journal_events WHERE stream_type = ?`,
      )
      .get(streamType) as { c: number };
    return row.c;
  }
  const row = db
    .prepare(
      `SELECT COUNT(*) AS c FROM event_journal_events
       WHERE stream_type = ? AND stream_id = ?`,
    )
    .get(streamType, streamId) as { c: number };
  return row.c;
}

/** Counts the durable replica rows of one grant. */
export function countReplicaRows(campaignId: string, grantId: string): number {
  return countJournalStream(
    CAMPAIGN_REPLICA_STREAM_TYPE,
    campaignReplicaStreamId(campaignId, grantId),
  );
}

/** A socket the test drives by hand, recording what the client sent. */
export class ControllableSocket implements IReplicaSyncSocket {
  public closed = false;
  public readonly sent: string[] = [];
  private readonly listeners = new Map<string, ((data?: unknown) => void)[]>();

  public send(data: string): void {
    this.sent.push(data);
  }

  public close(): void {
    this.closed = true;
  }

  public on(event: string, listener: (data?: unknown) => void): void {
    const existing = this.listeners.get(event) ?? [];
    existing.push(listener);
    this.listeners.set(event, existing);
  }

  /** Fires a listener as the real socket would. */
  public emit(event: string, data?: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(data);
    }
  }
}
