/**
 * Fast-forward battles take their rules only from a campaign this host can
 * prove, and a synthetic campaign gets them only by explicit harness pinning.
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { createLegacyMarker } from '@/lib/campaign/authority/campaignAuthorityMigration';
import { getOrCreateHostInstanceId } from '@/lib/campaign/authority/campaignHostInstance';
import { saveCampaignRecordThroughJournal } from '@/lib/campaign/authority/campaignRecordJournalSave';
import { OrdinaryRulesRefused } from '@/lib/campaign/authority/ordinaryCampaignRules';
import {
  establishFastForwardCampaign,
  readFastForwardBattleRules,
} from '@/lib/campaign/fastForward/fastForwardBattleRules';
import { buildFastForwardFixture } from '@/lib/campaign/fastForward/fastForwardFixture';
import { initializeInProcessApiDatabase } from '@/lib/campaign/fastForward/inProcessApiRouter';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { bindNewSoloOwner } from '@/services/campaignPersistence/SoloCampaignStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  DEFAULT_HOUSE_RULES,
  MEKSTATION_V1,
} from '@/types/gameplay/HouseRules';

beforeEach(() => {
  resetSQLiteService();
  initializeInProcessApiDatabase();
});
afterEach(() => resetSQLiteService());

const campaign = () =>
  buildFastForwardFixture({ useRoleBasedSalaries: false }).campaign;

describe('fast-forward battle rules', () => {
  it('refuses an in-memory campaign with no saved row instead of defaulting', () => {
    expect(() => readFastForwardBattleRules(campaign().id)).toThrow(
      OrdinaryRulesRefused,
    );
  });

  it('pins a new synthetic campaign to the reviewed MekStation v1 default', () => {
    const fixture = campaign();
    const pinned = establishFastForwardCampaign(fixture);
    expect(pinned).toEqual({
      baseId: MEKSTATION_V1.baseId,
      baseVersion: MEKSTATION_V1.baseVersion,
      sourceRevision: 1,
      values: DEFAULT_HOUSE_RULES,
    });
    expect(readFastForwardBattleRules(fixture.id)).toEqual(pinned);
  });

  it('never pins or defaults an existing save without rules', () => {
    const fixture = campaign();
    const db = getSQLiteService().getDatabase();
    expect(
      saveCampaign(
        buildSerializedCampaign(fixture, 'device', 0, undefined, {
          instanceId: getOrCreateHostInstanceId(db),
        }),
        0,
      ).kind,
    ).toBe('ok');
    expect(() => readFastForwardBattleRules(fixture.id)).toThrow(
      /rules are pending/,
    );
    expect(() => establishFastForwardCampaign(fixture)).toThrow(
      /Only a new campaign id/,
    );
    expect(() => readFastForwardBattleRules(fixture.id)).toThrow(
      /rules are pending/,
    );
  });

  it('reads a journal campaign through the shared rule owner and refuses a record that disagrees', async () => {
    const fixture = campaign();
    const db = getSQLiteService().getDatabase();
    const saved = await saveCampaignRecordThroughJournal(
      new SQLiteEventJournal(db, () => '2026-12-14T00:00:00.000Z'),
      {
        purpose: 'genesis',
        envelope: buildSerializedCampaign(fixture, 'device', 0),
        baseVersion: 0,
        hostInstanceId: getOrCreateHostInstanceId(db),
        occurredAt: '2026-12-14T00:00:00.000Z',
        origin: 'ordinary-put',
      },
    );
    expect(saved.kind).toBe('ok');
    expect(readFastForwardBattleRules(fixture.id)).toMatchObject({
      sourceRevision: 1,
      values: DEFAULT_HOUSE_RULES,
    });
    const row = db
      .prepare('SELECT payload FROM campaigns WHERE id=?')
      .get(fixture.id) as { payload: string };
    const record = JSON.parse(row.payload);
    record.body.houseRules = { ...record.body.houseRules, revision: 2 };
    db.prepare('UPDATE campaigns SET payload=? WHERE id=?').run(
      JSON.stringify(record),
      fixture.id,
    );
    expect(() => readFastForwardBattleRules(fixture.id)).toThrow(
      /journal and record disagree/,
    );
  });

  it('refuses a snapshot campaign whose migration marker makes authority ambiguous', () => {
    const fixture = campaign();
    establishFastForwardCampaign(fixture);
    writeCampaignMigrationMarker(createLegacyMarker(fixture.id));
    expect(() => readFastForwardBattleRules(fixture.id)).toThrow(
      /blocked or ambiguous/,
    );
  });

  it('refuses a saved record that names another host', () => {
    const fixture = campaign();
    establishFastForwardCampaign(fixture);
    const db = getSQLiteService().getDatabase();
    const row = db
      .prepare('SELECT payload FROM campaigns WHERE id=?')
      .get(fixture.id) as { payload: string };
    db.prepare('UPDATE campaigns SET payload=? WHERE id=?').run(
      JSON.stringify({ ...JSON.parse(row.payload), instanceId: 'other-host' }),
      fixture.id,
    );
    expect(() => readFastForwardBattleRules(fixture.id)).toThrow(
      OrdinaryRulesRefused,
    );
  });

  it('refuses a solo campaign, which launches through its owner', () => {
    const fixture = campaign();
    establishFastForwardCampaign(fixture);
    const db = getSQLiteService().getDatabase();
    db.transaction(() =>
      bindNewSoloOwner(
        db,
        fixture.id,
        getOrCreateHostInstanceId(db),
        'snapshot',
      ),
    )();
    expect(() => readFastForwardBattleRules(fixture.id)).toThrow(
      /Solo campaigns/,
    );
  });

  it('refuses a shared campaign, which launches through its host', () => {
    const fixture = {
      ...campaign(),
      coopSession: { mode: 'host' as const, matchId: 'match-1' },
    };
    expect(() => establishFastForwardCampaign(fixture)).toThrow(
      /Shared campaigns/,
    );
  });
});
