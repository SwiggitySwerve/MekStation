/** The generated map of a contract battle that names its site. */
import type {
  IBattleSite,
  IContractBattle,
} from '@/types/campaign/ContractBattle';

import { CombatRole } from '@/types/campaign/scenario/scenarioTypes';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hasConvoyRoad } from '@/utils/gameplay/battlefield/convoyWay';
import {
  crossingGround,
  startRowsOf,
} from '@/utils/gameplay/battlefield/crossing';
import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import { guaranteeFaults } from '@/utils/gameplay/battlefield/guarantees';
import { originOf } from '@/utils/gameplay/battlefield/origin';
import { hexagonOf, sizeOf } from '@/utils/gameplay/boardShape';
import { CONVOY_INTERDICTION } from '@/utils/gameplay/convoy/convoy';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import {
  createEncounterGrid,
  hexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { battleSetup } from '../buildEncounterFromScenario';
import { generatedBoard } from '../generatedBoard';
import {
  brokenMap,
  type IMissionBoard,
  mapQuestion,
  missionBoard,
  movedStartsBoard,
  onItsSite,
} from '../missionBoard';
import { galateaSite } from './contractSite.test-helpers';

jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return {
    ...actual,
    generateBattlefield: jest.fn(actual.generateBattlefield),
  };
});
const { generateBattlefield: real } = jest.requireActual<
  typeof import('@/utils/gameplay/battlefield/generate')
>('@/utils/gameplay/battlefield/generate');
const generate = jest.mocked(generateBattlefield);

let site: IBattleSite;
beforeAll(async () => {
  site = await galateaSite();
});
beforeEach(() => generate.mockReset().mockImplementation(real));

const battleAt = (
  at: IBattleSite | undefined,
  more: Partial<IContractBattle> = {},
): IContractBattle => ({
  id: 'scn-1',
  forceId: 'lance-1',
  role: CombatRole.PATROL,
  enemy: 'Kurita',
  scenarioType: 'probe',
  conditions: { weather: 'sandstorm' },
  strengthPercent: 100,
  offeredOn: '3025-01-03',
  dueOn: '3025-01-10',
  ...(at && { site: at }),
  ...more,
});

/** The map made, or a failed test with the sentence. */
async function made(
  ...asked: Parameters<typeof missionBoard>
): Promise<IMissionBoard> {
  const result = await missionBoard(...asked);
  if (!result || 'failed' in result)
    throw new Error(result?.failed ?? 'no map was asked for');
  return result;
}

/** The hexes a battle on this board opens with. */
const opened = (
  { board }: Pick<IMissionBoard, 'board'>,
  mission = {} as Parameters<typeof createEncounterGrid>[0]['mission'],
) =>
  hexTerrainFromGrid(
    createEncounterGrid({
      radius: board.radius,
      board,
      mission: mission?.kind ? mission : undefined,
    }),
  );

it('makes nothing for a battle without a site', async () => {
  expect(await missionBoard(battleAt(undefined), 4)).toBeUndefined();
  expect(generate).not.toHaveBeenCalled();
});

it.each([
  [4, 8],
  [12, 12],
  [20, 17],
  [34, 17],
])(
  'gives %i units a map of radius %i, of the same site',
  async (units, radius) => {
    const battle = battleAt(site);
    const { board, origin } = await made(battle, units);
    expect(board.radius).toBe(radius);
    expect(board.radius).toBeGreaterThanOrEqual(
      battleSetup(battle, units).mapConfig.radius,
    );
    expect(origin.recipe).toEqual({
      site: site.profile,
      seed: 4711,
      radius,
      generatorVersion: GENERATOR_VERSION,
    });
    // It is stored, checked and named like any other generated map.
    expect(
      importedBoardSchema.parse(JSON.parse(JSON.stringify(board))),
    ).toEqual(board);
    expect(board.name).toBe('Generated Map 4711');
    expect(originOf(board, origin)).toEqual(origin);
    expect(await made(battle, units)).toEqual({ board, origin });
  },
);

it('says why 40 units get no generated map, and what they fight on', async () => {
  expect(await missionBoard(battleAt(site), 40)).toEqual({
    failed:
      'A map for 40 units is too large to generate from this site. The battle is on Rough ground instead.',
  });
  expect(generate).not.toHaveBeenCalled();
});

const nothing = (
  request: Parameters<typeof generateBattlefield>[0],
): ReturnType<typeof generateBattlefield> => ({
  ok: false,
  recipe: { ...request, generatorVersion: GENERATOR_VERSION },
  faults: [],
});

it('takes the next number when one gives no map, and names it in the origin', async () => {
  generate.mockImplementation((request, ...rest) =>
    request.seed < 4713 ? nothing(request) : real(request, ...rest),
  );
  const { board, origin } = await made(battleAt(site), 4);
  expect(origin.recipe.seed).toBe(4713);
  expect(board.name).toBe('Generated Map 4713');
});

