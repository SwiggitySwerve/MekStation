/**
 * Nobody loses a hosted battle because they are away. It waits without a time,
 * a teammate or the computer plays only by decision, and the player has their
 * units back from the next phase (owner decision, 25 December 2026).
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { emptySpectatorSeat } from '@/types/multiplayer/Lobby';

import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  fakeTimeouts,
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
  fakeTimeouts();
}

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

/** `gm` hosts the two-against-two battle from a watcher's seat. */
const LED: ICrewOptions = {
  teams: true,
  separateGm: true,
  meta: (meta: IMatchMeta) => ({
    ...meta,
    playerIds: ['gm', ...meta.playerIds],
    seats: [
      ...meta.seats!,
      {
        ...emptySpectatorSeat(1),
        occupant: { playerId: 'gm', displayName: 'gm' },
      },
    ],
  }),
};

type FrameOf<K extends IServerMessage['kind']> = Extract<
  IServerMessage,
  { kind: K }
>;
const last = <K extends IServerMessage['kind']>(playerId: string, kind: K) =>
  battle.sockets
    .get(playerId)!
    .frames.filter((frame): frame is FrameOf<K> => frame.kind === kind)
    .at(-1);

const order = async (by: string, intent: IIntent['intent']) =>
  refusals(await battle.order(by, intent));
const computer = (by: string, slotId: string) =>
  order(by, { kind: 'MarkSeatAi', slotId });
const markAway = (by: string, slotId: string) =>
  order(by, { kind: 'MarkAway', slotId });
/** Asks the player and lets the thirty seconds pass without an answer. */
const nobodyThere = async (by: string, slotId: string) => {
  const refused = await markAway(by, slotId);
  jest.advanceTimersByTime(30_000);
  await battle.idle();
  return refused;
};
const lobbyAway = (playerId: string) => last(playerId, 'LobbyUpdated')?.away;
const waits = () => battle.host.isPausedForReconnect();
const REFUSED = [expect.stringContaining('INVALID_INTENT')];

/** Who plays the unit, and how often that changed. */
const changes = async (unitId: string) =>
  (await battle.controlChanges())
    .filter((change) => (change as { unitId: string }).unitId === unitId)
    .map(
      (change) => (change as { controllerPlayerId: string }).controllerPlayerId,
    );

describe('the battle waits without a time', () => {
  it.each([
    ['a lost connection', false],
    ['a server restart', true],
  ])('for a rival after %s', async (_what, restart) => {
    await open({ versus: true });
    await battle.drop('guest');
    if (restart) {
      await battle.restartByBootSweep();
      await battle.join('host');
    }
    for (let minutes = 0; minutes < 30; minutes += 1)
      await battle.graceExpires();
    expect(await battle.ended()).toBe(false);
    expect(waits()).toBe(true);
    const paused = last('host', 'MatchPaused');
    expect(paused).toMatchObject({ pendingSlots: ['bravo-1'] });
    expect(paused).not.toHaveProperty('graceRemainingMs');
    await battle.join('guest');
    expect(waits()).toBe(false);
  });

  it('also for a whole side, and names who is still missing', async () => {
    await open({ teams: true });
    await battle.lose('guest');
    await battle.lose('rival');
    expect(await battle.ended()).toBe(false);
    expect(await battle.controlChanges()).toEqual([]);
    expect(last('host', 'MatchPaused')?.pendingSlots).toEqual([
      'bravo-1',
      'bravo-2',
    ]);
    await battle.join('rival');
    expect(last('host', 'MatchPaused')?.pendingSlots).toEqual(['bravo-1']);
  });

  it('for a game master who only leads, and nobody replaces them', async () => {
    await open(LED);
    await battle.lose('gm');
    expect(waits()).toBe(true);
    expect(last('guest', 'MatchPaused')?.pendingSlots).toEqual(['spectator-1']);
    expect((await battle.store.getMatchMeta(CREW_MATCH)).hostPlayerId).toBe(
      'gm',
    );
    await battle.restart();
    for (const player of ['host', 'ally', 'guest', 'rival'])
      await battle.join(player);
    expect(waits()).toBe(true);
    await battle.join('gm');
    expect(waits()).toBe(false);
  });

  it('lets nobody make the missing side lose', async () => {
    await open({ versus: true });
    await battle.drop('guest');
    expect(await order('host', { kind: 'ForfeitMatch' })).toEqual(REFUSED);
    expect(await battle.ended()).toBe(false);
  });

  it('but a player may still concede', async () => {
    await open({ versus: true });
    await battle.drop('guest');
    expect(await order('host', { kind: 'Concede', side: 'player' })).toEqual(
      [],
    );
    expect(battle.state.result).toMatchObject({ winner: 'opponent' });
    expect(waits()).toBe(false);
    expect(last('host', 'MatchResumed')).toBeDefined();
  });
});

