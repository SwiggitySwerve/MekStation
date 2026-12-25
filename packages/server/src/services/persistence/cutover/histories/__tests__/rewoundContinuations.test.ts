/**
 * Hosted matches rewound by the production transaction (`rewoundHistoryStores`)
 * are proved from the copies alone: the effective branch path read from the
 * copied journal through `readActivatedBranchGameEvents`, the live log equal
 * to it, every cut tail equal to its superseded rows, and no live receipt
 * past the head. The recovery owners then give the verdict a restart would
 * give. Each negative changes one copied row.
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameEvent } from '@/types/gameplay';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { matchStreamRef } from '@/lib/multiplayer/server/history/GmCombatRewindPreview';
import { recoverActiveMatches } from '@/lib/multiplayer/server/MatchRecovery';
import { selectRecoveredMatchRollbackReader } from '@/lib/multiplayer/server/ServerMatchHost';
import * as sqliteService from '@/services/persistence/SQLiteService';

import {
  HOSTED_CONTINUATION_REPORT_FORMAT,
  HostedContinuationRefusal,
  inspectAndVerifyHostedContinuations,
  inspectSqliteHistories,
  type ISqliteHistoryReport,
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
  SqliteHistorySeverity,
  verifyHostedContinuations,
} from '..';
import { digestOf } from '../historyCollector';
import {
  buildHistoryStores,
  HOSTED_LEGACY,
  HOSTED_LIVE,
  type IHistoryStorePaths,
  openHistoryCopies,
} from './historyStores';
import {
  buildRewoundStores,
  HOSTED_REWOUND,
  type IRewoundStores,
} from './rewoundHistoryStores';

jest.mock('@/lib/multiplayer/server/history/gmRewindPoints', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/history/gmRewindPoints')
  >('@/lib/multiplayer/server/history/gmRewindPoints');
  return { ...actual, splitsAnOrder: jest.fn(actual.splitsAnOrder) };
});

jest.mock('@/services/persistence/SQLiteService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/persistence/SQLiteService')
  >('@/services/persistence/SQLiteService');
  return { ...actual, getSQLiteService: jest.fn(actual.getSQLiteService) };
});

/**
 * What restart recovery's rollback selection answers for each rewind
 * (undefined: it resumes). The owner re-derives the rewound generation from
 * the copied journal path, supersessions and cut log, then holds the head
 * to its receipt. The continued rewind's receipt names its head, so it
 * resumes. The cut inside the choice command moves that command's receipt
 * aside and no post-state digest names the cut head, so it stays blocked.
 */
const RESTART_VERDICT = {
  folded: `${HostedContinuationRefusal.JournalAuthority}:missing-journal-head`,
  continued: undefined,
  // Two sequential rewinds, the second cut at a command boundary on the
  // first one's branch: the boundary command's receipt names the head.
  twiceFolded: undefined,
  twiceContinued: undefined,
} as const;

type Stage = 'folded' | 'continued' | 'committed';
type TwiceStage = 'twiceFolded' | 'twiceContinued';

let dir: string;
let paths: IHistoryStorePaths;
const rewound: Record<Stage | TwiceStage, IRewoundStores> = {} as never;
let copy = 0;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'rewound-continuations-'));
  paths = await buildHistoryStores(dir);
  const db = new Database(paths.matchPath, {
    readonly: true,
    fileMustExist: true,
  });
  let live: IGameEvent[];
  try {
    live = (
      db
        .prepare(
          'SELECT event_json FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
        )
        .all(HOSTED_LIVE) as { event_json: string }[]
    ).map((row) => JSON.parse(row.event_json) as IGameEvent);
  } finally {
    db.close();
  }
  // Cut between the choice and phase change, at the opening, and before the cut;
  // then the opening cut played on and rewound again at a boundary.
  for (const [name, scenario] of [
    ['folded', { stage: 'folded', targetRevision: 4, insideOrder: true }],
    ['continued', { stage: 'continued', targetRevision: 2 }],
    ['committed', { stage: 'committed', targetRevision: 4, insideOrder: true }],
    ['twiceFolded', { stage: 'continued', targetRevision: 2, again: 'folded' }],
    [
      'twiceContinued',
      { stage: 'continued', targetRevision: 2, again: 'continued' },
    ],
  ] as const) {
    const target = path.join(dir, name);
    mkdirSync(target);
    rewound[name] = await buildRewoundStores(
      paths,
      live,
      HOSTED_LIVE,
      target,
      scenario,
    );
  }
}, 360000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

