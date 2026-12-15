/**
 * Browser match logs. Each log is read and gated by the shared owner
 * (`reconcileMatchLogs`). An admitted log is then compared with every
 * carried file history of the same match by its replay surface identity.
 * SQLite keeps no comparable digest for a match log, so a browser log
 * whose id SQLite also stores a history for blocks.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import {
  block,
  browserRef,
  compareText,
  fileStreams,
  type IJoinContext,
  sqliteBattle,
} from './reconcileContext';
import {
  analyzeBrowserMatchLog,
  collectBrowserMatchLogs,
  type IBrowserMatchLog,
} from './reconcileMatchLogs';
import {
  type IMatchJoin,
  MatchJoinStatus,
  ReconcileBlockerCode,
} from './reconcileTypes';

/** Fields of the replay surface identity that must agree. */
const STREAM_FIELDS = [
  'firstSequence',
  'lastSequence',
  'eventCount',
  'openingDigest',
  'eventsSha256',
  'stateDigest',
  'schemaPipelineFingerprint',
  'producerVersion',
  'recordedSeed',
] as const;

function hasSqliteHistory(ctx: IJoinContext, matchId: string): boolean {
  const battle = sqliteBattle(ctx, matchId);
  return Boolean(
    battle &&
    (battle.hostedMatch ||
      battle.matchLog ||
      battle.soloBattle ||
      battle.outbox ||
      battle.receipt),
  );
}

function joinMatch(
  ctx: IJoinContext,
  matchId: string,
  log: IBrowserMatchLog,
): IMatchJoin {
  const browser = log.items.map(browserRef);
  const files = fileStreams(ctx, matchId);
  const sqliteHistory = hasSqliteHistory(ctx, matchId);
  const filePaths = files.map((record) => record.path);
  let gated: ReturnType<typeof analyzeBrowserMatchLog> | null = null;
  const result = (status: MatchJoinStatus): IMatchJoin => {
    const admitted = gated?.admitted ? gated.analysis : null;
    return {
      matchId,
      status,
      eventCount: log.events.length + log.unreadable,
      stateDigest: admitted?.stream.stateDigest ?? null,
      openingDigest: admitted?.stream.openingDigest ?? null,
      eventsSha256: admitted?.stream.eventsSha256 ?? null,
      state: admitted?.outcome.state ?? null,
      fileStreams: filePaths,
      sqliteHistory,
    };
  };
  if (log.events.length + log.unreadable === 0) {
    return result(MatchJoinStatus.NoBrowserLog);
  }
  gated = analyzeBrowserMatchLog(matchId, log);
  if (!gated.admitted) {
    block(
      ctx,
      ReconcileBlockerCode.MatchLogRefused,
      matchId,
      { browser },
      gated.codes.join(', '),
    );
    return result(MatchJoinStatus.Refused);
  }
  const { analysis } = gated;
  if (sqliteHistory) {
    const battle = sqliteBattle(ctx, matchId);
    block(
      ctx,
      ReconcileBlockerCode.MatchLogNotComparable,
      matchId,
      {
        browser,
        sqlite: [
          battle?.hostedMatch,
          battle?.matchLog,
          battle?.soloBattle?.ref,
          battle?.outbox?.ref,
          battle?.receipt,
        ].filter((ref) => ref !== null && ref !== undefined),
        files: filePaths,
      },
      'SQLite stores a history for this id but no replay surface digest to compare',
    );
    return result(MatchJoinStatus.NotComparable);
  }
  if (files.length > 1) {
    block(
      ctx,
      ReconcileBlockerCode.MatchLogAmbiguous,
      matchId,
      { browser, files: filePaths },
      `${files.length} carried histories claim this match`,
    );
    return result(MatchJoinStatus.Ambiguous);
  }
  if (files.length === 0) return result(MatchJoinStatus.BrowserOnly);
  const stream = files[0].stream!;
  const differing = STREAM_FIELDS.filter(
    (field) => stream[field] !== analysis.stream[field],
  );
  if (differing.length === 0) return result(MatchJoinStatus.Same);
  block(
    ctx,
    ReconcileBlockerCode.MatchLogDivergent,
    matchId,
    { browser, files: filePaths },
    `browser log differs from the carried history in ${differing.join(', ')}`,
  );
  return result(MatchJoinStatus.Divergent);
}

export function joinMatches(ctx: IJoinContext): IMatchJoin[] {
  return [...collectBrowserMatchLogs(ctx.snapshot, ctx.inventory)]
    .sort(([a], [b]) => compareText(a, b))
    .map(([matchId, log]) => joinMatch(ctx, matchId, log));
}