describe('who decides who plays meanwhile', () => {
  it('the only other player, who gets only the computer', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    await battle.away('guest');
    expect(
      await order('host', { kind: 'TakeOver', slotId: 'bravo-1' }),
    ).toEqual(REFUSED);
    expect(await computer('host', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual(['computer']);
    expect(waits()).toBe(false);
    // The computer has given the order that was due, and the seat stays.
    expect(battle.activeUnitId).not.toBe('unit-guest');
    expect(
      (await battle.store.getMatchMeta(CREW_MATCH)).seats?.[1],
    ).toMatchObject({ kind: 'human', occupant: { playerId: 'guest' } });
  });

  it('confirms the order to its sender, and to nobody else', async () => {
    await open({ versus: true });
    await battle.away('guest');
    const sender = crewSocket();
    await battle.host.admitSocket(sender, 'host', 'host-connection');
    expect(await computer('host', 'bravo-1')).toEqual([]);
    expect(sender.kinds()).toContain('IntentAck');
    expect(last('host', 'IntentAck')).toBeUndefined();
  });

  it('the teammate, not the host of the other side', async () => {
    await open({ teams: true });
    await battle.away('rival');
    expect(await computer('host', 'bravo-2')).toEqual(REFUSED);
    expect(await changes('unit-rival')).toEqual([]);
    expect(
      await order('guest', { kind: 'TakeOver', slotId: 'bravo-2' }),
    ).toEqual([]);
    expect(await changes('unit-rival')).toEqual(['guest']);
  });

  it('without a teammate everybody else together, and all see who agreed', async () => {
    await open({ teams: true });
    await battle.away('guest');
    await battle.away('rival');
    expect(await computer('host', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual([]);
    expect(waits()).toBe(true);
    expect(last('ally', 'LobbyUpdated')?.away?.votes).toEqual([
      { slotId: 'bravo-1', by: 'host', standIn: 'computer' },
    ]);
    expect(await computer('ally', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual(['computer']);
    expect(last('ally', 'MatchPaused')?.pendingSlots).toEqual(['bravo-2']);
  });

  it('forgets an answer when the player was back in between', async () => {
    await open({ teams: true });
    await battle.away('guest');
    await battle.away('rival');
    await computer('host', 'bravo-1');
    await battle.join('guest');
    await battle.away('guest');
    await computer('ally', 'bravo-1');
    expect(await changes('unit-guest')).toEqual([]);
  });

  it('the game master alone, who names a teammate of that side', async () => {
    await open(LED);
    await battle.away('rival');
    expect(
      await order('guest', { kind: 'TakeOver', slotId: 'bravo-2' }),
    ).toEqual(REFUSED);
    for (const playerId of ['host', 'gm'])
      expect(
        await order('gm', { kind: 'TakeOver', slotId: 'bravo-2', playerId }),
      ).toEqual(REFUSED);
    expect(
      await order('gm', {
        kind: 'TakeOver',
        slotId: 'bravo-2',
        playerId: 'guest',
      }),
    ).toEqual([]);
    expect(await changes('unit-rival')).toEqual(['guest']);
  });

  it('plays on with the computer alone until a player is back', async () => {
    await open({ ...LED, turnLimit: 40 });
    for (const [player, slotId] of [
      ['host', 'alpha-1'],
      ['ally', 'alpha-2'],
      ['guest', 'bravo-1'],
      ['rival', 'bravo-2'],
    ]) {
      await battle.away(player);
      if (player === 'rival') {
        await battle.join('host');
        jest.useRealTimers();
      }
      expect(await computer('gm', slotId)).toEqual([]);
    }
    for (let step = 0; step < 400; step += 1) {
      if ((await changes('unit-host')).length > 1) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
      await battle.idle();
    }
    expect(await changes('unit-host')).toEqual(['computer', 'host']);
  });
});

describe('the player is back', () => {
  it('commands again from the next phase, after every dropout, once', async () => {
    await open({ versus: true });
    for (const round of [1, 2]) {
      await battle.untilActive('unit-guest');
      await battle.away('guest');
      await computer('host', 'bravo-1');
      await battle.join('guest');
      expect(await changes('unit-guest')).toHaveLength(2 * round - 1);
      await battle.nextPhase('host');
      expect((await changes('unit-guest')).slice(-2)).toEqual([
        'computer',
        'guest',
      ]);
      await battle.untilActive('unit-guest');
      expect(refusals(await battle.pass('guest', 'unit-guest'))).toEqual([]);
      expect(await changes('unit-guest')).toHaveLength(2 * round);
    }
  });

  it('also when the server restarted while the computer played', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    await battle.away('guest');
    await computer('host', 'bravo-1');
    await battle.restart();
    await battle.join('host');
    expect(waits()).toBe(false);
    await battle.join('guest');
    await battle.nextPhase('host');
    expect(await changes('unit-guest')).toEqual(['computer', 'guest']);
  });
});

describe('a player who is connected but asleep', () => {
  it('is marked by who decides, and any order of theirs ends it', async () => {
    await open({ teams: true });
    await battle.untilActive('unit-guest');
    expect(await markAway('host', 'bravo-1')).toEqual(REFUSED);
    expect(await markAway('guest', 'bravo-1')).toEqual(REFUSED);
    expect(waits()).toBe(false);
    expect(await nobodyThere('rival', 'bravo-1')).toEqual([]);
    expect(last('guest', 'MatchPaused')?.pendingSlots).toEqual(['bravo-1']);
    expect(last('host', 'LobbyUpdated')?.away?.marked).toEqual(['guest']);
    expect(refusals(await battle.pass('guest', 'unit-guest'))).toEqual([]);
    expect(waits()).toBe(false);
    expect(last('host', 'LobbyUpdated')?.away).toEqual({
      marked: [],
      votes: [],
      answered: ['guest'],
    });
  });

  it('stays marked through a new connection and a restart, until one press', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    await nobodyThere('host', 'bravo-1');
    await computer('host', 'bravo-1');
    await battle.drop('guest');
    await battle.join('guest');
    await battle.nextPhase('host');
    await battle.restart();
    await battle.join('host');
    await battle.join('guest');
    expect(await changes('unit-guest')).toEqual(['computer']);
    expect(waits()).toBe(false);
    expect(await order('guest', { kind: 'EndAway' })).toEqual([]);
    await battle.nextPhase('host');
    expect(await changes('unit-guest')).toEqual(['computer', 'guest']);
  });
});

describe('a connected player is asked before they count as away', () => {
  it('for thirty seconds, and nobody decides about them until then', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    expect(await markAway('host', 'bravo-1')).toEqual([]);
    expect(await computer('host', 'bravo-1')).toEqual(REFUSED);
    for (const player of ['host', 'guest'])
      expect(last(player, 'LobbyUpdated')?.away).toEqual({
        marked: [],
        votes: [],
        asked: ['guest'],
      });
    jest.advanceTimersByTime(29_000);
    await battle.idle();
    expect(waits()).toBe(false);
    // Asking again does not start or shorten the time.
    expect(await markAway('host', 'bravo-1')).toEqual(REFUSED);
    jest.advanceTimersByTime(1_000);
    await battle.idle();
    expect(waits()).toBe(true);
    expect(last('host', 'LobbyUpdated')?.away).toEqual({
      marked: ['guest'],
      votes: [],
    });
    expect(await computer('host', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual(['computer']);
  });

  it.each([
    ['a press', { kind: 'EndAway' }],
    ['a refused order', { kind: 'Pass', unitId: 'unit-host' }],
  ] as const)('and %s answers it', async (_what, intent) => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    await markAway('host', 'bravo-1');
    await order('guest', intent);
    expect(lobbyAway('host')?.asked).toBeUndefined();
    jest.advanceTimersByTime(60_000);
    await battle.idle();
    expect(waits()).toBe(false);
  });

  it('also by a game master, and a lost connection needs no question', async () => {
    await open(LED);
    await battle.untilActive('unit-guest');
    await markAway('gm', 'bravo-1');
    expect(waits()).toBe(false);
    await battle.away('guest');
    expect(waits()).toBe(true);
    expect(last('host', 'LobbyUpdated')?.away).toBeUndefined();
    expect(await computer('gm', 'bravo-1')).toEqual([]);
    await battle.join('guest');
    jest.advanceTimersByTime(60_000);
    await battle.nextPhase('host');
    expect(await changes('unit-guest')).toEqual(['computer', 'guest']);
  });

  it('and a restart drops the question', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    await markAway('host', 'bravo-1');
    await battle.restart();
    await battle.join('host');
    await battle.join('guest');
    jest.advanceTimersByTime(60_000);
    await battle.idle();
    expect(lobbyAway('host')).toBeUndefined();
    expect(waits()).toBe(false);
  });
});

describe('the battle goes on when the wait ends', () => {
  it.each([
    ['says so', { kind: 'EndAway' }],
    ['gives an order that is refused', { kind: 'Pass', unitId: 'unit-host' }],
  ] as const)(
    'on the turn of the computer, once the last player %s',
    async (_what, intent) => {
      await open({ teams: true });
      await battle.untilActive('unit-rival');
      // Marked before the battle came to where another player has to act.
      await battle.store.updateMatchMeta(CREW_MATCH, {
        away: { marked: ['guest'], votes: [] },
      });
      await battle.restart();
      for (const player of ['host', 'ally', 'guest', 'rival'])
        await battle.join(player);
      await battle.away('rival');
      // Nobody of that side is here, so the other side decides.
      for (const by of ['host', 'ally']) await computer(by, 'bravo-2');
      expect(await changes('unit-rival')).toEqual(['computer']);
      expect(waits()).toBe(true);
      expect(battle.activeUnitId).toBe('unit-rival');
      await order('guest', intent);
      expect(waits()).toBe(false);
      expect(battle.activeUnitId).not.toBe('unit-rival');
    },
  );

  it('and waits again after the battle went back', async () => {
    await open({ versus: true, meta: (meta) => meta });
    await battle.untilActive('unit-guest');
    await battle.away('guest');
    const sequence = battle.host.getSessionForTests().events.at(-1)!.sequence;
    await computer('host', 'bravo-1');
    expect(waits()).toBe(false);
    await battle.rewindTo(sequence);
    expect(waits()).toBe(true);
    expect(refusals(await battle.pass('host', 'unit-host'))[0]).toContain(
      'MATCH_PAUSED',
    );
    await battle.join('guest');
    expect(waits()).toBe(false);
    expect(last('host', 'MatchResumed')).toBeDefined();
  });
});

describe('open answers count again when somebody comes or goes', () => {
  const hostAnswers = async () => {
    await open({ teams: true });
    await battle.untilActive('unit-host');
    await battle.away('guest');
    await battle.away('rival');
    await computer('host', 'bravo-1');
    expect(await changes('unit-guest')).toEqual([]);
  };

  it('keeps an answer during restart grace but waits to act on it', async () => {
    await hostAnswers();
    await battle.restart();
    await battle.join('host');
    await battle.join('ally');
    expect(await changes('unit-guest')).toEqual([]);
    await battle.awayTimeCounts();
    expect(await computer('ally', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual(['computer']);
  });

  it('when another who decides loses the connection', async () => {
    await hostAnswers();
    await battle.away('ally');
    expect(await changes('unit-guest')).toEqual(['computer']);
    expect(last('host', 'LobbyUpdated')?.away).toBeUndefined();
    expect(last('host', 'MatchPaused')?.pendingSlots).not.toContain('bravo-1');
  });

  it('when another who decides is marked as away', async () => {
    await hostAnswers();
    await nobodyThere('host', 'alpha-2');
    expect(await changes('unit-guest')).toEqual(['computer']);
  });

  it('when a teammate with an answer of their own is back', async () => {
    await open({ teams: true });
    await battle.away('guest');
    await computer('host', 'bravo-1');
    await battle.away('rival');
    await computer('host', 'bravo-1');
    await battle.join('rival');
    // Now the teammate alone decides, and has not said anything.
    expect(await changes('unit-guest')).toEqual([]);
    expect(await computer('rival', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual(['computer']);
  });

  it('and an answer that could not be carried out is tried again', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    await battle.away('guest');
    const append = battle.store.appendCommandBatch;
    const failing = jest
      .spyOn(battle.store, 'appendCommandBatch')
      .mockImplementation(async (matchId, batch) => {
        if (batch.commandId.startsWith('coop-control:'))
          throw new Error('injected-store-failure');
        return append(matchId, batch);
      });
    expect((await computer('host', 'bravo-1'))[0]).toContain('STORE_FAILURE');
    expect(await changes('unit-guest')).toEqual([]);
    expect(waits()).toBe(true);
    failing.mockRestore();
    expect(await computer('host', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual(['computer']);
    expect(waits()).toBe(false);
  });
});

describe('giving up for a side', () => {
  const concede = (by: string, side: 'player' | 'opponent') =>
    order(by, { kind: 'Concede', side });

  it.each(['computer', 'guest', null])(
    'needs only those who are here, with %s in the place of the absent one',
    async (standIn) => {
      await open({ teams: true });
      await battle.away('rival');
      if (standIn === 'computer') await computer('guest', 'bravo-2');
      if (standIn === 'guest')
        await order('guest', { kind: 'TakeOver', slotId: 'bravo-2' });
      expect(await concede('host', 'opponent')).toEqual(REFUSED);
      expect(await battle.ended()).toBe(false);
      expect(await concede('guest', 'opponent')).toEqual([]);
      expect(battle.state.result).toMatchObject({ winner: 'player' });
    },
  );

  it('still needs a teammate who is back but not yet in command', async () => {
    await open({ teams: true });
    await battle.untilActive('unit-guest');
    await battle.away('rival');
    await order('guest', { kind: 'TakeOver', slotId: 'bravo-2' });
    await battle.join('rival');
    expect(battle.commander('unit-rival')).toBe('guest');
    expect(await concede('guest', 'opponent')).toEqual([]);
    expect(await battle.ended()).toBe(false);
  });
});

it('hides the unit, not the change, from the other side of a hidden battle', async () => {
  await open({
    versus: true,
    mapRadius: 20,
    meta: (meta) => ({
      ...meta,
      config: { ...meta.config, fogOfWar: true },
      unitBootstrap: meta.unitBootstrap?.map((unit) => ({
        ...unit,
        startHex: { q: unit.side === 'player' ? -18 : 18, r: 0 },
      })),
    }),
  });
  await battle.away('guest');
  expect(await computer('host', 'bravo-1')).toEqual([]);
  const told = JSON.stringify(
    battle.sockets.get('host')!.frames.filter(({ kind }) => kind === 'Event'),
  );
  expect(told).toContain('given-to-computer');
  expect(told).not.toContain('unit-guest');
});

it('tells the other side of a hidden battle once, however many units wait', async () => {
  const shown = (frames: readonly IServerMessage[]) =>
    frames.flatMap((frame) =>
      frame.kind === 'Event' &&
      JSON.stringify(frame).includes('unit_control_changed')
        ? [JSON.stringify(frame)]
        : [],
    );
  await open({
    versus: true,
    mapRadius: 20,
    arrivals: { 'unit-guest-3': 4 },
    meta: (meta) => ({
      ...meta,
      config: { ...meta.config, fogOfWar: true },
      unitBootstrap: [
        ...meta.unitBootstrap!,
        ...['unit-guest-2', 'unit-guest-3'].map((unitId, index) => ({
          ...meta.unitBootstrap![1],
          unitId,
          startHex: { q: 4, r: index + 1 },
        })),
      ].map((unit, index) => ({
        ...unit,
        startHex: { q: unit.side === 'player' ? -18 : 18, r: -index },
      })),
    }),
  });
  await battle.away('guest');
  const events = () =>
    battle.sockets
      .get('host')!
      .kinds()
      .filter((kind) => kind === 'Event').length;
  const before = events();
  await computer('host', 'bravo-1');
  expect(await battle.controlChanges()).toHaveLength(3);
  const told = shown(battle.sockets.get('host')!.frames);
  expect(told).toHaveLength(1);
  // No empty message gives the number away either.
  expect(events() - before).toBe(1);
  expect(told[0]).not.toContain('unit-guest');
  await battle.join('guest');
  await battle.nextPhase('host');
  expect(await battle.controlChanges()).toHaveLength(6);
  expect(shown(battle.sockets.get('host')!.frames)).toHaveLength(2);
});

describe('a lost connection has twenty seconds to come back', () => {
  it('in which the battle waits and nobody can stand in', async () => {
    await open({ versus: true });
    await battle.drop('guest');
    expect(waits()).toBe(true);
    expect(lobbyAway('host')?.reconnecting).toEqual(['guest']);
    jest.advanceTimersByTime(19_000);
    await battle.idle();
    expect(await computer('host', 'bravo-1')).toEqual(REFUSED);
    jest.advanceTimersByTime(1_000);
    await battle.idle();
    expect(lobbyAway('host')).toBeUndefined();
    expect(await computer('host', 'bravo-1')).toEqual([]);
    expect(await changes('unit-guest')).toEqual(['computer']);
  });

  it('only announces the real expiry after everyone returned from a restart', async () => {
    await open({ versus: true });
    await battle.restart();
    await battle.join('host');
    await battle.join('guest');
    jest.advanceTimersByTime(1000);
    await battle.drop('guest');
    const updates = () =>
      battle.sockets
        .get('host')!
        .kinds()
        .filter((kind) => kind === 'LobbyUpdated').length;
    const before = updates();
    jest.advanceTimersByTime(19000);
    await battle.idle();
    expect(updates()).toBe(before);
    jest.advanceTimersByTime(1000);
    await battle.idle();
    expect(updates()).toBe(before + 1);
  });

  it('starts again with every lost connection', async () => {
    await open({ versus: true });
    await battle.drop('guest');
    jest.advanceTimersByTime(15_000);
    await battle.join('guest');
    expect(lobbyAway('host')).toBeUndefined();
    await battle.drop('guest');
    jest.advanceTimersByTime(15_000);
    await battle.idle();
    expect(await computer('host', 'bravo-1')).toEqual(REFUSED);
  });

  it('and after a restart, from the first player on', async () => {
    await open({ versus: true });
    await battle.away('guest');
    await battle.restart();
    jest.advanceTimersByTime(60_000);
    await battle.join('host');
    expect(lobbyAway('host')?.reconnecting).toEqual(['guest']);
    expect(await computer('host', 'bravo-1')).toEqual(REFUSED);
    await battle.awayTimeCounts();
    expect(lobbyAway('host')).toBeUndefined();
    expect(await computer('host', 'bravo-1')).toEqual([]);
  });

  it('in which they still decide, and then the answers count again', async () => {
    await open({ teams: true });
    await battle.away('guest');
    await battle.away('rival');
    await computer('host', 'bravo-1');
    await battle.drop('ally');
    expect(await changes('unit-guest')).toEqual([]);
    await battle.awayTimeCounts();
    expect(await changes('unit-guest')).toEqual(['computer']);
  });

  it('in which a game master cannot name them as a stand-in', async () => {
    await open(LED);
    await battle.away('rival');
    await battle.drop('guest');
    expect(
      await order('gm', {
        kind: 'TakeOver',
        slotId: 'bravo-2',
        playerId: 'guest',
      }),
    ).toEqual(REFUSED);
  });

  it('in which a teammate cannot give up for them', async () => {
    await open({ teams: true });
    await battle.drop('rival');
    const concede = { kind: 'Concede', side: 'opponent' } as const;
    await order('guest', concede);
    expect(await battle.ended()).toBe(false);
    await battle.awayTimeCounts();
    await order('guest', concede);
    expect(await battle.ended()).toBe(true);
  });

  it('and no clock outlives the match', async () => {
    await open({ versus: true });
    await battle.drop('guest');
    battle.host.stopServing();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('nobody is pestered with the question', () => {
  it('for two minutes after an answer', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-guest');
    await markAway('host', 'bravo-1');
    await order('guest', { kind: 'EndAway' });
    expect(lobbyAway('host')?.answered).toEqual(['guest']);
    jest.advanceTimersByTime(119_000);
    await battle.idle();
    expect(await markAway('host', 'bravo-1')).toEqual(REFUSED);
    jest.advanceTimersByTime(1_000);
    await battle.idle();
    expect(lobbyAway('host')).toBeUndefined();
    expect(await markAway('host', 'bravo-1')).toEqual([]);
  });

  it('does not mark a player during a pause for another connection', async () => {
    await open({ teams: true });
    await battle.untilActive('unit-guest');
    expect(await markAway('rival', 'bravo-1')).toEqual([]);
    await battle.drop('ally');
    jest.advanceTimersByTime(30000);
    await battle.idle();
    expect(waits()).toBe(true);
    expect(await computer('rival', 'bravo-1')).toEqual(REFUSED);
    expect(lobbyAway('guest')?.marked ?? []).toEqual([]);
    expect(await changes('unit-guest')).toEqual([]);
  });

  it('while the battle waits for somebody else', async () => {
    await open({ versus: true });
    await battle.untilActive('unit-host');
    expect(await markAway('host', 'bravo-1')).toEqual(REFUSED);
    // Between two phases whoever asks could go on themselves.
    await battle.passUntil(() => battle.activeUnitId === null);
    expect(await markAway('host', 'bravo-1')).toEqual(REFUSED);
  });

  it('but a game master who gives no orders may ask between two phases', async () => {
    await open(LED);
    await battle.passUntil(() => battle.activeUnitId === null);
    if (battle.state.phase === 'initiative') await battle.nextPhase('host');
    await battle.passUntil(() => battle.activeUnitId === null);
    expect(await markAway('gm', 'bravo-1')).toEqual([]);
  });

  it.each([true, false])(
    'and an open question ends with the battle, waiting: %s',
    async (paused) => {
      await open({ teams: true });
      await battle.untilActive('unit-guest');
      expect(await markAway('rival', 'bravo-1')).toEqual([]);
      if (paused) await battle.away('ally');
      expect(waits()).toBe(paused);
      expect(lobbyAway('guest')?.asked).toEqual(['guest']);
      await order('host', { kind: 'Concede', side: 'player' });
      if (!paused) await order('ally', { kind: 'Concede', side: 'player' });
      expect(await battle.ended()).toBe(true);
      expect(lobbyAway('guest')?.asked).toBeUndefined();
      jest.advanceTimersByTime(60_000);
      await battle.idle();
      expect(lobbyAway('guest')?.marked ?? []).toEqual([]);
    },
  );
});
