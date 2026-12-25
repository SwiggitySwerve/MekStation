/**
 * Where a hosted battle can be rewound to.
 *
 * One order is stored as one batch of events. Going back to an event inside
 * a batch would leave half an order behind, for example a movement without
 * its lock, so the only valid targets are the last events of whole batches.
 * The GM's list, the preview and the commit all read that rule here.
 */
import type Database from 'better-sqlite3';

import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import type { IGmRewindPoint } from '@/lib/multiplayer/server/history/GmCombatRewindResult';

import { resolveBranchPath } from '@/lib/events/journal/EventHistoryBranchResolver';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import {
  GameEventType,
  isGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import type { IMatchJournalEnvelope } from '../MatchStreamJournalMirror';

interface IOrderEndRow {
  readonly revision: number;
  readonly orderFirstRevision: number;
  readonly payload: string;
}

/**
 * Every point the battle can go back to, oldest first: the ends of the
 * orders before the current head that the current branch can still reach.
 * A branch cannot be cut below its own base, so after a rewind the list
 * starts at the point that rewind went back to.
 */
export function readGmRewindPoints(
  db: Database.Database,
  branches: SQLiteEventHistoryBranchStore,
  stream: IEventHistoryStreamRef,
): readonly IGmRewindPoint[] {
  if (branches.readEffectiveHead(stream) === null) return [];
  const head = readEffectiveStreamHead(db, branches, stream);
  const { baseRevision } = branches.requireBranch(stream, head.branchId);
  if (head.revision <= baseRevision) return [];

  const orderEnds = db.prepare(
    `SELECT e.stream_revision AS revision,
            b.first_stream_revision AS orderFirstRevision,
            e.payload_json AS payload
       FROM event_journal_events e
       JOIN event_journal_batches b ON b.command_id = e.command_id
      WHERE e.stream_type = ? AND e.stream_id = ? AND e.branch_id = ?
        AND e.stream_revision > ? AND e.stream_revision <= ?
        AND e.stream_revision = b.last_stream_revision
      ORDER BY e.stream_revision`,
  );
  return resolveBranchPath(branches, stream, head.branchId, head.revision)
    .segments.flatMap(
      (segment) =>
        orderEnds.all(
          stream.streamType,
          stream.streamId,
          segment.branchId,
          segment.fromRevision,
          segment.throughRevision,
        ) as IOrderEndRow[],
    )
    .filter(
      ({ revision }) => revision >= baseRevision && revision < head.revision,
    )
    .flatMap(({ revision, orderFirstRevision, payload }) => {
      const event: unknown = (JSON.parse(payload) as IMatchJournalEnvelope)
        .matchEvent;
      // A battle that is set up but not started yet has nothing to resume.
      if (!isGameEvent(event) || event.type === GameEventType.GameCreated)
        return [];
      return [
        { revision, orderFirstRevision, turn: event.turn, phase: event.phase },
      ];
    });
}

/**
 * True when `revision` lies inside an order of the branch: the order began
 * at or before it and ended after it.
 */
export function splitsAnOrder(
  db: Database.Database,
  branches: SQLiteEventHistoryBranchStore,
  stream: IEventHistoryStreamRef,
  branchId: string,
  revision: number,
): boolean {
  const owner = resolveBranchPath(
    branches,
    stream,
    branchId,
    revision,
  ).segments.find(
    (segment) =>
      revision > segment.fromRevision && revision <= segment.throughRevision,
  );
  if (owner === undefined) return false;
  const order = db
    .prepare(
      `SELECT b.last_stream_revision AS last
         FROM event_journal_events e
         JOIN event_journal_batches b ON b.command_id = e.command_id
        WHERE e.stream_type = ? AND e.stream_id = ? AND e.branch_id = ?
          AND e.stream_revision = ?`,
    )
    .get(stream.streamType, stream.streamId, owner.branchId, revision) as
    | { readonly last: number }
    | undefined;
  return order !== undefined && order.last > revision;
}
