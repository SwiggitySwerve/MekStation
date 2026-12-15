/**
 * Hosted match histories: each `mp_matches` row with its live
 * `mp_match_events`. The live log is checked by the owners recovery and
 * replay already use: the playable-log sequence predicate, the replay
 * surface gate with the host-restart options, and session hydration. The
 * branch records the campaign store keeps for the match stream are
 * resolved against the live log by the match store's own segment reader.
 * An effective head off that live path is a GM rewind, proved from the
 * copied journal by `proveHostedRewind`. Superseded rows are never read as
 * live history; they are compared only with the cut tails.
 *
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/changes/add-authoritative-history-branches/specs/event-store/spec.md
 */
import { z } from 'zod';

import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import {
  materializeBranchPath,
  resolveBranchPath,
} from '@/lib/events/journal/EventHistoryBranchResolver';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { gateReplaySurfaceHistory } from '@/lib/events/replay/ReplaySurfaceGate';
import { EVENTS_SUPERSEDED_TABLE } from '@/lib/multiplayer/server/DurableMatchStore.supersede';
import {
  matchEventChainDigest,
  matchStoreBranchSegmentReader,
} from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { GameEventType } from '@/types/gameplay';
import {
  battleRuleEnabled,
  invalidBattleEventAt,
  invalidBattleEventIndex,
} from '@/utils/gameplay/battleOpening';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import type { ISqliteRecordRef } from '../links/sqliteLinkTypes';

import {
  integer,
  parseJsonObject,
  text,
  type SqliteLinkReader,
} from '../links/sqliteLinkReader';
import { foldedState, openingProvenance } from './battleHistory';
import {
  digestOf,
  refusal,
  type SqliteHistoryCollector,
} from './historyCollector';
import { proveHostedRewind } from './hostedRewind';
import {
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
  SqliteHistoryProvenance,
  SqliteHistoryState,
} from './sqliteHistoryTypes';

/** The options `MatchRecovery` gates a host restart with. */
const HOST_RESTART_GATE = {
  surfaceId: 'host-restart',
  formatId: 'match-broadcast',
  formatVersion: 1,
} as const;

class Refused extends Error {
  constructor(
    readonly code: SqliteHistoryIssueCode,
    detail: string,
  ) {
    super(detail);
  }
}

/** One stored event row: its sequence cell and its raw JSON. */
export interface IStoredEventRow {
  readonly sequence: number | null;
  readonly json: string | null;
}

/** Rows of a match event table, grouped by match id. */
export function eventsByMatch(
  reader: SqliteLinkReader,
  table: string,
): Map<string, IStoredEventRow[]> {
  const grouped = new Map<string, IStoredEventRow[]>();
  for (const row of reader.table(table).rows) {
    const matchId = text(row.cells.match_id) ?? '';
    const list = grouped.get(matchId) ?? [];
    list.push({
      sequence: integer(row.cells.sequence),
      json: text(row.cells.event_json),
    });
    grouped.set(matchId, list);
  }
  return grouped;
}

/** The live log in sequence order; throws when a row is unreadable. */
export function readLiveLog(
  matchId: string,
  rows: readonly IStoredEventRow[],
): IGameEvent[] {
  const ordered = [...rows].sort(
    (a, b) => (a.sequence ?? -1) - (b.sequence ?? -1),
  );
  return ordered.map((row) => {
    let event: IGameEvent;
    try {
      event = JSON.parse(row.json ?? '') as IGameEvent;
    } catch {
      throw new Refused(
        SqliteHistoryIssueCode.RecordUnreadable,
        `event at sequence ${row.sequence} is not JSON`,
      );
    }
    if (event?.sequence !== row.sequence)
      throw new Refused(
        SqliteHistoryIssueCode.SequenceInvalid,
        `row sequence ${row.sequence} holds event sequence ${String(event?.sequence)} of ${matchId}`,
      );
    return event;
  });
}

