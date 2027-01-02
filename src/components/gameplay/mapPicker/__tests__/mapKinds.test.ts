import { act, renderHook } from '@testing-library/react';

import type { IImportedBoard } from '@/types/encounter';

import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { useMapKind } from '../mapKinds';

const kinds = (radius: number, loaded?: IImportedBoard) => {
  const save = jest.fn();
  const { result } = renderHook(() =>
    useMapKind({
      id: 'battle',
      stored: loaded ? 'board' : 'generated',
      radius,
      loaded,
      save,
    }),
  );
  act(() => result.current.choose('preset'));
  return save.mock.calls;
};

// A preset is a hexagon, and the size of the form it is offered in.
it.each([
  [RECTANGLE_SIZES.long, 17],
  [RECTANGLE_SIZES.wide, 8],
  [RECTANGLE_SIZES.greatLong, 17],
  [RECTANGLE_SIZES.greatWide, 12],
])('goes from the map %j to presets of radius %i', ({ radius }, hexagon) => {
  expect(kinds(radius)).toEqual([[{ board: null, radius: hexagon }]]);
});

it.each([5, 8, 12, 17])('keeps the radius %i of a hexagon', (radius) => {
  expect(kinds(radius)).toEqual([[{ board: null, radius }]]);
});
