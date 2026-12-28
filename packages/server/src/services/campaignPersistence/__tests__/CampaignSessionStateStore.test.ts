import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { makeTempFolder } from '@/test-utils/tempFolders';

import {
  readCampaignSessionState,
  writeCampaignSessionActiveBranch,
  writeCampaignSessionReadinessRevision,
} from '../CampaignSessionStateStore';

const CAMPAIGN = 'camp-1';
const SESSION = 'match-1';

describe('campaign session restart state', () => {
  let dbPath: string;

  beforeEach(() => {
    dbPath = path.join(makeTempFolder('session-state-'), 'session.db');
    resetSQLiteService();
    getSQLiteService({ path: dbPath }).initialize();
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('starts a fresh session at revision 0 with no active branch', () => {
    getSQLiteService()
      .getDatabase()
      .prepare(
        `INSERT INTO campaign_session (campaign_id, session_id)
         VALUES (?, ?)`,
      )
      .run(CAMPAIGN, SESSION);

    expect(readCampaignSessionState(CAMPAIGN, SESSION)).toEqual({
      campaignId: CAMPAIGN,
      sessionId: SESSION,
      readinessRevision: 0,
      activeBranch: null,
    });
  });

  it.each([
    { first: 'branch', readinessRevision: 4, activeBranch: 'rewind-alpha' },
    { first: 'revision', readinessRevision: 7, activeBranch: 'rewind-beta' },
  ])(
    'keeps both fields across a restart when the $first is written first',
    ({ first, readinessRevision, activeBranch }) => {
      const seed = { campaignId: CAMPAIGN, sessionId: SESSION };
      const writes = [
        () => writeCampaignSessionActiveBranch({ ...seed, activeBranch }),
        () =>
          writeCampaignSessionReadinessRevision({
            ...seed,
            readinessRevision,
          }),
      ];
      if (first === 'revision') writes.reverse();
      for (const write of writes) write();

      resetSQLiteService();
      getSQLiteService({ path: dbPath }).initialize();

      expect(readCampaignSessionState(CAMPAIGN, SESSION)).toEqual({
        ...seed,
        readinessRevision,
        activeBranch,
      });
    },
  );
});
