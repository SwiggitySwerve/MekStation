/**
 * Open solo operation reviews over copies of real stores, in snapshot and
 * journal authority. The real owners write every state: a prepared review,
 * its launched battle, the completed battle before settlement, the settled
 * battle, and a later review that was cancelled. Each negative case changes
 * one copied row and must block; each valid state must stay clean.
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-combat-loop/spec.md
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

import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import {
  freshAccess,
  operationSettings,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import {
  loadSoloBattle,
  simulateSoloBattle,
} from '@/lib/campaign/battle/soloEncounter';
import {
  cancelSoloOperation,
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';

import {
  inspectSqliteHistories,
  type ISqliteHistoryReport,
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
} from '..';
import {
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';

const LAUNCH = 'review-launched';
const WITHDRAWN = 'review-withdrawn';

interface IStates {
  readonly campaignId: string;
  readonly credential: string;
  readonly matchId: string;
  readonly prepared: string;
  readonly launched: string;
  readonly completed: string;
  readonly settled: string;
  readonly cancelled: string;
}

const OPERATION_CODES: readonly SqliteHistoryIssueCode[] = [
  SqliteHistoryIssueCode.OperationUnreadable,
  SqliteHistoryIssueCode.OperationMismatch,
  SqliteHistoryIssueCode.OperationMissing,
];

let dir: string;
const built = new Map<SoloMode, IStates>();
let copy = 0;

async function buildStates(mode: SoloMode): Promise<IStates> {
  const file = path.join(dir, `${mode}.db`);
  const access = freshAccess();
  const keep = (state: string) => {
    closeArchive();
    const target = path.join(dir, `${mode}-${state}.db`);
    copyFileSync(file, target);
    openArchive(file);
    return target;
  };
  const prepare = (commandId: string, unitId: string) => {
    const desk = soloOperationDesk(access);
    return prepareSoloOperation(access, {
      ...operationSettings,
      commandId,
      turnLimit: 2,
      rosterUnitIds: [unitId],
      expected: desk.head,
      offerId: desk.offers[0].id,
      forceId: desk.forces[0].id,
    });
  };
  try {
    openArchive(file);
    enrollArchive(access, mode, 13);
    const request = prepare(LAUNCH, 'alpha');
    const prepared = keep('prepared');
    const battle = await launchSoloOperation(access, request);
    const matchId = battle.session.id;
    const launched = keep('launched');
    simulateSoloBattle(access, matchId, battle.session.events.length);
    const completed = keep('completed');
    applySoloBattle(access, matchId);
    const settled = keep('settled');
    // Bravo: alpha's pilot may come out of the battle wounded.
    prepare(WITHDRAWN, 'bravo');
    cancelSoloOperation(access, WITHDRAWN);
    const cancelled = keep('cancelled');
    return {
      campaignId: access.campaignId,
      credential: access.credential,
      matchId,
      prepared,
      launched,
      completed,
      settled,
      cancelled,
    };
  } finally {
    closeArchive();
  }
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'solo-operations-'));
  for (const mode of ['snapshot', 'journal'] as const)
    built.set(mode, await buildStates(mode));
}, 240000);

afterAll(() => {
  closeArchive();
  rmSync(dir, { recursive: true, force: true });
});

const sha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

/** Inspect a fresh copy changed by `mutate`; the inspection writes nothing. */
async function inspect(
  source: string,
  mutate?: string,
): Promise<ISqliteHistoryReport> {
  const target = path.join(dir, `copy-${(copy += 1)}.db`);
  copyFileSync(source, target);
  if (mutate) {
    const writable = new Database(target);
    try {
      writable.exec(mutate);
    } finally {
      writable.close();
    }
  }
  const before = sha(target);
  const campaign = new Database(target, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    return await inspectSqliteHistories({ campaign });
  } finally {
    campaign.close();
    expect(sha(target)).toBe(before);
  }
}

const solo = (id: string) => `${SqliteHistoryKind.SoloBattle}:match/${id}`;
const operation = (campaignId: string) =>
  `solo-operation:campaign/${campaignId}`;