/** An old session UUID cannot also identify another match or opening. */
function conflictingSessionIds(
  matches: SqliteLinkReader,
  live: ReadonlyMap<string, readonly IStoredEventRow[]>,
): Set<string> {
  const claimed = new Set(
    matches.table('mp_matches').rows.map((row) => text(row.cells.match_id)),
  );
  const conflicts = new Set<string>();
  for (const [matchId, rows] of live) {
    const first = rows.find((row) => row.sequence === 0);
    const gameId = parseJsonObject<{ gameId?: unknown }>(
      first?.json ?? null,
    )?.gameId;
    if (typeof gameId !== 'string' || gameId === matchId) continue;
    if (claimed.has(gameId)) conflicts.add(gameId);
    claimed.add(gameId);
  }
  return conflicts;
}

const historicalSessionId = z.uuidv4();

/** Before producer 3 a host opened with a random session UUID. After a
 * restart its next commands used the match ID from the recovery fold.
 * Verify those original envelopes in place. Never rekey or resume them. */
function invalidHostedEventIndex(
  matchId: string,
  events: readonly IGameEvent[],
  conflicts: ReadonlySet<string>,
): number {
  const first = events[0];
  if (first.gameId === matchId)
    return invalidBattleEventIndex(matchId, events, false);
  if (
    !matchId ||
    first.type !== GameEventType.GameCreated ||
    !historicalSessionId.safeParse(first.gameId).success ||
    conflicts.has(first.gameId) ||
    events[1]?.type !== GameEventType.GameStarted
  )
    return 0;
  try {
    if (
      battleRuleEnabled(
        first.payload as IGameCreatedPayload,
        'recordedHouseRules',
      )
    )
      return 0;
  } catch {
    return 0;
  }
  let expected = first.gameId;
  return events.findIndex((event, index) => {
    if (index >= 2 && event.gameId === matchId) expected = matchId;
    return invalidBattleEventAt(expected, events, index, false);
  });
}

async function verifyBranch(
  campaign: SqliteLinkReader | null,
  matchId: string,
  events: readonly IGameEvent[],
  superseded: readonly IStoredEventRow[],
  report: (code: SqliteHistoryIssueCode, detail: string) => void,
): Promise<{ branchId: string; generation: number } | null> {
  const supersededEventCount = superseded.length;
  if (!campaign?.has('event_history_branches')) {
    if (supersededEventCount > 0)
      report(
        SqliteHistoryIssueCode.RewoundBranchUnverified,
        'superseded rows exist but no campaign branch records were supplied',
      );
    return null;
  }
  const store = new SQLiteEventHistoryBranchStore(campaign.handle);
  const stream = { streamType: 'match', streamId: matchId };
  let head;
  try {
    head = store.readEffectiveHead(stream);
  } catch (error) {
    report(SqliteHistoryIssueCode.EffectiveHeadInvalid, refusal(error));
    return null;
  }
  if (head === null) {
    if (supersededEventCount > 0)
      report(
        SqliteHistoryIssueCode.RewoundBranchUnverified,
        'superseded rows exist but the match stream has no effective branch',
      );
    return null;
  }
  const effective = {
    branchId: head.branchId,
    generation: head.effectiveGeneration,
  };
  if (!isLivePathBranchId(head.branchId)) {
    const proof = await proveHostedRewind(
      campaign,
      matchId,
      events,
      superseded,
    );
    if (proof.kind === 'unproven')
      report(
        SqliteHistoryIssueCode.RewoundBranchUnverified,
        `effective branch ${head.branchId} is not on the live path the match store reads, and its rewind is not proved: ${proof.reason}`,
      );
    return effective;
  }
  try {
    await materializeBranchPath(
      matchStoreBranchSegmentReader({ getEvents: async () => events }),
      resolveBranchPath(store, stream, head.branchId, events.length),
    );
  } catch (error) {
    report(SqliteHistoryIssueCode.BranchIntegrity, refusal(error));
  }
  return effective;
}

