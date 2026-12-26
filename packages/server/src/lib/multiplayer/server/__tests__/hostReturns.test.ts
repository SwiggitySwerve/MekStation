/**
 * The first host of a hosted match gets the role back when they return within
 * the reconnect time. Later the role stays with whoever took over, and one who
 * only took over never has this right.
 */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';

import { fogAccess } from '../fogFrames';
import {
  CREW_MATCH,
  CrewBattle,
  fakeTimeouts,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';
import { openSeated } from './seatedMatch.test-helpers';

let battle: CrewBattle;

async function open(options: ICrewOptions): Promise<void> {
  battle = await CrewBattle.open(options);
}

afterEach(async () => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  await battle.dispose();
});

const meta = () => battle.store.getMatchMeta(CREW_MATCH);
const hostNow = async () => (await meta()).hostPlayerId;

/**
 * The clock stands `ms` after the last moment for the first host's return.
 * The reconnect timers themselves do not fire.
 */
async function standAt(ms: number): Promise<void> {
  const { firstHost } = await meta();
  const now = Date.parse(firstHost!.claim!.returnBy) + ms;
  jest.spyOn(Date, 'now').mockReturnValue(now);
}

/** Every host change a player was told about, newest last. */
const told = (playerId: string) =>
  battle.sockets
    .get(playerId)!
    .frames.flatMap((frame) =>
      frame.kind === 'HostMigrated'
        ? [[frame.previousHostPlayerId, frame.hostPlayerId, frame.reason]]
        : [],
    );

const correctArmor = (by: string, armor: number) =>
  battle.order(by, {
    kind: 'GmCorrection',
    correction: {
      family: 'damage',
      unitId: 'unit-guest',
      location: 'left_arm',
      armor,
      structure: 1,
    },
  });

const watcher = (playerId: string): IMatchSeat => ({
  slotId: 'spectator-1',
  side: 'Alpha',
  seatNumber: 2,
  kind: 'spectator',
  occupant: { playerId, displayName: playerId },
  ready: true,
});

/** A game master without a 'Mech runs a match of two others. */
const ledByWatcher = (fogOfWar: boolean): ICrewOptions => ({
  versus: true,
  separateGm: true,
  meta: ({ coopMission: _mission, ...stored }) => ({
    ...stored,
    config: { ...stored.config, fogOfWar },
    seats: [...stored.seats!, watcher('gm')],
  }),
});

/** Gives seats to the computer for good, as battles from before 26 December. */
const computerKeeps = async (...slotIds: readonly string[]) =>
  battle.store.updateMatchMeta(CREW_MATCH, {
    seats: (await meta()).seats!.map((seat) =>
      slotIds.includes(seat.slotId)
        ? { ...seat, kind: 'ai', occupant: null, aiProfile: 'basic' }
        : seat,
    ),
  });

