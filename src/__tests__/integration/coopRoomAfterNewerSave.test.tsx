import type { NextApiRequest, NextApiResponse } from 'next';

import { fireEvent, getConfig, render, screen } from '@testing-library/react';
import { createMocks, type RequestMethod } from 'node-mocks-http';

/**
 * Another device changes a new co-op campaign before the answer to its first
 * save arrives, and the room then opens. The page posts the state it had before
 * that change. The room must run on what is saved: its log is the authority and
 * the posted state only seeds an empty one. The page, both routes, the host
 * registry and SQLite are real.
 */
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';

import {
  bearerOf,
  intentOf,
  mintIdentity,
  replayed,
  storedRow,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { COOP_ROOM_IN_USE } from '@/lib/campaign/coop/coopParticipants';
import { mintCoopCredential } from '@/lib/campaign/coop/localSeatCredentialStore';
import { CAMPAIGN_WRITE_ID_HEADER } from '@/lib/campaign/persistence/campaignDelivery';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { _resetDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { CampaignCoopEntryPanel } from '@/pages-modules/gameplay/campaigns/CampaignCoopEntryPanel';
import campaignHandler from '@/pages/api/campaigns/[id]';
import matchesHandler from '@/pages/api/multiplayer/matches';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { protectIdentity } from '@/stores/__tests__/identity.test-helpers';
import { openWindow } from '@/stores/campaign/__tests__/campaignWindows.test-helpers';
import { readSavedCampaignAgain } from '@/stores/campaign/campaignWindowSync';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';

const mockPush = jest.fn();
jest.mock('next/router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/components/shared/Toast', () => ({ toast: jest.fn() }));
jest.mock('@/lib/campaign/coop/localSeatCredentialStore', () => ({
  ...jest.requireActual('@/lib/campaign/coop/localSeatCredentialStore'),
  mintCoopCredential: jest.fn(),
}));

/** The real route for a request of the page. */
async function route(url: string, init: RequestInit = {}): Promise<Response> {
  const [, kind, id] =
    /^\/api\/(campaigns|multiplayer\/matches)\/([^/?]+)$/.exec(url) ?? [];
  const handler =
    kind === 'campaigns' ? campaignHandler : id ? matchHandler : matchesHandler;
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init.method ?? 'GET') as RequestMethod,
    query: id ? { id: decodeURIComponent(id) } : {},
    headers: {
      host: 'test.local',
      ...Object.fromEntries(new Headers(init.headers)),
    },
    body: init.body ? JSON.parse(String(init.body)) : undefined,
  });
  await handler(req, res);
  const status = res._getStatusCode();
  const body: unknown = res._getJSONData();
  return {
    ok: status < 300,
    status,
    json: async () => body,
    headers: new Headers(res._getHeaders() as Record<string, string>),
  } as Response;
}

function stored(id: string): SerializedCampaign {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
}

