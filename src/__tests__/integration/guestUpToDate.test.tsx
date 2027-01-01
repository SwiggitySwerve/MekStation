/**
 * What a guest's page says about its connection, over the real server, the
 * real transport and the real page: "Up to date" only once the campaign the
 * server sent on this connection is installed. Only the network, and the
 * answers to reads of the saved campaign, are replaced.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { setImmediate } from 'node:timers';

import { mockCampaignSocket } from '@/components/campaign/coop/__tests__/coopSurfaceSocket.test-helpers';
import { CampaignCoopRouteSurfaceConnected } from '@/components/campaign/coop/CampaignCoopRouteSurfaceConnected';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { storeCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { MockWireSocket } from '@/lib/multiplayer/server/__tests__/campaignGrantChannel.test-helpers';
import {
  advanceDay,
  bindGuest,
  CAMPAIGN_ID,
  closeRoomCodeGuestSession,
  GUEST_ID,
  MATCH_ID,
  openRoomCodeGuestSession,
  ROOM_CODE,
} from '@/lib/multiplayer/server/__tests__/handleRoomCodeGuestJoin.test-helpers';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createCampaign } from '@/types/campaign/Campaign';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';

const IDENTITY = {
  matchId: MATCH_ID,
  playerId: GUEST_ID,
  wireToken: 'guest-wire',
};
const { loadCampaign } = useCampaignPersistenceStore.getState();
const read = jest.fn<Promise<boolean>, []>();
/** Every frame the guest sent, over all of its sockets. */
let sent: { kind: string; lastSeq?: number }[];
/** An older server knows no receipts and drops this field from a join. */
let olderServer: boolean;
let sockets: ReturnType<typeof mockCampaignSocket>[];

// Kept from before the clock is faked.
const turn = setImmediate;
/** Lets what was sent, and what it set off, arrive. */
const settle = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
    // The server signs and stores outside the faked clock.
    for (let turns = 0; turns < 20; turns += 1)
      await new Promise((resolve) => turn(resolve));
  });
const state = () =>
  screen.getByTestId('campaign-sync-state').getAttribute('data-sync-state');
const propose = () => screen.getByTestId('guest-action-SpendFunds');
const mirrorDay = () => useCampaignMirrorStore.getState().campaign?.day;

/** The page's socket, joined to the real binder of the server. */
function socketFactory() {
  const client = mockCampaignSocket(MATCH_ID);
  const server = new MockWireSocket();
  const send = server.send.bind(server);
  server.send = (data) => {
    send(data);
    if (client.readyState === 1) client.inject(JSON.parse(data));
  };
  client.send = (data) => {
    const frame = JSON.parse(data);
    sent.push(frame);
    if (olderServer) delete frame.guestViews;
    server.inbound(JSON.stringify(frame));
  };
  const close = client.close.bind(client);
  client.close = () => {
    close();
    server.close();
  };
  sockets.push(client);
  void bindGuest(server).then(() => client.onopen?.({}));
  return client;
}

/** Joins as the join page does, then opens the guest's finances page. */
async function openPage(): Promise<ReturnType<typeof render>> {
  connectCampaignSyncTransport({
    ...IDENTITY,
    guestViews: true,
    role: 'guest',
    roomCode: ROOM_CODE,
    expectedCampaignId: CAMPAIGN_ID,
    socketFactory,
  });
  const page = render(
    <CampaignCoopRouteSurfaceConnected
      campaign={campaignStore().getState().campaign}
      routeId="finances"
    />,
  );
  await settle();
  return page;
}

/** Loses the connection and waits until the next one is open. */
async function reconnect(): Promise<void> {
  const before = sockets.length;
  act(() => sockets.at(-1)!.close());
  expect(state()).toBe('retrying');
  await settle(RECONNECT_MAX_MS);
  expect(sockets).toHaveLength(before + 1);
}