let realFetch: typeof globalThis.fetch | undefined;
const fetchSpy = jest.fn(async () => {
  throw new Error('Verification never fetches');
});
beforeEach(() => {
  fetchSpy.mockClear();
  realFetch = globalThis.fetch;
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch as typeof fetch;
});

const fileSha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

const hosted = (id: string) => `${SqliteHistoryKind.HostedMatch}:match/${id}`;

async function prove(
  built: IRewoundStores,
  mutate: Parameters<typeof openHistoryCopies>[2] = {},
): Promise<{
  inspection: ISqliteHistoryReport;
  reason: (matchId: string) => string | undefined;
}> {
  const target = path.join(dir, `copy-${(copy += 1)}`);
  mkdirSync(target);
  const copies = openHistoryCopies(
    { ...paths, campaignPath: built.campaignPath, matchPath: built.matchPath },
    target,
    mutate,
  );
  const before = [
    fileSha(copies.files.campaign),
    fileSha(copies.files.matches),
  ];
  try {
    const handles = { campaign: copies.campaign, matches: copies.matches };
    const inspection = await inspectSqliteHistories(handles);
    const report = await verifyHostedContinuations(handles);
    return {
      inspection,
      reason: (matchId) => {
        const check = report.checks.find((entry) => entry.matchId === matchId);
        if (!check) throw new Error(`No check for ${matchId}`);
        return check.verified ? undefined : check.reason;
      },
    };
  } finally {
    copies.close();
    expect([
      fileSha(copies.files.campaign),
      fileSha(copies.files.matches),
    ]).toEqual(before);
  }
}

const issuesOf = (report: ISqliteHistoryReport, matchId: string) =>
  report.issues.filter((issue) => issue.historyId === hosted(matchId));

const RESUMABLE = [
  'folded',
  'continued',
  'twiceFolded',
  'twiceContinued',
] as const;

