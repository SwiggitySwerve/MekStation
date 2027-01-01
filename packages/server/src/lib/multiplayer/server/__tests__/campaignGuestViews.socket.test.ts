import { appendCampaignEvent } from '@/lib/campaign/sync/__tests__/appendCampaignEvent.test-helpers';
import { campaignNoticeHub } from '@/lib/multiplayer/server/campaignNotices';
import { nowIso, type IServerMessage } from '@/types/multiplayer/Protocol';

/** One outstanding guest view per socket, independent of the launch gate. */
import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import {
  MATCH_ID,
  MockWireSocket,
  framesOf,
  memoryHost,
  quietLogger,
  registryForHost,
} from './campaignGrantChannel.test-helpers';

const campaignId = 'room-campaign';
const playerId = 'guest';
const roomCode = 'ABC234';
const base = { matchId: MATCH_ID, playerId, campaignId };
const sockets: MockWireSocket[] = [];
let registry: ReturnType<typeof registryForHost>;
let revoked: boolean;
let unavailable: boolean;
const entry = () => registry.get(MATCH_ID)!;
const step = () => jest.advanceTimersByTimeAsync(0);

beforeEach(async () => {
  jest.useFakeTimers();
  revoked = false;
  unavailable = false;
  registry = registryForHost(memoryHost(campaignId), MATCH_ID);
  await entry().syncSession.open(roomCode);
});
afterEach(() => {
  sockets.splice(0).forEach((socket) => socket.close());
  entry().close();
  jest.useRealTimers();
});

async function join(lastSeq?: number) {
  const socket = new MockWireSocket();
  sockets.push(socket);
  let seated = lastSeq !== undefined;
  await bindCampaignSyncConnection({
    socket,
    registry,
    matchId: MATCH_ID,
    verifiedPlayerId: playerId,
    grantChannel: null,
    logger: quietLogger,
    membership: {
      isActive: () => {
        if (unavailable) throw new Error('seat database unavailable');
        return seated && !revoked;
      },
      isRevoked: () => revoked,
      bind: () => {
        seated = true;
        return { kind: 'bound' };
      },
      revoke: () => true,
    },
  });
  socket.inbound({
    ...base,
    kind: 'CampaignJoin',
    role: 'guest',
    ts: nowIso(),
    roomCode,
    lastSeq,
    guestViews: true,
  });
  await step();
  return socket;
}

function receipt(
  socket: MockWireSocket,
  frame: IServerMessage,
  campaign = campaignId,
) {
  const viewId = 'viewId' in frame ? frame.viewId : null;
  expect(viewId).toEqual(expect.any(String));
  socket.inbound({
    ...base,
    kind: 'CampaignViewApplied',
    campaignId: campaign,
    viewId,
    ts: nowIso(),
  });
}
async function advance(intentId: string) {
  const result = await entry().host.applyHostIntent({
    kind: 'AdvanceDay',
    campaignId,
    intentId,
    payload: { days: 1 },
  });
  expect(result.ok).toBe(true);
}

/** A fact only the game master may see. */
const privateFact = () => ({
  type: 'FundsChanged' as const,
  campaignId,
  ts: nowIso(),
  authorPlayerId: 'pid_host',
  scope: 'gm' as const,
  payload: { delta: 0, balance: 0, reason: 'PRIVATE FACT' },
});
const mayLaunch = async () =>
  (await entry().syncSession.evaluateScenarioLaunch()).ok;

it('retries the lost first view in order even after an observation ACK or another window applied it', async () => {
  const slow = await join();
  const fast = await join();
  const initial = framesOf(slow, 'CampaignSnapshot')[0];
  const other = framesOf(fast, 'CampaignSnapshot')[0];
  expect(initial).toBeDefined();
  await advance('first');
  await advance('second');
  expect(framesOf(slow, 'CampaignEvent')).toHaveLength(0);
  receipt(fast, other);
  receipt(slow, other);
  receipt(slow, initial, 'other-campaign');
  slow.inbound({ ...base, ts: nowIso(), kind: 'CampaignAck', revision: 2 });
  await step();
  expect(framesOf(fast, 'CampaignEvent').map((m) => m.event.sequence)).toEqual([
    1,
  ]);
  await jest.advanceTimersByTimeAsync(1000);
  expect(framesOf(slow, 'CampaignSnapshot')).toEqual([initial, initial]);
  receipt(slow, initial);
  await step();
  const first = framesOf(slow, 'CampaignEvent')[0];
  expect(first.event.sequence).toBe(1);
  await jest.advanceTimersByTimeAsync(1000);
  expect(framesOf(slow, 'CampaignEvent')).toEqual([first, first]);
  receipt(slow, first);
  await step();
  const second = framesOf(slow, 'CampaignEvent')[2];
  expect(second.event.sequence).toBe(2);
  receipt(slow, second);
  await jest.advanceTimersByTimeAsync(5000);
  expect(framesOf(slow, 'CampaignEvent')).toHaveLength(3);
});

