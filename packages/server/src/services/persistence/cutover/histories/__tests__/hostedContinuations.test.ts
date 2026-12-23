/**
 * Read-only proof that each active hosted match on a copy can continue:
 * the same durable stores as the history inspection (a journal campaign
 * and `DurableMatchStore` logs), each negative case changing one copied
 * row. Legitimate journal-authority, baseline, marker and assigned-copy
 * rows are written with the production writers and digests.
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/game-session-management/spec.md
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { genesisJournalAuthorityBaseline } from '@/lib/multiplayer/server/journalAuthorityAdmission';
import {
  digestRetainedMatchHistory,
  MATCH_BASELINE_BRANCH_ID,
} from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { digestCommandPostState } from '@/lib/multiplayer/server/ServerMatchHostDecision';
import {
  readVerifiedAssignment,
  writeCampaignUnitConstruction,
} from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import * as sqliteService from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import {
  HostedContinuationRefusal,
  type IHostedContinuationReport,
  verifyHostedContinuations,
} from '..';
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
let liveEvents: IGameEvent[];
let copy = 0;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'hosted-continuations-'));
  paths = await buildHistoryStores(dir);
  const db = new Database(paths.matchPath, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    liveEvents = (
      db
        .prepare(
          'SELECT event_json FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
        )
        .all(HOSTED_LIVE) as { event_json: string }[]
    ).map((row) => JSON.parse(row.event_json) as IGameEvent);
  } finally {
    db.close();
  }
}, 120000);

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

// Verification reads only the copies: any HTTP request fails the check.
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

/** Drops the legacy match so a legitimate store can verify clean. */
const WITHOUT_LEGACY = `DELETE FROM mp_match_events WHERE match_id = '${HOSTED_LEGACY}';
  DELETE FROM mp_matches WHERE match_id = '${HOSTED_LEGACY}';`;

async function verify(
  mutate: Parameters<typeof openHistoryCopies>[2] = {},
  pick: 'both' | 'matches' = 'both',
): Promise<IHostedContinuationReport> {
  const target = path.join(dir, `copy-${(copy += 1)}`);
  mkdirSync(target);
  const copies = openHistoryCopies(paths, target, mutate);
  const before = [
    fileSha(copies.files.campaign),
    fileSha(copies.files.matches),
  ];
  try {
    return await verifyHostedContinuations({
      campaign: pick === 'matches' ? undefined : copies.campaign,
      matches: copies.matches,
    });
  } finally {
    copies.close();
    // Nothing is written to either copy.
    expect([
      fileSha(copies.files.campaign),
      fileSha(copies.files.matches),
    ]).toEqual(before);
  }
}

const checkOf = (report: IHostedContinuationReport, matchId: string) => {
  const found = report.checks.find((check) => check.matchId === matchId);
  if (!found) throw new Error(`No check for ${matchId}`);
  return found;
};
const reasonOf = (report: IHostedContinuationReport, matchId: string) =>
  checkOf(report, matchId).reason;

function lastSequence(): number {
  return liveEvents[liveEvents.length - 1].sequence;
}

/** A committed command receipt for the live head, with its real digest. */
function liveReceipt(commandId: string): string {
  const session = hydrateGameSessionFromEvents(HOSTED_LIVE, liveEvents);
  return `INSERT INTO mp_command_receipts
      (match_id, command_id, actor_id, first_revision, last_revision,
       event_count, fingerprint, post_digest, committed_at)
    VALUES ('${HOSTED_LIVE}', '${commandId}', 'p1', ${lastSequence()},
      ${lastSequence()}, 1, 'fp', '${digestCommandPostState(session)}', '${AT}');`;
}

function baselineRow(revision: number, digest: string): string {
  return `INSERT INTO mp_journal_authority_baseline
      (match_id, stream_type, stream_id, branch_id, revision, digest,
       effective_generation)
    VALUES ('${HOSTED_LIVE}', 'match', '${HOSTED_LIVE}',
      '${MATCH_BASELINE_BRANCH_ID}', ${revision}, '${digest}', 1);`;
}

function markerRow(commandId: string, streamId = HOSTED_LIVE): string {
  return `INSERT INTO mp_journal_authority_started
      (match_id, command_id, first_revision, last_revision, stream_type,
       stream_id, branch_id, revision, digest, effective_generation,
       committed_at)
    VALUES ('${HOSTED_LIVE}', '${commandId}', ${lastSequence()},
      ${lastSequence()}, 'match', '${streamId}', 'main', ${lastSequence()},
      'digest', 1, '${AT}');`;
}

