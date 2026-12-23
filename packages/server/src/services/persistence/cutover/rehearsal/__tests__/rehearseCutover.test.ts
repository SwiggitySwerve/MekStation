/**
 * @spec openspec/specs/campaign-persistence/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/replay-library/spec.md
 */
import Database from 'better-sqlite3';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { saveOrdinaryCampaign } from '@/lib/campaign/authority/newCampaignRules';
import { readOrdinaryCampaignRules } from '@/lib/campaign/authority/ordinaryCampaignRules';
import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import {
  freshAccess,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { loadSoloBattle } from '@/lib/campaign/battle/soloEncounter';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { seedCoopCampaign } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import { deleteCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  captureBrowserStores,
  reconcileBrowserStores,
  serializeBrowserSnapshot,
  stageBrowserStores,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';
import { memoryStorage } from '@/services/persistence/cutover/browser/__tests__/memoryStorage';
import { measureBattleBehavior } from '@/services/persistence/cutover/campaign/battleBehavior';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { DEFAULT_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { HISTORICAL_BATTLE_SOURCE } from '@/utils/gameplay/battleOpening';

import {
  archiveDeployment,
  closeArchive,
  enrollArchive,
  openArchive,
} from '../../campaign/__tests__/campaignArchiveFixture';
import { verifySqliteCopyRun } from '../../sqlite';
import { rehearseCutover } from '../rehearseCutover';
import { makeCopies } from './rehearsalFixture';

let sample: Awaited<ReturnType<typeof makeCopies>>;
beforeEach(async () => {
  sample = await makeCopies();
});
afterEach(() => sample.dispose());
async function reopen(snapshot: IBrowserStoreSnapshot) {
  const handles = { localStorage: memoryStorage(), indexedDB: null };
  const staged = await stageBrowserStores(snapshot, {
    ...handles,
    databaseNames: {},
  });
  if (staged.status !== 'staged')
    throw new Error('Could not stage the browser copy');
  return reconcileBrowserStores(snapshot, handles, {});
}

it('proves two independent restores of every store and repeats without changing the backup or exposing the payload', async () => {
  const { input, recording } = sample;
  const originals = () =>
    [input.campaign, input.matches, input.browser, recording].map((p) =>
      readFileSync(p),
    );
  const before = originals();
  const verifyBrowserCopy = jest.fn(reopen);
  const first = await rehearseCutover(input, { verifyBrowserCopy });
  const second = await rehearseCutover(input, { verifyBrowserCopy });
  expect(first.report.blockers).toEqual([]);
  expect(first.report).toMatchObject({
    clean: true,
    activationReady: true,
    repeated: true,
    reviewRequired: [],
    stages: {
      converted: {
        files: { records: 1, finished: 1 },
        browser: { exact: true },
        matches: { rows: 1 },
      },
      restored: {
        files: { records: 1, finished: 1 },
        browser: { exact: true },
        matches: { rows: 1 },
      },
    },
  });
  expect(first.report).toEqual(second.report);
  expect(first.paths.attempt).not.toBe(second.paths.attempt);
  expect(first.paths.stage.campaign).not.toBe(first.paths.restored.campaign);
  expect(first.report.proofHash).toMatch(/^[a-f0-9]{64}$/);
  expect(verifyBrowserCopy).toHaveBeenCalledTimes(4);
  expect(verifyBrowserCopy.mock.calls[0][0]).not.toBe(
    verifyBrowserCopy.mock.calls[1][0],
  );
  expect(JSON.stringify(first.report)).not.toContain(sample.base);
  expect(JSON.stringify(first.report)).not.toContain('elimination');
  expect((await verifySqliteCopyRun(first.paths.backup)).ok).toBe(true);
  expect(originals()).toEqual(before);
  expect(getSQLiteService().isInitialized()).toBe(false);
}, 30000);

it.each(['snapshot', 'journal'] as const)(
  'reopens a suspended %s campaign with the original owner and frozen deployment',
  async (mode) => {
    const { input } = sample;
    const access = freshAccess();
    openArchive(input.campaign);
    enrollArchive(access, mode, 13);
    const { battle } = await archiveDeployment(access, 'pending', [
      'alpha',
      'bravo',
    ]);
    closeArchive();
    const options = { getAccess: () => access };
    const { report, paths } = await rehearseCutover(
      { ...input, files: null, matches: null, browser: null },
      options,
    );
    expect(report.blockers).toEqual([]);
    expect(report.clean).toBe(true);
    expect(report.stages.converted).toMatchObject({
      files: null,
      matches: null,
      browser: null,
      soloResumed: 1,
      constructions: 2,
    });
    expect(report.campaigns).toEqual([
      { campaignId: access.campaignId, status: 'active', unclaimed: false },
    ]);
    expect(JSON.stringify(report)).not.toContain(access.credential);
    for (const file of [paths.stage.campaign, paths.restored.campaign]) {
      openArchive(file);
      expect(loadSoloBattle(access, battle.session.id)).toEqual(battle);
      closeArchive();
    }
  },
  30000,
);

it('accounts for authorized journal changes and keeps changed and unknown campaigns pending after a crash', async () => {
  const { input } = sample;
  openArchive(input.campaign);
  for (const id of ['changed', 'same', 'unknown']) await seedCoopCampaign(id);
  closeArchive();
  const before = readFileSync(input.campaign);
  const copies = { ...input, browser: null, files: null };
  await expect(
    rehearseCutover(copies, {
      afterCampaign: () => {
        throw new Error('interrupted');
      },
    }),
  ).rejects.toThrow('interrupted');
  expect(getSQLiteService().isInitialized()).toBe(false);
  expect(readFileSync(input.campaign).equals(before)).toBe(true);
  const evidence = measureBattleBehavior(DEFAULT_HOUSE_RULES);
  const { report } = await rehearseCutover(copies, {
    verifiedEvidence: (identity) => {
      if (identity.campaignId === 'same')
        return {
          ...identity,
          verifiedBuild: 'b'.repeat(40),
          observations: evidence,
        };
      if (identity.campaignId === 'changed')
        return { ...identity, verifiedBuild: HISTORICAL_BATTLE_SOURCE };
      return undefined;
    },
  });
  expect(report.blockers).toEqual([]);
  expect(report.reviewRequired).toEqual(['changed', 'unknown']);
  expect(report).toMatchObject({
    clean: true,
    activationReady: false,
    repeated: true,
    conversion: {
      counts: {
        campaigns: 3,
        pinned: 1,
        decisionsAdded: 3,
        journalEventsAdded: 1,
      },
    },
  });
  expect(readFileSync(input.campaign).equals(before)).toBe(true);
}, 30000);

it('blocks an older campaign journal with no campaign row or creation receipt', async () => {
  const id = 'earlier-journal';
  const db = openArchive(sample.input.campaign);
  try {
    await seedCoopCampaign(id);
    expect(deleteCampaign(id)).toEqual({ kind: 'ok' });
    expect(
      db
        .prepare('SELECT count(*) FROM event_journal_events WHERE stream_id=?')
        .pluck()
        .get(id),
    ).toBeGreaterThan(0);
  } finally {
    closeArchive();
  }
  const { report } = await rehearseCutover({
    ...sample.input,
    browser: null,
    matches: null,
    files: null,
  });
  expect(report.activationReady).toBe(false);
  expect(report.clean).toBe(false);
  expect(report.blockers).toContainEqual({
    code: 'missing-campaign',
    id,
    reason: 'campaign-journal',
  });
});

it('accounts for each browser-only campaign once and blocks until the owner adopts it', async () => {
  const { input } = sample;
  const secret = 'private campaign display name';
  const body = {
    id: 'local-only',
    name: secret,
    processedBattleIds: [],
    pendingBattleOutcomes: [],
  };
  const withDraft = {
    ...body,
    id: 'untrusted',
    houseRules: {
      baseId: 'mekstation',
      baseVersion: 1,
      revision: 1,
      overrides: {},
    },
  };
  const stored = memoryStorage({
    'campaign-local-only': JSON.stringify({ state: body }),
    'campaign-store': JSON.stringify({ state: { campaign: body } }),
    'campaign-untrusted': JSON.stringify({ state: withDraft }),
  });
  const captured = await captureBrowserStores({
    localStorage: stored,
    indexedDB: null,
  });
  if (!captured.ok) throw new Error('Could not capture the browser campaigns');
  writeFileSync(input.browser, serializeBrowserSnapshot(captured.snapshot));
  const bytes = readFileSync(input.browser);
  const verifyBrowserCopy = jest.fn(reopen);
  const { report, paths } = await rehearseCutover(input, { verifyBrowserCopy });
  const ids = ['local-only', 'untrusted'];
  expect(report.campaigns).toEqual(
    ids.map((campaignId) => ({
      campaignId,
      status: 'unconverted',
      unclaimed: true,
    })),
  );
  expect(report.blockers).toEqual(
    ids.map((id) => ({ id, code: 'browser-campaign-unconverted' })),
  );
  expect(report.reviewRequired).toEqual(ids);
  expect(report).toMatchObject({
    clean: false,
    activationReady: false,
    repeated: true,
  });
  expect(report.conversion.counts.campaigns).toBe(0);
  expect(verifyBrowserCopy).toHaveBeenCalledTimes(2);
  for (const copy of [report.stages.restored, report.stages.converted]) {
    expect(copy.browser).toMatchObject({
      proof: captured.snapshot.proof,
      exact: true,
      records: 3,
    });
  }
  for (const path of [
    input.browser,
    paths.stage.browser!,
    paths.restored.browser!,
  ])
    expect(readFileSync(path)).toEqual(bytes);
  expect(JSON.stringify(report)).not.toContain(secret);
});

it('blocks a replay that survives a faithful byte copy but names another battle', async () => {
  const { input, events, recording } = sample;
  writeFileSync(
    recording,
    events
      .map((event) => JSON.stringify({ ...event, gameId: 'wrong-id' }) + '\n')
      .join(''),
  );
  const { report } = await rehearseCutover({ ...input, browser: null });
  expect(report.clean).toBe(false);
  expect(report.activationReady).toBe(false);
  expect(report.blockers).toContainEqual(
    expect.objectContaining({ code: 'file-history' }),
  );
});

function ordinarySnapshot() {
  const db = openArchive(sample.input.campaign);
  const saved = db
    .transaction(() =>
      saveOrdinaryCampaign(
        buildSoloEnrollment('ordinary', twoUnitCompany()),
        0,
      ),
    )
    .immediate();
  if (saved.kind !== 'ok')
    throw new Error('Could not create an ordinary campaign');
  expect(saved.record.body.houseRules?.revision).toBe(1);
  return { db, rules: saved.record.body.houseRules };
}

it('reports each optional missing battle reference for review without exposing the campaign body', async () => {
  const { db } = ordinarySnapshot();
  db.prepare(
    "UPDATE campaigns SET payload=json_set(payload,'$.body.processedBattleIds',json_array(?,?)) WHERE id=?",
  ).run('pruned-game', 'archived-game', 'ordinary');
  closeArchive();
  const { report } = await rehearseCutover({
    ...sample.input,
    browser: null,
    matches: null,
    files: null,
  });
  expect(report.blockers).toEqual([]);
  for (const stage of [report.stages.restored, report.stages.converted]) {
    expect(stage.absentLinks).toEqual(
      expect.arrayContaining(
        ['pruned-game', 'archived-game'].map((targetId) => ({
          kind: 'campaign-battle-to-match',
          store: 'campaign',
          table: 'campaigns',
          rowHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          targetId,
        })),
      ),
    );
    expect(stage.absentLinks).toHaveLength(stage.links.absent);
    expect(JSON.stringify(stage.absentLinks)).not.toContain('Red Thunder');
  }
});

it('recognizes an ordinary host-created snapshot from its private creation receipt on both copies', async () => {
  const { rules } = ordinarySnapshot();
  closeArchive();
  const { paths, report } = await rehearseCutover({
    ...sample.input,
    browser: null,
    matches: null,
    files: null,
  });
  expect(report.blockers).toEqual([]);
  expect(report.clean).toBe(true);
  expect(report.campaigns).toEqual([
    { campaignId: 'ordinary', unclaimed: false, status: 'active' },
  ]);
  expect(report.conversion.counts).toMatchObject({
    rowsAdded: 0,
    rowsChanged: 0,
  });
  for (const copy of [paths.stage, paths.restored]) {
    const db = openArchive(copy.campaign);
    const review = db
      .transaction(() => readOrdinaryCampaignRules(db, 'ordinary'))
      .immediate();
    expect(review.selection).toEqual(rules);
    closeArchive();
  }
});

it.each(['snapshot', 'journal'] as const)(
  'identifies each missing %s campaign whether removed by its owner or lost',
  async (mode) => {
    const { campaign } = sample.input;
    const db = openArchive(campaign);
    const ids = ['deleted', 'lost'];
    try {
      for (const id of ids) {
        const envelope = db
          .transaction(() => buildSoloEnrollment(id, twoUnitCompany()))
          .immediate();
        const saved =
          mode === 'snapshot'
            ? saveOrdinaryCampaign(envelope, 0)
            : await saveCampaignRecordThroughJournal(
                new SQLiteEventJournal(db, () => envelope.savedAt),
                {
                  purpose: 'genesis',
                  envelope,
                  baseVersion: 0,
                  hostInstanceId: getOrCreateHostInstanceId(db),
                  occurredAt: envelope.savedAt,
                  origin: 'ordinary-put',
                },
              );
        expect(saved.kind).toBe('ok');
      }
      expect(deleteCampaign('deleted')).toEqual({ kind: 'ok' });
      expect(
        db.prepare('DELETE FROM campaigns WHERE id=?').run('lost').changes,
      ).toBe(1);
      expect(
        db
          .prepare(
            'SELECT DISTINCT campaign_id FROM solo_rule_receipts ORDER BY campaign_id',
          )
          .pluck()
          .all(),
      ).toEqual(ids);
    } finally {
      closeArchive();
    }
    const original = readFileSync(campaign);
    const { report } = await rehearseCutover({
      ...sample.input,
      browser: null,
      matches: null,
      files: null,
    });
    expect(readFileSync(campaign).equals(original)).toBe(true);
    expect(report.clean).toBe(false);
    expect(report.activationReady).toBe(false);
    expect(report.campaigns).toEqual([]);
    // The owner also removes frozen designs. A lost row may leave them
    // behind, but both cases leave the same kind of creation receipt.
    const missing = report.blockers.filter(
      ({ code }) => code === 'missing-campaign',
    );
    expect(missing).toHaveLength(mode === 'journal' ? 8 : 4);
    expect(missing).toEqual(
      expect.arrayContaining([
        {
          code: 'missing-campaign',
          id: 'lost',
          reason: 'campaign_unit_construction',
        },
        {
          code: 'missing-campaign',
          id: 'lost',
          reason: 'campaign_unit_assignment',
        },
        ...ids.map((id) => ({
          code: 'missing-campaign',
          id,
          reason: 'solo_rule_receipts',
        })),
        ...(mode === 'journal'
          ? ids.flatMap((id) => [
              { code: 'missing-campaign', id, reason: 'campaign-journal' },
              {
                code: 'missing-campaign',
                id,
                reason: 'campaign_authority_migration',
              },
            ])
          : []),
      ]),
    );
    expect(JSON.stringify(report)).not.toContain('Red Thunder');
  },
);

it('keeps a selection without its ordinary creation receipt unclaimed', async () => {
  const { db } = ordinarySnapshot();
  db.exec("DELETE FROM solo_rule_receipts WHERE campaign_id='ordinary'");
  closeArchive();
  const { report } = await rehearseCutover({
    ...sample.input,
    browser: null,
    matches: null,
    files: null,
  });
  expect(report.clean).toBe(false);
  expect(report.blockers).toContainEqual({
    code: 'unclaimed-campaign',
    id: 'ordinary',
  });
});

it.each([
  "UPDATE solo_rule_receipts SET fingerprint='invented'",
  "UPDATE solo_rule_receipts SET receipt=json_set(receipt,'$.head.version',7)",
  "UPDATE campaigns SET payload=json_set(payload,'$.body.houseRules.overrides.rangedPenaltyPerWound',0)",
])('refuses inconsistent ordinary creation evidence (%s)', async (sql) => {
  const { db } = ordinarySnapshot();
  db.exec(sql);
  closeArchive();
  await expect(
    rehearseCutover({
      ...sample.input,
      browser: null,
      matches: null,
      files: null,
    }),
  ).rejects.toThrow(/creation|receipt|reused/i);
});

it('checks both browser restores against the original proof', async () => {
  const verifyBrowserCopy = jest
    .fn(reopen)
    .mockImplementationOnce(async (snapshot) => ({
      ...(await reopen(snapshot)),
      actualProof: 'another-proof',
    }));
  const { report } = await rehearseCutover(sample.input, { verifyBrowserCopy });
  expect(report.clean).toBe(false);
  expect(report.blockers).toContainEqual(
    expect.objectContaining({ code: 'browser-restore' }),
  );
});

it('cannot claim to have verified a browser backup without a restore adapter', async () => {
  await expect(rehearseCutover(sample.input)).rejects.toThrow(/browser/i);
});

it('blocks a faithfully copied access defect in both stages without exposing seat or grant values', async () => {
  const db = openArchive(sample.input.campaign);
  db.exec('DROP TRIGGER campaign_grant_no_delete');
  closeArchive();
  const { report } = await rehearseCutover({
    ...sample.input,
    browser: null,
    files: null,
  });
  expect(report.clean).toBe(false);
  expect(report.blockers).toEqual([
    { code: 'access', reason: 'access-guard-missing' },
  ]);
  expect(report.stages.restored.access).toEqual(report.stages.converted.access);
  expect(report.stages.restored.access.proofHash).toMatch(/^[a-f0-9]{64}$/);
  expect(report.stages.restored.access.counts.participants.total).toBe(0);
});

it('blocks a granted private lookup when the restored copy cannot account for its record', async () => {
  const db = openArchive(sample.input.campaign);
  const principal = 'private-actor-must-not-be-in-report';
  const opaque = 'f'.repeat(32);
  db.prepare(`INSERT INTO private_access_audit
   (opaque_ref, actor_principal_id, actor_role, purpose, result, safe_reason_code, occurred_at)
   VALUES (?, ?, 'gm', 'lookup', 'granted', NULL, ?)`).run(
    opaque,
    principal,
    '2026-12-14T00:00:00.000Z',
  );
  closeArchive();
  const { report } = await rehearseCutover({
    ...sample.input,
    browser: null,
    files: null,
  });
  expect(report.clean).toBe(false);
  expect(report.blockers).toEqual([
    { code: 'delivery', reason: 'private-audit-dangling' },
  ]);
  expect(report.stages.restored.delivery).toEqual(
    report.stages.converted.delivery,
  );
  expect(report.stages.restored.delivery.counts.privacy.accessAudit).toBe(1);
  expect(report.stages.restored.delivery.proofHash).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(report)).not.toContain(principal);
  expect(JSON.stringify(report)).not.toContain(opaque);
});

it('refuses a source change while a copy is being checked', async () => {
  const verifyBrowserCopy = jest
    .fn(reopen)
    .mockImplementationOnce(async (snapshot) => {
      appendFileSync(sample.recording, ' ');
      return reopen(snapshot);
    });
  await expect(
    rehearseCutover(sample.input, { verifyBrowserCopy }),
  ).rejects.toThrow(/changed|inventory/i);
  expect(getSQLiteService().isInitialized()).toBe(false);
});

it('refuses a changed stage even when a reader has already accepted it', async () => {
  const { input } = sample;
  const verifyBrowserCopy = jest
    .fn(reopen)
    .mockImplementationOnce(async (snapshot) => {
      const { readdirSync } = await import('node:fs');
      const attempts = join(input.output, 'attempts');
      const db = new Database(
        join(
          attempts,
          readdirSync(attempts)[0],
          'stage',
          'sqlite',
          'campaign.db',
        ),
        { fileMustExist: true },
      );
      try {
        db.exec('CREATE TABLE unreported(value TEXT)');
      } finally {
        db.close();
      }
      return reopen(snapshot);
    });
  await expect(rehearseCutover(input, { verifyBrowserCopy })).rejects.toThrow(
    /changed|differs/i,
  );
});