describe('the first host of a hosted match', () => {
  it('gets the role back by returning in time, and all are told why', async () => {
    await open({ teams: true });
    fakeTimeouts();
    await battle.away('host');
    expect(await hostNow()).toBe('ally');
    const takeOver = { kind: 'TakeOver', slotId: 'alpha-1' } as const;
    expect(refusals(await battle.order('ally', takeOver))).toEqual([]);
    expect(refusals(await correctArmor('ally', 3))).toEqual([]);

    await standAt(-1);
    await battle.join('host');

    expect(await hostNow()).toBe('host');
    for (const playerId of ['ally', 'guest'])
      expect(told(playerId)).toEqual([
        ['host', 'ally', undefined],
        ['ally', 'host', 'first-host-returned'],
      ]);
    expect(told('host')).toEqual([['ally', 'host', 'first-host-returned']]);
    // What the stand-in did stays; only the host may do it now.
    expect(battle.state.units['unit-guest'].armor.left_arm).toBe(3);
    expect(battle.commander('unit-host')).toBe('ally');
    expect(refusals(await correctArmor('ally', 2))).toHaveLength(1);
    expect(refusals(await correctArmor('host', 1))).toEqual([]);
  });

  it('does not get it back later, and is told who hosts', async () => {
    await open({ versus: true });
    await battle.drop('host');
    await standAt(1);
    const page = await battle.join('host');

    expect(page.frames).toContainEqual(
      expect.objectContaining({
        kind: 'LobbyUpdated',
        firstHostPlayerId: 'host',
      }),
    );
    expect(await hostNow()).toBe('guest');
    expect(told('guest')).toEqual([['host', 'guest', undefined]]);
    expect(told('host')).toEqual([['host', 'guest', undefined]]);
    expect(refusals(await correctArmor('host', 1))).toHaveLength(1);
    // A later reload changes nothing and says nothing again.
    await battle.drop('host');
    await battle.join('host');
    expect(await hostNow()).toBe('guest');
    expect(told('host')).toEqual([]);
  });

  it('gets it back each time, also over a server restart', async () => {
    await open({ versus: true });
    for (let reload = 0; reload < 2; reload += 1) {
      await battle.drop('host');
      expect(await hostNow()).toBe('guest');
      await battle.join('host');
      expect(await hostNow()).toBe('host');
    }
    await battle.drop('host');
    await battle.restartByBootSweep();
    await battle.join('guest');
    expect(await hostNow()).toBe('guest');
    await battle.join('host');
    expect(await hostNow()).toBe('host');
  });

  it.each([
    ['their time ran out before the restart', false],
    ['they had come back too late before it', true],
  ])(
    'gets it back after a restart while the stand-in is away: %s',
    async (_name, cameTooLate) => {
      await open({ versus: true });
      await battle.drop('host');
      await standAt(1);
      if (cameTooLate) {
        await battle.join('host');
        expect(await hostNow()).toBe('guest');
      }
      await battle.restartByBootSweep();
      await battle.join('host');
      expect(await hostNow()).toBe('host');
      await battle.join('guest');
      expect(await hostNow()).toBe('host');
      expect(refusals(await correctArmor('host', 1))).toEqual([]);
    },
  );

  it('is the only one with this right, whoever took over in between', async () => {
    await open({ teams: true });
    await battle.drop('host');
    const second = await hostNow();
    await battle.drop(second);
    const third = await hostNow();
    expect(new Set(['host', second, third]).size).toBe(3);

    await battle.join(second);
    expect(await hostNow()).toBe(third);
    expect(told(second)).toEqual([]);
    await battle.join('host');
    expect(await hostNow()).toBe('host');
  });

  it('keeps the right to a later loss after a stand-in passed the role on', async () => {
    await open({ teams: true });
    for (const playerId of ['ally', 'guest']) await battle.drop(playerId);
    await battle.drop('host');
    expect(await hostNow()).toBe('rival');
    await standAt(1);
    await battle.join('host');
    await battle.drop('rival');
    expect(await hostNow()).toBe('host');
    expect((await meta()).firstHost?.playerId).toBe('host');
    // The rival only took over: coming back at once gives nothing.
    await battle.join('rival');
    expect(await hostNow()).toBe('host');
  });

  it.each([true, false])(
    'gets nothing back by watching once the computer has their seat, hidden information: %s',
    async (fogOfWar) => {
      await open({
        versus: true,
        meta: ({ coopMission: _mission, ...stored }) => ({
          ...stored,
          config: { ...stored.config, fogOfWar },
        }),
      });
      await battle.drop('host');
      await computerKeeps('alpha-1');
      // What the page of somebody who comes to watch writes.
      const { seats = [] } = await meta();
      await battle.store.updateMatchMeta(CREW_MATCH, {
        seats: addSpectatorSeat(seats, {
          playerId: 'host',
          displayName: 'host',
        }),
      });
      await battle.join('host');

      expect(await hostNow()).toBe('guest');
      expect(told('host')).toEqual([]);
      // Nor once the present host has left as well.
      await battle.drop('guest');
      await battle.join('host');
      expect(await hostNow()).toBe('guest');
      const viewer = { principalId: 'host', role: 'player' } as const;
      expect(fogAccess(await meta(), viewer)).toBe(
        fogOfWar ? 'watcher' : 'all',
      );
    },
  );

  it('keeps a watching game master in the match until they return', async () => {
    await open(ledByWatcher(false));
    await battle.drop('gm');
    expect(await hostNow()).toBe('gm');
    await battle.restartByBootSweep();
    await battle.join('gm');
    expect(await hostNow()).toBe('gm');
  });
});