it('gives up after three more numbers, the first after the last, and says so', async () => {
  generate.mockImplementation(nothing);
  expect(
    await missionBoard(battleAt({ ...site, seed: 0xfffffffe }), 4),
  ).toEqual({
    failed:
      'No map of this site could be made. The battle is on Rough ground instead.',
  });
  expect(generate.mock.calls.map(([{ seed }]) => seed)).toEqual([
    0xfffffffe, 0xffffffff, 0, 1,
  ]);
});

it('says when an earlier generator knew the site', async () => {
  const older = { ...site, generatorVersion: 0 };
  const { origin, changed } = await made(battleAt(older), 4);
  expect(origin.recipe.generatorVersion).toBe(GENERATOR_VERSION);
  expect(changed).toBe(
    'MekStation makes maps differently since this battle was offered, so its map can look different.',
  );
});

it('says when the town of a site did not fit, and stores the site as it was', async () => {
  generate.mockImplementation((request, ...rest) => {
    const result = real(request, ...rest);
    if (!result.ok) return result;
    const battlefield = { ...result.battlefield, settlementDropped: true };
    return { ...result, battlefield };
  });
  const profile = { ...site.profile, settlement: 'town' } as const;
  const battle = battleAt({ ...site, profile, generatorVersion: 0 });
  const { mapConfig, note } = await onItsSite(
    battleSetup(battle, 4).mapConfig,
    battle,
    4,
  );
  expect(note).toBe(
    'The town did not fit, so the map has no buildings. MekStation makes maps differently since this battle was offered, so its map can look different.',
  );
  expect(mapConfig.origin?.recipe.site).toEqual(profile);
  expect(mapConfig).not.toHaveProperty('settlementDropped');
  const moved = (await movedStartsBoard(mapConfig, {
    hidden: true,
  })) as IMissionBoard;
  expect(moved).toMatchObject({
    dropped: 'The town did not fit, so the map has no buildings.',
  });
  expect(moved).not.toHaveProperty('changed');
});

it('names a settlement that did not fit in words', async () => {
  generate.mockImplementation((request, ...rest) => {
    const bare = { ...request.site, settlement: 'none' } as const;
    const result = real({ ...request, site: bare }, ...rest);
    if (!result.ok) return result;
    const { battlefield } = result;
    const recipe = { ...battlefield.recipe, site: request.site };
    return {
      ok: true,
      battlefield: { ...battlefield, recipe, settlementDropped: true },
    };
  });
  const profile = { ...site.profile, settlement: 'industrial' } as const;
  const { dropped } = await made(battleAt({ ...site, profile }), 4);
  expect(dropped).toBe(
    'The industrial area did not fit, so the map has no buildings.',
  );
});

it.each([8, 12, 17])(
  'keeps every guarantee on the rows hidden forces start on, radius %i',
  async (radius) => {
    const units = { 8: 4, 12: 12, 17: 20 }[radius]!;
    const size = hexagonOf(radius);
    const rows = startRowsOf(size, hiddenDeployRow(radius));
    const faulty: number[] = [];
    let moved = 0;
    for (let seed = 1; seed <= 25; seed += 1) {
      const battle = battleAt({ ...site, seed });
      const hidden = await made(battle, units, { hidden: true });
      if (guaranteeFaults(opened(hidden), size, rows).length > 0)
        faulty.push(seed);
      if (seed > 3) continue;
      const { board } = await made(battle, units);
      if (JSON.stringify(board) !== JSON.stringify(hidden.board)) moved += 1;
    }
    expect(faulty).toEqual([]);
    // The usual rows give other maps, so the needs did go in.
    expect(moved).toBeGreaterThan(0);
  },
);

it('starts the road of a convoy on the row of its trucks, for the player as attacker', async () => {
  const battle = battleAt(site, {
    scenarioType: CONVOY_INTERDICTION,
    isAttacker: true,
  });
  const { mission } = battleSetup(battle).victoryConditions[0]!;
  for (const hidden of [false, true]) {
    const map = await made(battle, 4, { hidden });
    const { radius } = map.board;
    const size = hexagonOf(radius);
    expect(radius).toBe(12);
    // The enemy's trucks start in the north, a hex in from the edge.
    const hexes = opened(map, mission);
    expect(hasConvoyRoad(hexes, size, -(radius - 1))).toBe(true);
    const paved = (row: number) =>
      hexes.filter(
        ({ coordinate, features }) =>
          coordinate.r === row &&
          features.some(
            ({ type }) =>
              type === TerrainType.Road || type === TerrainType.Bridge,
          ),
      ).length;
    // Only the trucks' row is road from side to side.
    expect(paved(-(radius - 1))).toBe(radius + 2);
    expect(paved(radius - 1)).toBeLessThan(radius + 2);
    // The battle lays no second road over the map.
    expect(hexes).toEqual(opened(map));
    // Wheels drive it from the trucks' row to the far one.
    expect(
      crossingGround(hexes, size, startRowsOf(size, radius - 1)).moves.wheeled
        .room.north,
    ).toBeGreaterThan(0);
  }
});

