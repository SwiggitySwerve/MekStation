/**
 * @jest-environment node
 *
 * A battle whose last order is saved but not yet sent is settled with that
 * order in it, or not at all yet: asking again later works.
 */
import assert from 'node:assert/strict';

import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { logger } from '@/utils/logger';

import type { ServerMatchHost } from '../ServerMatchHost';

import { getCampaignHostRegistry } from '../CampaignHostRegistry';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import { MockWireSocket } from './campaignGrantChannel.test-helpers';
import { openRouteFixture } from './coopMissionCreate.harness';
import { fakeTimeouts } from './coopUnitControl.test-helpers';
import {
  askToSettle,
  campaignBody,
  facts,
  type Fixture,
  launch,
  listedBattle,
  restart,
  settle,
} from './settleCoopBattle.harness';

jest.setTimeout(120_000);

let fixture: Fixture;
let matchId: string;
let battle: ServerMatchHost;
let sockets: MockWireSocket[];

beforeEach(async () => {
  fixture = await openRouteFixture();
  for (const level of ['warn', 'error'] as const)
    jest.spyOn(logger, level).mockImplementation(() => undefined);
  matchId = await launch(fixture);
  const { entry, host, guest } = fixture;
  const campaign = await getCampaignHostRegistry().getOrCreate(entry.matchId);
  campaign?.syncSession.noteGmConnected();
  const opened = await getMatchHostRegistry().getOrCreate(matchId);
  assert.ok(opened);
  battle = opened;
  sockets = [];
  for (const { playerId } of [host, guest]) {
    const socket = new MockWireSocket();
    sockets.push(socket);
    await battle.admitSocket(socket, playerId);
    await battle.handleSessionJoin(
      socket,
      playerId,
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
  }
  await battle.whenIdle();
  fakeTimeouts();
});

afterEach(async () => {
  jest.useRealTimers();
  // One that was started although it should have been refused ends first.
  while (getMatchHostRegistry().isSettling(matchId))
    await new Promise((resolve) => setImmediate(resolve));
  await fixture.close();
  jest.restoreAllMocks();
});

const stored = () => fixture.store.getEvents(matchId);
const outage = () =>
  jest.spyOn(fixture.store, 'isCapabilityDbAvailable').mockReturnValue(false);

/** The guest stays away for so long that the host is given their units. */
async function loseGuest(): Promise<void> {
  battle.detachSocket(sockets[1]);
  await battle.whenIdle();
  jest.advanceTimersByTime(60_000);
}

/** The server saves that handover, but the battle does not take it over. */
async function hold(): Promise<{
  readonly saved: readonly IGameEvent[];
  readonly offline: ReturnType<typeof outage>;
}> {
  const before = await stored();
  const offline = outage();
  await loseGuest();
  await battle.whenIdle();
  const saved = await stored();
  expect(saved.length).toBeGreaterThan(before.length);
  expect(saved.at(-1)!.type).toBe(GameEventType.UnitControlChanged);
  expect(battle.getSessionForTests().events).toHaveLength(before.length);
  return { saved, offline };
}

/** What each connection was sent: the event, then the end of the connection. */
const told = (eventId: string) =>
  sockets.map(({ sent }) =>
    sent.flatMap((frame) => {
      if (frame.kind === 'Close') return ['Close'];
      return frame.kind === 'Event' &&
        (frame.event as { readonly id: string }).id === eventId
        ? ['Event']
        : [];
    }),
  );

async function expectSettledFrom(saved: readonly IGameEvent[]): Promise<void> {
  const events = await stored();
  expect(events.slice(0, saved.length)).toEqual(saved);
  expect(events.length).toBeGreaterThan(saved.length);
  expect((await fixture.store.getMatchMeta(matchId)).status).toBe('completed');
  expect(fixture.store.checkMatchRecord(matchId).kind).toBe('intact');
  expect(campaignBody(fixture).processedBattleIds).toEqual([matchId]);
}

it('sends a held order first and settles the battle with it', async () => {
  const { saved, offline } = await hold();
  offline.mockRestore();
  await settle(fixture, matchId);
  expect(told(saved.at(-1)!.id)).toEqual([['Event', 'Close'], []]);
  await expectSettledFrom(saved);
});

it('fights the same battle on as if the order had never been held', async () => {
  const { saved, offline } = await hold();
  offline.mockRestore();
  const whole: IGameEvent[] = [];
  const append = jest
    .spyOn(fixture.store, 'appendCommandBatch')
    .mockImplementation(async (_, batch) => {
      whole.push(...batch.events);
      return { kind: 'committed', receipt: {} as never };
    });
  await settle(fixture, matchId);
  append.mockRestore();
  expect(whole.length).toBeGreaterThan(0);
  expect(await stored()).toEqual(saved);

  await restart(fixture);
  await settle(fixture, matchId);
  expect(facts(await stored())).toEqual(facts([...saved, ...whole]));
  await expectSettledFrom(saved);
});

it('refuses while the order cannot be sent, and leaves the battle open', async () => {
  const { saved, offline } = await hold();
  const heldId = saved.at(-1)!.id;
  const answer = await askToSettle(matchId, fixture.host);
  expect(answer).toEqual({
    status: 409,
    body: { error: expect.stringContaining('still being saved') },
  });
  expect(getMatchHostRegistry().isSettling(matchId)).toBe(false);
  expect((await listedBattle(fixture))?.settlement).toEqual({ state: 'open' });
  expect(battle.isClosed()).toBe(false);
  expect(told(heldId)).toEqual([[], []]);
  expect(await stored()).toEqual(saved);

  offline.mockRestore();
  await settle(fixture, matchId);
  expect(told(heldId)).toEqual([['Event', 'Close'], []]);
  await expectSettledFrom(saved);
});

it('refuses when the order under way is held after the battle was stopped', async () => {
  const before = await stored();
  const { store } = fixture;
  const append = store.appendCommandBatch.bind(store);
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const saving = jest
    .spyOn(store, 'appendCommandBatch')
    .mockImplementation(async (id, batch) => {
      await gate;
      return append(id, batch);
    });
  const offline = outage();
  await loseGuest();
  const answer = askToSettle(matchId, fixture.host);
  while (!battle.isClosed())
    await new Promise((resolve) => setImmediate(resolve));
  release();
  expect(await answer).toEqual({
    status: 409,
    body: { error: expect.stringContaining('still being saved') },
  });
  saving.mockRestore();
  offline.mockRestore();
  const saved = await stored();
  expect(saved.length).toBeGreaterThan(before.length);
  expect(getMatchHostRegistry().isSettling(matchId)).toBe(false);

  await settle(fixture, matchId);
  await expectSettledFrom(saved);
});
