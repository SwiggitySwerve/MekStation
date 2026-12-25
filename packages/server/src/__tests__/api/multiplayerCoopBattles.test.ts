/**
 * `GET /api/multiplayer/matches/:id/battles`: what the members of a co-op
 * session are told about a launched battle the campaign does not count yet.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { settleCoopMission } from '@/lib/multiplayer/server/coopBattleSettlement';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import handler from '@/pages/api/multiplayer/matches/[id]/battles';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  MissionReplySchema,
  openRouteFixture,
  post,
} from '../../lib/multiplayer/server/__tests__/coopMissionCreate.harness';

jest.mock('@/lib/multiplayer/server/coopBattleSettlement', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/coopBattleSettlement')
  >('@/lib/multiplayer/server/coopBattleSettlement');
  return {
    ...actual,
    settleCoopMission: jest.fn(actual.settleCoopMission),
  };
});

let fixture: Awaited<ReturnType<typeof openRouteFixture>>;
let matchId: string;

beforeEach(async () => {
  fixture = await openRouteFixture();
  const launched = await post(
    {
      ...fixture.request,
      config: { ...fixture.request.config, scenarioId: 'scenario-1' },
    },
    fixture.host,
  );
  assert.equal(launched.status, 201, JSON.stringify(launched.body));
  matchId = MissionReplySchema.parse(launched.body).matchId;
});
afterEach(async () => {
  await fixture.close();
});

async function list(
  identity?: { readonly wireToken: string },
  id = fixture.entry.matchId,
): Promise<{ readonly status: number; readonly body: unknown }> {
  _resetRateLimitBucketsForTests();
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'GET',
    query: { id },
    headers: {
      host: '127.0.0.1:3600',
      ...(identity ? { authorization: `Bearer ${identity.wireToken}` } : {}),
    },
  });
  await handler(req, res);
  return { status: res.statusCode, body: res._getJSONData() };
}

async function concede(): Promise<void> {
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: fixture.host.playerId,
      intentId: 'finish',
      intent: { kind: 'Concede', side: GameSide.Player },
    },
    'host-connection',
    fixture.host.playerId,
  );
}

const battle = (state: string, more: object = {}) => ({
  status: 200,
  body: {
    battles: [
      {
        matchId,
        missionId: 'mission-1',
        scenarioId: 'scenario-1',
        state,
        ...more,
      },
    ],
  },
});

it('tells the host and the players of a running battle, and nobody else', async () => {
  const running = battle('fighting', { settlement: { state: 'open' } });
  expect(await list(fixture.host)).toEqual(running);
  expect(await list(fixture.guest)).toEqual(running);
  expect((await list()).status).toBe(401);
  expect((await list(fixture.host, 'no-such-session')).status).toBe(404);
});

it('says a result is pending until the campaign counts it, then lists nothing', async () => {
  jest.mocked(settleCoopMission).mockResolvedValue(false);
  await concede();
  expect(await list(fixture.guest)).toEqual(battle('result-pending'));

  jest.mocked(settleCoopMission).mockReset();
  jest
    .mocked(settleCoopMission)
    .mockImplementation(
      jest.requireActual<
        typeof import('@/lib/multiplayer/server/coopBattleSettlement')
      >('@/lib/multiplayer/server/coopBattleSettlement').settleCoopMission,
    );
  // Asking is enough: the server puts the result on the campaign itself.
  expect(await list(fixture.host)).toEqual({
    status: 200,
    body: { battles: [] },
  });
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  expect(stored.record.body.processedBattleIds).toEqual([matchId]);
});

it('names a battle that was closed without an ending', async () => {
  await getMatchHostRegistry().closeMatch(matchId);
  expect(await list(fixture.host)).toEqual({
    status: 200,
    body: {
      battles: [{ matchId, missionId: 'mission-1', state: 'no-result' }],
    },
  });
});
