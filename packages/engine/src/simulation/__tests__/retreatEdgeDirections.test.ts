/**
 * A retreat edge is named as the board shows it: walking the way a facing of
 * the same name points reaches it.
 */
import { Facing, type IHexCoordinate } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import { translateHex } from '@/utils/gameplay/physicalAttacks';

import { distanceToEdge, resolveEdge } from '../ai/RetreatAI';

const RADIUS = 6;
const SIZE = hexagonOf(RADIUS);

function walk(facing: Facing, from: IHexCoordinate, steps: number) {
  let at = from;
  for (let step = 0; step < steps; step++) at = translateHex(at, facing);
  return at;
}

describe('retreat edges', () => {
  it.each([
    ['north', Facing.North],
    ['south', Facing.South],
  ] as const)('reaches the %s edge by walking %s', (edge, facing) => {
    const centre = { q: 0, r: 0 };
    const rim = walk(facing, centre, RADIUS);
    expect(hasReachedEdge(rim, edge, SIZE)).toBe(true);
    expect(distanceToEdge(rim, edge, SIZE)).toBe(0);
    expect(
      resolveEdge(
        { retreatEdge: 'nearest' } as Parameters<typeof resolveEdge>[0],
        walk(facing, centre, RADIUS - 1),
        SIZE,
      ),
    ).toBe(edge);
  });
});
