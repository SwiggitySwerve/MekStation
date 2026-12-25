/** A co-op mission launched through its route, and the ways to settle it. */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import type { CoopBattle } from '@/lib/campaign/coop/coopBattles';
import type { IGameEvent } from '@/types/gameplay';

import { coopBattlesSchema } from '@/lib/campaign/coop/coopBattles';
import listHandler from '@/pages/api/multiplayer/matches/[id]/battles';
import settleHandler from '@/pages/api/multiplayer/matches/[id]/settle';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';

import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
} from '../MatchHostRegistry';
import { settleCoopBattle } from '../settleCoopBattle';
import {
  MissionReplySchema,
  type openRouteFixture,
  post,
} from './coopMissionCreate.harness';

export type Fixture = Awaited<ReturnType<typeof openRouteFixture>>;

export async function launch(
  fixture: Fixture,
  config: object = {},
): Promise<string> {
  const { request, host } = fixture;
  const launched = await post(
    { ...request, config: { ...request.config, ...config } },
    host,
  );
  assert.equal(launched.status, 201, JSON.stringify(launched.body));
  return MissionReplySchema.parse(launched.body).matchId;
}

/** Settles the battle and waits for its end. */
export async function settle(
  { store }: Fixture,
  matchId: string,
): Promise<void> {
  const meta = await store.getMatchMeta(matchId);
  const { finished } = await settleCoopBattle(
    getMatchHostRegistry(),
    store,
    meta,
  );
  await finished;
}

async function call(
  handler: typeof settleHandler,
  method: 'GET' | 'POST',
  id: string,
  { wireToken }: { readonly wireToken: string },
): Promise<{ readonly status: number; readonly body: unknown }> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: { id },
    headers: { host: '127.0.0.1:3600', authorization: `Bearer ${wireToken}` },
  });
  await handler(req, res);
  return { status: res.statusCode, body: res._getJSONData() as unknown };
}

export const askToSettle = (
  matchId: string,
  who: { readonly wireToken: string },
): ReturnType<typeof call> => call(settleHandler, 'POST', matchId, who);

/** The mission's battle as the session's members see it; undefined once counted. */
export async function listedBattle(
  fixture: Fixture,
  who: { readonly wireToken: string } = fixture.guest,
): Promise<CoopBattle | undefined> {
  const { body } = await call(listHandler, 'GET', fixture.entry.matchId, who);
  return coopBattlesSchema.parse(body).battles[0];
}

/** What a stop and a new start of the server leave of its memory. */
export async function restart(fixture: Fixture): Promise<void> {
  _resetMatchHostRegistry();
  _resetCampaignHostRegistry();
  await bootstrapMultiplayerServer();
  assert.ok(await getCampaignHostRegistry().getOrCreate(fixture.entry.matchId));
}

export function campaignBody(fixture: Fixture) {
  const stored = readCampaign(fixture.entry.campaignId);
  assert.ok(stored.kind === 'ok');
  return stored.record.body;
}

/** Events without what no two fights share: their ids and times. */
export const facts = (events: readonly IGameEvent[]): unknown =>
  events.map(({ id: _id, timestamp: _timestamp, ...event }) =>
    JSON.parse(JSON.stringify(event)),
  );