const codesOf = (report: ISqliteHistoryReport, id: string) =>
  report.issues
    .filter((issue) => issue.historyId === id)
    .map((issue) => issue.code);
const operationIssues = (report: ISqliteHistoryReport) =>
  report.issues.filter((issue) => OPERATION_CODES.includes(issue.code));
const resumable = (report: ISqliteHistoryReport, matchId: string) =>
  report.histories.find((history) => history.id === solo(matchId))?.resumable;

const UNREADABLE = `UPDATE solo_operation_reviews SET operation = '{}' WHERE closed = 0`;
const OTHER_ENCOUNTER = `UPDATE solo_operation_reviews
  SET operation = json_set(operation, '$.selection.encounterId', 'not-this-battle')
  WHERE closed = 0`;
const OTHER_MISSION = `UPDATE campaigns SET payload = json_set(payload,
  '$.body.rosterProjection.activeMissionId', 'another-mission')`;
const LAUNCHED_ELSEWHERE = `UPDATE encounters
  SET status = 'launched', game_session_id = 'another-consumer-session'
  WHERE id = (SELECT json_extract(operation, '$.selection.encounterId')
    FROM solo_operation_reviews WHERE closed = 0)`;
const REOPEN = 'UPDATE solo_operation_reviews SET closed = 0';
const RESTORE_MISSION = `UPDATE campaigns SET payload = json_set(payload,
  '$.body.rosterProjection.activeMissionId',
  (SELECT json_extract(operation, '$.selection.missionId')
   FROM solo_operation_reviews WHERE closed = 0))`;
const FOREIGN_OWNER = (matchId: string) => `PRAGMA foreign_keys = OFF;
  UPDATE solo_battles SET owner_id = 'another-owner' WHERE match_id = '${matchId}'`;

