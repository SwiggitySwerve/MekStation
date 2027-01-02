import { hexagonOf } from '@/utils/gameplay/boardShape';

import { edgeName } from '../projection';

const EDGES = ['north', 'east', 'south', 'west'] as const;

it('names the edges of a long map as it opens, one step turned', () => {
  const long = { radius: 19, halfWidth: 11 };
  expect(EDGES.map((edge) => edgeName(edge, long))).toEqual([
    'east',
    'south',
    'west',
    'north',
  ]);
});

it('keeps every word on a wide map, which opens with its north up', () => {
  const wide = { radius: 10, halfWidth: 20 };
  expect(EDGES.map((edge) => edgeName(edge, wide))).toEqual(EDGES);
});

it('keeps every word on a hexagon and where the board is not known', () => {
  expect(EDGES.map((edge) => edgeName(edge, hexagonOf(8)))).toEqual(EDGES);
  expect(EDGES.map((edge) => edgeName(edge))).toEqual(EDGES);
});
