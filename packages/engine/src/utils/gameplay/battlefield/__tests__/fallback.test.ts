/** The loop's ways out, with the ground made to fail: real towns come later. */
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { generateBattlefield, GENERATOR_VERSION } from '../generate';
import { TRIAL_SITES } from './trialSites';

/**
 * Which sites get a split building, and so fail the real guarantees; `gap` gives
 * every draft a river with a hole in it instead.
 */
let mockFails: 'towns' | 'all' | 'gap' = 'towns';

jest.mock('../ground', () => {
  const actual = jest.requireActual<typeof import('../ground')>('../ground');
  const { makeGround } = actual;
  return {
    ...actual,
    makeGround: (...args: Parameters<typeof makeGround>) => {
      const draft = makeGround(...args);
      if (mockFails === 'gap')
        draft.rivers.push([draft.board.at(0, -3), draft.board.at(0, 3)]);
      else if (mockFails === 'all' || draft.site.settlement !== 'none') {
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
  mockFails = 'towns';
});

it('leaves out a settlement that does not fit, and says so', () => {
  const town = { ...SITE, settlement: 'village' } as const;
  const battlefield = made(generateBattlefield({ ...request, site: town }));
  const without = made(generateBattlefield(request));

  expect(battlefield.settlementDropped).toBe(true);
  expect(battlefield.recipe.site.settlement).toBe('village');
  expect(battlefield.tries).toBe(8 + without.tries);
  expect(battlefield.hexes).toEqual(without.hexes);
  expect(without.settlementDropped).toBe(false);
  expect(
    battlefield.hexes.flatMap((hex) => hex.features).map(({ type }) => type),
  ).not.toContain(TerrainType.Building);
});

it('leaves out works before the settlement, and says what it left out', () => {
  const works = { kind: 'ramparts', holder: 'south' } as const;
  const town = { ...SITE, settlement: 'village' } as const;
  const without = made(generateBattlefield(request));
  const both = made(generateBattlefield({ ...request, site: town, works }));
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
