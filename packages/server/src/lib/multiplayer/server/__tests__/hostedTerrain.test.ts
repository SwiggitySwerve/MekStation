/** A hosted battle is fought on the ground the host chose. */
import type { IMatchConfig } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameCreatedPayload, IHexCoordinate } from '@/types/gameplay';

import { CreateMultiplayerMatchBodySchema } from '@/lib/api/securitySchemas';
import { TerrainPreset, type IImportedBoard } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { stripedGround } from '@/utils/gameplay/__tests__/stripedGround.test-helpers';
import { boardHexes } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { presetGround } from '@/utils/gameplay/presetGround';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';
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

const RADIUS = 8;
type Ground = Pick<IMatchConfig, 'terrain' | 'mapNumber' | 'board'>;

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

const open = async (options: ICrewOptions, ground: Ground) => {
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

it.each<[string, ICrewOptions, Ground]>([
  [
    'a match in heavy woods',
    { versus: true },
    { terrain: TerrainPreset.HeavyWoods },
  ],
  ['a co-op mission in a town', {}, { terrain: TerrainPreset.Urban }],
  [
    'a match on another map of the woods',
    { versus: true },
    { terrain: TerrainPreset.HeavyWoods, mapNumber: 7 },
  ],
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
  jest.mocked(presetGround).mockImplementation(stripedGround);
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

it.each([
  ['long', { radius: 19, halfWidth: 11 }, 17],
  ['wide', { radius: 10, halfWidth: 20 }, 8],
])(
  'opens a match on a %s map on all of its board, also after a restart',
  async (_name, size, row) => {
    const corner = { q: size.halfWidth - size.radius / 2, r: size.radius };
    const far = {
      coordinate: { q: Math.floor(corner.q), r: corner.r },
      elevation: 2,
      features: [{ type: TerrainType.Clear, level: 0 }],
    };
    battle = await CrewBattle.open({
      versus: true,
      mapRadius: size.radius,
      meta: (meta) => ({
        ...meta,
        config: { ...meta.config, board: { ...board([far]), ...size } },
      }),
    });
    const check = () => {
      const session = battle.host.getSessionForTests();
      const opening = openingSentTo(battle.sockets.get('guest')!);
      expect(opening.config).toMatchObject({
        mapRadius: size.radius,
        mapHalfWidth: size.halfWidth,
        deployRow: row,
      });
      expect(opening.hexTerrain).toEqual([far]);
      const grid = createRecoveredGridFromSession(session);
      expect(grid.hexes.size).toBe(boardHexes(size).length);
    };
    check();
    const rows = Object.values(battle.state.units).map(({ position }) =>
      Math.abs(position.r),
    );
    expect(Math.min(...rows)).toBe(row);
    await battle.restart();
    await battle.join('guest');
    check();
  },
);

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

  it.each([
    { board: { ...lake, halfWidth: 11 } },
    { board: { ...lake, radius: 19, halfWidth: 11 }, mapRadius: 19 },
    { mapRadius: 19, mapHalfWidth: 11 },
    { board: { ...lake, radius: 10, halfWidth: 20 }, mapRadius: 10 },
    { mapRadius: 10, mapHalfWidth: 20 },
    { board: { ...lake, radius: 23, halfWidth: 16 }, mapRadius: 23 },
    { mapRadius: 23, mapHalfWidth: 16 },
    { board: { ...lake, radius: 12, halfWidth: 30 }, mapRadius: 12 },
    { mapRadius: 12, mapHalfWidth: 30 },
  ])('says that a long or wide map is for the sandbox: %j', (config) => {
    const { error } = CreateMultiplayerMatchBodySchema.safeParse({
      layout: '1v1',
      config: { mapRadius: RADIUS, turnLimit: 8, ...config },
    });
    expect(error?.issues.map(({ message }) => message)).toContain(SANDBOX_ONLY);
  });
});
