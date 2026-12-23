/**
 * Real conversions through prepareCampaignCutover, compared against an
 * independently restored copy of the same backup. Negatives edit file
 * copies of the converted database, so the staged file is never changed.
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ICampaignArchiveIdentity } from '@/services/persistence/cutover/campaign/battleBehavior';

import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import {
  freshAccess,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { canonicalizeEventDigestV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { seedCoopCampaign } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  authenticateSoloOwner,
  bindNewSoloOwner,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { installSoloOperations } from '@/services/campaignPersistence/SoloOperationStore';
import { insertSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { measureBattleBehavior } from '@/services/persistence/cutover/campaign/battleBehavior';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  createEmptyCampaignState,
  type ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import { DEFAULT_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';
import { HISTORICAL_BATTLE_SOURCE } from '@/utils/gameplay/battleOpening';

import type { IConvertedCampaign } from '../../campaign/convertCampaignRules';

import { compareCampaignConversion, type ICampaignConversionProof } from '..';
import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { prepareCampaignCutover } from '../../campaign/prepareCampaignCutover';
import { createSqliteCopyRun, restoreSqliteCopyRun } from '../../sqlite';

let root: string;
const source = () => join(root, 'input', 'old.db');
const openHandles: Database.Database[] = [];

function openService(path: string) {
  resetSQLiteService();
  getSQLiteService({ path }).initialize();
  return getSQLiteService().getDatabase();
}
function readOnly(path: string) {
  const db = new Database(path, { readonly: true, fileMustExist: true });
  openHandles.push(db);
  return db;
}
/** Writable copy; the converted file itself is never opened for writing. */
function editableCopy(path: string) {
  const copy = join(root, `edited-${openHandles.length}.db`);
  copyFileSync(path, copy);
  if (existsSync(`${path}-wal`)) copyFileSync(`${path}-wal`, `${copy}-wal`);
  const db = new Database(copy, { fileMustExist: true });
  openHandles.push(db);
  db.pragma('foreign_keys = OFF');
  return db;
}
function evidence(identity: ICampaignArchiveIdentity) {
  if (identity.campaignId === 'changed')
    return { ...identity, verifiedBuild: HISTORICAL_BATTLE_SOURCE };
  if (identity.campaignId === 'unknown') return undefined;
  return {
    ...identity,
    verifiedBuild: 'b'.repeat(40),
    observations: measureBattleBehavior(DEFAULT_HOUSE_RULES),
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'campaign-delta-'));
  mkdirSync(join(root, 'input'));
  openService(source());
});
afterEach(() => {
  for (const db of openHandles.splice(0)) db.close();
  closeArchive();
  resetSQLiteService();
  rmSync(root, { recursive: true, force: true });
});

/** Backup, independent restore of the unconverted copy, staging and conversion. */
async function rehearse(
  convertOptions: Parameters<
    Awaited<ReturnType<typeof prepareCampaignCutover>>['convert']
  >[0] = {},
) {
  closeArchive();
  resetSQLiteService();
  const run = await createSqliteCopyRun({
    sources: [{ label: 'campaign', path: source() }],
    destinationDir: join(root, 'backup'),
    quiescence: { writersStopped: true },
  });
  const trusted = { runDir: run.runDir, expectedRunHash: run.runHash };
  const restored = await restoreSqliteCopyRun({
    ...trusted,
    targetDir: join(root, 'before'),
  });
  const stage = await prepareCampaignCutover({
    ...trusted,
    stagingDir: join(root, 'stage'),
  });
  const campaigns = stage.convert(convertOptions);
  resetSQLiteService();
  return {
    stage,
    campaigns,
    beforePath: restored.databases[0].path,
    afterPath: stage.databases.campaign,
  };
}

function codes(proof: ICampaignConversionProof) {
  return proof.issues.map((issue) => `${issue.code}@${issue.table}`);
}

async function sharedRehearsal() {
  for (const id of ['same', 'changed', 'unknown']) await seedCoopCampaign(id);
  return rehearse({ verifiedEvidence: evidence });
}

