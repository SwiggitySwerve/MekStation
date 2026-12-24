/**
 * Semantic check of one copied event history. Every rule is delegated to
 * its existing owner: the producer-rules version reader, the Replay Library
 * admission pipeline (attribution, strict schemas, producer-3 opening,
 * provenance, census and the shared surface report), the battle opening
 * owner's playable-log and opening checks, and the backfill turn count.
 * This module only maps their verdicts onto report codes.
 * See RULES.md §History analysis.
 */

import type {
  HistoryOutcome,
  IFileHistoryIssue,
  IReplayStreamIdentity,
} from '@/services/persistence/cutover/files/fileHistoryTypes';
import type {
  IGameCreatedPayload,
  IGameEndedPayload,
  IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { replayTurnCount } from '@/lib/replay-library/eventMetadata';
import { FileHistoryStatus } from '@/services/persistence/cutover/files/fileHistoryTypes';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import {
  RECORDED_BATTLE_RELEASE,
  isReplayFidelityRuleEnabled,
  readLogReplayFidelityVersion,
  ReplayFidelityVersionError,
} from '@/types/gameplay/ReplayFidelityVersion';
import {
  assertReadableBattleHistory,
  invalidBattleEventIndex,
} from '@/utils/gameplay/battleOpening';
import { itemAt } from '@/utils/indexed';

import { canonicalJson, sha256Hex } from '../sqlite/sqliteCanonical';

export interface IEventHistoryInput {
  /** Parsed events, already shape-checked by the inventory. */
  readonly events: readonly IGameEvent[];
  /** The exact NDJSON text the admission pipeline binds line by line. */
  readonly ndjson: string;
  readonly streamId: string;
  /** Match id the file location names; null takes the opening's id. */
  readonly expectedMatchId: string | null;
}

export interface IEventHistoryAnalysis {
  readonly issues: readonly IFileHistoryIssue[];
  readonly stream: IReplayStreamIdentity | null;
  readonly outcome: HistoryOutcome | null;
}

export function historyIssue(
  status: FileHistoryStatus,
  code: string,
  at: Partial<Omit<IFileHistoryIssue, 'status' | 'code'>> = {},
): IFileHistoryIssue {
  return {
    status,
    code,
    line: at.line ?? null,
    sequence: at.sequence ?? null,
    eventType: at.eventType ?? null,
    evidenceDigest: at.evidenceDigest ?? null,
  };
}

const RECORDED_RULES = RECORDED_BATTLE_RELEASE.rules.recordedHouseRules;

function admissionIssues(
  input: IEventHistoryInput,
  claimsRecordedRules: boolean,
) {
  const loaded = loadReplayLibraryNdjson(input.ndjson, input.streamId);
  if (loaded.kind === 'loaded') return { loaded, issues: [] };
  // Producer versions were already resolved, so a refused opening of a
  // producer that claims recorded rules is an incomplete opening.
  const issues = loaded.blockedLines.map((blocked) =>
    historyIssue(
      blocked.eventType === GameEventType.GameCreated && claimsRecordedRules
        ? FileHistoryStatus.IncompleteOpening
        : FileHistoryStatus.Blocked,
      blocked.reason,
      {
        line: blocked.line,
        eventType: blocked.eventType,
        evidenceDigest: blocked.evidenceDigest,
      },
    ),
  );
  return { loaded: null, issues };
}

/** Match identity, contiguity and opening placement of an accepted log. */
function orderIssues(
  matchId: string,
  events: readonly IGameEvent[],
): IFileHistoryIssue[] {
  const issues: IFileHistoryIssue[] = [];
  const first = itemAt(events, 0);
  if (first.type !== GameEventType.GameCreated) {
    issues.push(
      historyIssue(FileHistoryStatus.Gap, 'missing-opening', {
        sequence: first.sequence,
        eventType: first.type,
      }),
    );
  }
  const bad = invalidBattleEventIndex(matchId, events, false);
  if (bad >= 0) {
    const event = itemAt(events, bad);
    const at = {
      line: bad + 1,
      sequence: event.sequence,
      eventType: event.type,
    };
    issues.push(
      event.gameId !== matchId
        ? historyIssue(FileHistoryStatus.WrongMatch, 'match-id', at)
        : event.type === GameEventType.GameCreated
          ? historyIssue(FileHistoryStatus.Ambiguous, 'second-opening', at)
          : historyIssue(FileHistoryStatus.Gap, 'sequence-gap', at),
    );
  }
  try {
    assertReadableBattleHistory(events);
  } catch (error) {
    if (!(error instanceof ReplayFidelityVersionError)) throw error;
    issues.push(historyIssue(FileHistoryStatus.IncompleteOpening, error.code));
  }
  return issues;
}

function outcomeOf(events: readonly IGameEvent[]): {
  outcome: HistoryOutcome;
  issues: IFileHistoryIssue[];
} {
  const endings = events.flatMap((event, index) =>
    event.type === GameEventType.GameEnded ? [index] : [],
  );
  const last = itemAt(events, events.length - 1);
  const turns = replayTurnCount(events);
  const issues: IFileHistoryIssue[] = [];
  if (endings.length > 1) {
    issues.push(historyIssue(FileHistoryStatus.Ambiguous, 'multiple-endings'));
  } else if (endings.length === 1 && endings[0] !== events.length - 1) {
    issues.push(
      historyIssue(FileHistoryStatus.Ambiguous, 'events-after-end', {
        sequence: itemAt(events, itemAt(endings, 0)).sequence,
      }),
    );
  }
  if (last.type !== GameEventType.GameEnded) {
    return {
      outcome: { state: 'suspended', lastSequence: last.sequence, turns },
      issues,
    };
  }
  const { winner, reason } = last.payload as IGameEndedPayload;
  return { outcome: { state: 'finished', winner, reason, turns }, issues };
}

/**
 * Verifies one history. An empty history yields no issues and no stream;
 * the caller reports it as empty.
 */
export function analyzeEventHistory(
  input: IEventHistoryInput,
): IEventHistoryAnalysis {
  if (input.events.length === 0) {
    return { issues: [], stream: null, outcome: null };
  }
  let producerVersion: number;
  try {
    producerVersion = readLogReplayFidelityVersion(input.events);
  } catch (error) {
    if (!(error instanceof ReplayFidelityVersionError)) throw error;
    return {
      issues: [historyIssue(FileHistoryStatus.UnresolvedVersion, error.code)],
      stream: null,
      outcome: null,
    };
  }
  const claimsRecordedRules = isReplayFidelityRuleEnabled(
    producerVersion,
    RECORDED_RULES,
  );
  const admitted = admissionIssues(input, claimsRecordedRules);
  if (!admitted.loaded) {
    return { issues: admitted.issues, stream: null, outcome: null };
  }
  const { events, report } = admitted.loaded;
  const matchId = input.expectedMatchId ?? itemAt(events, 0).gameId;
  const terminal = outcomeOf(events);
  const opening = itemAt(events, 0).payload as Partial<IGameCreatedPayload>;
  const recordedSeed =
    claimsRecordedRules &&
    itemAt(events, 0).type === GameEventType.GameCreated &&
    typeof opening.config?.seed === 'number'
      ? opening.config.seed
      : null;
  return {
    issues: [...orderIssues(matchId, events), ...terminal.issues],
    stream: {
      streamId: input.streamId,
      matchId,
      firstSequence: report.range.firstSequence,
      lastSequence: report.range.lastSequence,
      eventCount: report.range.eventCount,
      openingDigest: sha256Hex(canonicalJson(input.events[0])),
      eventsSha256: sha256Hex(canonicalJson(input.events)),
      stateDigest: report.stateDigest,
      schemaPipelineFingerprint: report.schemaPipelineFingerprint,
      producerVersion,
      recordedSeed,
    },
    outcome: terminal.outcome,
  };
}
