/**
 * Durable per-viewer delivery records (leaf 3.1).
 *
 * The in-memory mapping lives in `ViewerDeliveryCursors`: index is the
 * delivery sequence, value is the authority sequence (-1 for a frame
 * that consumed a number but carried none). This table is that same
 * record on the multiplayer match DB so a rebuilt host can answer a
 * deliveryCursor resume after the process is gone.
 *
 * Resume optimization, not authority. A persist failure must not block
 * or reorder a send; a missing row falls back to a full replay, which
 * is safer than a shifted cursor.
 */

import type Database from 'better-sqlite3';

import type { ViewerDeliveryPersist } from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';

import {
  hasViewerDeliveryStore,
  type IMatchStore,
  type IViewerDeliveryAcknowledgement,
  type IViewerDeliveryRecord,
} from '@/lib/multiplayer/server/IMatchStore';
import { logger } from '@/utils/logger';

const nonempty = (column: string): string => `length(trim(${column})) > 0`;

export const VIEWER_DELIVERY_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS mp_viewer_delivery (
    match_id           TEXT    NOT NULL CHECK (${nonempty('match_id')}),
    player_id          TEXT    NOT NULL CHECK (${nonempty('player_id')}),
    delivery_sequence  INTEGER NOT NULL CHECK (delivery_sequence >= 0),
    authority_sequence INTEGER NOT NULL,
    PRIMARY KEY (match_id, player_id, delivery_sequence),
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
`;

interface IViewerDeliveryRow {
  readonly match_id: string;
  readonly player_id: string;
  readonly delivery_sequence: number;
  readonly authority_sequence: number;
}

function recordFrom(row: IViewerDeliveryRow): IViewerDeliveryRecord {
  return {
    matchId: row.match_id,
    playerId: row.player_id,
    deliverySequence: row.delivery_sequence,
    authoritySequence: row.authority_sequence,
  };
}

export const VIEWER_DELIVERY_ACK_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS mp_viewer_delivery_ack (
    match_id          TEXT    NOT NULL CHECK (${nonempty('match_id')}),
    player_id         TEXT    NOT NULL CHECK (${nonempty('player_id')}),
    delivery_sequence INTEGER NOT NULL CHECK (delivery_sequence >= 0),
    PRIMARY KEY (match_id, player_id),
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
`;

/**
 * Persist a participant's highest contiguous applied delivery receipt
 * (umbrella 5.1, "Acknowledgements Are Durable After Application").
 *
 * MONOTONIC by construction: the UPDATE arm only raises the stored
 * value. A late or replayed ack for an older sequence is a no-op, so a
 * retransmitted frame can never walk the durable receipt backwards.
 */
export function upsertViewerDeliveryAcknowledgement(
  db: Database.Database,
  ack: IViewerDeliveryAcknowledgement,
): void {
  db.prepare(
    `INSERT INTO mp_viewer_delivery_ack
       (match_id, player_id, delivery_sequence)
     VALUES (?, ?, ?)
     ON CONFLICT(match_id, player_id) DO UPDATE
       SET delivery_sequence = excluded.delivery_sequence
       WHERE excluded.delivery_sequence > mp_viewer_delivery_ack.delivery_sequence`,
  ).run(ack.matchId, ack.playerId, ack.deliverySequence);
}

/** The stored receipt, or null when the participant never acked. */
export function selectViewerDeliveryAcknowledgement(
  db: Database.Database,
  matchId: string,
  playerId: string,
): IViewerDeliveryAcknowledgement | null {
  const row = db
    .prepare(
      `SELECT match_id, player_id, delivery_sequence
       FROM mp_viewer_delivery_ack
       WHERE match_id = ? AND player_id = ?`,
    )
    .get(matchId, playerId) as
    | { match_id: string; player_id: string; delivery_sequence: number }
    | undefined;
  if (!row) return null;
  return {
    matchId: row.match_id,
    playerId: row.player_id,
    deliverySequence: row.delivery_sequence,
  };
}

/** Prepares the insert once and returns a function that stores one record. */
function viewerDeliveryInsert(
  db: Database.Database,
  onConflict = '',
): (record: IViewerDeliveryRecord) => void {
  const insert = db.prepare(
    `INSERT INTO mp_viewer_delivery
       (match_id, player_id, delivery_sequence, authority_sequence)
     VALUES (?, ?, ?, ?) ${onConflict}`,
  );
  return (record) => {
    insert.run(
      record.matchId,
      record.playerId,
      record.deliverySequence,
      record.authoritySequence,
    );
  };
}

export function insertViewerDeliveryRecord(
  db: Database.Database,
  record: IViewerDeliveryRecord,
): void {
  viewerDeliveryInsert(db)(record);
}

/**
 * Stores the records in one transaction. The first failure undoes them all.
 * A row left by an earlier numbering is replaced: a restart ignores a viewer's
 * rows when some are missing, and then numbers the viewer from zero again.
 */
export function insertViewerDeliveryRecords(
  db: Database.Database,
  records: readonly IViewerDeliveryRecord[],
): void {
  const insert = viewerDeliveryInsert(
    db,
    `ON CONFLICT(match_id, player_id, delivery_sequence)
     DO UPDATE SET authority_sequence = excluded.authority_sequence`,
  );
  db.transaction(() => {
    for (const record of records) insert(record);
  })();
}

export function selectViewerDeliveryRecords(
  db: Database.Database,
  matchId: string,
): readonly IViewerDeliveryRecord[] {
  const rows = db
    .prepare(
      `SELECT match_id, player_id, delivery_sequence, authority_sequence
       FROM mp_viewer_delivery
       WHERE match_id = ?
       ORDER BY player_id, delivery_sequence`,
    )
    .all(matchId) as IViewerDeliveryRow[];
  return rows.map(recordFrom);
}

/**
 * Write-through hook for `ViewerDeliveryCursors.assign`. Absent when
 * the store has no delivery port (in-memory tests, socket-only suites).
 */
export function bindViewerDeliveryPersist(
  matchId: string,
  store: IMatchStore,
): ViewerDeliveryPersist | undefined {
  if (!hasViewerDeliveryStore(store)) return undefined;
  // A lost row makes a restart ignore all rows of its viewer and number them
  // again, and another tab may still hold a position in the old numbers. So a
  // failed row is written again before the viewer's next one.
  const lostRows = new Map<string, readonly IViewerDeliveryRecord[]>();
  const save = (
    playerId: string,
    records: readonly IViewerDeliveryRecord[],
    write: Promise<void>,
  ): void => {
    void write.catch((error: unknown) => {
      lostRows.set(playerId, [...(lostRows.get(playerId) ?? []), ...records]);
      logger.warn(
        '[ViewerDeliveryCursors] persist failed; a missing row falls back to a full replay, which is safer than a shifted cursor',
        error,
      );
    });
  };
  const retryLostRows = ({
    playerId,
    deliverySequence,
  }: IViewerDeliveryRecord): void => {
    const lost = lostRows.get(playerId);
    lostRows.delete(playerId);
    // A number at or below a lost one starts another stream: a rewind.
    if (lost?.every((row) => row.deliverySequence < deliverySequence))
      save(playerId, lost, store.appendViewerDeliveryRecords(lost));
  };
  // Set only while `together` runs its synchronous work, so a live send,
  // which can't run during that work, always writes its row at once.
  let held: IViewerDeliveryRecord[] | null = null;
  const persist = (
    playerId: string,
    deliverySequence: number,
    authoritySequence: number,
  ): void => {
    const record = { matchId, playerId, deliverySequence, authoritySequence };
    if (held) {
      held.push(record);
      return;
    }
    retryLostRows(record);
    save(playerId, [record], store.appendViewerDeliveryRecord(record));
  };
  const together = <T>(work: () => T): T => {
    const records: IViewerDeliveryRecord[] = [];
    held = records;
    try {
      return work();
    } finally {
      // The numbers are issued even if `work` threw, so store them.
      held = null;
      const [first] = records;
      if (first) {
        retryLostRows(first);
        save(
          first.playerId,
          records,
          store.appendViewerDeliveryRecords(records),
        );
      }
    }
  };
  return Object.assign(persist, { together });
}