beforeEach(async () => {
  sent = [];
  sockets = [];
  olderServer = false;
  await openRoomCodeGuestSession();
  useCampaignMirrorStore.getState().reset();
  read.mockReset().mockResolvedValue(true);
  useCampaignPersistenceStore.setState({ loadCampaign: read as never });
  campaignStore()
    .getState()
    .switchCampaign({
      ...createCampaign('Guest', 'mercenary'),
      id: CAMPAIGN_ID,
      coopSession: createGuestCoopSession(MATCH_ID, ROOM_CODE),
    });
  storeCoopCampaignToken({ ...IDENTITY, displayName: 'Guest' });
  jest.useFakeTimers();
});

afterEach(async () => {
  cleanup();
  _resetCampaignSyncTransportsForTest();
  jest.useRealTimers();
  useCampaignPersistenceStore.setState({ loadCampaign });
  resetCampaignStore();
  useCampaignMirrorStore.getState().reset();
  window.sessionStorage.clear();
  await closeRoomCodeGuestSession();
});

it('is up to date again after a drop in which nothing changed, but only once the server’s refresh is installed', async () => {
  await openPage();
  expect(state()).toBe('live');
  let answer!: (loaded: boolean) => void;
  read.mockReturnValue(new Promise((resolve) => (answer = resolve)));

  await reconnect();
  expect(sent.filter((frame) => frame.kind === 'CampaignJoin')).toHaveLength(2);
  // The new connection is open, and what it owes is not here yet.
  expect(state()).toBe('behind');
  expect(propose()).toBeDisabled();

  await act(async () => answer(true));
  await settle();
  expect(state()).toBe('live');
  expect(propose()).toBeEnabled();
});

it('is not up to date while the refresh fails, and is once the server’s next try is installed', async () => {
  await openPage();
  read.mockResolvedValue(false);
  await reconnect();
  expect(state()).toBe('behind');

  read.mockResolvedValue(true);
  await settle(60_000);
  expect(state()).toBe('live');
});

it('installs every change it missed before it is up to date', async () => {
  await openPage();
  act(() => sockets.at(-1)!.close());
  await advanceDay('one');
  await advanceDay('two');
  let answer!: (loaded: boolean) => void;
  read.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await settle(RECONNECT_MAX_MS);
  expect(mirrorDay()).toBe(2);
  // The days are in, the change without a number in the journal is not.
  expect(state()).toBe('behind');
  await act(async () => answer(true));
  await settle();
  expect(state()).toBe('live');
});

it('keeps saying so on the next page, and stops as soon as something newer is not installed', async () => {
  const first = await openPage();
  first.unmount();
  render(
    <CampaignCoopRouteSurfaceConnected
      campaign={campaignStore().getState().campaign}
      routeId="finances"
    />,
  );
  // At once: the connection already knows.
  expect(state()).toBe('live');

  const { applyEvent } = useCampaignMirrorStore.getState();
  useCampaignMirrorStore.setState({ applyEvent: () => null });
  await act(() => advanceDay('refused'));
  await settle();
  expect(mirrorDay()).toBe(0);
  expect(state()).toBe('behind');
  // The server hands it over again until it is installed.
  useCampaignMirrorStore.setState({ applyEvent });
  await settle(5000);
  expect(mirrorDay()).toBe(1);
  expect(state()).toBe('live');
});

it('never calls the page of an older server up to date, and still takes proposals there', async () => {
  olderServer = true;
  await openPage();
  const told = () => screen.getByTestId('campaign-sync-state');
  expect(state()).toBe('unconfirmed');
  expect(told()).toHaveTextContent(
    /^Connected to the session\. The latest changes may be missing here\.$/,
  );
  expect(propose()).toBeEnabled();

  // Nothing changed, so this server has nothing to send on a rejoin.
  await reconnect();
  expect(state()).toBe('unconfirmed');
  expect(propose()).toBeEnabled();
  await act(() => advanceDay('after'));
  await settle();
  expect(mirrorDay()).toBe(1);
  expect(state()).toBe('unconfirmed');
});