export async function inspectHostedHistories(
  matches: SqliteLinkReader,
  campaign: SqliteLinkReader | null,
  out: SqliteHistoryCollector,
): Promise<void> {
  const live = eventsByMatch(matches, 'mp_match_events');
  const conflicts = conflictingSessionIds(matches, live);
  const superseded = eventsByMatch(matches, EVENTS_SUPERSEDED_TABLE);
  for (const row of matches.table('mp_matches').rows) {
    const matchId = text(row.cells.match_id) ?? '';
    const status = text(row.cells.status);
    const id = `${SqliteHistoryKind.HostedMatch}:match/${matchId}`;
    const refs: ISqliteRecordRef[] = [row.ref];
    const report = (code: SqliteHistoryIssueCode, detail: string) =>
      out.issue(id, code, refs, detail);
    const supersededRows = superseded.get(matchId) ?? [];
    const supersededEventCount = supersededRows.length;

    const meta = parseJsonObject<{ matchId?: unknown; status?: unknown }>(
      text(row.cells.meta_json),
    );
    if (!meta)
      report(
        SqliteHistoryIssueCode.RecordUnreadable,
        'meta_json is not a JSON object',
      );
    else if (meta.matchId !== matchId || meta.status !== status)
      report(
        SqliteHistoryIssueCode.LinkageMismatch,
        'metadata names a different match id or status than its row',
      );

    let events: IGameEvent[] | null = null;
    let state = SqliteHistoryState.Unknown;
    let provenance = SqliteHistoryProvenance.NotApplicable;
    try {
      events = readLiveLog(matchId, live.get(matchId) ?? []);
      if (events.length === 0) {
        if (status !== 'lobby')
          throw new Refused(
            SqliteHistoryIssueCode.SequenceInvalid,
            `${status} match has no events`,
          );
        state = SqliteHistoryState.Lobby;
      } else {
        const bad = invalidHostedEventIndex(matchId, events, conflicts);
        if (bad !== -1)
          throw new Refused(
            SqliteHistoryIssueCode.SequenceInvalid,
            `event ${bad} breaks the playable sequence`,
          );
        const gate = gateReplaySurfaceHistory(events, {
          ...HOST_RESTART_GATE,
          streamId: matchId,
        });
        if (gate.kind === 'blocked')
          throw new Refused(
            SqliteHistoryIssueCode.ReplayRefused,
            gate.blockedEvents
              .map((event) => `${event.sequence}:${event.eventType}`)
              .join(', '),
          );
        let session;
        try {
          session = hydrateGameSessionFromEvents(matchId, events);
        } catch (error) {
          throw new Refused(
            SqliteHistoryIssueCode.ReplayRefused,
            refusal(error),
          );
        }
        state = foldedState(session.currentState.status);
        provenance = openingProvenance(events);
      }
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      report(error.code, error.message);
      events = null;
      state = SqliteHistoryState.Unknown;
    }
    if (
      status === 'completed' &&
      events &&
      state !== SqliteHistoryState.Completed
    )
      report(
        SqliteHistoryIssueCode.StatusDisagreesWithEvents,
        'stored as completed but the events do not end the game',
      );
    if (events && provenance === SqliteHistoryProvenance.Missing)
      report(
        SqliteHistoryIssueCode.ProvenanceMissing,
        'the opening records no continuation rules',
      );

    const effective = events
      ? await verifyBranch(campaign, matchId, events, supersededRows, report)
      : null;
    const reviewable = events !== null && !out.blocking(id);
    let headDigest: string | null = null;
    if (reviewable && events)
      for (const event of events)
        headDigest = matchEventChainDigest(headDigest, event);

    out.histories.push({
      id,
      kind: SqliteHistoryKind.HostedMatch,
      store: matches.store,
      streamType: 'match',
      streamId: matchId,
      campaignId: null,
      encounterId: null,
      refs,
      state,
      eventCount: events?.length ?? 0,
      eventsSha256: events ? digestOf(events) : null,
      headDigest,
      effectiveBranchId: effective?.branchId ?? null,
      effectiveGeneration: effective?.generation ?? null,
      branches: [],
      supersessions: [],
      supersededEventCount,
      reviewable,
      resumable:
        reviewable &&
        status === 'active' &&
        state === SqliteHistoryState.Suspended &&
        provenance === SqliteHistoryProvenance.Recorded,
      provenance,
    });
  }
}
