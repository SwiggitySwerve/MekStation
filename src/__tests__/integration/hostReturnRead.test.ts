import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';

/**
 * A host in a live room edits on while a save waits for its answer, and reads
 * the campaign again before that comes. The page knows its own save in the row
 * of the real route and SQLite. Other campaigns and rows: hostReturnReads.
 */
import {
  bearerOf,
  mintIdentity,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  rememberHostedCoopMatch,
  storeCoopCampaignToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  CAMPAIGN_CHANGES_HEADER,
  CAMPAIGN_WRITE_ID_HEADER,
  CAMPAIGN_WRITE_VERSION_HEADER,
} from '@/lib/campaign/persistence/campaignDelivery';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import campaignHandler from '@/pages/api/campaigns/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  openWindow,
  reply,
} from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));

const matchId = 'return-read';
const roomCode = 'ABC234';

async function route(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const [, id] = /^\/api\/campaigns\/([^/?]+)$/.exec(String(input)) ?? [];
  if (!id) return reply(404, {});
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: { id: decodeURIComponent(id) },
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  });
  await campaignHandler(req, res);
  return reply(
    res._getStatusCode(),
    res._getJSONData(),
    res._getHeaders() as Record<string, string>,
  );
}

useTempCampaignDatabase('return-read-');

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  jest.spyOn(global, 'fetch').mockImplementation(route);
});

afterEach(() => {
  _resetCampaignHostRegistry();
  jest.restoreAllMocks();
});

function row(id: string) {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
}

async function savedCampaign(
  name: string,
  options?: { coopSession: ReturnType<typeof createHostCoopSession> },
) {
  const w = openWindow();
  const id = w.campaign.getState().createCampaign(name, 'davion', {}, options);
  w.roster.getState().initRoster(id);
  expect((await w.save()).status).toBe('saved');
  return { id, w };
}

it.each(['opened again', 'read again in place', 'reloaded'])(
  'keeps the later edits on its own save: %s',
  async (way) => {
    const other = await savedCampaign('Other');
    other.w.close();
    const { id, w: host } = await savedCampaign('Host', {
      coopSession: createHostCoopSession(roomCode, matchId),
    });
    const { playerId, wire } = await bearerOf(await mintIdentity('the-host'));
    storeCoopCampaignToken({
      matchId,
      playerId,
      wireToken: wire,
      displayName: 'Host',
    });
    rememberHostedCoopMatch(matchId, playerId);
    await getCampaignHostRegistry().register(matchId, {
      campaignId: id,
      hostPlayerId: playerId,
      roomCode,
      state: authoritativeStateFromSerializedCampaign(row(id)),
    });

    const edit = (description: string, missionCount: number) => {
      host.campaign.setState((s) => ({
        campaign: { ...s.campaign!, description },
      }));
      host.roster.setState({ missionCount });
      host.persistence.getState().markDirty();
    };
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    let store!: () => void;
    const stored = new Promise<void>((resolve) => (store = resolve));
    const reads: Response[] = [];
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      const response = await route(input, init);
      if (init?.method === 'PUT' && row(id).version === 2) {
        store();
        await answered;
      } else if (String(input).endsWith(`/${encodeURIComponent(id)}`))
        reads.push(response);
      return response;
    });
    edit('Sent', 1);
    const saving = host.save();
    await stored;
    edit('Later', 2);
    host.toast.mockClear();

    let w = host;
    if (way === 'opened again') await host.open(other.id);
    if (way === 'reloaded') {
      host.close();
      w = openWindow();
    }
    await w.open(id);
    expect(reads[0].headers.get(CAMPAIGN_CHANGES_HEADER)).toBe('1');
    expect(reads[0].headers.get(CAMPAIGN_WRITE_ID_HEADER)).toBeTruthy();
    expect(reads[0].headers.get(CAMPAIGN_WRITE_VERSION_HEADER)).toBe('2');
    const kept = () => {
      expect(w.campaign.getState().campaign?.description).toBe('Later');
      expect(w.roster.getState().missionCount).toBe(2);
      expect(w.persistence.getState()).toMatchObject({
        dirty: true,
        baseVersion: 2,
      });
      expect(w.toast).not.toHaveBeenCalled();
    };
    kept();
    answer();
    await saving;
    kept();
    expect(row(id).body.description).toBe('Sent');

    jest.mocked(global.fetch).mockImplementation(route);
    expect((await w.save()).status).toBe('saved');
    expect(row(id)).toMatchObject({
      version: 3,
      body: { description: 'Later', rosterProjection: { missionCount: 2 } },
    });
    w.close();
  },
  30_000,
);
