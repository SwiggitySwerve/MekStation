import path from 'node:path';

import {
  createJournalNativeMarker,
  createLegacyMarker,
} from '@/lib/campaign/authority/campaignAuthorityMigration';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { makeTempFolder } from '@/test-utils/tempFolders';

import {
  readCampaignMigrationMarker,
  writeCampaignMigrationMarker,
} from '../CampaignMigrationMarkerStore';

describe('CampaignMigrationMarkerStore', () => {
  let dbPath: string;

  beforeEach(() => {
    dbPath = path.join(makeTempFolder('campaign-marker-'), 'markers.db');
    resetSQLiteService();
    getSQLiteService({ path: dbPath }).initialize();
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('reads not_found for a campaign with no marker (implicit legacy)', () => {
    expect(readCampaignMigrationMarker('campaign-none')).toEqual({
      kind: 'not_found',
    });
  });

  it('round-trips a marker and upserts state changes in place', () => {
    const legacy = createLegacyMarker('campaign-marker');
    writeCampaignMigrationMarker(legacy);
    expect(readCampaignMigrationMarker('campaign-marker')).toEqual({
      kind: 'ok',
      marker: legacy,
    });

    const journal = {
      ...createJournalNativeMarker('campaign-marker'),
      firstJournalAuthorityCommandId: 'cmd-1',
    };
    writeCampaignMigrationMarker(journal);
    expect(readCampaignMigrationMarker('campaign-marker')).toEqual({
      kind: 'ok',
      marker: journal,
    });
  });

  it('surfaces corrupt payloads as the tagged variant, never a throw', () => {
    writeCampaignMigrationMarker(createLegacyMarker('campaign-corrupt'));
    getSQLiteService()
      .getDatabase()
      .prepare(
        'UPDATE campaign_authority_migration SET payload = ? WHERE campaign_id = ?',
      )
      .run('{not json', 'campaign-corrupt');

    expect(readCampaignMigrationMarker('campaign-corrupt')).toEqual({
      kind: 'corrupt',
      campaignId: 'campaign-corrupt',
    });
  });

  it('survives a service restart over the same database file', () => {
    const marker = createJournalNativeMarker('campaign-restart');
    writeCampaignMigrationMarker(marker);

    resetSQLiteService();
    getSQLiteService({ path: dbPath }).initialize();

    expect(readCampaignMigrationMarker('campaign-restart')).toEqual({
      kind: 'ok',
      marker,
    });
  });
});
