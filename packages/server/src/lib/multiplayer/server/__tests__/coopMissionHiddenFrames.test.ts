/**
 * What the people of a co-op mission with hidden information are sent while it
 * is fought: everybody the players' side, and only a host who deploys nothing
 * all of it.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IHexGrid } from '@/types/gameplay';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';

import { matchMetaFor } from '../fogMatchMeta';
import {
  CREW_MATCH,
  CrewBattle,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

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

afterEach(() => battle.dispose());

/** A ridge between the two forces, so that neither sees the other. */
function ridge(grid: IHexGrid): void {
  const hexes = grid.hexes as Map<string, { elevation: number }>;
  hexes.forEach((hex, key) => {
    if (key.startsWith('0,')) hexes.set(key, { ...hex, elevation: 9 });
  });
}

const hidden = (meta: IMatchMeta): IMatchMeta => ({
  ...meta,
  config: { ...meta.config, fogOfWar: true, fogDetail: 'exact' },
});

async function open(options: ICrewOptions = {}): Promise<void> {
  battle = await CrewBattle.open({ terrain: ridge, meta: hidden, ...options });
}

/** Everything this member was sent, as text. */
const sent = (playerId: string): string =>
  JSON.stringify(battle.sockets.get(playerId)!.frames);

const ENEMY = '"opponent-unit"';

/** The fixture's battle, with an enemy whose id is not also a side's name. */
const named = (meta: IMatchMeta): IMatchMeta => ({
  ...hidden(meta),
  unitBootstrap: meta.unitBootstrap?.map((unit) =>
    unit.side === 'opponent' ? { ...unit, unitId: 'opponent-unit' } : unit,
  ),
});

/** Every player unit declares; the computer then moves the enemy. */
async function fightOn(): Promise<void> {
  for (let step = 0; step < 3; step += 1) {
    if (battle.state.phase === GamePhase.Movement) break;
    await battle.nextPhase('host');
  }
  await battle.passUntil(() => battle.activeUnitId === null);
  await battle.idle();
}

const moved = async (unitId: string): Promise<boolean> =>
  (await battle.store.getEvents(CREW_MATCH)).some(
    ({ type, actorId }) =>
      type === GameEventType.MovementDeclared && actorId === unitId,
  );

describe('a mission with hidden information', () => {
  it("sends every player the players' side, and the host at headquarters everything", async () => {
    await open({
      separateGm: true,
      // Whoever picked a force is on the list, also from headquarters.
      meta: (meta) => ({
        ...named(meta),
        sideAssignments: [
          ...meta.sideAssignments,
          { playerId: 'gm', side: 'player' },
        ],
      }),
    });
    await fightOn();
    expect(await moved('opponent-unit')).toBe(true);
    for (const player of ['host', 'guest', 'ally']) {
      expect(sent(player)).toContain('unit-guest');
      expect(sent(player)).not.toContain(ENEMY);
    }
    expect(sent('gm')).toContain(ENEMY);
  });

  it('hides the enemy from a host who plays, also with a spectator seat', async () => {
    await open({
      meta: (meta) => ({
        ...named(meta),
        seats: addSpectatorSeat([], { playerId: 'host', displayName: 'host' }),
      }),
    });
    expect(sent('host')).toContain('unit-guest');
    expect(sent('host')).not.toContain(ENEMY);
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    expect(JSON.stringify(matchMetaFor(meta, 'host'))).not.toContain(ENEMY);
    expect(
      refusals(
        await battle.order('host', {
          kind: 'RevealUnit',
          unitId: 'opponent-unit',
          detail: 'exact',
        }),
      ),
    ).toHaveLength(1);
  });

  it("shows a guest at headquarters the players' side", async () => {
    await open({
      separateGm: true,
      meta: (meta) => ({
        ...named(meta),
        unitBootstrap: named(meta).unitBootstrap?.filter(
          ({ ownerPlayerId }) => ownerPlayerId !== 'ally',
        ),
        coopMission: {
          ...meta.coopMission!,
          deployingPlayerIds: ['host', 'guest'],
        },
      }),
    });
    expect(sent('ally')).toContain('unit-guest');
    expect(sent('ally')).not.toContain(ENEMY);
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    expect(
      matchMetaFor(meta, 'ally').unitBootstrap?.map(({ unitId }) => unitId),
    ).toEqual(['unit-host', 'unit-guest', 'unit-guest-2']);
  });

  it('lets the host at headquarters reveal the enemy to the players', async () => {
    await open({ separateGm: true, meta: named });
    const reveal = (playerId: string) =>
      battle.order(playerId, {
        kind: 'RevealUnit',
        unitId: 'opponent-unit',
        detail: 'identified',
      });
    expect(refusals(await reveal('guest'))).toHaveLength(1);
    expect(sent('guest')).not.toContain(ENEMY);
    expect(refusals(await reveal('gm'))).toEqual([]);
    for (const player of ['host', 'guest', 'ally'])
      expect(sent(player)).toContain(ENEMY);
  });

  it('lets only the host at headquarters correct the battle', async () => {
    const correct = (playerId: string) =>
      battle.order(playerId, {
        kind: 'GmCorrection',
        correction: { family: 'heat', unitId: 'opponent-unit', heat: 7 },
      });
    await open({ separateGm: true, meta: named });
    expect(refusals(await correct('guest'))).toHaveLength(1);
    expect(refusals(await correct('gm'))).toEqual([]);
    expect(battle.state.units['opponent-unit'].heat).toBe(7);
    expect(sent('gm')).toContain('"heat":7');
    for (const player of ['host', 'guest', 'ally'])
      expect(sent(player)).not.toContain(ENEMY);
    await battle.dispose();

    // A host who deploys would learn the enemy from the refusals.
    await open({ meta: named });
    const answer = await correct('host');
    expect(refusals(answer)).toHaveLength(1);
    expect(JSON.stringify(answer)).toContain('takes no corrections');
    expect(battle.state.units['opponent-unit'].heat).toBe(0);
  });

  it('keeps the enemy hidden over a reconnect and a restart', async () => {
    await open({ separateGm: true, meta: named });
    await fightOn();
    await battle.drop('guest');
    await battle.join('guest');
    expect(sent('guest')).toContain('unit-guest');
    expect(sent('guest')).not.toContain(ENEMY);
    await battle.restart();
    await battle.join('guest');
    await battle.join('gm');
    expect(sent('guest')).toContain('unit-guest');
    expect(sent('guest')).not.toContain(ENEMY);
    expect(sent('gm')).toContain(ENEMY);
  });
});

