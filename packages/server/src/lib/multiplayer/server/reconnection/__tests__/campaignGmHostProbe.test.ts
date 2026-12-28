/** Only the GM's seat stops a host change; a store without seats answers false. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { isDurableCampaignGmSeat } from '@/lib/multiplayer/server/reconnection/campaignGmHostProbe';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const CAMPAIGN_ID = 'campaign-gm-probe';
const MATCH_ID = 'match-gm-probe';
const GM_ID = 'pid_gm';
const PLAYER_ID = 'pid_player';
const NOW = '2026-09-03T00:00:00.000Z';

describe('isDurableCampaignGmSeat', () => {
  let dir: string;
  let store: DurableMatchStore;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'gm-probe-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'probe.db') }).initialize();
    store = new DurableMatchStore({ path: ':memory:' });
  });

  afterEach(async () => {
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function seat(participantId: string, kind: 'gm' | 'player'): void {
    bindCampaignSessionParticipant({
      campaignId: CAMPAIGN_ID,
      sessionId: MATCH_ID,
      participantId,
      seat: kind,
      boundAt: NOW,
    });
  }

  function ask(playerId: string): boolean {
    return isDurableCampaignGmSeat(store, {
      matchId: MATCH_ID,
      campaignId: CAMPAIGN_ID,
      playerId,
    });
  }

  it('answers true for the participant holding the gm seat', () => {
    seat(GM_ID, 'gm');
    expect(ask(GM_ID)).toBe(true);
  });

  it('answers false for a participant holding a player seat', () => {
    // The whole point of reading the seat rather than the host id: a
    // tactical player must never freeze host migration.
    seat(PLAYER_ID, 'player');
    expect(ask(PLAYER_ID)).toBe(false);
  });

  it('answers false for a participant with no row at all', () => {
    seat(GM_ID, 'gm');
    expect(ask('pid_stranger')).toBe(false);
  });

  it('answers false for a store lacking the participant capability', () => {
    // A store without the participant port: migration must keep its
    // pre-change behaviour there rather than fail closed or throw.
    expect(
      isDurableCampaignGmSeat({} as unknown as IMatchStore, {
        matchId: MATCH_ID,
        campaignId: CAMPAIGN_ID,
        playerId: GM_ID,
      }),
    ).toBe(false);
  });

  it('answers false when the capability database is not initialized', () => {
    seat(GM_ID, 'gm');
    resetSQLiteService();
    expect(ask(GM_ID)).toBe(false);
  });
});