it('coalesces later public force notices and stops retrying on revocation', async () => {
  const socket = await join();
  receipt(socket, framesOf(socket, 'CampaignSnapshot')[0]);
  await step();
  const hub = campaignNoticeHub(entry(), {
    subscribe: entry().host.subscribe,
    readHistory: () => entry().host.getEventLog().getCampaignEvents(0),
  });
  for (let i = 0; i < 4; i++) hub.announce('CampaignForcesChanged');
  const notices = () => framesOf(socket, 'CampaignForcesChanged');
  expect(notices()).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1000);
  expect(notices()[1]).toEqual(notices()[0]);
  receipt(socket, notices()[0]);
  await step();
  expect(notices()).toHaveLength(3);
  expect(notices()[2]).not.toEqual(notices()[0]);
  revoked = true;
  await jest.advanceTimersByTimeAsync(5000);
  expect(notices()).toHaveLength(3);
});

it('retries only a resumed seat’s visible tail and releases it on close', async () => {
  await entry().host._commitEventsForTests([privateFact()]);
  await advance('visible');
  const guest = await join(0);
  expect(framesOf(guest, 'CampaignEvent').map((m) => m.event.sequence)).toEqual(
    [2],
  );
  await jest.advanceTimersByTimeAsync(1000);
  expect(framesOf(guest, 'CampaignEvent').map((m) => m.event.sequence)).toEqual(
    [2, 2],
  );
  expect(JSON.stringify(guest.sent)).not.toContain('PRIVATE FACT');
  guest.close();
  await jest.advanceTimersByTimeAsync(5000);
  expect(framesOf(guest, 'CampaignEvent')).toHaveLength(2);
});

it('refreshes the saved guest record after reconnect even when no journal tail reveals a lost notice', async () => {
  const guest = await join(0);
  const notices = () => framesOf(guest, 'CampaignForcesChanged');
  expect(notices()).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(1000);
  expect(notices()[1]).toEqual(notices()[0]);
  receipt(guest, notices()[0]);
  await jest.advanceTimersByTimeAsync(5000);
  expect(notices()).toHaveLength(2);
});

it('counts a confirmed event as observed if the separate numeric ACK was lost', async () => {
  const socket = await join();
  receipt(socket, framesOf(socket, 'CampaignSnapshot')[0]);
  await step();
  await advance('day-after-open');
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(false);
  receipt(socket, framesOf(socket, 'CampaignEvent')[0]);
  await step();
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(true);
});

it('stops outstanding views on audited removal even before the seat index changes', async () => {
  const socket = await join();
  const result = await entry().host.applyHostIntent({
    kind: 'RemoveParticipant',
    campaignId,
    intentId: 'remove',
    payload: { participantId: playerId, reason: 'left the table' },
  });
  if (!result.ok) throw new Error(result.reason);
  const removal = result.events.find(
    (event) => event.type === 'ParticipantRemoved',
  );
  if (removal?.type !== 'ParticipantRemoved')
    throw new Error('expected a participant removal');
  entry().syncSession.applyCommittedParticipantRemoval(removal);
  await jest.advanceTimersByTimeAsync(5000);
  expect(framesOf(socket, 'CampaignSnapshot')).toHaveLength(1);
  expect(entry().syncSession.isParticipantAttached(playerId)).toBe(false);
});

it('fails closed and can rejoin after a lost membership read during retry', async () => {
  const socket = await join();
  unavailable = true;
  await jest.advanceTimersByTimeAsync(1000);
  expect(framesOf(socket, 'CampaignSnapshot')).toHaveLength(1);
  expect(socket.readyState).toBe(3);
  unavailable = false;
  const again = await join();
  expect(framesOf(again, 'CampaignSnapshot')).toHaveLength(1);
});

it('requires one current socket per player, never transfers that proof to an unproven remaining window', async () => {
  const slow = await join();
  const fast = await join();
  const gate = async () =>
    (await entry().syncSession.evaluateScenarioLaunch()).ok;
  expect(await gate()).toBe(false);
  receipt(fast, framesOf(fast, 'CampaignSnapshot')[0]);
  await step();
  expect(await gate()).toBe(true);
  receipt(slow, framesOf(slow, 'CampaignSnapshot')[0]);
  await step();
  expect(await gate()).toBe(true);
  await advance('day-blocked-until-applied');
  slow.inbound({ ...base, ts: nowIso(), kind: 'CampaignAck', revision: 1 });
  await step();
  expect(await gate()).toBe(false);
  receipt(fast, framesOf(fast, 'CampaignEvent')[0]);
  await step();
  expect(await gate()).toBe(true);
  fast.close();
  expect(await gate()).toBe(false);
  receipt(slow, framesOf(slow, 'CampaignEvent')[0]);
  await step();
  expect(await gate()).toBe(true);
});

