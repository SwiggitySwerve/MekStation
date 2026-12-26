import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { executeSoloCampaignCommand } from '@/lib/campaign/authority/campaignCommandPipeline';
import { saveOrdinaryCampaign } from '@/lib/campaign/authority/newCampaignRules';
import { resolveCampaignAuthorityFromStores } from '@/lib/campaign/authority/resolveCampaignAuthorityFromStores';
import { readSharedRuleSource } from '@/lib/campaign/authority/sharedCampaignRules';
import { readSoloAuthority } from '@/lib/campaign/authority/soloAuthority';
import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import {
  twoUnitCompany,
  freshAccess,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { soloOperationDesk } from '@/lib/campaign/battle/soloOperations';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { seedCoopCampaign } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import {
  readCampaign,
  saveCampaign,
} from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  bindNewSoloOwner,
  authenticateSoloOwner,
} from '@/services/campaignPersistence/SoloCampaignStore';
import { installSoloOperations } from '@/services/campaignPersistence/SoloOperationStore';
import { insertSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import {
  measureBattleBehavior,
  type ICampaignArchiveIdentity,
} from '@/services/persistence/cutover/campaign/battleBehavior';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  DEFAULT_HOUSE_RULES,
  DEFAULT_HOUSE_RULES_DRAFT,
} from '@/types/gameplay/HouseRules';
import { hashState } from '@/utils/events/hashUtils';
import { HISTORICAL_BATTLE_SOURCE } from '@/utils/gameplay/battleOpening';

import { createSqliteCopyRun, verifySqliteCopyRun } from '../../sqlite';
import { storedCampaignClaim } from '../campaignClaim';
import { prepareCampaignCutover } from '../prepareCampaignCutover';

let root: string;
const source = () => join(root, 'input', 'old.db');
const access = freshAccess('old-local');
const database = () => getSQLiteService().getDatabase();
function open(path: string) {
  resetSQLiteService();
  getSQLiteService({ path }).initialize();
  return database();
}
function history(db: Database.Database) {
  return db.prepare('SELECT * FROM event_journal_events ORDER BY rowid').all();
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'campaign-rehearsal-'));
  mkdirSync(join(root, 'input'));
  open(source());
});
afterEach(() => {
  resetSQLiteService();
  rmSync(root, { recursive: true, force: true });
});
async function backup() {
  resetSQLiteService();
  const backup = await createSqliteCopyRun({
    sources: [{ label: 'campaign', path: source() }],
    destinationDir: join(root, 'backup'),
    quiescence: { writersStopped: true },
  });
  return {
    runDir: backup.runDir,
    expectedRunHash: backup.runHash,
    stagingDir: join(root, 'stage'),
  };
}
function evidence(identity: ICampaignArchiveIdentity) {
  switch (identity.campaignId) {
    case 'same':
      return {
        ...identity,
        verifiedBuild: 'b'.repeat(40),
        observations: measureBattleBehavior(DEFAULT_HOUSE_RULES),
      };
    case 'changed':
      return { ...identity, verifiedBuild: HISTORICAL_BATTLE_SOURCE };
    default:
      return undefined;
  }
}
function makeOlderWorkspace() {
  const db = database();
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
}