const installHead = (branchId: string) => (db: Database.Database) => {
  new SQLiteEventHistoryBranchStore(db).installGenesisBranch(
    { streamType: 'match', streamId: HOSTED_LIVE },
    branchId,
    AT,
  );
};

describe('verifyHostedContinuations', () => {
  it('verifies each active hosted match through the recovery owners, read-only and without global services', async () => {
    const global = jest.mocked(sqliteService.getSQLiteService);
    global.mockClear();
    const report = await verify();
    expect(global).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Completed games are not continuations: they stay reviewable only.
    expect(report.checks.map((check) => check.matchId)).toEqual([
      HOSTED_LEGACY,
      HOSTED_LIVE,
    ]);
    expect(checkOf(report, HOSTED_LIVE)).toEqual({
      matchId: HOSTED_LIVE,
      verified: true,
    });
    expect(checkOf(report, HOSTED_LEGACY)).toEqual({
      matchId: HOSTED_LEGACY,
      verified: false,
      reason: HostedContinuationRefusal.ProvenanceMissing,
    });
    expect(report.clean).toBe(false);
    expect(report.proofHash).toMatch(/^[0-9a-f]{64}$/);

    const legitimate = await verify({ matches: WITHOUT_LEGACY });
    expect(legitimate.clean).toBe(true);
    expect(legitimate.checks).toEqual([
      { matchId: HOSTED_LIVE, verified: true },
    ]);

    // Deterministic per snapshot, and bound to the copied data.
    expect((await verify({ matches: WITHOUT_LEGACY })).proofHash).toBe(
      legitimate.proofHash,
    );
    expect(legitimate.proofHash).not.toBe(report.proofHash);
    const touched = await verify({
      matches: `${WITHOUT_LEGACY}
        UPDATE mp_matches SET updated_at = '2026-12-15T00:00:00.000Z'
        WHERE match_id = '${HOSTED_DONE}'`,
    });
    expect(touched.clean).toBe(true);
    expect(touched.proofHash).not.toBe(legitimate.proofHash);

    // Ids and codes only: no event, opening, seed or unit content.
    const text = JSON.stringify(report);
    for (const event of liveEvents) expect(text).not.toContain(event.id);
    expect(text).not.toContain('payload');
    expect(text).not.toContain('seed');
    expect(text).not.toContain('unitRef');
  }, 120000);

  it('refuses continuation without the campaign store and with unusable handles', async () => {
    const report = await verify({}, 'matches');
    expect(reasonOf(report, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.CampaignStoreMissing,
    );
    expect(report.clean).toBe(false);

    const target = path.join(dir, `copy-${(copy += 1)}`);
    mkdirSync(target);
    const copies = openHistoryCopies(paths, target);
    try {
      await expect(
        verifyHostedContinuations({
          campaign: copies.matches,
          matches: copies.matches,
        }),
      ).rejects.toThrow('separate handles');
    } finally {
      copies.close();
    }
    await expect(
      verifyHostedContinuations({
        matches: copies.matches,
      }),
    ).rejects.toThrow('open');
  }, 120000);

  it('refuses unreadable history, metadata and unresolved rewinds, and accepts the live-path head', async () => {
    const gap = await verify({
      matches: `DELETE FROM mp_match_events WHERE match_id = '${HOSTED_LIVE}' AND sequence = 2`,
    });
    expect(reasonOf(gap, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.HistoryBlocked,
    );

    const meta = await verify({
      matches: `UPDATE mp_matches SET meta_json = '{' WHERE match_id = '${HOSTED_LIVE}'`,
    });
    expect(reasonOf(meta, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.HistoryBlocked,
    );

    const ended = await verify({
      matches: `UPDATE mp_matches SET status = 'active',
          meta_json = json_set(meta_json, '$.status', 'active')
        WHERE match_id = '${HOSTED_DONE}'`,
    });
    expect(reasonOf(ended, HOSTED_DONE)).toBe(
      HostedContinuationRefusal.NotSuspended,
    );

    const superseded = await verify({
      matches: `INSERT INTO mp_match_events_superseded (match_id, sequence, event_json, superseded_at)
        SELECT match_id, sequence, event_json, '${AT}' FROM mp_match_events
        WHERE match_id = '${HOSTED_LIVE}' AND sequence = 4`,
    });
    expect(reasonOf(superseded, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.RewindUnresolved,
    );

    const candidate = await verify({ campaign: installHead('rewind-2') });
    expect(reasonOf(candidate, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.RewindUnresolved,
    );

    // A started live-path head needs the committed receipt that names it.
    const headOnly = await verify({ campaign: installHead('root') });
    expect(reasonOf(headOnly, HOSTED_LIVE)).toBe(
      `${HostedContinuationRefusal.JournalAuthority}:missing-journal-head`,
    );
    const started = await verify({
      campaign: installHead('root'),
      // The head receipt names the head, not an earlier command's.
      matches: `${liveReceipt('cmd-head')}
        INSERT INTO mp_command_receipts
          (match_id, command_id, actor_id, first_revision, last_revision,
           event_count, fingerprint, post_digest, committed_at)
        VALUES ('${HOSTED_LIVE}', 'cmd-earlier', 'p1', 1, 1, 1, 'fp',
          'earlier', '${AT}');`,
    });
    expect(checkOf(started, HOSTED_LIVE)).toEqual({
      matchId: HOSTED_LIVE,
      verified: true,
    });
    // Superseded rows under a live-path head are a rewind this copy cannot fold.
    const supersededOnRoot = await verify({
      campaign: installHead('root'),
      matches: `${liveReceipt('cmd-head')}
        INSERT INTO mp_match_events_superseded (match_id, sequence, event_json, superseded_at)
        SELECT match_id, sequence, event_json, '${AT}' FROM mp_match_events
        WHERE match_id = '${HOSTED_LIVE}' AND sequence = 4`,
    });
    expect(reasonOf(supersededOnRoot, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.RewindUnresolved,
    );
    const drifted = await verify({
      campaign: installHead('root'),
      matches: `${liveReceipt('cmd-head')}
        UPDATE mp_command_receipts SET post_digest = 'other'
        WHERE match_id = '${HOSTED_LIVE}'`,
    });
    expect(reasonOf(drifted, HOSTED_LIVE)).toBe(
      `${HostedContinuationRefusal.JournalAuthority}:digest-mismatch`,
    );
  }, 180000);

  it('checks authority baselines and started markers against their history', async () => {
    const legacyBaseline = await verify({
      matches: baselineRow(
        lastSequence(),
        digestRetainedMatchHistory(liveEvents),
      ),
    });
    expect(checkOf(legacyBaseline, HOSTED_LIVE).verified).toBe(true);

    const genesis = genesisJournalAuthorityBaseline(HOSTED_LIVE);
    const unmirrored = await verify({
      matches: baselineRow(genesis.revision, genesis.digest),
    });
    expect(reasonOf(unmirrored, HOSTED_LIVE)).toBe(
      `${HostedContinuationRefusal.JournalAuthority}:baseline-head-mismatch`,
    );

    const marked = await verify({
      matches: `${liveReceipt('cmd-1')} ${markerRow('cmd-1')}`,
    });
    expect(checkOf(marked, HOSTED_LIVE).verified).toBe(true);

    const orphan = await verify({ matches: markerRow('cmd-1') });
    expect(reasonOf(orphan, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.JournalMarkerMismatch,
    );

    const foreign = await verify({
      matches: `${liveReceipt('cmd-1')} ${markerRow('cmd-1', 'other-match')}`,
    });
    expect(reasonOf(foreign, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.JournalMarkerMismatch,
    );

    const ahead = await verify({
      matches: `${liveReceipt('cmd-1')} ${markerRow('cmd-1')}
        DELETE FROM mp_match_events WHERE match_id = '${HOSTED_LIVE}'
          AND sequence = ${lastSequence()};`,
    });
    expect(reasonOf(ahead, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.JournalMarkerMismatch,
    );
  }, 180000);

  it('recovers units from the catalog and assigned copies, and refuses unresolvable ones', async () => {
    const session = hydrateGameSessionFromEvents(HOSTED_LIVE, liveEvents);
    // The first built-in: custom units recover from their recorded snapshot.
    const slot = session.units.find(
      (unit) =>
        unit.customUnitDefinition === undefined &&
        getNodeCanonicalUnitService().getByIdSync(unit.unitRef) !== null,
    )!;
    expect(slot).toBeDefined();
    const design = getNodeCanonicalUnitService().getByIdSync(slot.unitRef);
    // Every built-in with that ref: a catalog miss removes them all.
    const slots = session.units.filter(
      (unit) =>
        unit.unitRef === slot.unitRef &&
        unit.customUnitDefinition === undefined,
    );
    // A catalog that no longer lists that design.
    const catalog = getNodeCanonicalUnitService();
    const lookup = catalog.getByIdSync;
    const withoutSlot = () =>
      jest
        .spyOn(catalog, 'getByIdSync')
        .mockImplementation((id, options) =>
          id === slot.unitRef ? null : lookup(id, options),
        );
    const digests = new Map<string, string>();
    const assign = (db: Database.Database) => {
      for (const unit of slots) {
        writeCampaignUnitConstruction(db, {
          campaignId: paths.campaignId,
          unitId: unit.id,
          unitRef: unit.unitRef,
          unitSource: 'canonical',
          data: JSON.stringify(design),
        });
        digests.set(
          unit.id,
          readVerifiedAssignment(db, paths.campaignId, unit.id)!.digest,
        );
      }
    };
    const digest = (unitId: string) => digests.get(unitId) ?? '';
    const missionWith =
      (recordedDigest: (unitId: string) => string) =>
      (db: Database.Database) => {
        const row = db
          .prepare('SELECT meta_json FROM mp_matches WHERE match_id = ?')
          .get(HOSTED_LIVE) as { meta_json: string };
        const meta = JSON.parse(row.meta_json);
        meta.coopMission = {
          campaignId: paths.campaignId,
          sessionId: 'session-1',
          missionId: 'mission-1',
          acceptedHead: {
            branchId: 'root',
            revision: 1,
            effectiveGeneration: 1,
          },
          requestFingerprint: 'fp',
          assignedCatalogUnits: slots.map((unit) => ({
            sessionUnitId: unit.id,
            unit: {
              unitId: unit.id,
              unitRef: unit.unitRef,
              unitSource: 'canonical',
            },
            digest: recordedDigest(unit.id),
          })),
        };
        db.prepare(
          'UPDATE mp_matches SET meta_json = ? WHERE match_id = ?',
        ).run(JSON.stringify(meta), HOSTED_LIVE);
      };

    const global = jest.mocked(sqliteService.getSQLiteService);
    global.mockClear();
    const bound = await verify({
      campaign: assign,
      matches: missionWith(digest),
    });
    expect(checkOf(bound, HOSTED_LIVE)).toEqual({
      matchId: HOSTED_LIVE,
      verified: true,
    });
    // The copy is read from the campaign handle, never the global store.
    expect(global).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Today's catalog lists another design under the bound ref.
    const other = lookup(
      slot.unitRef === 'atlas-as7-d' ? 'marauder-mad-3r' : 'atlas-as7-d',
    )!;
    const reads: string[] = [];
    const changedSpy = jest
      .spyOn(catalog, 'getByIdSync')
      .mockImplementation((id, options) => {
        reads.push(id);
        return id === slot.unitRef ? other : lookup(id, options);
      });
    try {
      const copied = await verify({
        campaign: assign,
        matches: missionWith(digest),
      });
      expect(checkOf(copied, HOSTED_LIVE)).toEqual({
        matchId: HOSTED_LIVE,
        verified: true,
      });
      // Recovery adapts the bound built-ins from the copy only.
      expect(reads).not.toContain(slot.unitRef);
      // Control: without the assignment the changed catalog is read.
      reads.length = 0;
      await verify();
      expect(reads).toContain(slot.unitRef);
    } finally {
      changedSpy.mockRestore();
    }

    const changed = await verify({
      campaign: assign,
      matches: missionWith(() => 'f'.repeat(64)),
    });
    expect(reasonOf(changed, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.AssignedConstructionRefused,
    );

    const missing = await verify({
      matches: missionWith(() => 'f'.repeat(64)),
    });
    expect(reasonOf(missing, HOSTED_LIVE)).toBe(
      HostedContinuationRefusal.AssignedConstructionRefused,
    );

    const spy = withoutSlot();
    try {
      const unknown = await verify();
      expect(reasonOf(unknown, HOSTED_LIVE)).toBe(
        HostedContinuationRefusal.UnitUnresolved,
      );
      // The assigned copy, not today's catalog, recovers a bound built-in.
      const copied = await verify({
        campaign: assign,
        matches: missionWith(digest),
      });
      expect(checkOf(copied, HOSTED_LIVE)).toEqual({
        matchId: HOSTED_LIVE,
        verified: true,
      });
    } finally {
      spy.mockRestore();
    }
  }, 180000);
});
