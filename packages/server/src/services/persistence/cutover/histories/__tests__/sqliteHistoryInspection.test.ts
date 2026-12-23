/**
 * Read-only history inspection over copies of real stores: a journal
 * campaign with a settled and a suspended solo battle, and hosted logs in
 * `DurableMatchStore`. Every negative case changes one copied row.
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/event-store/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import type Database from 'better-sqlite3';

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import { _branchCreationSeamForTests } from '@/lib/events/journal/EventHistoryBranchContract';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { eventStorageCopy } from '@/lib/events/replay/eventValues';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import * as sqliteService from '@/services/persistence/SQLiteService';
import { hashState } from '@/utils/events/hashUtils';
import { endGame } from '@/utils/gameplay/gameSession';

import {
  inspectSqliteHistories,
  type ISqliteHistory,
  type ISqliteHistoryReport,
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
  SqliteHistoryProvenance,
  SqliteHistorySeverity,
  SqliteHistoryState,
} from '..';
import { SqliteLinkStore } from '../../links/sqliteLinkTypes';
import { inventorySqliteDatabase } from '../../sqlite';
import { digestOf } from '../historyCollector';
import {
  AT,
  buildHistoryStores,
  HOSTED_DONE,
  HOSTED_LEGACY,
  HOSTED_LIVE,
  type IHistoryStorePaths,
  openHistoryCopies,
} from './historyStores';

jest.mock('@/services/persistence/SQLiteService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/persistence/SQLiteService')
  >('@/services/persistence/SQLiteService');
  return { ...actual, getSQLiteService: jest.fn(actual.getSQLiteService) };
});

let dir: string;
let paths: IHistoryStorePaths;
let copy = 0;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'sqlite-histories-'));
  paths = await buildHistoryStores(dir);
}, 120000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function inspect(
  mutate: Parameters<typeof openHistoryCopies>[2] = {},
  pick: 'both' | 'campaign' | 'matches' = 'both',
): Promise<ISqliteHistoryReport> {
  const target = path.join(dir, `copy-${(copy += 1)}`);
  mkdirSync(target);
  const copies = openHistoryCopies(paths, target, mutate);
  try {
    return await inspectSqliteHistories({
      campaign: pick === 'matches' ? undefined : copies.campaign,
      matches: pick === 'campaign' ? undefined : copies.matches,
    });
  } finally {
    copies.close();
  }
}

const byId = (report: ISqliteHistoryReport, id: string): ISqliteHistory => {
  const found = report.histories.find((history) => history.id === id);
  if (!found) throw new Error(`No history ${id}`);
  return found;
};
const solo = (id: string) => `${SqliteHistoryKind.SoloBattle}:match/${id}`;
const hosted = (id: string) => `${SqliteHistoryKind.HostedMatch}:match/${id}`;
const ORIGINAL_SESSION_ID = 'bb78354b-9673-4744-82f2-361b99926c93';
const codesOf = (report: ISqliteHistoryReport, id: string) =>
  report.issues
    .filter((issue) => issue.historyId === id)
    .map((issue) => issue.code);

function readSave(db: Database.Database, matchId: string) {
  return JSON.parse(
    (
      db
        .prepare('SELECT save FROM solo_battles WHERE match_id = ?')
        .get(matchId) as { save: string }
    ).save,
  );
}

describe('inspectSqliteHistories', () => {
  it('verifies journal, hosted and solo histories and keeps reviewable apart from resumable', async () => {
    // Only the handles passed in: the global campaign service stays closed.
    const global = jest.mocked(sqliteService.getSQLiteService);
    global.mockClear();
    const report = await inspect();
    expect(global).not.toHaveBeenCalled();
    expect(report.journal).toMatchObject({ verified: true });
    expect(report.journal!.eventCount).toBeGreaterThan(0);
    expect(report.stores).toEqual([
      SqliteLinkStore.Campaign,
      SqliteLinkStore.Matches,
    ]);

    const journal = byId(
      report,
      `${SqliteHistoryKind.JournalStream}:campaign/${paths.campaignId}`,
    );
    expect(journal).toMatchObject({
      state: SqliteHistoryState.Open,
      reviewable: true,
      resumable: true,
      provenance: SqliteHistoryProvenance.NotApplicable,
      effectiveGeneration: 1,
    });
    expect(journal.eventCount).toBeGreaterThan(0);
    expect(journal.branches).toHaveLength(1);
    expect(journal.branches[0]).toMatchObject({
      branchId: journal.effectiveBranchId,
      parentBranchId: null,
      status: 'effective',
      revision: journal.eventCount,
      verified: true,
    });
    expect(journal.headDigest).toBe(journal.branches[0].headDigest);

    expect(byId(report, solo(paths.soloDone))).toMatchObject({
      campaignId: paths.campaignId,
      state: SqliteHistoryState.Completed,
      reviewable: true,
      resumable: false,
      provenance: SqliteHistoryProvenance.Recorded,
    });
    expect(byId(report, solo(paths.soloLive))).toMatchObject({
      state: SqliteHistoryState.Suspended,
      reviewable: true,
      resumable: true,
      provenance: SqliteHistoryProvenance.Recorded,
    });
    expect(byId(report, hosted(HOSTED_DONE))).toMatchObject({
      state: SqliteHistoryState.Completed,
      reviewable: true,
      resumable: false,
    });
    expect(byId(report, hosted(HOSTED_LIVE))).toMatchObject({
      state: SqliteHistoryState.Suspended,
      reviewable: true,
      resumable: true,
      provenance: SqliteHistoryProvenance.Recorded,
    });
    expect(byId(report, hosted(HOSTED_LEGACY))).toMatchObject({
      state: SqliteHistoryState.Suspended,
      reviewable: true,
      resumable: false,
      provenance: SqliteHistoryProvenance.Missing,
    });
    expect(report.issues).toEqual([
      expect.objectContaining({
        historyId: hosted(HOSTED_LEGACY),
        code: SqliteHistoryIssueCode.ProvenanceMissing,
        severity: SqliteHistorySeverity.Review,
      }),
    ]);
    expect(report.blocked).toEqual([]);
    expect(report.clean).toBe(true);
    expect(report.counts.histories).toMatchObject({
      [SqliteHistoryKind.HostedMatch]: 3,
      [SqliteHistoryKind.SoloBattle]: 2,
    });
  }, 60000);

  it('is deterministic across copies, matches the copy inventory and stores no content', async () => {
    const target = path.join(dir, 'determinism');
    mkdirSync(target);
    const copies = openHistoryCopies(paths, target);
    const sha = (file: string) =>
      createHash('sha256').update(readFileSync(file)).digest('hex');
    const before = [sha(copies.files.campaign), sha(copies.files.matches)];
    try {
      const report = await inspectSqliteHistories({
        campaign: copies.campaign,
        matches: copies.matches,
      });
      expect(await inspect()).toEqual(report);
      expect(report.reportHash).toMatch(/^[0-9a-f]{64}$/);

      const raw = {
        [SqliteLinkStore.Campaign]: inventorySqliteDatabase(copies.campaign),
        [SqliteLinkStore.Matches]: inventorySqliteDatabase(copies.matches),
      };
      expect(report.tables.length).toBeGreaterThan(3);
      for (const digest of report.tables) {
        const table = raw[digest.store].inventory.tables.find(
          (entry) => entry.name === digest.table,
        )!;
        expect([digest.table, digest.rowCount, digest.contentHash]).toEqual([
          table.name,
          table.rowCount,
          table.contentHash,
        ]);
      }

      const text = JSON.stringify(report);
      const doneSave = readSave(copies.campaign, paths.soloDone);
      expect(byId(report, solo(paths.soloDone)).headDigest).toBe(
        doneSave.digest,
      );
      // launch_id is part of the row key shared with the copy inventory.
      const secrets = copies.campaign
        .prepare('SELECT owner_id, fingerprint FROM solo_battles')
        .all() as Record<string, string>[];
      expect(secrets).toHaveLength(2);
      for (const row of secrets)
        for (const value of Object.values(row))
          expect(text).not.toContain(value);
      expect(text).not.toContain('"seed"');
      expect(text).not.toContain('"payload"');
      expect(text).not.toContain(JSON.stringify(doneSave.events[1]));
    } finally {
      copies.close();
    }
    expect([sha(copies.files.campaign), sha(copies.files.matches)]).toEqual(
      before,
    );
  }, 60000);

  it('inspects one store alone and refuses unusable handles', async () => {
    const campaignOnly = await inspect({}, 'campaign');
    expect(campaignOnly.stores).toEqual([SqliteLinkStore.Campaign]);
    expect(
      campaignOnly.histories.some(
        (history) => history.kind === SqliteHistoryKind.HostedMatch,
      ),
    ).toBe(false);
    const matchesOnly = await inspect({}, 'matches');
    expect(matchesOnly.journal).toBeNull();
    expect(byId(matchesOnly, hosted(HOSTED_LIVE)).resumable).toBe(true);

    await expect(inspectSqliteHistories({})).rejects.toThrow(/handle/);
    const target = path.join(dir, 'handles');
    mkdirSync(target);
    const copies = openHistoryCopies(paths, target);
    await expect(
      inspectSqliteHistories({
        campaign: copies.campaign,
        matches: copies.campaign,
      }),
    ).rejects.toThrow(/separate/);
    copies.campaign.exec('BEGIN');
    await expect(
      inspectSqliteHistories({ campaign: copies.campaign }),
    ).rejects.toThrow(/idle/);
    copies.campaign.exec('ROLLBACK');
    copies.close();
    await expect(
      inspectSqliteHistories({ campaign: copies.campaign }),
    ).rejects.toThrow(/open/);
  }, 60000);

  it('fails closed on a corrupt journal event', async () => {
    const report = await inspect({
      campaign: `DROP TRIGGER event_journal_events_no_update;
        UPDATE event_journal_events SET payload_json = '{}'
        WHERE commit_position = (SELECT MAX(commit_position) FROM event_journal_events);`,
    });
    expect(report.journal).toMatchObject({ verified: false });
    const id = `${SqliteHistoryKind.JournalStream}:campaign/${paths.campaignId}`;
    expect(byId(report, id)).toMatchObject({
      reviewable: false,
      resumable: false,
    });
    expect(codesOf(report, id)).toContain(
      SqliteHistoryIssueCode.JournalUnverified,
    );
    expect(report.clean).toBe(false);
    expect(report.blocked.map((entry) => entry.historyId)).toContain(id);
    expect(byId(report, solo(paths.soloLive)).resumable).toBe(true);
  }, 60000);

  it('verifies a candidate branch anchored on its parent and refuses a wrong base', async () => {
    const id = `${SqliteHistoryKind.JournalStream}:campaign/${paths.campaignId}`;
    const mint = (wrong: boolean) => (db: Database.Database) => {
      const stream = { streamType: 'campaign', streamId: paths.campaignId };
      const first = db
        .prepare(
          `SELECT event_id AS eventId, event_digest AS digest, branch_id AS branchId
             FROM event_journal_events WHERE stream_type = ? AND stream_id = ?
              AND stream_revision = 1`,
        )
        .get(stream.streamType, stream.streamId) as {
        eventId: string;
        digest: string;
        branchId: string;
      };
      new SQLiteEventHistoryBranchStore(
        db,
        _branchCreationSeamForTests(),
      ).createBranch({
        ...stream,
        branchId: 'candidate-1',
        parentBranchId: first.branchId,
        ancestorDepth: 1,
        baseRevision: 1,
        baseEventId: first.eventId,
        baseDigest: wrong ? 'f'.repeat(64) : first.digest,
        status: 'building',
        createdBy: 'gm',
        reason: 'rewind rehearsal',
        createdAt: '2026-12-14T00:00:00.000Z',
      });
    };
    const good = await inspect({ campaign: mint(false) });
    expect(byId(good, id).branches.map((branch) => branch.branchId)).toEqual(
      expect.arrayContaining(['candidate-1']),
    );
    expect(byId(good, id).branches.every((branch) => branch.verified)).toBe(
      true,
    );
    expect(good.clean).toBe(true);

    const bad = await inspect({ campaign: mint(true) });
    const candidate = byId(bad, id).branches.find(
      (branch) => branch.branchId === 'candidate-1',
    );
    expect(candidate?.verified).toBe(false);
    expect(codesOf(bad, id)).toContain(SqliteHistoryIssueCode.BranchIntegrity);
    expect(byId(bad, id).reviewable).toBe(false);
    expect(bad.clean).toBe(false);
  }, 60000);

  it.each(['null', 'false', '0', '""'])(
    'blocks a solo save containing the JSON value %s',
    async (value) => {
      const report = await inspect({
        campaign: `UPDATE solo_battles SET save = '${value}'
          WHERE match_id = '${paths.soloLive}'`,
      });
      expect(codesOf(report, solo(paths.soloLive))).toEqual([
        SqliteHistoryIssueCode.RecordUnreadable,
      ]);
      expect(report.clean).toBe(false);
      expect(byId(report, solo(paths.soloLive))).toMatchObject({
        reviewable: false,
        resumable: false,
        state: SqliteHistoryState.Unknown,
      });
    },
  );

  it('fails closed on solo save digest, linkage, encounter and command record', async () => {
    const digest = await inspect({
      campaign: `UPDATE solo_battles SET save = json_set(save, '$.digest', '${'0'.repeat(64)}')
        WHERE match_id = '${paths.soloDone}'`,
    });
    expect(byId(digest, solo(paths.soloDone))).toMatchObject({
      reviewable: false,
      resumable: false,
      state: SqliteHistoryState.Unknown,
      headDigest: null,
    });
    expect(codesOf(digest, solo(paths.soloDone))).toEqual([
      SqliteHistoryIssueCode.RecordDigestMismatch,
    ]);

    const linkage = await inspect({
      campaign: `UPDATE solo_battles SET campaign_id = 'another-campaign'
        WHERE match_id = '${paths.soloLive}'`,
    });
    expect(codesOf(linkage, solo(paths.soloLive))).toContain(
      SqliteHistoryIssueCode.LinkageMismatch,
    );
    expect(byId(linkage, solo(paths.soloLive)).resumable).toBe(false);

    const encounter = await inspect({
      campaign: `UPDATE encounters SET status = 'completed'
        WHERE id = (SELECT encounter_id FROM solo_battles WHERE match_id = '${paths.soloLive}')`,
    });
    expect(codesOf(encounter, solo(paths.soloLive))).toContain(
      SqliteHistoryIssueCode.StatusDisagreesWithEvents,
    );

    const commands = await inspect({
      campaign: (db) => {
        const save = readSave(db, paths.soloLive);
        const { digest: _old, ...body } = eventStorageCopy({
          ...save,
          commands: save.commands.slice(0, -1),
        });
        db.prepare('UPDATE solo_battles SET save = ? WHERE match_id = ?').run(
          JSON.stringify({ ...body, digest: hashState(body) }),
          paths.soloLive,
        );
      },
    });
    expect(byId(commands, solo(paths.soloLive))).toMatchObject({
      reviewable: true,
      resumable: false,
      state: SqliteHistoryState.Suspended,
    });
    expect(codesOf(commands, solo(paths.soloLive))).toEqual([
      SqliteHistoryIssueCode.CommandRecordInvalid,
    ]);
    expect(commands.clean).toBe(false);
  }, 60000);

  it.each(['active', 'completed', 'completed after restart'])(
    'reviews an older hosted session with its original UUID, %s',
    async (mode) => {
      let recorded: IGameEvent[] = [];
      const report = await inspect({
        matches: (db) => {
          const rows = db
            .prepare(
              'SELECT event_json FROM mp_match_events WHERE match_id=? ORDER BY sequence',
            )
            .all(HOSTED_LEGACY) as { event_json: string }[];
          recorded = rows.map(({ event_json }) => ({
            ...JSON.parse(event_json),
            gameId: ORIGINAL_SESSION_ID,
          }));
          if (mode !== 'active') {
            // The old host used a separate session UUID. Restart folds the
            // stored events under the server match ID before the next action.
            const id =
              mode === 'completed' ? ORIGINAL_SESSION_ID : HOSTED_LEGACY;
            const session = foldMatchSession(id, recorded);
            recorded = [...endGame(session, 'draw', 'aborted').events];
            expect(recorded.at(-1)?.gameId).toBe(id);
            db.prepare(`UPDATE mp_matches SET status='completed',
              meta_json=json_set(meta_json,'$.status','completed') WHERE match_id=?`).run(
              HOSTED_LEGACY,
            );
          }
          const write = db.prepare(`INSERT OR REPLACE INTO mp_match_events
              (match_id,sequence,event_json) VALUES (?,?,?)`);
          for (const event of recorded)
            write.run(HOSTED_LEGACY, event.sequence, JSON.stringify(event));
        },
      });
      const id = hosted(HOSTED_LEGACY);
      expect(codesOf(report, id)).toEqual([
        SqliteHistoryIssueCode.ProvenanceMissing,
      ]);
      expect(byId(report, id)).toMatchObject({
        reviewable: true,
        resumable: false,
        state:
          mode === 'active'
            ? SqliteHistoryState.Suspended
            : SqliteHistoryState.Completed,
        eventsSha256: digestOf(recorded),
      });
    },
  );

  it.each([
    ['another UUID in a current log', HOSTED_LIVE, '1'],
    ['a session switch before game start', HOSTED_LEGACY, 'sequence = 0'],
    ['a switch back to the old UUID', HOSTED_LEGACY, 'sequence <> 2'],
    ['a foreign UUID after the opening', HOSTED_LEGACY, 'sequence >= 2'],
  ])('refuses %s', async (_case, matchId, condition) => {
    const report = await inspect({
      matches: `UPDATE mp_match_events SET event_json=json_set(event_json,'$.gameId','${ORIGINAL_SESSION_ID}')
        WHERE match_id='${matchId}' AND (${condition})`,
    });
    expect(codesOf(report, hosted(matchId))).toContain(
      SqliteHistoryIssueCode.SequenceInvalid,
    );
    expect(byId(report, hosted(matchId)).reviewable).toBe(false);
  });

  it('blocks unreadable hosted metadata even if its JSON parses', async () => {
    const report = await inspect({
      matches: `UPDATE mp_matches SET meta_json='null' WHERE match_id='${HOSTED_LIVE}'`,
    });
    expect(codesOf(report, hosted(HOSTED_LIVE))).toEqual([
      SqliteHistoryIssueCode.RecordUnreadable,
    ]);
    expect(byId(report, hosted(HOSTED_LIVE)).resumable).toBe(false);
  });

  it('refuses two different host rows claiming one original session UUID', async () => {
    const report = await inspect({
      matches: `UPDATE mp_match_events
        SET event_json=json_set(event_json,'$.gameId','${ORIGINAL_SESSION_ID}')
        WHERE match_id IN ('${HOSTED_LEGACY}', '${HOSTED_DONE}')`,
    });
    for (const matchId of [HOSTED_LEGACY, HOSTED_DONE]) {
      expect(codesOf(report, hosted(matchId))).toContain(
        SqliteHistoryIssueCode.SequenceInvalid,
      );
      expect(byId(report, hosted(matchId)).reviewable).toBe(false);
    }
  });

  it('fails closed on hosted gaps, foreign events and metadata that disagrees', async () => {
    const gap = await inspect({
      matches: `DELETE FROM mp_match_events WHERE match_id = '${HOSTED_LIVE}' AND sequence = 2`,
    });
    expect(byId(gap, hosted(HOSTED_LIVE))).toMatchObject({
      reviewable: false,
      resumable: false,
    });
    expect(codesOf(gap, hosted(HOSTED_LIVE))).toEqual([
      SqliteHistoryIssueCode.SequenceInvalid,
    ]);

    const foreign = await inspect({
      matches: `UPDATE mp_match_events SET event_json = json_set(event_json, '$.gameId', 'other')
        WHERE match_id = '${HOSTED_DONE}' AND sequence = 2`,
    });
    expect(codesOf(foreign, hosted(HOSTED_DONE))).toEqual([
      SqliteHistoryIssueCode.SequenceInvalid,
    ]);

    const status = await inspect({
      matches: `UPDATE mp_matches SET status = 'completed',
          meta_json = json_set(meta_json, '$.status', 'completed')
        WHERE match_id = '${HOSTED_LIVE}'`,
    });
    expect(codesOf(status, hosted(HOSTED_LIVE))).toEqual([
      SqliteHistoryIssueCode.StatusDisagreesWithEvents,
    ]);
    expect(byId(status, hosted(HOSTED_LIVE)).resumable).toBe(false);

    const meta = await inspect({
      matches: `UPDATE mp_matches SET meta_json = json_set(meta_json, '$.matchId', 'other')
        WHERE match_id = '${HOSTED_DONE}'`,
    });
    expect(codesOf(meta, hosted(HOSTED_DONE))).toEqual([
      SqliteHistoryIssueCode.LinkageMismatch,
    ]);
    expect(meta.blocked).toEqual([
      {
        historyId: hosted(HOSTED_DONE),
        codes: [SqliteHistoryIssueCode.LinkageMismatch],
      },
    ]);

    const rewound = await inspect({
      matches: `INSERT INTO mp_match_events_superseded (match_id, sequence, event_json, superseded_at)
        SELECT match_id, sequence, event_json, '${AT}' FROM mp_match_events
        WHERE match_id = '${HOSTED_LIVE}' AND sequence = 4`,
    });
    expect(byId(rewound, hosted(HOSTED_LIVE))).toMatchObject({
      supersededEventCount: 1,
      reviewable: true,
    });
    expect(codesOf(rewound, hosted(HOSTED_LIVE))).toEqual([
      SqliteHistoryIssueCode.RewoundBranchUnverified,
    ]);
    expect(rewound.clean).toBe(true);

    const branched = await inspect({
      campaign: (db) => {
        new SQLiteEventHistoryBranchStore(db).installGenesisBranch(
          { streamType: 'match', streamId: HOSTED_LIVE },
          'root',
          AT,
        );
      },
    });
    expect(byId(branched, hosted(HOSTED_LIVE))).toMatchObject({
      effectiveBranchId: 'root',
      effectiveGeneration: 1,
      resumable: true,
    });
    expect(codesOf(branched, hosted(HOSTED_LIVE))).toEqual([]);
    expect(branched.clean).toBe(true);

    const candidate = await inspect({
      campaign: (db) => {
        new SQLiteEventHistoryBranchStore(db).installGenesisBranch(
          { streamType: 'match', streamId: HOSTED_LIVE },
          'rewind-2',
          AT,
        );
      },
    });
    expect(byId(candidate, hosted(HOSTED_LIVE)).effectiveBranchId).toBe(
      'rewind-2',
    );
    expect(codesOf(candidate, hosted(HOSTED_LIVE))).toEqual([
      SqliteHistoryIssueCode.RewoundBranchUnverified,
    ]);

    const refused = await inspect({
      matches: `UPDATE mp_match_events SET event_json = json_set(event_json, '$.type', 'not_a_game_event')
        WHERE match_id = '${HOSTED_DONE}' AND sequence = 3`,
    });
    expect(codesOf(refused, hosted(HOSTED_DONE))).toEqual([
      SqliteHistoryIssueCode.ReplayRefused,
    ]);
    expect(byId(refused, hosted(HOSTED_DONE)).reviewable).toBe(false);

    const unreadable = await inspect({
      matches: `UPDATE mp_match_events SET event_json = '{'
        WHERE match_id = '${HOSTED_DONE}' AND sequence = 3`,
    });
    expect(codesOf(unreadable, hosted(HOSTED_DONE))).toEqual([
      SqliteHistoryIssueCode.RecordUnreadable,
    ]);
  }, 60000);
});