describe('rewound hosted continuations', () => {
  it.each(RESUMABLE)(
    'proves a %s rewind from the copies and gives the restart verdict',
    async (stage) => {
      const built = rewound[stage];
      const global = jest.mocked(sqliteService.getSQLiteService);
      global.mockClear();
      const { inspection, reason } = await prove(built);
      expect(global).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();

      const history = inspection.histories.find(
        (entry) => entry.id === hosted(HOSTED_REWOUND),
      );
      expect(history).toMatchObject({
        effectiveBranchId: built.branchId,
        effectiveGeneration: built.effectiveGeneration,
        reviewable: true,
      });
      expect(history!.supersededEventCount).toBeGreaterThan(0);
      // Every fold's cut is held aside, the second rewind's included.
      expect(history!.supersededEventCount).toBe(built.cutEventCount);
      expect(issuesOf(inspection, HOSTED_REWOUND)).toEqual([]);
      expect(inspection.clean).toBe(true);

      // Past the rewind proof, the owners decide as a restart would.
      expect(reason(HOSTED_REWOUND)).toBe(RESTART_VERDICT[stage]);
      // The other matches keep their answers.
      expect(reason(HOSTED_LIVE)).toBeUndefined();
      expect(reason(HOSTED_LEGACY)).toBe(
        HostedContinuationRefusal.ProvenanceMissing,
      );
    },
    120000,
  );

  it.each(RESUMABLE)(
    'gives the verdict production restart recovery gives on the same %s rows',
    async (stage) => {
      const built = rewound[stage];
      const { reason } = await prove(built);
      const scratch = path.join(dir, `restart-${(copy += 1)}`);
      mkdirSync(scratch);
      const campaignPath = path.join(scratch, 'campaign.db');
      const matchPath = path.join(scratch, 'matches.db');
      copyFileSync(built.campaignPath, campaignPath);
      copyFileSync(built.matchPath, matchPath);
      sqliteService.resetSQLiteService();
      sqliteService.getSQLiteService({ path: campaignPath }).initialize();
      const store = new DurableMatchStore({
        path: matchPath,
        capabilityDb: () => sqliteService.getSQLiteService().getDatabase(),
      });
      try {
        const recovered = await recoverActiveMatches(
          store,
          undefined,
          built.matchId,
        );
        expect(recovered.failed).toEqual([]);
        const host = recovered.hosts.get(built.matchId);
        if (!host) throw new Error('the rewound match was not recovered');
        // The owner's answer for the session the recovered host holds.
        const selection = await selectRecoveredMatchRollbackReader(
          built.matchId,
          store,
          (host as unknown as { readonly session: InteractiveSession }).session,
        );
        const verdict =
          selection.kind === 'blocked'
            ? `${HostedContinuationRefusal.JournalAuthority}:${selection.reason}`
            : undefined;
        expect(verdict).toBe(RESTART_VERDICT[stage]);
        expect(verdict).toBe(reason(HOSTED_REWOUND));
        if (selection.kind === 'journal-compatible')
          expect(selection.head).toMatchObject({
            branchId: built.branchId,
            effectiveGeneration: built.effectiveGeneration,
          });
      } finally {
        store.close();
        sqliteService.resetSQLiteService();
      }
    },
    120000,
  );

  it('leaves a committed rewind whose tail is not cut unresolved', async () => {
    const { inspection, reason } = await prove(rewound.committed);
    const issues = issuesOf(inspection, HOSTED_REWOUND);
    expect(issues.map((issue) => issue.code)).toEqual([
      SqliteHistoryIssueCode.RewoundBranchUnverified,
    ]);
    expect(issues[0].detail).toContain('not cut');
    expect(reason(HOSTED_REWOUND)).toBe(
      HostedContinuationRefusal.RewindUnresolved,
    );
  }, 120000);

  const unresolved = (detail: string) => [
    SqliteHistoryIssueCode.RewoundBranchUnverified,
    detail,
  ];

  it.each([
    {
      name: 'a live event that differs from the effective path',
      mutate: {
        matches: `UPDATE mp_match_events
            SET event_json = json_set(event_json, '$.payload.playerRoll', 1)
          WHERE match_id = '${HOSTED_REWOUND}' AND sequence = 2`,
      },
      issue: unresolved('disagrees with the effective branch path'),
    },
    {
      name: 'the cut tail put back into the live log',
      mutate: {
        matches: `INSERT INTO mp_match_events (match_id, sequence, event_json)
            SELECT match_id, sequence, event_json FROM mp_match_events_superseded
            WHERE match_id = '${HOSTED_REWOUND}';`,
      },
      issue: unresolved('not cut'),
    },
    {
      name: 'the superseded branch line in place of the effective one',
      mutate: {
        matches: `INSERT INTO mp_match_events (match_id, sequence, event_json)
            SELECT match_id, sequence, event_json FROM mp_match_events_superseded
            WHERE match_id = '${HOSTED_REWOUND}';
          DELETE FROM mp_match_events_superseded
            WHERE match_id = '${HOSTED_REWOUND}';`,
      },
      issue: unresolved('not cut'),
    },
    {
      name: 'a changed cut tail row',
      mutate: {
        matches: `UPDATE mp_match_events_superseded
            SET event_json = json_set(event_json, '$.payload.toPhase', 'end')
          WHERE match_id = '${HOSTED_REWOUND}' AND sequence = 4`,
      },
      issue: unresolved('cut tail'),
    },
    {
      name: 'a missing cut tail row',
      mutate: {
        matches: `DELETE FROM mp_match_events_superseded
          WHERE match_id = '${HOSTED_REWOUND}' AND sequence = 4`,
      },
      issue: unresolved('cut tail'),
    },
    {
      name: 'a superseded row no cut explains',
      mutate: {
        matches: `INSERT INTO mp_match_events_superseded
            (match_id, sequence, event_json, superseded_at)
          SELECT match_id, sequence, event_json, 'x' FROM mp_match_events
          WHERE match_id = '${HOSTED_REWOUND}' AND sequence = 0`,
      },
      issue: unresolved('cut tail'),
    },
  ])(
    'refuses $name',
    async ({ mutate, issue }) => {
      const { inspection, reason } = await prove(rewound.folded, mutate);
      const issues = issuesOf(inspection, HOSTED_REWOUND);
      expect(issues.map((entry) => entry.code)).toEqual([issue[0]]);
      expect(issues[0].detail).toContain(issue[1]);
      expect(reason(HOSTED_REWOUND)).toBe(
        HostedContinuationRefusal.RewindUnresolved,
      );
      // A refused rewind never touches another match's answer.
      expect(reason(HOSTED_LIVE)).toBeUndefined();
    },
    120000,
  );

  it('refuses a resumable rewind whose head receipt digest changed', async () => {
    const { inspection, reason } = await prove(rewound.continued, {
      matches: `UPDATE mp_command_receipts SET post_digest = 'tampered'
        WHERE match_id = '${HOSTED_REWOUND}' AND command_id = 'after-rewind'`,
    });
    expect(issuesOf(inspection, HOSTED_REWOUND)).toEqual([]);
    expect(reason(HOSTED_REWOUND)).toBe(
      `${HostedContinuationRefusal.JournalAuthority}:digest-mismatch`,
    );
  }, 120000);

  it('refuses a live receipt for a cut revision', async () => {
    const { inspection, reason } = await prove(rewound.folded, {
      matches: `INSERT INTO mp_command_receipts
          (match_id, command_id, actor_id, first_revision, last_revision,
           event_count, fingerprint, post_digest, committed_at)
        SELECT match_id, command_id, actor_id, first_revision, last_revision,
           event_count, fingerprint, post_digest, committed_at
        FROM mp_command_receipts_superseded
        WHERE match_id = '${HOSTED_REWOUND}'`,
    });
    // The history itself is proved; the receipt belongs to the cut line.
    expect(issuesOf(inspection, HOSTED_REWOUND)).toEqual([]);
    expect(reason(HOSTED_REWOUND)).toBe(
      HostedContinuationRefusal.RewindUnresolved,
    );
  }, 120000);

  it('refuses the effective head moved back onto the superseded branch', async () => {
    // The schema refuses this row, so the tampered copy drops the guard first.
    const { reason } = await prove(rewound.folded, {
      campaign: (db) => {
        const guards = db
          .prepare(
            `SELECT name FROM sqlite_master
              WHERE type = 'trigger' AND tbl_name = 'event_history_effective_heads'`,
          )
          .all() as { name: string }[];
        for (const { name } of guards) db.exec(`DROP TRIGGER "${name}"`);
        db.prepare(
          `UPDATE event_history_effective_heads
              SET branch_id = 'main', effective_generation = 1
            WHERE stream_type = 'match' AND stream_id = ?`,
        ).run(HOSTED_REWOUND);
      },
    });
    // The head names a branch that is not effective: the head is invalid.
    expect(reason(HOSTED_REWOUND)).toBe(
      HostedContinuationRefusal.HistoryBlocked,
    );
  }, 120000);

  it('inspects once and verifies in one call, with the same reports as the two calls', async () => {
    const built = rewound.folded;
    const target = path.join(dir, `copy-${(copy += 1)}`);
    mkdirSync(target);
    const copies = openHistoryCopies(
      {
        ...paths,
        campaignPath: built.campaignPath,
        matchPath: built.matchPath,
      },
      target,
    );
    try {
      const handles = { campaign: copies.campaign, matches: copies.matches };
      const combined = await inspectAndVerifyHostedContinuations(handles);
      expect(combined.inspection).toEqual(
        await inspectSqliteHistories(handles),
      );
      expect(combined.continuations).toEqual(
        await verifyHostedContinuations(handles),
      );
      // The proof is bound to the inspection returned beside it.
      const { checks, clean, proofHash } = combined.continuations;
      expect(proofHash).toBe(
        digestOf({
          format: HOSTED_CONTINUATION_REPORT_FORMAT,
          inspection: combined.inspection.reportHash,
          checks,
          clean,
        }),
      );
    } finally {
      copies.close();
    }
  }, 120000);

  it.each(['twiceFolded', 'twiceContinued'] as const)(
    'reads the %s copy chain generation by generation to the effective head',
    async (stage) => {
      const built = rewound[stage];
      const [first, second] = built.rewoundBranchIds;
      expect(second).toBe(built.branchId);
      const target = path.join(dir, `copy-${(copy += 1)}`);
      mkdirSync(target);
      const copies = openHistoryCopies(
        {
          ...paths,
          campaignPath: built.campaignPath,
          matchPath: built.matchPath,
        },
        target,
      );
      try {
        const branches = new SQLiteEventHistoryBranchStore(copies.campaign);
        const stream = matchStreamRef(HOSTED_REWOUND);
        expect(
          [...branches.readSupersessions(stream)].sort(
            (a, b) => a.priorGeneration - b.priorGeneration,
          ),
        ).toEqual([
          expect.objectContaining({
            priorGeneration: 1,
            replacementGeneration: 2,
            supersededBranchId: 'main',
            replacementBranchId: first,
          }),
          expect.objectContaining({
            priorGeneration: 2,
            replacementGeneration: 3,
            supersededBranchId: first,
            replacementBranchId: second,
          }),
        ]);
        expect(branches.readBranch(stream, first)).toMatchObject({
          parentBranchId: 'main',
          status: 'superseded',
        });
        expect(branches.readBranch(stream, second)).toMatchObject({
          parentBranchId: first,
          status: 'effective',
        });
        expect(branches.readEffectiveHead(stream)).toMatchObject({
          branchId: second,
          effectiveGeneration: 3,
        });
      } finally {
        copies.close();
      }
    },
    120000,
  );

  /** The supersession table refuses edits; a tampered copy drops the guard. */
  const unguarded = (db: Database.Database, change: () => void) => {
    for (const { name } of db
      .prepare(
        `SELECT name FROM sqlite_master
          WHERE type = 'trigger' AND tbl_name = 'event_history_supersessions'`,
      )
      .all() as { name: string }[])
      db.exec(`DROP TRIGGER "${name}"`);
    change();
  };
  /** How the inspection names a chain the shared owner refuses. */
  const CHAIN_GAP = 'the supersessions do not explain the effective head: ';
  /** The second rewind's branch id, known only once the stores are built. */
  const LATEST = '<latest branch>';
  const GENERATION_2 = `stream_type = 'match' AND stream_id = '${HOSTED_REWOUND}'
    AND replacement_generation = 2`;

  it.each([
    {
      name: 'the generation-2 supersession removed',
      campaign: (db: Database.Database) =>
        unguarded(db, () => {
          expect(
            db
              .prepare(
                `DELETE FROM event_history_supersessions WHERE ${GENERATION_2}`,
              )
              .run().changes,
          ).toBe(1);
        }),
      matches: undefined,
      issues: [
        [
          SqliteHistoryIssueCode.RewoundBranchUnverified,
          CHAIN_GAP + 'supersession 2->3 does not follow generation 1',
        ],
      ],
      reason: HostedContinuationRefusal.RewindUnresolved,
    },
    {
      name: 'the generation-2 supersession detached from its branch',
      campaign: (db: Database.Database) =>
        unguarded(db, () => {
          db.pragma('foreign_keys = OFF');
          expect(
            db
              .prepare(
                `UPDATE event_history_supersessions
                    SET replacement_branch_id = 'detached' WHERE ${GENERATION_2}`,
              )
              .run().changes,
          ).toBe(1);
        }),
      matches: undefined,
      issues: [
        [
          SqliteHistoryIssueCode.RewoundBranchUnverified,
          CHAIN_GAP + "branch 'detached' was not created on 'main'",
        ],
      ],
      reason: HostedContinuationRefusal.RewindUnresolved,
    },
    {
      name: 'the generation-2 supersession recorded against the latest branch',
      campaign: (db: Database.Database) =>
        unguarded(db, () => {
          expect(
            db
              .prepare(
                `UPDATE event_history_supersessions
                    SET superseded_branch_id = ? WHERE ${GENERATION_2}`,
              )
              .run(rewound.twiceFolded.branchId).changes,
          ).toBe(1);
        }),
      matches: undefined,
      issues: [
        [
          SqliteHistoryIssueCode.RewoundBranchUnverified,
          CHAIN_GAP +
            `supersession to generation 2 replaces '${LATEST}', not the effective line`,
        ],
      ],
      reason: HostedContinuationRefusal.RewindUnresolved,
    },
    {
      // Consistent on the copy: the first cut's rows go with the record
      // that explained them, so only the generation-1 start is missing.
      // The chain owner restart recovery asks refuses it here as well.
      name: 'the generation-2 supersession and the first cut removed',
      campaign: (db: Database.Database) =>
        unguarded(db, () => {
          expect(
            db
              .prepare(
                `DELETE FROM event_history_supersessions WHERE ${GENERATION_2}`,
              )
              .run().changes,
          ).toBe(1);
        }),
      matches: (db: Database.Database) => {
        const firstCut = rewound.twiceFolded.played.length - 2;
        expect(
          db
            .prepare(
              `DELETE FROM mp_match_events_superseded WHERE rowid IN (
                 SELECT rowid FROM mp_match_events_superseded
                  WHERE match_id = ? ORDER BY rowid LIMIT ?)`,
            )
            .run(HOSTED_REWOUND, firstCut).changes,
        ).toBe(firstCut);
      },
      issues: [
        [
          SqliteHistoryIssueCode.RewoundBranchUnverified,
          CHAIN_GAP + 'supersession 2->3 does not follow generation 1',
        ],
      ],
      reason: HostedContinuationRefusal.RewindUnresolved,
    },
  ])(
    'refuses two rewinds with $name while the latest head is intact',
    async ({ campaign, matches, issues, reason: expected }) => {
      const built = rewound.twiceFolded;
      const { inspection, reason } = await prove(built, {
        campaign,
        ...(matches ? { matches } : {}),
      });
      // The latest head still names the second rewind's branch.
      expect(
        inspection.histories.find(
          (entry) => entry.id === hosted(HOSTED_REWOUND),
        ),
      ).toMatchObject({
        effectiveBranchId: built.branchId,
        effectiveGeneration: 3,
      });
      expect(
        issuesOf(inspection, HOSTED_REWOUND).map((issue) => [
          issue.code,
          issue.detail,
        ]),
      ).toEqual(
        issues.map(([code, detail]) => [
          code,
          expect.stringContaining(detail.replace(LATEST, built.branchId)),
        ]),
      );
      // Unproved history keeps the review severity: flagged, never blocking.
      // (The detached row also fails the journal's own foreign-key check,
      // which blocks the journal streams; that is not this history.)
      expect(
        issuesOf(inspection, HOSTED_REWOUND).map((issue) => issue.severity),
      ).toEqual(issues.map(() => SqliteHistorySeverity.Review));
      expect(inspection.blocked.map((entry) => entry.historyId)).not.toContain(
        hosted(HOSTED_REWOUND),
      );
      expect(reason(HOSTED_REWOUND)).toBe(expected);
      expect(reason(HOSTED_LIVE)).toBeUndefined();
    },
    120000,
  );
});
