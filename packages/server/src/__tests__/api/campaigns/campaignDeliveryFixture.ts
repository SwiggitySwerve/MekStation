import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';
import { EventEmitter } from 'node:events';

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  CAMPAIGN_WRITE_DIGEST_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  campaignWriteDigest,
} from '@/lib/campaign/persistence/campaignDelivery';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import item from '@/pages/api/campaigns/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  bearerOf,
  disjointCampaign,
  envelopeOf,
  mintIdentity,
} from './campaignJournalEffectsFixture';

export const id = 'source-delivery';
export const writeId = '2bad3675-7252-4751-8000-adcd6de80817';
export const tagged = { [CAMPAIGN_WRITE_ID_HEADER]: writeId };

export function useDeliveryDatabase(): void {
  beforeEach(() => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    _resetCampaignHostRegistry();
    resetSQLiteService();
  });
}

export const create = () => ({
  envelope: envelopeOf(disjointCampaign(id), 1),
  baseVersion: 0,
});

export function next(record: SerializedCampaign) {
  return {
    envelope: { ...record, version: record.version + 1 },
    baseVersion: record.version,
  };
}

export function proof(body: Body) {
  return {
    ...tagged,
    [CAMPAIGN_WRITE_DIGEST_HEADER]: campaignWriteDigest(JSON.stringify(body)),
  };
}

export async function requestItem(
  body?: Body,
  headers: Record<string, string> = {},
  route: typeof item = item,
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>(
    {
      method: body ? 'PUT' : 'GET',
      query: { id },
      body,
      headers,
    },
    { eventEmitter: EventEmitter },
  );
  await route(req, res);
  return res;
}

export function savedRecord(
  res: Awaited<ReturnType<typeof requestItem>>,
): SerializedCampaign {
  expect(res.statusCode).toBe(200);
  return res._getJSONData() as SerializedCampaign;
}

export async function seed(): Promise<SerializedCampaign> {
  const result = await requestItem(create(), tagged);
  return savedRecord(result);
}

export async function startHost(record: SerializedCampaign) {
  const host = await bearerOf(await mintIdentity('delivery-host'));
  await getCampaignHostRegistry().register('match-source-delivery', {
    campaignId: id,
    hostPlayerId: host.playerId,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(record),
  });
  return { authorization: 'Bearer ' + host.wire };
}
