/** The loop's ways out, with the ground or the town made to fail. */
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { DRY } from '../draft';
import { generateBattlefield, GENERATOR_VERSION } from '../generate';
import { mixSeed } from '../mixSeed';
import { KINDS } from '../settlement/kinds';
import { TRIAL_SITES } from './trialSites';

/**
 * With `all` every map has a split building out of a town's way, and so fails the
 * real guarantees; `gap` gives every draft a river with a hole in it instead.
 */
let mockFails: 'none' | 'all' | 'gap' = 'none';

jest.mock('../ground', () => {
  const actual = jest.requireActual<typeof import('../ground')>('../ground');
  const { makeGround } = actual;
  return {
    ...actual,
    makeGround: (...args: Parameters<typeof makeGround>) => {
      const draft = makeGround(...args);
      if (mockFails === 'gap')
        draft.rivers.push([draft.board.at(0, -3), draft.board.at(0, 3)]);
      else if (mockFails === 'all') {
        const house = [{ type: 'building', level: 1, buildingId: 'split' }];
        for (const q of [-2, 2])
          draft.built.set(draft.board.at(q, 0), house as never);
      }
      return draft;
    },
  };
});

const SITE = TRIAL_SITES.valley!.river!;
const request = { site: SITE, seed: 3, radius: 8 } as const;

const made = (result: ReturnType<typeof generateBattlefield>) => {
  if (!result.ok) throw new Error(JSON.stringify(result.faults));
  return result.battlefield;
};

beforeEach(() => {
  mockFails = 'none';
});
afterEach(() => jest.restoreAllMocks());

it('leaves out a settlement that does not fit, and says so', () => {
  const text = 'The town has 2 of 9 hexes of buildings.';
  jest.spyOn(KINDS.town!, 'build').mockReturnValue([text]);
  const town = { ...SITE, settlement: 'town' } as const;
  const heard: string[][] = [];
  const battlefield = made(
    generateBattlefield({ ...request, site: town }, {}, (faults) =>
      heard.push(faults.map((fault) => fault.guarantee)),
    ),
  );
  const without = made(generateBattlefield(request));

  expect(battlefield.settlementDropped).toBe(true);
  expect(battlefield.recipe.site.settlement).toBe('town');
  expect(heard.slice(0, 8).map(([first]) => first)).toEqual(
    Array(8).fill('settlement'),
  );
  expect(battlefield.tries).toBe(8 + without.tries);
  expect(battlefield.hexes).toEqual(without.hexes);
  expect(without.settlementDropped).toBe(false);
  expect(
    battlefield.hexes.flatMap((hex) => hex.features).map(({ type }) => type),
  ).not.toContain(TerrainType.Building);
});

it('checks the water again after the town is built', () => {
  // A town that digs its streets beside the river below the river.
  jest.spyOn(KINDS.town!, 'build').mockImplementation(({ draft }) => {
    const { board, depth, level } = draft;
    for (let i = 0; i < board.count; i++)
      if (depth[i] === DRY && board.near[i]!.some((n) => depth[n] !== DRY))
        level[i] = level[i]! - 3;
    return [];
  });
  const town = { ...SITE, settlement: 'town' } as const;
  const heard: string[][] = [];
  const battlefield = made(
    generateBattlefield({ ...request, site: town }, {}, (faults) =>
      heard.push(faults.map((fault) => fault.guarantee)),
    ),
  );
  expect(heard[0]).toContain('water');
  expect(battlefield.settlementDropped).toBe(true);
});

it('gives a town a stream of its own, so that houses never move a river', () => {
  const draws: number[] = [];
  jest.spyOn(KINDS.town!, 'build').mockImplementation(({ random }) => {
    draws.push(random.next());
    return [];
  });
  generateBattlefield({ ...request, site: { ...SITE, settlement: 'town' } });
  const own = new SeededRandom(mixSeed(mixSeed(request.seed, 0), 0x5e7));
  expect(draws[0]).toBe(own.next());
});

it('leaves out works before the settlement, and says what it left out', () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  jest.spyOn(KINDS.town!, 'build').mockReturnValue(['No room.']);
  // On a plain, where a town leaves room for works on a small map.
  const plain = { ...request, site: TRIAL_SITES.plain!.none! };
  const town = { ...plain.site, settlement: 'town' } as const;
  const without = made(generateBattlefield(plain));
  const both = made(generateBattlefield({ ...plain, site: town, works }));
  expect(both).toMatchObject({
    worksDropped: true,
    settlementDropped: true,
    tries: 24 + 8 + without.tries,
  });
  expect(both.hexes).toEqual(without.hexes);
  expect(both).not.toHaveProperty('works');
  expect(both.recipe.works).toEqual(works);
  expect(without).not.toHaveProperty('worksDropped');
});

it('gives no map, but the recipe and the faults, when every try fails', () => {
  mockFails = 'all';
  expect(generateBattlefield(request)).toEqual({
    ok: false,
    recipe: { ...request, generatorVersion: GENERATOR_VERSION },
    faults: expect.arrayContaining([
      { guarantee: 'buildings', text: 'A building is split.' },
    ]),
  });
});

it('gives no map whose river has a gap', () => {
  mockFails = 'gap';
  expect(generateBattlefield(request)).toMatchObject({
    ok: false,
    faults: [
      {
        guarantee: 'water',
        text: 'The water breaks a rule of nature: gap in a river.',
      },
    ],
  });
});

it('refuses a landform it cannot make yet, without throwing', () => {
  // A name no landform has, so that no new shape takes this case away.
  const atoll = { ...SITE, landform: 'atoll' as never };
  expect(generateBattlefield({ ...request, site: atoll })).toEqual({
    ok: false,
    recipe: { ...request, site: atoll, generatorVersion: GENERATOR_VERSION },
    faults: [
      { guarantee: 'board_format', text: 'No atoll map can be made yet.' },
    ],
  });
});