it('counts a tab that installed everything it was sent, whatever a tab that never answers was handed', async () => {
  const current = await join();
  receipt(current, framesOf(current, 'CampaignSnapshot')[0]);
  await step();
  await advance('owed');
  await entry().host._commitEventsForTests([privateFact()]);
  const silent = await join();
  expect(await mayLaunch()).toBe(false);
  receipt(current, framesOf(current, 'CampaignEvent')[0]);
  await step();
  expect(await mayLaunch()).toBe(true);
  silent.close();
  expect(await mayLaunch()).toBe(true);
  expect(JSON.stringify(current.sent)).not.toContain('PRIVATE FACT');
});

it('leaves a player behind who closed with a view still owed', async () => {
  const guest = await join();
  await advance('never-installed');
  receipt(guest, framesOf(guest, 'CampaignSnapshot')[0]);
  await step();
  expect(framesOf(guest, 'CampaignEvent')).toHaveLength(1);
  guest.close();
  expect(await mayLaunch()).toBe(false);
});

it('counts a returning tab even if another opened on a later private revision while it was away', async () => {
  const first = await join();
  receipt(first, framesOf(first, 'CampaignSnapshot')[0]);
  await step();
  first.close();
  await entry().host._commitEventsForTests([privateFact()]);
  const silent = await join();
  const returned = await join(0);
  expect(await mayLaunch()).toBe(false);
  receipt(returned, framesOf(returned, 'CampaignForcesChanged')[0]);
  await step();
  expect(await mayLaunch()).toBe(true);
  returned.close();
  expect(await mayLaunch()).toBe(false);
  silent.close();
  expect(await mayLaunch()).toBe(true);
});

it.each([
  ['private', false],
  ['visible', true],
])(
  'keeps the place of a proved tab when another joins between the commit and the news of a %s event',
  async (_name, visible) => {
    const current = await join();
    receipt(current, framesOf(current, 'CampaignSnapshot')[0]);
    await step();
    const saving = Promise.withResolvers<void>();
    const saved = entry().host.adoptSavedCheckpoint(async () => {
      await appendCampaignEvent(
        entry().host.getEventLog()['store'],
        campaignId,
        {
          ...privateFact(),
          sequence: 1,
          scope: visible ? 'campaign' : 'gm',
        },
      );
      await saving.promise;
    });
    await step();
    const silent = await join();
    expect(framesOf(silent, 'CampaignSnapshot')[0].event).toMatchObject({
      payload: { revision: 1 },
    });
    expect(await mayLaunch()).toBe(false);
    saving.resolve();
    await saved;
    expect(await mayLaunch()).toBe(!visible);
    if (!visible) return;
    receipt(current, framesOf(current, 'CampaignEvent')[0]);
    await step();
    expect(await mayLaunch()).toBe(true);
  },
);

it('does not treat a large-gap baseline as applied while the saved record is missing', async () => {
  for (let day = 1; day <= 74; day++) await advance('day-' + day);
  const socket = await join(14);
  const frame = framesOf(socket, 'CampaignSnapshot')[0];
  expect(frame.event).toMatchObject({
    sequence: -1,
    payload: { revision: 74, state: { day: 74 } },
  });
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(false);
  receipt(socket, frame);
  await step();
  const record = framesOf(socket, 'CampaignForcesChanged')[0];
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(false);
  receipt(socket, record);
  await step();
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(true);
});

it('a stale rejoin never lowers a proven tab and a quoted cursor alone is not application', async () => {
  const proven = await join();
  receipt(proven, framesOf(proven, 'CampaignSnapshot')[0]);
  await step();
  await advance('first-then-reseat');
  receipt(proven, framesOf(proven, 'CampaignEvent')[0]);
  await step();
  const older = await join(0);
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(true);
  const claimed = await join(1);
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(true);
  proven.close();
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(false);
  receipt(claimed, framesOf(claimed, 'CampaignForcesChanged')[0]);
  await step();
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(true);
  await jest.advanceTimersByTimeAsync(1000);
  expect(framesOf(older, 'CampaignEvent')).toHaveLength(2);
});

it('bounds unanswered sends even when the socket still beats, then requests a scoped rejoin', async () => {
  const guest = await join();
  for (let i = 0; i < 4; i++) {
    guest.inbound({ kind: 'Heartbeat', matchId: MATCH_ID, ts: nowIso() });
    await jest.advanceTimersByTimeAsync(20_000);
  }
  expect(guest.closes).toEqual([
    { code: 1013, reason: 'campaign-resume-needed' },
  ]);
  const attempts = framesOf(guest, 'CampaignSnapshot').length;
  await jest.advanceTimersByTimeAsync(60_000);
  expect(framesOf(guest, 'CampaignSnapshot')).toHaveLength(attempts);
  expect((await entry().syncSession.evaluateScenarioLaunch()).ok).toBe(false);
});