it('preserves old events, commits one equivalent selection, defers other launches and never changes a previous decision on repeat', async () => {
  for (const id of ['same', 'changed', 'unknown']) await seedCoopCampaign(id);
  const events = history(database());
  const input = await backup();
  const before = readFileSync(source());
  const stage = await prepareCampaignCutover(input);
  const result = stage.convert({ verifiedEvidence: evidence });
  expect(result.map((row) => [row.campaignId, row.status])).toEqual([
    ['changed', 'different'],
    ['same', 'equivalent'],
    ['unknown', 'unknown'],
  ]);
  const db = open(stage.databases.campaign);
  expect(history(db).slice(0, events.length)).toEqual(events);
  expect(history(db)).toHaveLength(events.length + 1);
  // Converted or not, each campaign can still be saved.
  for (const id of ['same', 'changed', 'unknown']) {
    const authority = await resolveCampaignAuthorityFromStores(
      {
        readMarker: readCampaignMigrationMarker,
        journal: () => new SQLiteEventJournal(db),
      },
      id,
    );
    expect(authority).toMatchObject({ kind: 'journal' });
  }
  for (const id of ['changed', 'unknown'])
    expect(
      readSharedRuleSource(db, { campaignId: id }).selection,
    ).toBeUndefined();
  expect(readSharedRuleSource(db, { campaignId: 'same' }).selection).toEqual({
    ...DEFAULT_HOUSE_RULES_DRAFT,
    revision: 1,
  });
  // The stored command id is a retry contract. Derive it independently of
  // the helper that both conversion and comparison use.
  expect(
    db
      .prepare(
        "SELECT command_id FROM solo_rule_receipts WHERE campaign_id='same'",
      )
      .pluck()
      .all(),
  ).toEqual([
    'auto-pin-v1:' +
      result.find((row) => row.campaignId === 'same')!.sourceSha256,
  ]);
  const after = history(db);
  resetSQLiteService();
  const repeat = stage.convert({
    verifiedEvidence: () => {
      throw new Error('must not reclassify');
    },
  });
  expect(repeat).toEqual(result);
  expect(history(open(stage.databases.campaign))).toEqual(after);
  expect(readFileSync(source()).equals(before)).toBe(true);
  expect((await verifySqliteCopyRun(input)).ok).toBe(true);
});
it('rolls back an interrupted batch and leaves no half-applied decision or receipt', async () => {
  await seedCoopCampaign('same');
  await seedCoopCampaign('unknown');
  const events = history(database());
  const input = await backup();
  const stage = await prepareCampaignCutover(input);
  expect(() =>
    stage.convert({
      verifiedEvidence: evidence,
      afterCampaign: () => {
        throw Error('power lost');
      },
    }),
  ).toThrow('power lost');
  const db = open(stage.databases.campaign);
  expect(history(db)).toEqual(events);
  expect(
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE name IN ('campaign_battle_rule_migrations','solo_rule_receipts')",
      )
      .all(),
  ).toEqual([]);
  resetSQLiteService();
  expect(
    stage.convert({ verifiedEvidence: evidence }).map((x) => x.status),
  ).toEqual(['equivalent', 'unknown']);
});
it('keeps an authenticated local choice pending after cancel and restart, then saves once with the original owner', async () => {
  makeOlderWorkspace();
  const stage = await prepareCampaignCutover(await backup());
  const getAccess = () => access;
  expect(() =>
    stage.convert({ getAccess: () => freshAccess(access.campaignId) }),
  ).toThrow(/owner/i);
  const result = stage.convert({ getAccess });
  expect(result[0].status).toBe('unknown');
  open(stage.databases.campaign);
  const pending = soloOperationDesk(access);
  expect(pending).toMatchObject({
    rules: null,
    ruleMigration: 'unknown',
    offers: [],
  });
  const command = {
    kind: 'SetHouseRules',
    commandId: 'confirmed',
    selection: DEFAULT_HOUSE_RULES_DRAFT,
    expected: pending.head,
  };
  open(stage.databases.campaign);
  expect(soloOperationDesk(access)).toEqual(pending);
  expect(() =>
    executeSoloCampaignCommand(freshAccess(access.campaignId), command),
  ).toThrow(/owner/i);
  const receipt = executeSoloCampaignCommand(access, command);
  expect(receipt.selection.revision).toBe(1);
  expect(soloOperationDesk(access).rules?.selection).toEqual(receipt.selection);
  expect(soloOperationDesk(access).ruleMigration).toBeUndefined();
  resetSQLiteService();
  // An intentional edit invalidates the original staging proof. Convert a
  // newly verified backup of that edited copy, preserving the confirmed choice.
  expect(() => stage.convert({ getAccess })).toThrow(
    /staging contents changed/i,
  );
  const confirmed = await createSqliteCopyRun({
    sources: [{ label: 'campaign', path: stage.databases.campaign }],
    destinationDir: join(root, 'confirmed'),
    quiescence: { writersStopped: true },
  });
  const restaged = await prepareCampaignCutover({
    runDir: confirmed.runDir,
    expectedRunHash: confirmed.runHash,
    stagingDir: join(root, 'second'),
  });
  expect(restaged.convert({ getAccess })[0].status).toBe('active');
  const db = open(restaged.databases.campaign);
  expect(executeSoloCampaignCommand(access, command)).toEqual(receipt);
  expect(readSoloAuthority(db, access).record.body.houseRules).toEqual(
    receipt.selection,
  );
});
it('upgrades a pre-identity envelope in staging without granting a solo credential or changing the body', async () => {
  const db = database();
  const saved = db
    .transaction(() =>
      saveCampaign(buildSoloEnrollment('legacy', twoUnitCompany()), 0),
    )
    .immediate();
  assert.ok(saved.kind === 'ok');
  const { instanceId, authority: _role, ...old } = saved.record;
  const payload = JSON.stringify({ ...old, schemaVersion: 1 });
  db.prepare('UPDATE campaigns SET payload=?, schema_version=1 WHERE id=?').run(
    payload,
    'legacy',
  );
  const stage = await prepareCampaignCutover(await backup());
  const [row] = stage.convert();
  expect(row).toMatchObject({
    fromSchema: 1,
    toSchema: 2,
    status: 'unknown',
    unclaimed: true,
  });
  open(stage.databases.campaign);
  const read = readCampaign('legacy');
  assert.ok(read.kind === 'ok');
  expect(read.record.body).toEqual(JSON.parse(payload).body);
  expect(read.record.instanceId).toEqual(instanceId);
  expect(
    database()
      .prepare(
        "SELECT name FROM sqlite_master WHERE name='solo_campaign_owners'",
      )
      .get(),
  ).toBeUndefined();
});
it('recognizes an ordinary campaign created here, but not a copy of another host', () => {
  const saved = saveOrdinaryCampaign(
    buildSerializedCampaign(
      { ...buildPopulatedCampaign(), id: 'ordinary' },
      'here',
      0,
    ),
    0,
  );
  assert.ok(saved.kind === 'ok');
  const { record } = saved;
  expect(storedCampaignClaim(database(), record).kind).toBe(
    'ordinary-snapshot',
  );
  expect(
    storedCampaignClaim(database(), {
      ...record,
      authority: {
        role: 'replica',
        sourceInstanceId: 'another-host',
        grantId: 'grant-1',
        scopes: ['campaign'],
      },
    }).kind,
  ).toBe('unclaimed');
  expect(
    storedCampaignClaim(database(), { ...record, instanceId: 'another-host' })
      .kind,
  ).toBe('unclaimed');
});
it('refuses an in-place edit to a valid staging database before converting any campaign', async () => {
  await seedCoopCampaign('same');
  const stage = await prepareCampaignCutover(await backup());
  const db = new Database(stage.databases.campaign);
  db.exec('CREATE TABLE staged_extra(id INTEGER PRIMARY KEY)');
  db.close();
  const classified = jest.fn(evidence);
  expect(() => stage.convert({ verifiedEvidence: classified })).toThrow(
    /stag|changed/i,
  );
  expect(classified).not.toHaveBeenCalled();
});

