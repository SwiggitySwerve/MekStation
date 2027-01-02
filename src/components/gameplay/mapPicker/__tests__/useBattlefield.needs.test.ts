/** When the picker makes its map anew for the needs of a battle. */
import { act, renderHook } from '@testing-library/react';

import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { generatorNeeds } from '@/utils/gameplay/battlefield/prepare';
import { firstRecipe } from '@/utils/gameplay/battlefield/siteChoice';

import { useBattlefield } from '../useBattlefield';

jest.mock('@/utils/gameplay/battlefield/generate', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/battlefield/generate')
  >('@/utils/gameplay/battlefield/generate');
  return { ...actual, battlefieldOf: jest.fn(actual.battlefieldOf) };
});
const make = jest.mocked(battlefieldOf);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('makes the map anew for another needs object, and not for the same one', async () => {
  const choice = { recipe: firstRecipe({ climate: 'temperate' }) };
  const usual = generatorNeeds({ rows: { north: -5, south: 5 } });
  const far = generatorNeeds({ rows: { north: -7, south: 7 } });
  const drawn = () => act(() => jest.advanceTimersByTimeAsync(1000));
  const { result, rerender } = renderHook(
    ({ needs }) => useBattlefield(choice, needs),
    { initialProps: { needs: usual } },
  );
  expect(result.current.drawing).toBe(true);
  await drawn();
  expect(result.current.drawing).toBe(false);
  rerender({ needs: usual });
  expect(result.current.drawing).toBe(false);
  await drawn();
  expect(make.mock.calls).toEqual([[choice.recipe, usual]]);

  rerender({ needs: far });
  expect(result.current.drawing).toBe(true);
  await drawn();
  expect(result.current.drawing).toBe(false);
  expect(make.mock.calls.slice(1)).toEqual([[choice.recipe, far]]);
});
