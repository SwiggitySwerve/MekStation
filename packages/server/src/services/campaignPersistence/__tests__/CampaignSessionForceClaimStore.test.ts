import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { makeTempFolder } from '@/test-utils/tempFolders';

import {
  claimCampaignSessionForce,
  readCampaignSessionForceHolder,
} from '../CampaignSessionForceClaimStore';

const BASE = {
  campaignId: 'camp-1',
  sessionId: 'match-1',
  missionId: 'mission-1',
  forceId: 'force-a',
};

describe('campaign session force claims', () => {
  let dbPath: string;

  beforeEach(() => {
    dbPath = path.join(makeTempFolder('force-claim-'), 'claims.db');
    resetSQLiteService();
    getSQLiteService({ path: dbPath }).initialize();
  });

  afterEach(() => {
    resetSQLiteService();
  });

  const claim = (
    participantId: string,
    over: { forceId?: string; missionId?: string } = {},
  ) =>
    claimCampaignSessionForce({
      ...BASE,
      ...over,
      participantId,
      claimedAt: '2026-08-26T00:00:00.000Z',
    });

  it('gives the force to the first claimant', () => {
    expect(claim('pid_p1')).toEqual({ kind: 'claimed' });
    expect(readCampaignSessionForceHolder(BASE)).toBe('pid_p1');
  });

  it('refuses a second participant and names who holds it', () => {
    claim('pid_p1');

    expect(claim('pid_p2')).toEqual({
      kind: 'held-by-other',
      participantId: 'pid_p1',
    });
    // The refusal must not quietly reassign the force.
    expect(readCampaignSessionForceHolder(BASE)).toBe('pid_p1');
  });

  it('lets the holder re-send their own claim', () => {
    claim('pid_p1');

    expect(claim('pid_p1')).toEqual({ kind: 'already-held' });
  });

  it('does not confuse two forces or two missions', () => {
    claim('pid_p1');

    expect(claim('pid_p2', { forceId: 'force-b' })).toEqual({
      kind: 'claimed',
    });
    expect(claim('pid_p2', { missionId: 'mission-2' })).toEqual({
      kind: 'claimed',
    });
  });

  it('survives a process restart', () => {
    claim('pid_p1');

    resetSQLiteService();
    getSQLiteService({ path: dbPath }).initialize();

    expect(readCampaignSessionForceHolder(BASE)).toBe('pid_p1');
    expect(claim('pid_p2')).toEqual({
      kind: 'held-by-other',
      participantId: 'pid_p1',
    });
  });
});
