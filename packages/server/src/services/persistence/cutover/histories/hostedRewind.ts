/**
 * A hosted match's committed GM rewind, proved from the copies alone. A
 * committed rewind whose tail is still live (a crash before the cut) is not
 * proved: recovery cuts it with a write, which a copy cannot take.
 */
import type Database from 'better-sqlite3';

import type { IEventHistorySupersession } from '@/lib/events/journal/EventHistoryBranchContract';
import type { IGameEvent } from '@/types/gameplay';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import {
  type IActivatedRewindPath,
  readActivatedBranchGameEvents,
  readActivatedRewindPath,
} from '@/lib/multiplayer/server/history/activatedRewindPath';
import { matchStreamRef } from '@/lib/multiplayer/server/history/GmCombatRewindPreview';
import { readMatchSupersessionChain } from '@/lib/multiplayer/server/matchSupersessionChain';

import type { SqliteLinkReader } from '../links/sqliteLinkReader';
import type { IStoredEventRow } from './hostedHistories';

import { digestOf, refusal } from './historyCollector';

export type HostedRewindProof =
  | { readonly kind: 'proven'; readonly path: IActivatedRewindPath }
  | { readonly kind: 'unproven'; readonly reason: string };

const unproven = (reason: string): HostedRewindProof => ({
  kind: 'unproven',
  reason,
});

const digests = (events: readonly IGameEvent[]) => events.map(digestOf);

const sameEvents = (
  left: readonly IGameEvent[],
  right: readonly IGameEvent[],
): boolean => digestOf(digests(left)) === digestOf(digests(right));

/** The revision a branch holds through: its head row, else its base. */
function branchRevision(
  db: Database.Database,
  stream: { streamType: string; streamId: string },
  branchId: string,
  baseRevision: number,
): number {
  const row = db
    .prepare(
      `SELECT stream_revision AS revision
         FROM event_journal_stream_heads
        WHERE stream_type = ? AND stream_id = ? AND branch_id = ?`,
    )
    .get(stream.streamType, stream.streamId, branchId) as
    | { readonly revision: number }
    | undefined;
  return row?.revision ?? baseRevision;
}

/**
 * Every event the rewinds cut from the store, from the journal: per
 * supersession of the proved chain, the replaced branch's path past the
 * replacement's base.
 */
async function cutTails(
  db: Database.Database,
  branches: SQLiteEventHistoryBranchStore,
  matchId: string,
  facts: readonly IEventHistorySupersession[],
): Promise<IGameEvent[]> {
  const stream = matchStreamRef(matchId);
  const tails: IGameEvent[] = [];
  for (const fact of facts) {
    const cut = branches.requireBranch(
      stream,
      fact.replacementBranchId,
    ).baseRevision;
    const replaced = branches.requireBranch(stream, fact.supersededBranchId);
    const line = await readActivatedBranchGameEvents(
      matchId,
      replaced.branchId,
      branchRevision(db, stream, replaced.branchId, replaced.baseRevision),
      db,
    );
    tails.push(...line.slice(cut));
  }
  return tails;
}

/** Stored superseded rows as events; null when one is unreadable. */
function storedTails(rows: readonly IStoredEventRow[]): IGameEvent[] | null {
  const events: IGameEvent[] = [];
  for (const row of rows) {
    let event: IGameEvent;
    try {
      event = JSON.parse(row.json ?? '') as IGameEvent;
    } catch {
      return null;
    }
    if (event?.sequence !== row.sequence) return null;
    events.push(event);
  }
  return events;
}

/** Same events, counted with multiplicity: rows are not stored in cut order. */
function sameRows(
  stored: readonly IGameEvent[],
  expected: readonly IGameEvent[],
): boolean {
  return (
    digestOf(digests(stored).sort()) === digestOf(digests(expected).sort())
  );
}

/**
 * Proves the rewind behind an effective head off the live path. `live` is
 * the match's live log, `superseded` its rows in the superseded table.
 * Reads go through the campaign reader's read-only guard.
 */
export async function proveHostedRewind(
  campaign: SqliteLinkReader,
  matchId: string,
  live: readonly IGameEvent[],
  superseded: readonly IStoredEventRow[],
): Promise<HostedRewindProof> {
  const db = campaign.ownerReadHandle();
  let activated: IActivatedRewindPath | null;
  try {
    activated = await readActivatedRewindPath(db, matchId);
  } catch (error) {
    return unproven(
      `the effective branch path does not resolve: ${refusal(error)}`,
    );
  }
  if (activated === null)
    return unproven('the match stream has no rewound effective head');
  const path = activated.events;
  if (live.length > path.length && sameEvents(live.slice(0, path.length), path))
    return unproven(
      `the activated tail is not cut: ${live.length - path.length} live events lie past the effective head`,
    );
  if (!sameEvents(live, path))
    return unproven('the live log disagrees with the effective branch path');

  const branches = new SQLiteEventHistoryBranchStore(db);
  let facts: readonly IEventHistorySupersession[];
  try {
    const chain = readMatchSupersessionChain(branches, matchId, activated);
    if (chain.kind === 'gap')
      return unproven(
        `the supersessions do not explain the effective head: ${chain.reason}`,
      );
    facts = chain.facts;
  } catch (error) {
    return unproven(`the supersessions do not resolve: ${refusal(error)}`);
  }
  let expected: IGameEvent[];
  try {
    expected = await cutTails(db, branches, matchId, facts);
  } catch (error) {
    return unproven(`the cut tail does not resolve: ${refusal(error)}`);
  }
  const stored = storedTails(superseded);
  if (stored === null || !sameRows(stored, expected))
    return unproven(
      'the superseded rows are not the cut tail of the recorded supersessions',
    );
  return { kind: 'proven', path: activated };
}