describe.each(['snapshot', 'journal'] as const)(
  'open solo operation reviews (%s authority)',
  (mode) => {
    const states = () => built.get(mode)!;

    it('keeps prepared, launched, completed, settled and cancelled states clean', async () => {
      const s = states();
      // What each kept state holds, from the stored rows themselves.
      const shape = (file: string) => {
        const db = new Database(file, { readonly: true });
        try {
          const count = (sql: string) =>
            (db.prepare(sql).pluck().get() as number | undefined) ?? 0;
          const has = (table: string) =>
            count(
              `SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '${table}'`,
            ) === 1;
          return {
            open: count(
              'SELECT count(*) FROM solo_operation_reviews WHERE closed = 0',
            ),
            closed: count(
              'SELECT count(*) FROM solo_operation_reviews WHERE closed = 1',
            ),
            battles: has('solo_battles')
              ? count('SELECT count(*) FROM solo_battles')
              : 0,
            receipts: has('solo_battle_receipts')
              ? count('SELECT count(*) FROM solo_battle_receipts')
              : 0,
            encounter: has('solo_battles')
              ? db
                  .prepare(
                    'SELECT e.status FROM encounters e JOIN solo_battles b ON b.encounter_id = e.id',
                  )
                  .pluck()
                  .get()
              : null,
          };
        } finally {
          db.close();
        }
      };
      expect(shape(s.prepared)).toEqual({
        open: 1,
        closed: 0,
        battles: 0,
        receipts: 0,
        encounter: null,
      });
      expect(shape(s.launched)).toEqual({
        open: 1,
        closed: 0,
        battles: 1,
        receipts: 0,
        encounter: 'launched',
      });
      expect(shape(s.completed)).toEqual({
        open: 1,
        closed: 0,
        battles: 1,
        receipts: 0,
        encounter: 'completed',
      });
      expect(shape(s.settled)).toEqual({
        open: 0,
        closed: 1,
        battles: 1,
        receipts: 1,
        encounter: 'completed',
      });
      expect(shape(s.cancelled)).toEqual({
        open: 0,
        closed: 2,
        battles: 1,
        receipts: 1,
        encounter: 'completed',
      });
      for (const state of [
        s.prepared,
        s.launched,
        s.completed,
        s.settled,
        s.cancelled,
      ]) {
        const report = await inspect(state);
        expect(operationIssues(report)).toEqual([]);
        expect(report.clean).toBe(true);
      }
      expect(resumable(await inspect(s.launched), s.matchId)).toBe(true);
    }, 60000);

    it.each([
      ['unreadable', UNREADABLE, SqliteHistoryIssueCode.OperationUnreadable],
      [
        'names another encounter',
        OTHER_ENCOUNTER,
        SqliteHistoryIssueCode.OperationMismatch,
      ],
    ])(
      'blocks a launched battle whose open review is %s (audit F2)',
      async (_label, sql, code) => {
        const s = states();
        for (const state of [s.launched, s.completed]) {
          const report = await inspect(state, sql);
          expect(codesOf(report, solo(s.matchId))).toEqual([code]);
          expect(report.clean).toBe(false);
          expect(report.blocked).toContainEqual({
            historyId: solo(s.matchId),
            codes: [code],
          });
          expect(resumable(report, s.matchId)).toBe(false);
        }
      },
      60000,
    );

    it.each([
      ['deleted', 'DELETE FROM solo_operation_reviews WHERE closed = 0'],
      [
        'closed',
        'UPDATE solo_operation_reviews SET closed = 1 WHERE closed = 0',
      ],
    ])(
      'blocks an unsettled battle whose open review is %s',
      async (_label, sql) => {
        const s = states();
        for (const state of [s.launched, s.completed]) {
          const report = await inspect(state, sql);
          expect(codesOf(report, solo(s.matchId))).toEqual([
            SqliteHistoryIssueCode.OperationMissing,
          ]);
          expect(report.clean).toBe(false);
          expect(resumable(report, s.matchId)).toBe(false);
        }
      },
      60000,
    );

    it('blocks a settled battle whose review is open again', async () => {
      const s = states();
      // Also with the reviewed mission restored as active, which settlement
      // had cleared: the open review still belongs to a settled battle.
      for (const sql of [REOPEN, `${REOPEN}; ${RESTORE_MISSION}`]) {
        const report = await inspect(s.settled, sql);
        expect(codesOf(report, solo(s.matchId))).toEqual([
          SqliteHistoryIssueCode.OperationMismatch,
        ]);
        expect(report.clean).toBe(false);
      }
    }, 60000);

    it('checks a review that is not launched yet without requiring a battle', async () => {
      const s = states();
      const id = operation(s.campaignId);
      const unreadable = await inspect(s.prepared, UNREADABLE);
      expect(codesOf(unreadable, id)).toEqual([
        SqliteHistoryIssueCode.OperationUnreadable,
      ]);
      expect(unreadable.blocked).toEqual([
        { historyId: id, codes: [SqliteHistoryIssueCode.OperationUnreadable] },
      ]);

      // A shared vault encounter launched elsewhere: recoverable, so clean.
      const launchedElsewhere = await inspect(s.prepared, LAUNCHED_ELSEWHERE);
      expect(operationIssues(launchedElsewhere)).toEqual([]);
      expect(launchedElsewhere.clean).toBe(true);

      for (const state of [s.prepared, s.launched]) {
        const otherMission = await inspect(state, OTHER_MISSION);
        expect(
          codesOf(otherMission, state === s.prepared ? id : solo(s.matchId)),
        ).toEqual([SqliteHistoryIssueCode.OperationMismatch]);
        expect(otherMission.clean).toBe(false);
      }
    }, 60000);

    /*
     * The owners on disposable writable copies: every state the inspection
     * blocks is one they refuse or cannot leave, and every state it keeps
     * clean they can settle or withdraw.
     */
    describe('agrees with the solo operation owners', () => {
      const writable = (source: string, mutate?: string) => {
        const target = path.join(dir, `owner-${(copy += 1)}.db`);
        copyFileSync(source, target);
        if (mutate) {
          const db = new Database(target);
          try {
            db.exec(mutate);
          } finally {
            db.close();
          }
        }
        return target;
      };
      async function withOwners<T>(
        file: string,
        act: (access: { campaignId: string; credential: string }) => T,
      ): Promise<Awaited<T>> {
        const s = states();
        openArchive(file);
        try {
          return await act({
            campaignId: s.campaignId,
            credential: s.credential,
          });
        } finally {
          closeArchive();
        }
      }
      const settle = (file: string) =>
        withOwners(file, (access) => applySoloBattle(access, states().matchId));
      const prepareNext = (access: {
        campaignId: string;
        credential: string;
      }) => {
        const desk = soloOperationDesk(access);
        return prepareSoloOperation(access, {
          ...operationSettings,
          commandId: 'review-next',
          turnLimit: 2,
          rosterUnitIds: ['bravo'],
          expected: desk.head,
          offerId: desk.offers[0]?.id ?? 'no-offer',
          forceId: desk.forces[0].id,
        });
      };

      it.each([
        ['names another match', "'another-match'"],
        ['names no match', 'NULL'],
      ])(
        'refuses a copied encounter that %s',
        async (_label, value) => {
          const s = states();
          const change = `UPDATE encounters SET game_session_id = ${value}
          WHERE id = (SELECT encounter_id FROM solo_battles)`;
          for (const state of [s.launched, s.completed, s.settled]) {
            const file = writable(state, change);
            await expect(
              withOwners(file, (access) => loadSoloBattle(access, s.matchId)),
            ).rejects.toThrow('Stored solo encounter and match disagree');
            if (state !== s.launched)
              await expect(settle(file)).rejects.toThrow(
                'Stored solo encounter and match disagree',
              );
            const report = await inspect(file);
            expect(codesOf(report, solo(s.matchId))).toEqual([
              SqliteHistoryIssueCode.LinkageMismatch,
            ]);
            expect(report.clean).toBe(false);
            expect(report.histories).toContainEqual(
              expect.objectContaining({
                id: solo(s.matchId),
                reviewable: false,
                resumable: false,
              }),
            );
          }
        },
        120000,
      );

      it('allows a removed encounter only after completion', async () => {
        const s = states();
        const remove =
          'DELETE FROM encounters WHERE id = (SELECT encounter_id FROM solo_battles)';
        const launched = writable(s.launched, remove);
        await expect(
          withOwners(launched, (access) => loadSoloBattle(access, s.matchId)),
        ).rejects.toThrow('Stored solo encounter and match disagree');
        const live = await inspect(launched);
        expect(codesOf(live, solo(s.matchId))).toEqual([
          SqliteHistoryIssueCode.LinkageMismatch,
        ]);
        expect(resumable(live, s.matchId)).toBe(false);
        for (const state of [s.completed, s.settled]) {
          const file = writable(state, remove);
          expect((await inspect(file)).clean).toBe(true);
          await expect(settle(file)).resolves.toMatchObject({
            matchId: s.matchId,
          });
        }
      }, 120000);

      it('settles the clean completed battle and refuses each blocked one', async () => {
        const s = states();
        await expect(settle(writable(s.completed))).resolves.toMatchObject({
          matchId: s.matchId,
        });
        for (const sql of [
          UNREADABLE,
          OTHER_ENCOUNTER,
          'DELETE FROM solo_operation_reviews WHERE closed = 0',
          'UPDATE solo_operation_reviews SET closed = 1 WHERE closed = 0',
          FOREIGN_OWNER(s.matchId),
        ]) {
          const file = writable(s.completed, sql);
          expect((await inspect(file)).clean).toBe(false);
          await expect(settle(file)).rejects.toThrow();
        }
        // Settlement succeeds but keeps the foreign mission active, so the
        // campaign can never prepare another operation.
        const stuck = writable(s.completed, OTHER_MISSION);
        expect((await inspect(stuck)).clean).toBe(false);
        await settle(stuck);
        await expect(withOwners(stuck, prepareNext)).rejects.toThrow(
          'Another mission is pending',
        );
      }, 120000);

      it('lets a campaign without a workspace settle without a review', async () => {
        const s = states();
        const legacy = writable(
          s.completed,
          `PRAGMA foreign_keys = OFF;
           DELETE FROM solo_operation_reviews;
           DELETE FROM solo_campaign_workspaces;`,
        );
        const report = await inspect(legacy);
        expect(operationIssues(report)).toEqual([]);
        expect(report.clean).toBe(true);
        await expect(settle(legacy)).resolves.toMatchObject({
          matchId: s.matchId,
        });
      }, 120000);

      it('cannot leave a settled battle whose review is open again', async () => {
        const s = states();
        const clean = await withOwners(writable(s.settled), (access) =>
          soloOperationDesk(access),
        );
        expect(clean.operation).toBeNull();
        expect(clean.offers.length).toBeGreaterThan(0);
        for (const sql of [REOPEN, `${REOPEN}; ${RESTORE_MISSION}`]) {
          const reopened = await withOwners(
            writable(s.settled, sql),
            (access) => soloOperationDesk(access),
          );
          expect(reopened.operation).toMatchObject({ kind: 'ended' });
          expect(reopened.offers).toEqual([]);
        }
      }, 120000);

      it('withdraws the clean and the recoverable unlaunched reviews only', async () => {
        const s = states();
        for (const sql of [undefined, LAUNCHED_ELSEWHERE])
          await withOwners(writable(s.prepared, sql), (access) =>
            cancelSoloOperation(access, LAUNCH),
          );
        await expect(
          withOwners(writable(s.prepared, UNREADABLE), (access) =>
            soloOperationDesk(access),
          ),
        ).rejects.toThrow();
        await expect(
          withOwners(writable(s.prepared, OTHER_MISSION), (access) =>
            cancelSoloOperation(access, LAUNCH),
          ),
        ).rejects.toThrow();
      }, 120000);
    });

    it('blocks a review whose battle another owner holds, which settlement cannot read', async () => {
      const s = states();
      for (const state of [s.launched, s.completed]) {
        const report = await inspect(state, FOREIGN_OWNER(s.matchId));
        // This row disagrees with both the workspace holding the open
        // review and the registered principal who must settle the battle.
        expect(codesOf(report, solo(s.matchId))).toEqual([
          SqliteHistoryIssueCode.OperationMismatch,
          SqliteHistoryIssueCode.SettlementMismatch,
        ]);
        expect(report.clean).toBe(false);
      }
    }, 60000);

    it('never quotes the stored review when its owner refuses it', async () => {
      const s = states();
      // Short enough that a JSON parse error would quote all of it.
      const marker = 'pvt-note';
      const report = await inspect(
        s.launched,
        `UPDATE solo_operation_reviews SET operation = '${marker}' WHERE closed = 0`,
      );
      expect(codesOf(report, solo(s.matchId))).toEqual([
        SqliteHistoryIssueCode.OperationUnreadable,
      ]);
      expect(JSON.stringify(report)).not.toContain(marker);
    }, 60000);

    it('names ids only and copies no operation content', async () => {
      const s = states();
      const source = new Database(s.launched, { readonly: true });
      const row = source
        .prepare(
          `SELECT r.operation, b.owner_id AS ownerId, b.fingerprint
           FROM solo_operation_reviews r JOIN solo_battles b
           ON b.campaign_id = r.campaign_id AND b.launch_id = r.command_id
           WHERE r.closed = 0`,
        )
        .get() as { operation: string; ownerId: string; fingerprint: string };
      source.close();
      const saved = JSON.parse(row.operation) as {
        rosterDigest: string;
        scenarioDigest: string;
        opponents: string[];
        opponentIds: string[];
      };
      for (const sql of [UNREADABLE, OTHER_ENCOUNTER]) {
        const report = await inspect(s.launched, sql);
        const text = JSON.stringify(report);
        for (const secret of [
          s.credential,
          row.ownerId,
          row.fingerprint,
          saved.rosterDigest,
          saved.scenarioDigest,
          ...saved.opponents,
          ...saved.opponentIds,
        ])
          expect(text).not.toContain(secret);
        for (const issue of operationIssues(report))
          expect(issue.detail).not.toContain(LAUNCH);
      }
    }, 60000);
  },
);
