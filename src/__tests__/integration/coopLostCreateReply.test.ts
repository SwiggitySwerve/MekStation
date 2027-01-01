/**
 * A co-op room whose create reply was lost: the server has it open, and nothing
 * in the campaign says so. The page's own actions against the real save, create
 * and match routes, real SQLite and real signed tokens; only the network is cut.
 */
import type { NextApiHandler } from 'next';

import { createMocks, type Body, type RequestMethod } from 'node-mocks-http';

import type { IVaultIdentity } from '@/types/vault';

import { useTempCampaignDatabase } from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { bearerOf, mintIdentity } from '@/__tests__/api/holders.test-helpers';
import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { readHostedCoopMatch } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { mintCoopCredential } from '@/lib/campaign/coop/localSeatCredentialStore';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import {
  _resetDefaultMatchStore,
  getDefaultMatchStore,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import campaignHandler from '@/pages/api/campaigns/[id]';
import createHandler from '@/pages/api/multiplayer/matches';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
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

jest.mock('@/components/shared/Toast', () => ({
  ...jest.requireActual('@/components/shared/Toast'),
  toast: jest.fn(),
}));
jest.mock('@/lib/campaign/coop/localSeatCredentialStore', () => ({
  ...jest.requireActual('@/lib/campaign/coop/localSeatCredentialStore'),
  mintCoopCredential: jest.fn(),
}));

const MATCHES = '/api/multiplayer/matches';
const originalFetch = global.fetch;
const page = () => useCampaignPersistenceStore.getState();
const open = () => campaignStore().getState().campaign!;
const room = (id = open().id) => getCampaignHostRegistry().liveEntryFor(id);
const host = () => hostOpenCampaign('password').then(() => 'hosted', String);

let gm: IVaultIdentity;
let guest: IVaultIdentity;
/** Every request that left the page. */
let asked: string[];
/** Answers a request in the server's place, or changes what comes back. */
let network: (
  request: string,
  serve: () => Promise<Response>,
) => Promise<Response>;

async function serve(url: string, init?: RequestInit): Promise<Response> {
  const id = decodeURIComponent(url.split('/').pop()!);
  const handler = url.startsWith('/api/campaigns/')
    ? campaignHandler
    : url === MATCHES
      ? createHandler
      : matchHandler;
  const { req, res } = createMocks({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: url === MATCHES ? {} : { id },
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

const row = (id = open().id) => {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
};

/** The next sign-ins of this window are `identity`'s, each a new token. */
function signInAs(identity: IVaultIdentity): void {
  jest.mocked(mintCoopCredential).mockImplementation(async () => {
    const { wire } = await bearerOf(identity);
    return {
      wireToken: wire,
      token: decodeTokenFromWire(wire)!,
      displayName: identity.displayName,
    };
  });
}

function rename(name: string): void {
  void campaignStore().getState().updateCampaign({ name });
  page().markDirty();
}

async function newCampaign(name: string): Promise<string> {
  const id = campaignStore().getState().createCampaign(name, 'mercenary');
  useCampaignRosterStore.getState().initRoster(id);
  page().initializeCreatedCampaign(id);
  expect((await page().saveCampaign()).status).toBe('saved');
  return id;
}

/** The server opens the room, and its answer does not arrive. */
async function loseCreateReply(): Promise<string> {
  network = async (request, answer) => {
    const reply = await answer();
    if (request === `POST ${MATCHES}`) throw new TypeError('Failed to fetch');
    return reply;
  };
  expect(await host()).toMatch(/could not be opened for others/);
  network = (_request, answer) => answer();
  asked = [];
  expect(open().coopSession).toBeUndefined();
  return room()!.matchId;
}

/** What a reload leaves: the browser's storage, and stores that start again. */
async function reload(): Promise<void> {
  const { id } = open();
  resetCampaignStore();
  __resetCampaignPersistenceCoordinationForTests();
  page().reset();
  useCampaignRosterStore.getState().reset();
  expect(await page().loadCampaign(id)).toBe(true);
}

function expectBack(matchId: string): void {
  expect(open().coopSession).toMatchObject({
    mode: 'host',
    matchId,
    roomCode: room()!.roomCode,
  });
  expect(room()!.matchId).toBe(matchId);
  expect(row().body.coopSession).toMatchObject({ mode: 'host', matchId });
  expect(readHostedCoopMatch(matchId)).toBe(room()!.hostPlayerId);
  expect(asked.filter((one) => /^(POST|DELETE)/.test(one))).toEqual([]);
}

describe('a co-op room whose create reply was lost', () => {
  useTempCampaignDatabase('coop-lost-reply-');

  beforeAll(async () => {
    gm = await mintIdentity('GM');
    guest = await mintIdentity('Guest');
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
    asked = [];
    network = (_request, answer) => answer();
    global.fetch = ((url: string, init?: RequestInit) => {
      const request = `${init?.method ?? 'GET'} ${url}`;
      asked.push(request);
      return network(request, () => serve(url, init));
    }) as typeof fetch;
    signInAs(gm);
    await newCampaign('Ours');
  });

  afterEach(() => {
    page().reset();
    resetCampaignStore();
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    global.fetch = originalFetch;
  });

  it.each([
    ['in the same window', false],
    ['after a reload', true],
  ])('is entered by hosting again %s', async (_when, reloaded) => {
    const matchId = await loseCreateReply();
    if (reloaded) await reload();
    rename('Changed meanwhile');
    expect(await page().saveCampaign()).toMatchObject({
      status: 'error',
      refusal: { code: 'HOST_SESSION_REQUIRED' },
    });

    expect(await host()).toBe('hosted');

    expectBack(matchId);
    expect(row().body.name).toBe('Changed meanwhile');
    void campaignStore().getState().updateCampaign({ name: 'And saved again' });
    expect((await page().saveCampaign()).status).toBe('saved');
    expect(row().body.name).toBe('And saved again');
  });

  it('stays as it is for a player who only sits in it', async () => {
    const matchId = await loseCreateReply();
    const { playerId } = await bearerOf(guest);
    const { seats = [] } = await getDefaultMatchStore().getMatchMeta(matchId);
    const occupant = { playerId, displayName: 'Guest' };
    await getDefaultMatchStore().updateMatchMeta(matchId, {
      seats: seats.map((seat) =>
        seat.kind === 'human' ? { ...seat, occupant } : seat,
      ),
    });
    const before = row();
    rename('Not theirs to change');
    signInAs(guest);

    expect(await host()).toMatch(/only the host session that started it/);

    expect(row()).toEqual(before);
    expect(room()!.matchId).toBe(matchId);
    expect(open().coopSession).toBeUndefined();
    expect(page().dirty).toBe(true);
    expect(readHostedCoopMatch(matchId)).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });

  it.each([
    ['campaign', { coopCampaign: { campaignId: 'other' } }],
    ['room', { matchId: 'another-room' }],
  ] as const)(
    'is not entered when the server names another %s',
    async (_, change) => {
      const matchId = await loseCreateReply();
      network = async (request, answer) => {
        const reply = await answer();
        if (request !== `GET ${MATCHES}/${matchId}`) return reply;
        const body = (await reply.json()) as { meta: object };
        const meta = { ...body.meta, ...change };
        return { ...reply, ok: true, json: async () => ({ meta }) } as Response;
      };

      expect(await host()).toMatch(/only the host session that started it/);
      expect(open().coopSession).toBeUndefined();
      expect(asked.filter((one) => one.startsWith('PUT'))).toHaveLength(1);
    },
  );

  it('does not use a battle refusal as permission to attach a room', async () => {
    const matchId = await loseCreateReply();
    const before = row();
    network = async (request, answer) => {
      if (!request.startsWith('PUT ')) return answer();
      return {
        ok: false,
        status: 403,
        json: async () => ({
          kind: 'refused',
          code: 'UNIT_IN_BATTLE',
          reason: 'in-use',
          error: 'A unit is still in battle.',
          matchId,
        }),
      } as Response;
    };
    expect(await host()).toMatch(/still in battle/);
    expect(asked).toEqual([`PUT /api/campaigns/${open().id}`]);
    expect(row()).toEqual(before);
    expect(open().coopSession).toBeUndefined();
  });

  it('is hosted anew when it ended before the page could enter it', async () => {
    const matchId = await loseCreateReply();
    network = async (request, answer) => {
      if (request === `GET ${MATCHES}/${matchId}`)
        await getCampaignHostRegistry().endSession(matchId);
      return answer();
    };
    expect(await host()).toMatch(/could not be saved first/);
    expect(open().coopSession).toBeUndefined();

    expect(await host()).toBe('hosted');
    expect(room()!.matchId).not.toBe(matchId);
    expect(open().coopSession?.matchId).toBe(room()!.matchId);
  });

  it('stays open for the friend in it when the campaign cannot be saved', async () => {
    const matchId = await loseCreateReply();
    const entry = room()!;
    entry.syncSession.attachLiveParticipant(() => undefined, 'friend');
    let puts = 0;
    network = async (request, answer) => {
      if (request.startsWith('PUT') && (puts += 1) === 3)
        return {
          ok: false,
          status: 400,
          json: async () => ({}),
        } as Response;
      return answer();
    };

    expect(await host()).toMatch(/could not be saved with its new session/);

    expect(puts).toBe(3);
    expect(room()).toBe(entry);
    expect(entry.host.isClosed()).toBe(false);
    expect(asked.filter((one) => one.startsWith('DELETE'))).toEqual([]);
    network = (_request, answer) => answer();
    expect(await host()).toBe('hosted');
    expectBack(matchId);
  });

  it('keeps an unsaved change for a decision when the campaign moved on', async () => {
    const matchId = await loseCreateReply();
    const stored = row();
    const { wire } = await bearerOf(gm);
    const elsewhere = await serve(`/api/campaigns/${open().id}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${wire}` },
      body: JSON.stringify({
        envelope: {
          ...stored,
          version: stored.version + 1,
          body: { ...stored.body, name: 'From another window' },
        },
        baseVersion: stored.version,
      }),
    });
    expect(elsewhere.status).toBe(200);
    rename('Mine');

    expect(await host()).toMatch(/Check its save status/);

    expect(open().name).toBe('Mine');
    expect(page().saveState).toBe('conflict');
    expect(row().body.name).toBe('From another window');
    await page().resolveConflictTakeServer();
    expect(await host()).toBe('hosted');
    expectBack(matchId);
    expect(row().body.name).toBe('From another window');
  });

  it('takes no other campaign that is opened meanwhile', async () => {
    const matchId = await loseCreateReply();
    const { id } = open();
    const other = await newCampaign('Another');
    await page().loadCampaign(id);
    const before = [row(id), row(other)];
    asked = [];
    network = async (request, answer) => {
      if (request === `GET ${MATCHES}/${matchId}`)
        await page().loadCampaign(other);
      return answer();
    };

    expect(await host()).toMatch(/^Error/);

    expect(open()).toMatchObject({ id: other, name: 'Another' });
    expect(open().coopSession).toBeUndefined();
    expect([row(id), row(other)]).toEqual(before);
    expect(room(id)!.matchId).toBe(matchId);
    expect(asked.filter((one) => one.startsWith('DELETE'))).toEqual([]);
  });
});