/** Another device saves a change to the campaign as stored. */
async function changeElsewhere(
  id: string,
  change: (body: SerializedCampaignBody) => Partial<SerializedCampaignBody>,
  headers?: Record<string, string>,
): Promise<void> {
  const record = stored(id);
  const answer = await route(`/api/campaigns/${id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      baseVersion: record.version,
      envelope: {
        ...record,
        version: record.version + 1,
        originDeviceId: 'other-device',
        body: { ...record.body, ...change(record.body) },
      },
    }),
  });
  expect(answer.status).toBe(200);
}

/** Another device adds 1000 C-bills of income. */
const earnElsewhere = (id: string) =>
  changeElsewhere(id, ({ finances, currentDate }) => ({
    finances: {
      ...finances,
      balance: finances.balance + 1000,
      transactions: [
        ...finances.transactions,
        {
          id: 'income-elsewhere',
          type: 'income',
          amount: 1000,
          date: currentDate,
          description: 'Income',
        },
      ],
    } as SerializedCampaignBody['finances'],
  }));

const renameElsewhere = (id: string) =>
  changeElsewhere(id, () => ({ name: 'Iron Wolves' }));

useTempCampaignDatabase('coop-room-newer-');

beforeEach(() => {
  localStorage.clear();
  protectIdentity();
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  _resetDefaultMatchStore();
  _resetRateLimitBucketsForTests();
});

afterEach(() => {
  _resetCampaignHostRegistry();
  _resetDefaultMatchStore();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

async function signIn(): Promise<void> {
  const host = await bearerOf(await mintIdentity('host'));
  jest.mocked(mintCoopCredential).mockResolvedValue({
    wireToken: host.wire,
    displayName: 'Host',
    token: { playerId: host.playerId },
  } as never);
}

/** Presses the button and waits until the page has finished, either way. */
async function createCoopCampaign(): Promise<void> {
  mockPush.mockClear();
  render(<CampaignCoopEntryPanel />);
  fireEvent.click(screen.getByTestId('create-coop-campaign-btn'));
  fireEvent.change(screen.getByTestId('create-coop-password-input'), {
    target: { value: 'vault-password' },
  });
  const button = screen.getByTestId('create-coop-submit-btn');
  fireEvent.click(button);
  const busy = 'Creating Co-op...';
  expect(button).toHaveTextContent(busy);
  await getConfig().asyncWrapper(
    () =>
      new Promise<void>((finished) => {
        new MutationObserver((_, observer) => {
          if (button.textContent === busy) return;
          observer.disconnect();
          finished();
        }).observe(button, {
          characterData: true,
          childList: true,
          subtree: true,
        });
      }),
  );
}

it('opens a room on the change of another device, not on the state the page posts', async () => {
  await signIn();
  let id = '';
  let matchId = '';
  let posted!: ICampaignAuthoritativeState;
  let opened!: ICampaignAuthoritativeState;
  let newer!: SerializedCampaign;
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const answer = await route(url, init);
    if (init?.method === 'PUT' && !id) {
      expect(answer.status).toBe(200);
      id = decodeURIComponent(url.split('/').at(-1)!);
      await earnElsewhere(id);
      newer = stored(id);
      throw new TypeError('Failed to fetch');
    }
    if (url === '/api/multiplayer/matches') {
      expect(answer.status).toBe(201);
      ({ matchId } = await answer.json());
      posted = JSON.parse(String(init?.body)).coopCampaign.state;
      // Before the page attaches the room, which saves the campaign again.
      opened = getCampaignHostRegistry().get(matchId)!.host.getState();
    }
    return answer;
  });

  await createCoopCampaign();
  expect(mockPush).toHaveBeenCalledWith(`/gameplay/campaigns/${id}`);

  const { balance } = newer.body.finances;
  expect(newer.version).toBe(2);
  expect(posted.balance).toBe(balance - 1000);
  // The live host adds the server's house rules.
  expect(opened).toMatchObject(authoritativeStateFromSerializedCampaign(newer));
  expect(opened.balance).toBe(balance);
  // Attaching the room keeps the change in the saved campaign.
  expect(stored(id)).toMatchObject({
    version: 3,
    body: { coopSession: { mode: 'host', matchId }, finances: { balance } },
  });

  // A host rebuilt from the match, which still holds the posted state.
  _resetCampaignHostRegistry();
  const { host: rebuilt } =
    (await getCampaignHostRegistry().getOrCreate(matchId))!;
  expect(rebuilt.getState().balance).toBe(balance);
  const spent = await rebuilt.applyHostIntent(
    intentOf(id, 'spend-after-newer', 'SpendFunds', {
      amount: 400,
      reason: 'next',
    }),
  );
  expect(spent.ok).toBe(true);
  expect((await replayed(id)).balance).toBe(balance - 400);
  expect(storedRow(id).balance).toBe(balance - 400);
});

/** The campaign as a new page shows it, after reading it from the server. */
async function reloaded(id: string) {
  const next = openWindow();
  try {
    await next.open(id);
    const { campaign } = next.campaign.getState();
    const { saveState, dirty } = next.persistence.getState();
    return { name: campaign?.name, saveState, dirty };
  } finally {
    next.close();
  }
}

type Moment = 'before the save is answered' | 'before the room opens';

interface IPageRequest {
  readonly id: string;
  readonly matchId: string;
  readonly url: string;
  /** The save that writes the new room into the campaign. */
  readonly attaches: boolean;
  /** The question whether the server stored a save whose answer was lost. */
  readonly asksReceipt: boolean;
}

/** Stands between the page and the server: `send` reaches the real route. */
type Intercept = (
  send: () => Promise<Response>,
  request: IPageRequest,
) => Promise<Response>;

/** Creates a co-op campaign that `change` alters from another device. */
async function createWithChange(
  change: ((id: string) => Promise<void>) | null,
  moment: Moment,
  readAgain = true,
  intercept: Intercept = (send) => send(),
) {
  await signIn();
  let id = '';
  let room = { matchId: '', roomCode: '' };
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const opensRoom = url === '/api/multiplayer/matches';
    // An open room refuses the saves of other devices, so this is the last one.
    if (opensRoom && change && moment === 'before the room opens') {
      await change(id);
      // The page follows newer saves of the campaign it shows.
      if (readAgain) await readSavedCampaignAgain(id, 2);
    }
    const answer = await intercept(() => route(url, init), {
      id,
      matchId: room.matchId,
      url,
      attaches: init?.method === 'PUT' && room.matchId !== '',
      asksReceipt:
        init?.method !== 'PUT' &&
        new Headers(init?.headers).has(CAMPAIGN_WRITE_ID_HEADER),
    });
    if (init?.method === 'PUT' && !id) {
      id = decodeURIComponent(url.split('/').at(-1)!);
      if (change && moment === 'before the save is answered') {
        await change(id);
        throw new TypeError('Failed to fetch');
      }
    }
    if (opensRoom) room = await answer.json();
    return answer;
  });
  await createCoopCampaign();
  return { id, ...room };
}

const MOMENTS: Moment[] = [
  'before the save is answered',
  'before the room opens',
];

it.each(MOMENTS)(
  'keeps the name another device gave the campaign %s',
  async (moment) => {
    const { id, matchId } = await createWithChange(renameElsewhere, moment);

    expect(stored(id)).toMatchObject({
      version: 3,
      body: { name: 'Iron Wolves', coopSession: { mode: 'host', matchId } },
    });
    expect(await reloaded(id)).toEqual({
      name: 'Iron Wolves',
      saveState: 'saved',
      dirty: false,
    });
    // The log carries no name, so its next write must leave this one alone.
    _resetCampaignHostRegistry();
    const { host } = (await getCampaignHostRegistry().getOrCreate(matchId))!;
    const { balance } = host.getState();
    const spent = await host.applyHostIntent(
      intentOf(id, 'spend-renamed', 'SpendFunds', {
        amount: 400,
        reason: 'next',
      }),
    );
    expect(spent.ok).toBe(true);
    expect((await replayed(id)).balance).toBe(balance - 400);
    expect(stored(id).body).toMatchObject({
      name: 'Iron Wolves',
      finances: { balance: balance - 400 },
    });
    expect((await reloaded(id)).name).toBe('Iron Wolves');
  },
);

it.each([
  ['nothing changed', null, MOMENTS[0]],
  ['another device changed something else before', earnElsewhere, MOMENTS[0]],
  ['another device changed something else later', earnElsewhere, MOMENTS[1]],
] as const)(
  'names an unnamed campaign after its room when %s',
  async (_, change, moment) => {
    const { id, matchId, roomCode } = await createWithChange(change, moment);
    const name = `Co-op Campaign ${roomCode}`;
    expect(roomCode).not.toBe('');
    expect(stored(id).body).toMatchObject({ name, coopSession: { matchId } });
    expect((await reloaded(id)).name).toBe(name);
  },
);

it('keeps a new name the page has not read when its room cannot be attached', async () => {
  const { id } = await createWithChange(renameElsewhere, MOMENTS[1], false);
  expect(stored(id)).toMatchObject({
    version: 2,
    body: { name: 'Iron Wolves' },
  });
  expect(stored(id).body.coopSession).toBeUndefined();
  expect((await reloaded(id)).name).toBe('Iron Wolves');
});

const ended = (matchId: string) => getCampaignHostRegistry().hasEnded(matchId);
const pageError = () => screen.queryByTestId('create-coop-unavailable');
const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const refused = (answer: Response) =>
  ({
    ...answer,
    ok: false,
    status: 401,
    json: async () => ({
      kind: 'refused',
      code: 'HOST_SESSION_REQUIRED',
      error: 'Refused',
    }),
  }) as Response;

/** The campaign was changed unseen, so the save that attaches is refused. */
const refuseAttachment = (intercept?: Intercept) =>
  createWithChange(renameElsewhere, MOMENTS[1], false, intercept);

it('ends a room whose campaign refused it, and leaves the campaign usable', async () => {
  const { id, matchId } = await refuseAttachment();
  expect(await ended(matchId)).toBe(true);
  expect(getCampaignHostRegistry().get(matchId)).toBeNull();
  expect(mockPush).not.toHaveBeenCalled();
  expect(pageError()).toHaveTextContent(
    'The campaign could not be saved with its new session.',
  );
  expect(stored(id)).toMatchObject({
    version: 2,
    body: { name: 'Iron Wolves' },
  });
  // An open room would refuse this save of the other device.
  await earnElsewhere(id);
  expect(await reloaded(id)).toEqual({
    name: 'Iron Wolves',
    saveState: 'saved',
    dirty: false,
  });
});

it('ends a room when the server refuses the save for another reason', async () => {
  const { id, matchId } = await createWithChange(
    null,
    MOMENTS[1],
    false,
    (send, { attaches }) =>
      attaches
        ? Promise.resolve(refused({ headers: new Headers() } as Response))
        : send(),
  );
  expect(await ended(matchId)).toBe(true);
  expect(stored(id).version).toBe(1);
  expect(pageError()).not.toBeNull();
});

it('ends a refused room after the player opened another campaign', async () => {
  const campaigns = useCampaignStore();
  const persistence = useCampaignPersistenceStore;
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((input, init) => route(String(input), init));
  const other = campaigns.getState().createCampaign('Other', 'mercenary');
  expect((await persistence.getState().saveCampaign()).status).toBe('saved');
  const { id, matchId } = await refuseAttachment(async (send, { attaches }) => {
    const answer = await send();
    if (attaches) await persistence.getState().loadCampaign(other);
    return answer;
  });
  expect(await ended(matchId)).toBe(true);
  expect(stored(id).version).toBe(2);
  expect(stored(other).version).toBe(1);
  expect(campaigns.getState().campaign?.name).toBe('Other');
  expect(mockPush).not.toHaveBeenCalled();
  expect(pageError()).toBeNull();
});

it.each<[string, Intercept, string]>([
  [
    'a guest has joined it',
    (send, { attaches, id, matchId }) => {
      if (attaches)
        bindCampaignSessionParticipant({
          campaignId: id,
          sessionId: matchId,
          participantId: 'guest',
          seat: 'player',
          boundAt: '2026-12-31T00:00:00.000Z',
        });
      return send();
    },
    COOP_ROOM_IN_USE,
  ],
  [
    'another window is connected to it',
    (send, { attaches, matchId }) => {
      if (attaches) getCampaignHostRegistry().get(matchId)!.connect();
      return send();
    },
    COOP_ROOM_IN_USE,
  ],
  [
    'the server cannot be asked to end it',
    (send, { url, matchId }) =>
      matchId && url.endsWith(`/matches/${matchId}`) ? lost() : send(),
    'The co-op campaign was created, but its session could not be confirmed.',
  ],
])('keeps a refused room when %s', async (_, intercept, message) => {
  const { id, matchId } = await refuseAttachment(intercept);
  expect(await ended(matchId)).toBe(false);
  expect(getCampaignHostRegistry().get(matchId)).not.toBeNull();
  expect(pageError()).toHaveTextContent(message);
  expect(stored(id)).toMatchObject({
    version: 2,
    body: { name: 'Iron Wolves' },
  });
});

it.each<[string, Intercept, boolean]>([
  [
    'the answer to a stored save is lost',
    async (send, { attaches, asksReceipt }) => {
      if (attaches) await send();
      return attaches || asksReceipt ? lost() : send();
    },
    true,
  ],
  [
    'the save is lost and could still arrive',
    (send, { attaches, asksReceipt }) =>
      attaches || asksReceipt ? lost() : send(),
    false,
  ],
  [
    'the campaign names it in spite of a refusal',
    async (send, { attaches }) => {
      const answer = await send();
      return attaches ? refused(answer) : answer;
    },
    true,
  ],
])('never ends a room when %s', async (_, intercept, attached) => {
  const { id, matchId } = await createWithChange(
    null,
    MOMENTS[1],
    false,
    intercept,
  );
  expect(await ended(matchId)).toBe(false);
  expect(getCampaignHostRegistry().get(matchId)).not.toBeNull();
  const session = stored(id).body.coopSession;
  if (attached) expect(session).toMatchObject({ mode: 'host', matchId });
  else expect(session).toBeUndefined();
});

it('keeps the room and the later change when a stored save is then refused', async () => {
  const { id, matchId } = await createWithChange(
    null,
    MOMENTS[1],
    false,
    async (send, request) => {
      const answer = await send();
      if (!request.attaches) return answer;
      const { wireToken } = await mintCoopCredential('primary', '');
      await changeElsewhere(request.id, () => ({ name: 'Iron Wolves' }), {
        Authorization: `Bearer ${wireToken}`,
      });
      return refused(answer);
    },
  );
  expect(await ended(matchId)).toBe(false);
  expect(pageError()).toHaveTextContent(COOP_ROOM_IN_USE);
  expect(stored(id)).toMatchObject({
    version: 3,
    body: { name: 'Iron Wolves', coopSession: { mode: 'host', matchId } },
  });
});
