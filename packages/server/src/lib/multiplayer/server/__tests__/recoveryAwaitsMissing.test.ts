/**
 * A player of a hosted match who is not connected is awaited as one who just
 * lost the connection, once a player is: after a server restart, and in a
 * battle they never opened.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import { RECONNECT_GRACE_MS } from '@/types/multiplayer/Protocol';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';

// The browser match log does not exist on the server.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

let battle: CrewBattle;

async function open(options: ICrewOptions): Promise<void> {
  battle = await CrewBattle.open(options);
  // Only the reconnect timer is simulated; the store and queue are real.
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });
}

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

const awaited = () =>
  battle.host.getPendingPeersForTests().map(({ slotId }) => slotId);

const forfeit = (by: string) => battle.order(by, { kind: 'ForfeitMatch' });

/** The last pause or resume a player was told about. */
const told = (playerId: string) =>
  battle.sockets
    .get(playerId)!
    .kinds()
    .filter((kind) => kind === 'MatchPaused' || kind === 'MatchResumed')
    .at(-1);

describe('a hosted match after a server restart', () => {
  it('runs no reconnect time while nobody has opened it', async () => {
    await open({ versus: true });
    await battle.restartByBootSweep();
    await battle.graceExpires();
    expect(awaited()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(await battle.ended()).toBe(false);
  });

  it('runs none for somebody who only watches', async () => {
    await open({
      versus: true,
      separateGm: true,
      meta: (meta) => ({
        ...meta,
        hostPlayerId: 'host',
        seats: [
          ...meta.seats!,
          {
            slotId: 'spectator-1',
            side: 'Alpha',
            seatNumber: 2,
            kind: 'spectator',
            occupant: { playerId: 'gm', displayName: 'gm' },
            ready: true,
          },
        ],
      }),
    });
    // The boot sweep releases watchers' seats; this one keeps the seat.
    await battle.restart();
    await battle.join('gm');
    expect(awaited()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });

  it.each([
    ['host', 'bravo-1', 'player'],
    ['guest', 'alpha-1', 'opponent'],
  ])(
    'awaits the rival of the %s who returns, and concedes for them in time',
    async (returned, slot, winner) => {
      await open({ versus: true });
      await battle.restartByBootSweep();
      await battle.join(returned);
      expect(awaited()).toEqual([slot]);
      expect(battle.host.isPausedForReconnect()).toBe(true);
      expect(told(returned)).toBe('MatchPaused');
      await battle.graceExpires();
      expect(await battle.ended()).toBe(true);
      expect(battle.state.result).toMatchObject({ winner });
    },
  );

  it.each([false, true])(
    'lets the host win by forfeit at once (rival already awaited: %s)',
    async (dropped) => {
      await open({ versus: true });
      if (dropped) await battle.drop('guest');
      await battle.restartByBootSweep();
      await battle.join('host');
      expect(refusals(await forfeit('host'))).toEqual([]);
      expect(battle.state.result).toMatchObject({ winner: 'player' });
    },
  );

  it('plays on when both return, one after the other', async () => {
    await open({ versus: true });
    await battle.restartByBootSweep();
    await battle.join('host');
    await battle.join('guest');
    expect(awaited()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(told('host')).toBe('MatchResumed');
    expect(told('guest')).toBe('MatchResumed');
    expect(refusals(await forfeit('host'))).toHaveLength(1);
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
  });

  it('awaits both rivals and the teammate in a two-against-two match', async () => {
    await open({ teams: true });
    await battle.restartByBootSweep();
    await battle.join('host');
    expect(awaited().sort()).toEqual(['alpha-2', 'bravo-1', 'bravo-2']);
    await battle.join('guest');
    expect(refusals(await forfeit('host'))).toHaveLength(1);
    await battle.join('rival');
    await battle.join('ally');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(told('host')).toBe('MatchResumed');
  });

  it('concedes a two-against-two side whose two players stay away', async () => {
    await open({ teams: true });
    await battle.restartByBootSweep();
    await battle.join('host');
    await battle.join('ally');
    await battle.graceExpires();
    expect(await battle.ended()).toBe(true);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });
});

describe('a player of a hosted match who never opened the battle', () => {
  /** A battle nobody has connected to yet, so every timer is simulated. */
  const unopened = (options: ICrewOptions) =>
    open({
      ...options,
      neverJoined: options.teams
        ? ['host', 'ally', 'guest', 'rival']
        : ['host', 'guest'],
    });

  it('is awaited after a restart and loses when the time runs out', async () => {
    await open({ versus: true, neverJoined: ['guest'] });
    await battle.restartByBootSweep();
    await battle.join('host');
    expect(awaited()).toEqual(['bravo-1']);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await battle.graceExpires();
    expect(await battle.ended()).toBe(true);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });

  it('leaves a replay when the time runs out', async () => {
    // As real games run: without the journal mirror.
    await unopened({ versus: true, authority: false });
    const library = await mkdtemp(path.join(tmpdir(), 'timed-out-'));
    jest.spyOn(process, 'cwd').mockReturnValue(library);
    jest.replaceProperty(process.env, 'NODE_ENV', 'development');
    try {
      await battle.join('host');
      await battle.graceExpires();
      // The replay is written behind the battle's own queue.
      for (let turn = 0; turn < 2000; turn += 1) {
        if (battle.store.replayMarks.isSaved(CREW_MATCH)) break;
        await nextTurn();
      }
      expect((await readReplayIndex()).map(({ id }) => id)).toEqual([
        CREW_MATCH,
      ]);
    } finally {
      await rm(library, { recursive: true, force: true });
    }
  });

  it('can be forfeited against after a restart', async () => {
    await open({ versus: true, neverJoined: ['guest'] });
    await battle.restartByBootSweep();
    await battle.join('host');
    expect(refusals(await forfeit('host'))).toEqual([]);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });

  it('gets the full reconnect time from the first connection, no restart', async () => {
    await unopened({ versus: true });
    await battle.join('host');
    expect(awaited()).toEqual(['bravo-1']);
    jest.advanceTimersByTime(RECONNECT_GRACE_MS - 1);
    await battle.idle();
    expect(await battle.ended()).toBe(false);
    jest.advanceTimersByTime(1);
    await battle.idle();
    expect(await battle.ended()).toBe(true);
    expect(battle.state.result).toMatchObject({ winner: 'player' });
  });

  it('plays on when the page finishes loading in time', async () => {
    await unopened({ versus: true });
    await battle.join('host');
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await battle.join('guest');
    expect(awaited()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
  });

  it('leaves their units to a teammate, the host first', async () => {
    await unopened({ teams: true });
    for (const playerId of ['guest', 'host', 'rival'])
      await battle.join(playerId);
    expect(awaited()).toEqual(['alpha-2']);
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
    expect(await battle.controlChanges()).toMatchObject([
      {
        unitId: 'unit-ally',
        ownerPlayerId: 'ally',
        controllerPlayerId: 'host',
        reason: 'owner-disconnected',
      },
    ]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
  });
});
