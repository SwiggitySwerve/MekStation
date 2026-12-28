import {
  describe,
  expect,
  it,
  jest,
  beforeEach,
  afterEach,
} from '@jest/globals';

import { makeGameUnits as makeUnits } from '@/__tests__/helpers/roster';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

import type { IAdaptedUnit } from '@/engine/types';
import type { IWeapon } from '@/simulation/ai/types';

import {
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import {
  nowIso,
  type IIntent,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { openActiveDuel } from './activeDuel.test-helpers';
import { MockWireSocket } from './campaignGrantChannel.test-helpers';
import { isolationAdaptedUnit } from './matchIsolationFixtures';

function makeWeapon(id: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  const position = side === GameSide.Player ? { q: 0, r: -2 } : { q: 0, r: 2 };
  return {
    ...isolationAdaptedUnit(id, side, position),
    weapons: [makeWeapon(`${id}-medium-laser`)],
  };
}

const makeActiveHost = (matchId: string) =>
  openActiveDuel(matchId, { playerId: 'pid_guest', displayName: 'Guest' }, 30, {
    playerUnits: [makeAdaptedUnit('unit-player', GameSide.Player)],
    opponentUnits: [makeAdaptedUnit('unit-opponent', GameSide.Opponent)],
    gameUnits: makeUnits(),
  });

function isGameEvent(value: unknown): value is IGameEvent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    'id' in value
  );
}

function replayEventsFrom(message: IServerMessage): readonly IGameEvent[] {
  if (message.kind !== 'ReplayChunk') {
    return [];
  }
  return message.events.filter(isGameEvent);
}

async function advanceHostToEventCount(
  host: ServerMatchHost,
  store: InMemoryMatchStore,
  matchId: string,
  targetCount: number,
): Promise<readonly IGameEvent[]> {
  let events = await store.getEvents(matchId);
  for (let guard = 0; events.length < targetCount && guard < 50; guard += 1) {
    const intent: IIntent = {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intent: { kind: 'AdvancePhase' },
    };
    const broadcasts = await host.handleIntent(intent);
    const error = broadcasts.find((message) => message.kind === 'Error');
    expect(error).toBeUndefined();
    events = await store.getEvents(matchId);
  }
  expect(events.length).toBeGreaterThanOrEqual(targetCount);
  return events;
}

describe('reconnect persistence integration', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('catches a dropped guest up via replay-stream after reconnect (task 10.2)', async () => {
    const { host, store, matchId } = await makeActiveHost('test-match-10-2');
    const hostSock = new MockWireSocket();
    const guestSock = new MockWireSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(guestSock, 'pid_guest');
    const hostEvents = await advanceHostToEventCount(host, store, matchId, 15);
    const guestHeld = hostEvents.slice(0, 5);
    const lastGuestSequence = guestHeld.at(-1)?.sequence ?? -1;

    host.detachSocket(guestSock);
    await Promise.resolve();
    await Promise.resolve();
    const reconnectedGuestSock = new MockWireSocket();
    host.attachSocket(reconnectedGuestSock, 'pid_guest');
    await host.handleSessionJoin(
      reconnectedGuestSock,
      'pid_guest',
      lastGuestSequence,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    await Promise.resolve();

    const replayedEvents = reconnectedGuestSock.sent.flatMap((send) =>
      replayEventsFrom(send),
    );
    const expectedTail = hostEvents.slice(guestHeld.length);
    expect(replayedEvents.map((event) => event.id)).toEqual(
      expectedTail.map((event) => event.id),
    );
  });

  it('lets a dropped host rejoin inside the grace window and replays its missed tail (task 10.4)', async () => {
    const { host, store, matchId } = await makeActiveHost('test-match-10-4');
    const hostSock = new MockWireSocket();
    const guestSock = new MockWireSocket();
    host.attachSocket(hostSock, 'pid_host');
    host.attachSocket(guestSock, 'pid_guest');
    const hostEvents = await advanceHostToEventCount(host, store, matchId, 10);
    host.detachSocket(hostSock);
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(10000);
    await Promise.resolve();

    const hostSock2 = new MockWireSocket();
    host.attachSocket(hostSock2, 'pid_host');
    await host.handleSessionJoin(
      hostSock2,
      'pid_host',
      hostEvents[7]?.sequence ?? -1,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    await Promise.resolve();

    const replayedEvents = hostSock2.sent.flatMap((send) =>
      replayEventsFrom(send),
    );
    expect(hostSock2.sent.map((send) => send.kind)).toEqual(
      expect.arrayContaining(['ReplayStart', 'ReplayEnd']),
    );
    expect(replayedEvents.map((event) => event.id)).toEqual(
      hostEvents.slice(8).map((event) => event.id),
    );
  });
});
