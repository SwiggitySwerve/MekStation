/** A hosted battle is fought on the ground the host chose. */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import type { IMatchConfig } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameCreatedPayload, IHexCoordinate } from '@/types/gameplay';

import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import { TerrainPreset, type IImportedBoard } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { presetGround } from '@/utils/gameplay/presetGround';
import {
  createEncounterGrid,
  createRecoveredGridFromSession,
  initialSessionTerrain,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { foldMatchSession } from '../MatchSessionProjector';
import {
  CREW_MATCH,
  CrewBattle,
  type CrewSocket,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';

jest.mock('@/utils/gameplay/presetGround', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/presetGround')
  >('@/utils/gameplay/presetGround');
  return { presetGround: jest.fn(actual.presetGround) };
});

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

const RADIUS = 8;

const board = (hexes: IImportedBoard['hexes']): IImportedBoard => ({
  name: 'Lake Front',
  radius: RADIUS,
  width: 17,
  height: 17,
  hexesOutside: 0,
  hexes,
  leftOut: [],
  simplified: [],
});

const deepWater = (coordinate: IHexCoordinate) => ({
  coordinate,
  elevation: 0,
  features: [{ type: TerrainType.Water, level: 2 }],
});

let battle: CrewBattle;
afterEach(() => battle?.dispose());

const open = async (
  options: ICrewOptions,
  ground: Pick<IMatchConfig, 'terrain' | 'board'>,
) => {
  battle = await CrewBattle.open({
    ...options,
    mapRadius: RADIUS,
    meta: (meta) => ({ ...meta, config: { ...meta.config, ...ground } }),
  });
};

/** The opening of the battle as this player's browser received it. */
function openingSentTo({ frames }: CrewSocket): IGameCreatedPayload {
  const text = JSON.stringify(frames);
  expect(text).toContain('game_created');
  const found: IGameCreatedPayload[] = [];
  JSON.parse(text, (_key, value) => {
    if (value?.type === 'game_created') found.push(value.payload);
    return value;
  });
  return found[0]!;
}

it.each<[string, ICrewOptions, Pick<IMatchConfig, 'terrain' | 'board'>]>([
  [
    'a match in heavy woods',
    { versus: true },
    { terrain: TerrainPreset.HeavyWoods },
  ],
  ['a co-op mission in a town', {}, { terrain: TerrainPreset.Urban }],
  [
    'a match on a loaded board',
    { versus: true },
    { board: board([deepWater({ q: 0, r: 0 }), deepWater({ q: 1, r: 0 })]) },
  ],
])(
  'gives everybody, a restart and a replay the same ground: %s',
  async (_name, options, ground) => {
    await open(options, ground);
    const expected = seedHexTerrainFromGrid(
      createEncounterGrid({ radius: RADIUS, ...ground }),
    );
    expect(expected.length).toBeGreaterThan(0);

    expect(battle.sockets.size).toBeGreaterThan(1);
    for (const socket of battle.sockets.values())
      expect(openingSentTo(socket).hexTerrain).toEqual(expected);

    const replay = foldMatchSession(
      CREW_MATCH,
      await battle.store.getEvents(CREW_MATCH),
    );
    const grid = createRecoveredGridFromSession(replay);
    expect(seedHexTerrainFromGrid(grid)).toEqual(expected);

    await battle.restart();
    await battle.join('guest');
    expect(initialSessionTerrain(battle.host.getSessionForTests())).toEqual(
      expected,
    );
    expect(openingSentTo(battle.sockets.get('guest')!).hexTerrain).toEqual(
      expected,
    );
  },
);

it('keeps the map a battle opened with when the ready-made terrain is drawn anew', async () => {
  // The straight stripes of heavy woods up to December 2026.
  jest.mocked(presetGround).mockImplementation(
    (hexes) =>
      new Map(
        hexes.map(({ coord }) => [
          coordToKey(coord),
          {
            terrain:
              (coord.q * 13 + coord.r * 19 + RADIUS) % 3 === 0
                ? TerrainType.HeavyWoods
                : TerrainType.Clear,
            elevation: 0,
          },
        ]),
      ),
  );
  const ground = { terrain: TerrainPreset.HeavyWoods };
  await open({ versus: true }, ground);
  const old = initialSessionTerrain(battle.host.getSessionForTests());
  jest
    .mocked(presetGround)
    .mockImplementation(
      jest.requireActual<typeof import('@/utils/gameplay/presetGround')>(
        '@/utils/gameplay/presetGround',
      ).presetGround,
    );
  expect(
    seedHexTerrainFromGrid(createEncounterGrid({ radius: RADIUS, ...ground })),
  ).not.toEqual(old);

  for (const restart of ['restart', 'restartByBootSweep'] as const) {
    await battle[restart]();
    await battle.join('guest');
    const session = battle.host.getSessionForTests();
    expect(initialSessionTerrain(session)).toEqual(old);
    expect(
      seedHexTerrainFromGrid(createRecoveredGridFromSession(session)),
    ).toEqual(old);
    expect(openingSentTo(battle.sockets.get('guest')!).hexTerrain).toEqual(old);
  }
});

it('moves a unit out of a start hex it cannot stand in', async () => {
  await open({ versus: true }, {});
  const usual = battle.state.units['unit-host'].position;
  await battle.dispose();

  await open({ versus: true }, { board: board([deepWater(usual)]) });
  const { units } = battle.state;
  expect(units['unit-host'].position).not.toEqual(usual);
  expect(units['unit-host'].position.r * usual.r).toBeGreaterThan(0);
  expect(
    new Set(Object.values(units).map((unit) => coordToKey(unit.position))).size,
  ).toBe(Object.keys(units).length);
});

it('keeps a match without a choice on open ground', async () => {
  await open({ versus: true }, {});
  expect(openingSentTo(battle.sockets.get('guest')!)).not.toHaveProperty(
    'hexTerrain',
  );
});

describe('what the server accepts from the host', () => {
  const accepts = (ground: object, mapRadius = RADIUS) =>
    CreateMultiplayerMatchBodySchema.safeParse({
      layout: '1v1',
      config: { mapRadius, turnLimit: 8, ...ground },
    }).success;
  const lake = board([deepWater({ q: 0, r: 0 })]);

  it('takes a preset or a board that fits the map', () => {
    expect(accepts({ terrain: TerrainPreset.Rough })).toBe(true);
    expect(accepts({ board: lake })).toBe(true);
  });

  it.each<[string, object, number?]>([
    ['an unknown preset', { terrain: 'lava' }],
    ['a board of another size', { board: lake }, 12],
    ['a hex off the map', { board: board([deepWater({ q: 9, r: 0 })]) }],
    [
      'more hexes than any map has',
      { board: board(Array(2000).fill(deepWater({ q: 0, r: 0 }))) },
    ],
    [
      'an unknown terrain type',
      {
        board: board([
          {
            ...deepWater({ q: 0, r: 0 }),
            features: [{ type: 'lava' as TerrainType, level: 1 }],
          },
        ]),
      },
    ],
    ['anything else beside the board', { board: { ...lake, script: 'x' } }],
  ])('refuses %s', (_name, ground, radius = RADIUS) => {
    expect(accepts(ground, radius)).toBe(false);
  });
});