describe('moving the starts of a map already made', () => {
  it('makes it anew from its number, for the same place and size', async () => {
    const battle = battleAt(site);
    const usual = await made(battle, 12);
    const hidden = await movedStartsBoard(usual, { hidden: true });
    expect(hidden).toEqual(await made(battle, 12, { hidden: true }));
    expect(await movedStartsBoard(hidden as IMissionBoard, {})).toEqual(usual);
  });

  it('keeps the size of a long map', async () => {
    const long = { radius: 19, halfWidth: 11 } as const;
    const plain = { ...site.profile, settlement: 'none' as const };
    const map = generatedBoard({
      site: { ...plain, landform: 'plain', water: 'none' },
      seed: 7,
      ...long,
    })!;
    const moved = (await movedStartsBoard(map, {
      hidden: true,
    })) as IMissionBoard;
    expect(moved.board).toMatchObject(long);
    expect(moved.origin.recipe).toMatchObject({ seed: 7, ...long });
    expect(
      guaranteeFaults(
        moved.board.hexes,
        sizeOf(long),
        startRowsOf(sizeOf(long), hiddenDeployRow(19)),
      ),
    ).toEqual([]);
  });

  it('leaves a board alone that is not the map of its origin', async () => {
    const usual = await made(battleAt(site), 4);
    const { origin, board } = usual;
    const edited = {
      ...board,
      hexes: board.hexes.map((hex, at) =>
        at === 0 ? { ...hex, elevation: hex.elevation + 1 } : hex,
      ),
    };
    expect(
      await movedStartsBoard({ board: edited, origin }, { hidden: true }),
    ).toBeUndefined();
    expect(await movedStartsBoard({ board }, { hidden: true })).toBeUndefined();
  });

  it('says that a map of another generator can come out different', async () => {
    const usual = await made(battleAt(site), 4);
    const generatorVersion = GENERATOR_VERSION + 1;
    const recipe = { ...usual.origin.recipe, generatorVersion };
    const other = { ...usual, origin: { ...usual.origin, recipe } };
    const moved = (await movedStartsBoard(other, {
      hidden: true,
    })) as IMissionBoard;
    expect(moved.changed).toMatch(/makes maps differently/);
    expect(moved.origin.recipe.generatorVersion).toBe(GENERATOR_VERSION);
  });

  it('says when no map could be made', async () => {
    const usual = await made(battleAt(site), 4);
    generate.mockImplementation(nothing);
    expect(await movedStartsBoard(usual, { hidden: true })).toEqual({
      failed:
        'No map of this site could be made for those start rows, so the map stays as it was.',
    });
  });
});

describe('a map made before the launch', () => {
  /** What the launch page keeps of the map it shows. */
  const shown = async (
    battle: IContractBattle,
    units: number,
    hidden?: boolean,
  ) => ({
    question: mapQuestion(battle, units, hidden)!,
    answer: await made(battle, units, { hidden }),
  });

  it('is the very board of a battle that asks for the same', async () => {
    const battle = battleAt(site);
    const map = await shown(battle, 4);
    generate.mockClear();
    // A fifth unit changes no size, and a hidden one is asked for as not hidden.
    for (const units of [4, 5])
      expect(await missionBoard(battle, units, { map, hidden: false })).toBe(
        map.answer,
      );
    const usual = battleSetup(battle, 4).mapConfig;
    const { mapConfig } = await onItsSite(usual, battle, 4, { map });
    expect(mapConfig.board).toBe(map.answer.board);
    expect(generate).not.toHaveBeenCalled();
  });

  it.each<
    [string, number, boolean, (battle: IContractBattle) => IContractBattle]
  >([
    ['more units', 12, false, (battle) => battle],
    ['hidden forces', 4, true, (battle) => battle],
    [
      'another climate',
      4,
      false,
      (battle) => ({
        ...battle,
        site: {
          ...battle.site!,
          profile: { ...battle.site!.profile, vegetation: 0.9 },
        },
      }),
    ],
    [
      'a convoy',
      4,
      false,
      (battle) => ({
        ...battle,
        scenarioType: CONVOY_INTERDICTION,
        isAttacker: true,
      }),
    ],
  ])('is not used for %s', async (_name, units, hidden, changed) => {
    const battle = changed(battleAt(site));
    const map = await shown(battleAt(site), 4);
    expect(await missionBoard(battle, units, { map, hidden })).toEqual(
      await missionBoard(battle, units, { hidden }),
    );
    expect(await missionBoard(battle, units, { map, hidden })).not.toEqual(
      map.answer,
    );
  });

  it('hands on why there is none, for a launch on the same ground', async () => {
    const battle = battleAt(site);
    const answer = brokenMap(battle, 4);
    expect(answer.failed).toBe(
      'The map of this site could not be drawn. The battle is on Rough ground instead.',
    );
    const map = { question: mapQuestion(battle, 4)!, answer };
    const usual = battleSetup(battle, 4).mapConfig;
    expect(await onItsSite(usual, battle, 4, { map })).toEqual({
      mapConfig: usual,
      note: answer.failed,
    });
    expect(mapQuestion(battleAt(undefined), 4)).toBeUndefined();
  });
});