describe('a first host with several seats', () => {
  const twoSides = async () => {
    battle = await openSeated('ffa-3', ['host', 'guest', 'host']);
    await battle.drop('host');
    expect(await hostNow()).toBe('guest');
  };
  const seatsOf = async (playerId: string) =>
    (await meta()).seats!.flatMap(({ occupant, slotId }) =>
      occupant?.playerId === playerId ? [slotId] : [],
    );

  it('gets the role back by returning in time to both', async () => {
    await twoSides();
    await standAt(-1);
    await battle.join('host');
    expect(await hostNow()).toBe('host');
    expect(await seatsOf('host')).toEqual(['alpha-1', 'charlie-1']);
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(told('guest').at(-1)).toEqual([
      'guest',
      'host',
      'first-host-returned',
    ]);
  });

  it('does not get it back when too late for both', async () => {
    await twoSides();
    await standAt(1);
    await battle.join('host');
    expect(await hostNow()).toBe('guest');
    expect(await seatsOf('host')).toEqual(['alpha-1', 'charlie-1']);
    expect(told('host')).toEqual([['host', 'guest', undefined]]);
  });

  /** The guest stands in for one seat; the computer gets the other. */
  const keepsOnly = async (
    kept: string,
    given: string,
    ...match: Parameters<typeof openSeated>
  ) => {
    battle = await openSeated(...match);
    if (match[1].includes('ally')) await battle.away('ally');
    await battle.away('host');
    const standIn = { kind: 'TakeOver', slotId: kept } as const;
    expect(refusals(await battle.order('guest', standIn))).toEqual([]);
    await computerKeeps(given);
    expect(await seatsOf('host')).toEqual([kept]);
  };

  it.each<[string, string, ...Parameters<typeof openSeated>]>([
    ['alpha-1', 'bravo-1', '2v2', ['host', 'guest', 'host', 'ally']],
    ['bravo-1', 'alpha-1', '2v2', ['host', 'ally', 'host', 'guest']],
  ])(
    'gets it back in %s when the computer has %s',
    async (kept, given, ...match) => {
      await keepsOnly(kept, given, ...match);
      await standAt(-1);
      await battle.join('host');
      expect(await hostNow()).toBe('host');
    },
  );

  // With hidden information one person may hold seats of one side only, and
  // whoever stands in there does so for all of them.
  it('leads a match with hidden information again and sees no more', async () => {
    battle = await openSeated('2v2', ['host', 'host', 'guest', 'rival'], {
      fogOfWar: true,
    });
    await battle.drop('host');
    expect(await hostNow()).toBe('guest');
    await standAt(-1);
    await battle.join('host');
    expect(await hostNow()).toBe('host');
    const viewer = { principalId: 'host', role: 'player' } as const;
    expect(fogAccess(await meta(), viewer)).toBe('player');
  });

  it('does not get it back when too late for the one seat left', async () => {
    await keepsOnly('bravo-1', 'alpha-1', '2v2', [
      'host',
      'ally',
      'host',
      'guest',
    ]);
    await standAt(1);
    await battle.join('host');
    expect(await hostNow()).toBe('guest');
    expect(told('host')).toEqual([['host', 'guest', undefined]]);
  });

  it('gets nothing back by watching once the computer has both', async () => {
    await twoSides();
    await computerKeeps('alpha-1', 'charlie-1');
    expect(await seatsOf('host')).toEqual([]);
    await battle.store.updateMatchMeta(CREW_MATCH, {
      seats: addSpectatorSeat((await meta()).seats!, {
        playerId: 'host',
        displayName: 'host',
      }),
    });
    await battle.join('host');
    expect(await hostNow()).toBe('guest');
    expect(told('host')).toEqual([]);
  });
});

describe('matches in which the role never moves', () => {
  it.each<[string, ICrewOptions, string]>([
    ['hidden information', ledByWatcher(true), 'gm'],
    ['a campaign mission', {}, 'host'],
  ])('leaves %s as it was', async (_name, options, leader) => {
    await open(options);
    await battle.drop(leader);
    expect(await hostNow()).toBe(leader);
    await battle.join(leader);
    expect(await hostNow()).toBe(leader);
    expect((await meta()).firstHost).toBeUndefined();
    expect(told(leader)).toEqual([]);
  });

  it('leaves a match whose role moved before this was recorded', async () => {
    await open({
      versus: true,
      meta: (stored) => ({ ...stored, hostPlayerId: 'guest' }),
    });
    await battle.drop('host');
    await battle.join('host');
    expect(await hostNow()).toBe('guest');
    expect(told('host')).toEqual([]);
  });
});