describe('enemy troops that start inside a vehicle, with hidden information', () => {
  const realFetch = global.fetch;
  beforeEach(() => {
    resetCanonicalUnitService();
    global.fetch = publicCatalogFetch();
  });
  afterEach(() => {
    global.fetch = realFetch;
    resetCanonicalUnitService();
  });

  /** `named` with a transport for an enemy, and a platoon in it. */
  const withTroops = (meta: IMatchMeta): IMatchMeta => ({
    ...named(meta),
    unitBootstrap: named(meta).unitBootstrap?.flatMap((unit) =>
      unit.side === 'opponent'
        ? [
            { ...unit, unitRef: 'vehicles:heavy-tracked-apc-mg' },
            {
              unitId: 'enemy-troops',
              unitRef: 'infantry:foot-platoon-ccaf-rifle-2367+',
              side: 'opponent' as const,
              startAboard: 'opponent-unit',
            },
          ]
        : [unit],
    ),
  });
  /** The platoon, its design, and that somebody is aboard. */
  const TROOPS = ['enemy-troops', 'foot-platoon', 'passengersAboard'];
  const told = (playerId: string) =>
    TROOPS.filter((word) => sent(playerId).includes(word));
  const PLAYERS = ['host', 'guest', 'ally'];

  it('says nothing of them while their vehicle is out of sight', async () => {
    await open({ separateGm: true, meta: withTroops });
    const { passengers, units } = battle.state;
    expect(passengers?.['enemy-troops']?.carrierId).toBe('opponent-unit');
    expect(units['opponent-unit'].passengersAboard).toBe(1);
    expect(sent('gm')).toContain('enemy-troops');
    for (const player of PLAYERS) expect(told(player)).toEqual([]);
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    expect(JSON.stringify(matchMetaFor(meta, 'guest'))).not.toContain(
      'enemy-troops',
    );

    // The game master names the vehicle, not who is in it.
    await battle.order('gm', {
      kind: 'RevealUnit',
      unitId: 'opponent-unit',
      detail: 'exact',
    });
    for (const player of PLAYERS) {
      expect(sent(player)).toContain(ENEMY);
      expect(told(player)).toEqual([]);
    }
  });

  it('shows that somebody is aboard once the vehicle is in sight', async () => {
    await open({
      separateGm: true,
      terrain: undefined,
      mapRadius: 5,
      meta: withTroops,
    });
    for (const player of PLAYERS) {
      expect(told(player)).toContain('passengersAboard');
      // Seen, not recognised: neither design is told yet.
      expect(told(player)).not.toContain('foot-platoon');
    }
  });
});

describe('the employer’s unit in a mission with hidden information', () => {
  /** `named` with a unit that the computer plays beside the players. */
  const withLent = (meta: IMatchMeta): IMatchMeta => {
    const { unitBootstrap = [], ...rest } = named(meta);
    return {
      ...rest,
      // Without start hexes: each side stands in a row, this one at its end.
      unitBootstrap: [
        ...unitBootstrap,
        {
          unitId: 'lent',
          unitRef: unitBootstrap[0].unitRef,
          side: 'player' as const,
          playedBy: 'computer' as const,
        },
      ].map(({ startHex: _start, ...unit }) => unit),
    };
  };

  it('is shown to every player, and gives the enemy away to none', async () => {
    await open({ separateGm: true, meta: withLent });
    await fightOn();
    expect(await moved('lent')).toBe(true);
    const meta = await battle.store.getMatchMeta(CREW_MATCH);
    for (const player of ['host', 'guest', 'ally']) {
      expect(sent(player)).toContain('"playedBy":"computer"');
      expect(sent(player)).not.toContain(ENEMY);
      expect(
        matchMetaFor(meta, player).unitBootstrap?.map(({ unitId }) => unitId),
      ).toContain('lent');
    }
  });

  it.each([true, false])(
    'shows the players what it alone sees (there: %s)',
    async (there) => {
      await open({
        separateGm: true,
        // Small enough for the enemy to be in sensor range from the start.
        mapRadius: 5,
        // A wall before the players' units, open in front of the last place.
        terrain: (grid) => {
          const hexes = grid.hexes as Map<string, { elevation: number }>;
          hexes.forEach((hex, key) => {
            const [q, r] = key.split(',').map(Number);
            if (r === 3 && q < 0) hexes.set(key, { ...hex, elevation: 9 });
          });
        },
        meta: there ? withLent : named,
      });
      for (const player of ['host', 'guest', 'ally'])
        expect(sent(player).includes(ENEMY)).toBe(there);
    },
  );
});