it('rejects divergent authority, future schemas, and a source process with an open database', async () => {
  await seedCoopCampaign('same');
  const input = await backup();
  const stage = await prepareCampaignCutover(input);
  open(source());
  expect(() => stage.convert()).toThrow(/open|process/i);
  expect(database().name).toBe(source());
  const table = database()
    .prepare('SELECT payload FROM campaigns')
    .pluck()
    .get() as string;
  const record = JSON.parse(table);
  async function invalidCopy(payload: unknown, label: string) {
    open(source())
      .prepare('UPDATE campaigns SET payload=?')
      .run(JSON.stringify(payload));
    return prepareCampaignCutover({
      ...(await backup()),
      stagingDir: join(root, label),
    });
  }
  const foreign = await invalidCopy(
    { ...record, instanceId: 'another' },
    'foreign',
  );
  expect(() => foreign.convert()).toThrow(/authority|foreign/i);
  const future = await invalidCopy({ ...record, schemaVersion: 999 }, 'future');
  expect(() => future.convert()).toThrow(/schema/i);
  const divergent = await invalidCopy(
    {
      ...record,
      body: {
        ...record.body,
        houseRules: { ...DEFAULT_HOUSE_RULES_DRAFT, revision: 1 },
      },
    },
    'divergent',
  );
  expect(() => divergent.convert()).toThrow();
});