describe('compareCampaignConversion', () => {
  it('proves a shared journal conversion, then the same proof on an unchanged repeat', async () => {
    const run = await sharedRehearsal();
    expect(
      run.campaigns.map((row) => [row.campaignId, row.status, row.unclaimed]),
    ).toEqual([
      ['changed', 'different', false],
      ['same', 'equivalent', false],
      ['unknown', 'unknown', false],
    ]);
    const before = readOnly(run.beforePath);
    const after = readOnly(run.afterPath);
    const proof = compareCampaignConversion({
      before,
      after,
      campaigns: run.campaigns,
    });
    expect(proof.issues).toEqual([]);
    expect(proof.clean).toBe(true);
    expect(proof.proofHash).toMatch(/^[a-f0-9]{64}$/);
    expect(proof.counts).toMatchObject({
      campaigns: 3,
      pinned: 1,
      envelopeMigrations: 0,
      decisionsAdded: 3,
      receiptsAdded: 1,
      journalEventsAdded: 1,
    });
    expect(proof.before.contentHash).not.toBe(proof.after.contentHash);
    expect(proof.tables.changed).toEqual([
      'campaigns',
      'event_journal_batches',
      'event_journal_entity_refs',
      'event_journal_events',
      'event_journal_store_state',
      'event_journal_stream_heads',
    ]);
    expect(proof.tables.added).toEqual([
      'campaign_battle_rule_migrations',
      'solo_rule_receipts',
    ]);
    expect(proof.tables.unchanged).toBeGreaterThan(10);
    // Read-only: the same handles prove the same thing twice.
    expect(
      compareCampaignConversion({ before, after, campaigns: run.campaigns }),
    ).toEqual(proof);

    const repeat = run.stage.convert({
      verifiedEvidence: () => {
        throw new Error('must not reclassify');
      },
    });
    resetSQLiteService();
    expect(repeat).toEqual(run.campaigns);
    const again = readOnly(run.afterPath);
    expect(
      compareCampaignConversion({ before, after: again, campaigns: repeat }),
    ).toEqual(proof);
    const noop = compareCampaignConversion({
      before: after,
      after: again,
      campaigns: repeat,
    });
    expect(noop.issues).toEqual([]);
    expect(noop.counts).toMatchObject({
      pinned: 0,
      decisionsAdded: 0,
      receiptsAdded: 0,
      journalEventsAdded: 0,
    });
    expect(noop.tables.changed).toEqual([]);

    const text = JSON.stringify(proof);
    for (const secret of ['payload', 'Fixture', 'unit-host', 'p1a-fixture'])
      expect(text).not.toContain(secret);
  });

  it('proves a pre-identity envelope upgrade without a pin', async () => {
    const db = getSQLiteService().getDatabase();
    const saved = db
      .transaction(() =>
        saveCampaign(buildSoloEnrollment('legacy', twoUnitCompany()), 0),
      )
      .immediate();
    assert.ok(saved.kind === 'ok');
    const { instanceId: _instance, authority: _role, ...old } = saved.record;
    db.prepare(
      'UPDATE campaigns SET payload=?, schema_version=1 WHERE id=?',
    ).run(JSON.stringify({ ...old, schemaVersion: 1 }), 'legacy');
    const run = await rehearse();
    expect(run.campaigns).toMatchObject([
      { fromSchema: 1, toSchema: 2, status: 'unknown', unclaimed: true },
    ]);
    const before = readOnly(run.beforePath);
    const after = readOnly(run.afterPath);
    const proof = compareCampaignConversion({
      before,
      after,
      campaigns: run.campaigns,
    });
    expect(proof.issues).toEqual([]);
    expect(proof.counts).toMatchObject({
      envelopeMigrations: 1,
      pinned: 0,
      decisionsAdded: 1,
      receiptsAdded: 0,
      journalEventsAdded: 0,
    });
    // No binding, workspace or journal is stored, so no owner can claim it.
    const claimed = compareCampaignConversion({
      before,
      after,
      campaigns: run.campaigns.map((row) => ({ ...row, unclaimed: false })),
    });
    expect(claimed.clean).toBe(false);
    expect(claimed.issues).toContainEqual({
      code: 'campaign-report',
      table: 'campaigns',
      campaignId: 'legacy',
    });
  });

  it('refuses a result for a record whose shared authority is unresolved', async () => {
    const db = getSQLiteService().getDatabase();
    const saved = db
      .transaction(() =>
        saveCampaign(buildSoloEnrollment('hidden', twoUnitCompany()), 0),
      )
      .immediate();
    assert.ok(saved.kind === 'ok');
    const run = await rehearse();
    expect(run.campaigns).toMatchObject([
      { campaignId: 'hidden', status: 'unknown', unclaimed: true },
    ]);
    // The same session row in both copies leaves every table equal, so only
    // the stored authority facts can object.
    const before = editableCopy(run.beforePath);
    const after = editableCopy(run.afterPath);
    for (const copy of [before, after])
      copy
        .prepare(
          'INSERT INTO campaign_session (campaign_id, session_id) VALUES (?, ?)',
        )
        .run('hidden', 'session-1');
    const proof = compareCampaignConversion({
      before,
      after,
      campaigns: run.campaigns,
    });
    expect(proof.clean).toBe(false);
    expect(proof.issues).toContainEqual({
      code: 'campaign-report',
      table: 'campaigns',
      campaignId: 'hidden',
    });
    expect(proof.tables.changed).not.toContain('campaign_session');
  });

  it('proves an authorized local snapshot pin and refuses a body edit hidden in it', async () => {
    const access = freshAccess('old-local');
    const db = getSQLiteService().getDatabase();
    db.transaction(() => {
      const envelope = buildSoloEnrollment(access.campaignId, twoUnitCompany());
      const saved = saveCampaign(envelope, 0);
      assert.ok(saved.kind === 'ok');
      bindNewSoloOwner(
        db,
        access.campaignId,
        saved.record.instanceId,
        'snapshot',
        access.credential,
      );
      insertSoloWorkspace(
        db,
        access.campaignId,
        authenticateSoloOwner(db, access).owner_id,
        hashState(envelope),
      );
      installSoloOperations(db);
    }).immediate();
    const run = await rehearse({
      getAccess: () => access,
      verifiedEvidence: evidence,
    });
    expect(run.campaigns).toMatchObject([
      { status: 'equivalent', unclaimed: false },
    ]);
    const before = readOnly(run.beforePath);
    const proof = compareCampaignConversion({
      before,
      after: readOnly(run.afterPath),
      campaigns: run.campaigns,
    });
    expect(proof.issues).toEqual([]);
    expect(proof.counts).toMatchObject({
      pinned: 1,
      receiptsAdded: 1,
      decisionsAdded: 1,
      journalEventsAdded: 0,
    });
    expect(JSON.stringify(proof)).not.toContain(access.credential);

    const edited = editableCopy(run.afterPath);
    const row = edited
      .prepare('SELECT payload FROM campaigns WHERE id=?')
      .get(access.campaignId) as { payload: string };
    const record = JSON.parse(row.payload);
    record.body.finances = { ...record.body.finances, balance: 1 };
    edited
      .prepare('UPDATE campaigns SET payload=? WHERE id=?')
      .run(JSON.stringify(record), access.campaignId);
    const refused = compareCampaignConversion({
      before,
      after: edited,
      campaigns: run.campaigns,
    });
    expect(refused.clean).toBe(false);
    expect(codes(refused)).toContain('campaign-mismatch@campaigns');

    // A workspace held by an owner other than the stored binding's.
    const foreign = [run.beforePath, run.afterPath].map((path) => {
      const copy = editableCopy(path);
      copy
        .prepare(
          'UPDATE solo_campaign_workspaces SET owner_id=? WHERE campaign_id=?',
        )
        .run('forged-owner', access.campaignId);
      return copy;
    });
    const forged = compareCampaignConversion({
      before: foreign[0],
      after: foreign[1],
      campaigns: run.campaigns,
    });
    expect(forged.clean).toBe(false);
    expect(forged.issues).toContainEqual({
      code: 'campaign-report',
      table: 'campaigns',
      campaignId: access.campaignId,
    });
  });

  it.each(['snapshot', 'journal'] as const)(
    'proves a converted %s archive with history is unchanged',
    async (mode) => {
      const access = freshAccess();
      openArchive(source());
      enrollArchive(access, mode, 13);
      await archiveDeployment(access, 'deploy-alpha', ['alpha']);
      const run = await rehearse({ getAccess: () => access });
      expect(run.campaigns).toMatchObject([{ status: 'active' }]);
      const proof = compareCampaignConversion({
        before: readOnly(run.beforePath),
        after: readOnly(run.afterPath),
        campaigns: run.campaigns,
      });
      expect(proof.issues).toEqual([]);
      expect(proof.tables.changed).toEqual([]);
      expect(proof.before.contentHash).toBe(proof.after.contentHash);
      expect(JSON.stringify(proof)).not.toContain(access.credential);
    },
    30000,
  );

  describe('refuses edits a conversion cannot explain', () => {
    let run: Awaited<ReturnType<typeof sharedRehearsal>>;
    let before: Database.Database;
    let clean: ICampaignConversionProof;
    beforeEach(async () => {
      run = await sharedRehearsal();
      before = readOnly(run.beforePath);
      clean = compareCampaignConversion({
        before,
        after: readOnly(run.afterPath),
        campaigns: run.campaigns,
      });
      expect(clean.issues).toEqual([]);
    });
    function check(
      mutate: (db: Database.Database) => void,
      expected: string,
      campaigns: readonly IConvertedCampaign[] = run.campaigns,
    ) {
      const after = editableCopy(run.afterPath);
      mutate(after);
      const proof = compareCampaignConversion({ before, after, campaigns });
      expect(proof.clean).toBe(false);
      expect(codes(proof)).toContain(expected);
      expect(proof.proofHash).not.toBe(clean.proofHash);
      return proof;
    }
    /** Journal rows are immutable; drop and restore the exact trigger. */
    function bypassTrigger(
      db: Database.Database,
      name: string,
      run: () => void,
    ) {
      const sql = db
        .prepare(
          "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name=?",
        )
        .pluck()
        .get(name) as string;
      db.exec(`DROP TRIGGER ${name}`);
      run();
      db.exec(sql);
    }

    it('an unrelated row', () => {
      check(
        (db) =>
          db
            .prepare(
              'UPDATE migrations SET applied_at=applied_at||? WHERE version=(SELECT min(version) FROM migrations)',
            )
            .run('x'),
        'table-changed@migrations',
      );
    });
    it('a preexisting event, byte for byte', () => {
      check(
        (db) =>
          bypassTrigger(db, 'event_journal_events_no_update', () =>
            db
              .prepare(
                "UPDATE event_journal_events SET payload_json=payload_json||' ' WHERE rowid=(SELECT min(rowid) FROM event_journal_events)",
              )
              .run(),
          ),
        'row-changed@event_journal_events',
      );
    });
    it('a tampered appended event', () => {
      check(
        (db) =>
          bypassTrigger(db, 'event_journal_events_no_update', () =>
            db
              .prepare(
                "UPDATE event_journal_events SET recorded_at='2000-01-01T00:00:00.000Z' WHERE rowid=(SELECT max(rowid) FROM event_journal_events)",
              )
              .run(),
          ),
        'journal-mismatch@event_journal_events',
      );
    });
    it('a lost campaign key, leaving its decision dangling', () => {
      const proof = check(
        (db) => db.prepare("DELETE FROM campaigns WHERE id='unknown'").run(),
        'row-removed@campaigns',
      );
      expect(codes(proof)).toContain(
        'foreign-key@campaign_battle_rule_migrations',
      );
    });
    it('a stream head that does not name the appended event', () => {
      check(
        (db) =>
          db
            .prepare(
              "UPDATE event_journal_stream_heads SET event_digest=(SELECT previous_stream_event_digest FROM event_journal_events WHERE stream_id='same' ORDER BY stream_revision DESC LIMIT 1) WHERE stream_id='same'",
            )
            .run(),
        'journal-mismatch@event_journal_events',
      );
    });
    it('a journal pin whose store commit position never advanced', () => {
      check(
        (db) =>
          db
            .prepare(
              'UPDATE event_journal_store_state SET last_commit_position=last_commit_position-1',
            )
            .run(),
        'journal-mismatch@event_journal_store_state',
      );
    });
    it('a commit position the appended events do not account for', () => {
      check(
        (db) =>
          db
            .prepare(
              'UPDATE event_journal_store_state SET last_commit_position=last_commit_position+1',
            )
            .run(),
        'journal-mismatch@event_journal_store_state',
      );
    });
    it('a re-signed appended event whose state is not the pin', () => {
      check((db) => {
        const head = db
          .prepare(
            "SELECT stream_revision FROM event_journal_stream_heads WHERE stream_id='same'",
          )
          .pluck()
          .get() as number;
        const [event] = new SQLiteEventJournal(db).readStreamPage({
          streamType: 'campaign',
          streamId: 'same',
          branchId: 'root',
          afterRevision: head - 1,
          limit: 1,
        });
        const payload = JSON.parse(JSON.stringify(event.payload)) as {
          campaignEvent: ICampaignEvent;
          expectedPostStateDigest: string | null;
        };
        const visit = (node: unknown): boolean => {
          if (!node || typeof node !== 'object') return false;
          const record = node as Record<string, unknown>;
          const rules = record.houseRules as { revision?: number } | undefined;
          if (rules && typeof rules.revision === 'number') {
            record.houseRules = { ...rules, revision: rules.revision + 6 };
            return true;
          }
          return Object.values(record).some(visit);
        };
        assert.ok(visit(payload.campaignEvent));
        // Re-sign the projection too, so only the pin comparison can object.
        payload.expectedPostStateDigest = computeCampaignStateDigest(
          applyCampaignEvent(
            createEmptyCampaignState('same'),
            payload.campaignEvent,
          ),
        );
        const digest = canonicalizeEventDigestV1({ ...event, payload }).digest;
        bypassTrigger(db, 'event_journal_events_no_update', () =>
          db
            .prepare(
              'UPDATE event_journal_events SET payload_json=?, event_digest=? WHERE event_id=?',
            )
            .run(JSON.stringify(payload), digest, event.eventId),
        );
        db.prepare(
          "UPDATE event_journal_stream_heads SET event_digest=? WHERE stream_id='same'",
        ).run(digest);
        expect(
          new SQLiteEventJournal(db).readStreamPage({
            streamType: 'campaign',
            streamId: 'same',
            branchId: 'root',
            afterRevision: head - 1,
            limit: 1,
          })[0].eventDigest,
        ).toBe(digest);
      }, 'journal-mismatch@event_journal_events');
    });
    it('a lost decision', () => {
      check(
        (db) =>
          db
            .prepare(
              "DELETE FROM campaign_battle_rule_migrations WHERE campaignId='changed'",
            )
            .run(),
        'decision-mismatch@campaign_battle_rule_migrations',
      );
    });
    it('a rewritten decision', () => {
      check(
        (db) =>
          db
            .prepare(
              "UPDATE campaign_battle_rule_migrations SET comparison='equivalent' WHERE campaignId='changed'",
            )
            .run(),
        'decision-mismatch@campaign_battle_rule_migrations',
      );
    });
    it('an extra receipt in a permitted table', () => {
      check(
        (db) =>
          db
            .prepare(
              "INSERT INTO solo_rule_receipts SELECT 'unknown',command_id,fingerprint,receipt FROM solo_rule_receipts",
            )
            .run(),
        'row-unexpected@solo_rule_receipts',
      );
    });
    it('a pinned selection that differs from the receipt', () => {
      check((db) => {
        const row = db
          .prepare("SELECT payload FROM campaigns WHERE id='same'")
          .get() as { payload: string };
        const record = JSON.parse(row.payload);
        record.body.houseRules = { ...record.body.houseRules, revision: 2 };
        db.prepare("UPDATE campaigns SET payload=? WHERE id='same'").run(
          JSON.stringify(record),
        );
      }, 'campaign-mismatch@campaigns');
    });
    it('an unexplained schema object', () => {
      check(
        (db) => db.exec('CREATE TABLE stray(x)'),
        'schema-unexpected@stray',
      );
    });
    it('a pin the report does not claim', () => {
      const proof = check(
        () => undefined,
        'decision-mismatch@campaign_battle_rule_migrations',
        run.campaigns.map((row) =>
          row.campaignId === 'same' ? { ...row, status: 'unknown' } : row,
        ),
      );
      expect(codes(proof)).toEqual(
        expect.arrayContaining([
          'row-changed@campaigns',
          'row-unexpected@solo_rule_receipts',
        ]),
      );
    });
    it('a shared journal campaign reported as unclaimed', () => {
      check(
        () => undefined,
        'campaign-report@campaigns',
        run.campaigns.map((row) =>
          row.campaignId === 'changed' ? { ...row, unclaimed: true } : row,
        ),
      );
    });
    it('a report for a campaign the snapshot does not hold', () => {
      check(() => undefined, 'campaign-report@campaigns', [
        ...run.campaigns,
        { ...run.campaigns[0], campaignId: 'ghost' },
      ]);
    });
  });
});
