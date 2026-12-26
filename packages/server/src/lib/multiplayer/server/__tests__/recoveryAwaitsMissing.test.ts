/**
 * A player of a hosted match who is not connected is awaited as one who just
 * lost the connection, once somebody is: after a server restart, and in a
 * battle they never opened. Nobody loses for it.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import {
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

const awaited = () => battle.host.getAwaitedSlotsForTests();

/** The last pause or resume a player was told about. */
const told = (playerId: string) =>
  battle.sockets
    .get(playerId)!
    .kinds()
    .filter((kind) => kind === 'MatchPaused' || kind === 'MatchResumed')
    .at(-1);

describe('a hosted match after a server restart', () => {
  it('is not paused while nobody has opened it', async () => {
    await open({ versus: true });
    await battle.restartByBootSweep();
    await battle.graceExpires();
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(await battle.ended()).toBe(false);
  });

  it('awaits the players, not somebody who only watches', async () => {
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
    await battle.join('host');
    expect(awaited()).toEqual(['bravo-1']);
    await battle.join('guest');
    expect(awaited()).toEqual([]);
  });

  it.each([
    ['host', 'bravo-1'],
    ['guest', 'alpha-1'],
  ])('awaits the rival of the %s who returns', async (returned, slot) => {
    await open({ versus: true });
    await battle.restartByBootSweep();
    await battle.join(returned);
    expect(awaited()).toEqual([slot]);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    expect(told(returned)).toBe('MatchPaused');
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
  });

  it('plays on when both return, one after the other', async () => {
    await open({ versus: true });
    await battle.restartByBootSweep();
    await battle.join('host');
    await battle.join('guest');
    expect(awaited()).toEqual([]);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(told('host')).toBe('MatchResumed');
    expect(told('guest')).toBe('MatchResumed');
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
  });

  it('awaits both rivals and the teammate in a two-against-two match', async () => {
    await open({ teams: true });
    await battle.restartByBootSweep();
    await battle.join('host');
    expect([...awaited()].sort()).toEqual(['alpha-2', 'bravo-1', 'bravo-2']);
    await battle.join('guest');
    await battle.join('rival');
    await battle.join('ally');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(told('host')).toBe('MatchResumed');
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

  it.each([true, false])('is awaited, after a restart: %s', async (restart) => {
    if (restart) {
      await open({ versus: true, neverJoined: ['guest'] });
      await battle.restartByBootSweep();
    } else await unopened({ versus: true });
    await battle.join('host');
    expect(awaited()).toEqual(['bravo-1']);
    expect(battle.host.isPausedForReconnect()).toBe(true);
    await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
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

  it('leaves their units to the teammate who asks', async () => {
    await unopened({ teams: true });
    for (const playerId of ['guest', 'host', 'rival'])
      await battle.join(playerId);
    expect(awaited()).toEqual(['alpha-2']);
    await battle.awayTimeCounts();
    const takeOver = { kind: 'TakeOver', slotId: 'alpha-2' } as const;
    expect(refusals(await battle.order('host', takeOver))).toEqual([]);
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
