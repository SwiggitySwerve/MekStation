import { TACTICAL_SEAT_LIMIT } from '@/lib/events/storeCapabilityPorts';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  activeCampaignSessionMembership,
  bindCampaignSessionParticipant,
  listActiveCampaignSessionParticipants,
  revokeCampaignSessionParticipant,
} from '../CampaignSessionParticipantStore';

const CAMPAIGN = 'campaign-seats';
const SESSION = 'session-1';
const NOW = '3025-01-01T00:00:00.000Z';

function bind(participantId: string, seat: 'gm' | 'player' = 'player') {
  return bindCampaignSessionParticipant({
    campaignId: CAMPAIGN,
    sessionId: SESSION,
    participantId,
    seat,
    boundAt: NOW,
  });
}

function revoke(participantId: string) {
  return revokeCampaignSessionParticipant({
    campaignId: CAMPAIGN,
    sessionId: SESSION,
    participantId,
    revokedAt: NOW,
  });
}

beforeEach(() => {
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
});

afterEach(() => {
  resetSQLiteService();
});

describe('campaign session seats', () => {
  it('binds a gm and two tactical players', () => {
    expect(bind('pid_gm', 'gm').kind).toBe('bound');
    expect(bind('pid_p1').kind).toBe('bound');
    expect(bind('pid_p2').kind).toBe('bound');

    expect(
      listActiveCampaignSessionParticipants(CAMPAIGN, SESSION).map(
        (m) => m.participantId,
      ),
    ).toEqual(['pid_gm', 'pid_p1', 'pid_p2']);
  });

  it('refuses a second active gm', () => {
    bind('pid_gm', 'gm');

    expect(bind('pid_usurper', 'gm')).toEqual({ kind: 'gm-seat-taken' });
    expect(
      listActiveCampaignSessionParticipants(CAMPAIGN, SESSION),
    ).toHaveLength(1);
  });

  it('refuses a third tactical player', () => {
    bind('pid_p1');
    bind('pid_p2');

    expect(bind('pid_p3')).toEqual({
      kind: 'tactical-seats-full',
      limit: TACTICAL_SEAT_LIMIT,
    });
  });

  it('treats a rejoin by an active member as already bound, not an error', () => {
    const first = bind('pid_p1');
    expect(first.kind).toBe('bound');

    const again = bind('pid_p1');
    expect(again.kind).toBe('already-bound');
    expect(
      listActiveCampaignSessionParticipants(CAMPAIGN, SESSION),
    ).toHaveLength(1);
  });

  it('frees the gm seat on revocation without losing the history', () => {
    bind('pid_gm', 'gm');

    expect(revoke('pid_gm')).toBe(true);

    expect(bind('pid_gm2', 'gm').kind).toBe('bound');
    const rows = getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT participant_id, revoked_at FROM campaign_session_participant
         WHERE campaign_id = ? AND session_id = ? ORDER BY participant_id`,
      )
      .all(CAMPAIGN, SESSION) as {
      participant_id: string;
      revoked_at: string | null;
    }[];
    expect(rows).toEqual([
      { participant_id: 'pid_gm', revoked_at: NOW },
      { participant_id: 'pid_gm2', revoked_at: null },
    ]);
  });

  it('reports a revoked participant as absent and does not readmit them', () => {
    bind('pid_p1');
    expect(
      activeCampaignSessionMembership(CAMPAIGN, SESSION, 'pid_p1'),
    ).not.toBeNull();

    revoke('pid_p1');

    // A caller asking "may this socket attach?" must not be able to read
    // a revoked row as a live membership.
    expect(
      activeCampaignSessionMembership(CAMPAIGN, SESSION, 'pid_p1'),
    ).toBeNull();
    // Silently reinstating them would make revocation last exactly until
    // they tried again.
    expect(bind('pid_p1')).toEqual({ kind: 'revoked' });
    expect(
      activeCampaignSessionMembership(CAMPAIGN, SESSION, 'pid_p1'),
    ).toBeNull();
  });

  it('reports a second revocation as a no-op rather than a success', () => {
    bind('pid_p1');

    expect(revoke('pid_p1')).toBe(true);
    expect(revoke('pid_p1')).toBe(false);
  });

  it('keeps seats separate per session', () => {
    bind('pid_p1');
    bind('pid_p2');

    expect(
      bindCampaignSessionParticipant({
        campaignId: CAMPAIGN,
        sessionId: 'session-2',
        participantId: 'pid_p3',
        seat: 'player',
        boundAt: NOW,
      }).kind,
    ).toBe('bound');
  });
});
