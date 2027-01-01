/**
 * A new co-op room whose campaign refused to name it, or never answered. The
 * page's own actions against the real save, create and match routes, real
 * SQLite and real signed tokens; only the network is changed.
 */
import type { NextApiHandler } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { IVaultIdentity } from '@/types/vault';

import { useTempCampaignDatabase } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { bearerOf, mintIdentity } from '@/__tests__/api/holders.test-helpers';
import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  registerCampaignSyncTransport,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { COOP_ROOM_IN_USE } from '@/lib/campaign/coop/coopParticipants';
import { mintCoopCredential } from '@/lib/campaign/coop/localSeatCredentialStore';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
  type ICampaignHostRegistryEntry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { _resetDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import campaignHandler from '@/pages/api/campaigns/[id]';
import createHandler from '@/pages/api/multiplayer/matches';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { hostOpenCampaign } from '@/stores/campaign/coopSessionActions';
import {
  __resetCampaignPersistenceCoordinationForTests,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

jest.mock('@/lib/campaign/coop/localSeatCredentialStore', () => ({
  ...jest.requireActual('@/lib/campaign/coop/localSeatCredentialStore'),
  mintCoopCredential: jest.fn(),
}));

const MATCHES = '/api/multiplayer/matches';
const originalFetch = global.fetch;
const page = () => useCampaignPersistenceStore.getState();
const host = () => hostOpenCampaign('password').then(() => 'hosted', String);

let gm: IVaultIdentity;
let campaignId: string;
/** The room of this test, once the page saves its campaign with it. */
let room: ICampaignHostRegistryEntry;
/** What happens to the save that names the room, in the server's place. */
let attach: (save: () => Promise<Response>) => Promise<Response>;
/** Nothing about the campaign reaches the page any more. */
let cut: boolean;

const refused = async (): Promise<Response> =>
  ({ ok: false, status: 400, json: async () => ({}) }) as Response;

async function serve(url: string, init?: RequestInit): Promise<Response> {
  const handler = url.startsWith('/api/campaigns/')
    ? campaignHandler
    : url === MATCHES
      ? createHandler
      : matchHandler;
  const { req, res } = createMocks({
    method: (init?.method ?? 'GET') as RequestMethod,
    query:
      url === MATCHES ? {} : { id: decodeURIComponent(url.split('/').pop()!) },
    headers: {
      host: 'test.local',
      ...Object.fromEntries(new Headers(init?.headers)),
    },
    body: init?.body ? (JSON.parse(String(init.body)) as Body) : undefined,
  });
  await (handler as NextApiHandler)(req as never, res as never);
  const status = res._getStatusCode();
  const text = res._getData() as string;
  return {
    ok: status < 300,
    status,
    headers: new Headers(res._getHeaders() as Record<string, string>),
    json: async () => JSON.parse(text) as unknown,
  } as Response;
}

const ended = () => getCampaignHostRegistry().hasEnded(room.matchId);

describe('a new co-op room that its campaign does not name', () => {
  useTempCampaignDatabase('coop-room-in-use-');

  beforeAll(async () => {
    gm = await mintIdentity('GM');
  });

  beforeEach(async () => {
    _resetDefaultMatchStore();
    _resetCampaignHostRegistry();
    _resetRateLimitBucketsForTests();
    resetCampaignStore();
    __resetCampaignPersistenceCoordinationForTests();
    page().reset();
    useCampaignRosterStore.getState().reset();
    localStorage.clear();
    sessionStorage.clear();
    cut = false;
    global.fetch = (async (url: string, init?: RequestInit) => {
      if (cut && url.startsWith('/api/campaigns/'))
        throw new TypeError('Failed to fetch');
      const live = getCampaignHostRegistry().liveEntryFor(campaignId);
      if (init?.method !== 'PUT' || !live) return serve(url, init);
      room = live;
      return attach(() => serve(url, init));
    }) as typeof fetch;
    jest.mocked(mintCoopCredential).mockImplementation(async () => {
      const { wire } = await bearerOf(gm);
      return {
        wireToken: wire,
        token: decodeTokenFromWire(wire)!,
        displayName: gm.displayName,
      };
    });
    campaignId = campaignStore().getState().createCampaign('Ours', 'mercenary');
    useCampaignRosterStore.getState().initRoster(campaignId);
    page().initializeCreatedCampaign(campaignId);
    expect((await page().saveCampaign()).status).toBe('saved');
  });

  afterEach(() => {
    page().reset();
    resetCampaignStore();
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    global.fetch = originalFetch;
  });

  it('stays open for a guest who joined it meanwhile', async () => {
    attach = () => {
      bindCampaignSessionParticipant({
        campaignId,
        sessionId: room.matchId,
        participantId: 'guest',
        seat: 'player',
        boundAt: '2026-12-31T00:00:00.000Z',
      });
      return refused();
    };

    expect(await host()).toContain(COOP_ROOM_IN_USE);
    expect(await ended()).toBe(false);
    expect(room.host.isClosed()).toBe(false);
  });

  it('stays open for another window that is connected to it', async () => {
    attach = () => {
      room.connect();
      return refused();
    };

    expect(await host()).toContain(COOP_ROOM_IN_USE);
    expect(await ended()).toBe(false);
  });

  it('stays open when the save was stored and the page cannot find out', async () => {
    attach = async (save) => {
      await save();
      cut = true;
      throw new TypeError('Failed to fetch');
    };

    expect(await host()).toContain(COOP_ROOM_IN_USE);
    expect(await ended()).toBe(false);
    expect(readCampaign(campaignId)).toMatchObject({
      record: { body: { coopSession: { matchId: room.matchId } } },
    });
  });

  it('is not hosted when a later version has already taken it off again', async () => {
    attach = async (save) => {
      await save();
      await getCampaignHostRegistry().endSession(room.matchId);
      const stored = readCampaign(campaignId);
      if (stored.kind !== 'ok') throw new Error(stored.kind);
      const { record } = stored;
      const later = await serve(`/api/campaigns/${campaignId}`, {
        method: 'PUT',
        body: JSON.stringify({
          baseVersion: record.version,
          envelope: {
            ...record,
            version: record.version + 1,
            body: { ...record.body, coopSession: undefined },
          },
        }),
      });
      expect(later.status).toBe(200);
      throw new TypeError('Failed to fetch');
    };

    expect(await host()).toMatch(/could not be saved with its new session/);
    expect(campaignStore().getState().campaign?.coopSession).toBeUndefined();
  });

  it("ends when only this window's own page had connected to it", async () => {
    let release = (): void => undefined;
    attach = () => {
      const leave = room.connect();
      // The server hears of a closed connection a little later.
      release = registerCampaignSyncTransport({
        matchId: room.matchId,
        close: () => void setTimeout(leave, 50),
      } as ICampaignSyncTransport);
      return refused();
    };

    expect(await host()).toMatch(/could not be saved with its new session/);
    release();
    expect(await ended()).toBe(true);
    attach = (save) => save();
    expect(await host()).toBe('hosted');
  });
});
