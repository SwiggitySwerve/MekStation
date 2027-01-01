/**
 * A guest on Forces, Missions or the GM Ledger has the live link of the other
 * campaign pages:
 * the page says whether it is in step with the host, and a day the host
 * advances arrives without leaving the page.
 */
import { act, render, screen } from '@testing-library/react';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import ForcesPage from '@/pages/gameplay/campaigns/[id]/forces';
import GmLedgerPage from '@/pages/gameplay/campaigns/[id]/gm-ledger';
import MissionsPage from '@/pages/gameplay/campaigns/[id]/missions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';

const ID = 'campaign-live';
const MATCH = 'match-live';

jest.mock('next/router', () => ({
  useRouter: () => ({
    isReady: true,
    query: { id: 'campaign-live' },
    push: jest.fn(),
    replace: jest.fn(),
  }),
}));
jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => null,
}));

const listeners = new Set<(message: IServerMessage) => void>();

/** The host's state `day` days into the campaign, as the server sends it. */
const hostDay = (day: number, sequence: number): IServerMessage =>
  ({
    kind: 'CampaignSnapshot',
    matchId: MATCH,
    ts: '3025-07-01T00:00:00.000Z',
    event: {
      type: 'CampaignSnapshotPublished',
      sequence,
      campaignId: ID,
      ts: '3025-07-01T00:00:00.000Z',
      authorPlayerId: 'host-player',
      scope: 'campaign',
      payload: { state: { ...createEmptyCampaignState(ID), day } },
    },
  }) as unknown as IServerMessage;

const guestCopy = () => ({
  ...createCampaign('Guest Copy', 'mercenary'),
  id: ID,
  campaignStartDate: new Date('3025-07-01T00:00:00.000Z'),
  currentDate: new Date('3025-07-01T00:00:00.000Z'),
  coopSession: createGuestCoopSession(MATCH, 'ABC234'),
});

const send = (message: IServerMessage) =>
  act(async () => listeners.forEach((listener) => listener(message)));

const today = () =>
  campaignStore().getState().campaign?.currentDate.toISOString().slice(0, 10);

/** Ends the reads a test left without an answer; the next one waits for them. */
const held: (() => void)[] = [];
afterEach(() => act(async () => held.splice(0).forEach((giveUp) => giveUp())));

/** Every read from here on waits for its answer: the first day's record. */
function holdReads(saved: ReturnType<typeof guestCopy>): (() => void)[] {
  const answers: (() => void)[] = [];
  jest
    .mocked(useCampaignPersistenceStore.getState().loadCampaign)
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          held.push(() => resolve(false));
          answers.push(() => {
            campaignStore()
              .getState()
              .switchCampaign({ ...saved, factionId: 'Draconis Combine' });
            resolve(true);
          });
        }),
    );
  return answers;
}

beforeEach(() => {
  listeners.clear();
  resetCampaignStore();
  useCampaignMirrorStore.getState().reset();
  _resetCampaignSyncTransportsForTest();
  window.sessionStorage.clear();
  jest
    .spyOn(useCampaignPersistenceStore.getState(), 'loadCampaign')
    .mockResolvedValue(true as never);
  storeCoopCampaignToken({
    matchId: MATCH,
    playerId: 'guest-player',
    wireToken: 'wire-token',
    displayName: 'Guest Player',
  });
  registerCampaignSyncTransport({
    matchId: MATCH,
    campaignId: ID,
    playerId: 'guest-player',
    role: 'guest',
    sendProposal: jest.fn(),
    sendDecision: jest.fn(),
    sendHostIntent: jest.fn(),
    sendParticipation: jest.fn(),
    onFrame: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onGuestDelivery: (handler) => {
      handler('current');
      return () => undefined;
    },
    onError: () => () => undefined,
    close: jest.fn(),
    lastSeq: () => -1,
  });
});

it.each([
  ['Forces', ForcesPage],
  ['Missions', MissionsPage],
  ['GM Ledger', GmLedgerPage],
])('%s follows the day of the host and says so', async (_name, Page) => {
  campaignStore().getState().switchCampaign(guestCopy());
  render(<Page />);

  await send(hostDay(0, 0));
  expect(screen.getByTestId('campaign-sync-state')).toHaveAttribute(
    'data-sync-state',
    'live',
  );
  expect(screen.queryByText('Your Proposals')).toBeNull();
  expect(today()).toBe('3025-07-01');
  await send(hostDay(1, 1));
  expect(today()).toBe('3025-07-02');

  // What only the saved campaign holds, such as its House, is read again.
  const { loadCampaign } = useCampaignPersistenceStore.getState();
  jest.mocked(loadCampaign).mockClear();
  await send({
    kind: 'CampaignForcesChanged',
    matchId: MATCH,
    ts: '3025-07-01T00:00:00.000Z',
  });
  expect(loadCampaign).toHaveBeenCalledWith(ID, expect.any(AbortSignal));
});

it.each([
  ['Forces', ForcesPage],
  ['Missions', MissionsPage],
])(
  '%s keeps a day that arrives while the saved campaign is read',
  async (_name, Page) => {
    const saved = guestCopy();
    campaignStore().getState().switchCampaign(saved);
    render(<Page />);
    await send(hostDay(0, 0));

    const answers = holdReads(saved);
    await send({
      kind: 'CampaignForcesChanged',
      matchId: MATCH,
      ts: '3025-07-01T00:00:00.000Z',
    });
    const asked = answers.splice(0);
    expect(asked.length).toBeGreaterThan(0);
    await send(hostDay(1, 1));
    await act(async () => asked.forEach((answer) => answer()));

    const { campaign } = campaignStore().getState();
    expect(campaign?.factionId).toBe('Draconis Combine');
    expect(today()).toBe('3025-07-02');
  },
);

it('Missions keeps a day that arrives while a counted battle is read', async () => {
  let battles: unknown[] = [
    { matchId: 'b1', missionId: 'm1', state: 'fighting' },
  ];
  const realFetch = global.fetch;
  global.fetch = jest.fn(async (url: string) =>
    String(url).endsWith('/battles')
      ? { ok: true, status: 200, json: async () => ({ battles }) }
      : { ok: false, status: 404, json: async () => ({}) },
  ) as never;
  jest.useFakeTimers();
  try {
    const saved = guestCopy();
    campaignStore().getState().switchCampaign(saved);
    render(<MissionsPage />);
    await send(hostDay(0, 0));
    await act(async () => jest.advanceTimersByTimeAsync(50));
    useCampaignPersistenceStore.setState({ dirty: false });
    const answers = holdReads(saved);

    battles = [];
    await act(async () => jest.advanceTimersByTimeAsync(10_050));
    expect(answers).toHaveLength(1);
    const asked = answers.splice(0);
    await send(hostDay(1, 1));
    await act(async () => asked.forEach((answer) => answer()));
    expect(today()).toBe('3025-07-02');
  } finally {
    jest.useRealTimers();
    global.fetch = realFetch;
  }
});
