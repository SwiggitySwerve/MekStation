/**
 * The activity feed a viewer is allowed to read (umbrella task 8.3).
 *
 * Real SQLite, because the point of the route is that the feed comes
 * back from durable facts; a mocked read would prove only that the
 * handler forwards arguments.
 *
 * The rows that matter are the refusals: a request that cannot name a
 * participant, and a participant this session never bound, must not be
 * answered with the shared campaign-scoped feed.
 */

import type { NextApiRequest } from 'next';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import { mockReqRes } from '@/__tests__/api/nextApiMocks';
import handler from '@/api-routes/campaignActivityRoute';
import { appendCampaignEvent } from '@/lib/campaign/sync/__tests__/appendCampaignEvent.test-helpers';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

const CAMPAIGN_ID = 'campaign-activity-route';
const SESSION_ID = 'match-activity-route';

/** A request with this query and a response that records what the handler wrote. */
function request(query: NextApiRequest['query'], method = 'GET') {
  return mockReqRes({ method, query });
}

describe('GET /api/campaigns/:id/activity', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'campaign-activity-route-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'activity.db') }).initialize();
    bindCampaignSessionParticipant({
      campaignId: CAMPAIGN_ID,
      sessionId: SESSION_ID,
      participantId: 'gm-1',
      seat: 'gm',
      boundAt: '3025-03-01T00:00:00.000Z',
    });
    const store = new JournalCampaignEventStore(
      new SQLiteEventJournal<ICampaignJournalEnvelope>(
        getSQLiteService().getDatabase(),
        () => new Date().toISOString(),
      ),
    );
    await appendCampaignEvent(store, CAMPAIGN_ID, {
      sequence: 0,
      campaignId: CAMPAIGN_ID,
      ts: '3025-03-02T00:00:00.000Z',
      authorPlayerId: 'gm-1',
      scope: 'campaign',
      type: 'PilotHired',
      payload: { pilot: { pilotId: 'p-1', name: 'Rook' }, cost: 5_000 },
    } as ICampaignEvent);
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true });
  });

  it('returns the resolved seat and the viewer feed', async () => {
    const { req, res, result } = request({
      id: CAMPAIGN_ID,
      sessionId: SESSION_ID,
      participantId: 'gm-1',
    });

    await handler(req, res);

    expect(result.statusCode).toBe(200);
    expect(result.body).toMatchObject({ kind: 'activity', viewerSeat: 'gm' });
    const body = result.body as { entries: readonly { message: string }[] };
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0].message).toContain('Rook');
  });

  it('refuses a participant this session never bound', async () => {
    const { req, res, result } = request({
      id: CAMPAIGN_ID,
      sessionId: SESSION_ID,
      participantId: 'stranger',
    });

    await handler(req, res);

    expect(result.statusCode).toBe(403);
    expect(result.body).toEqual({
      error: expect.stringMatching(/^Only the players .* read its shared log/),
    });
  });

  it('will not answer a request that names no participant', async () => {
    const { req, res, result } = request({
      id: CAMPAIGN_ID,
      sessionId: SESSION_ID,
    });

    await handler(req, res);

    expect(result.statusCode).toBe(400);
  });

  it('rejects a write verb on a read-only surface', async () => {
    const { req, res, result } = request(
      { id: CAMPAIGN_ID, sessionId: SESSION_ID, participantId: 'gm-1' },
      'POST',
    );

    await handler(req, res);

    expect(result.statusCode).toBe(405);
    expect(result.headers.Allow).toEqual(['GET']);
  });
});
