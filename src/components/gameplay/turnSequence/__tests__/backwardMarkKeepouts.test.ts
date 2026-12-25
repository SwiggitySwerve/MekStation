import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import {
  backwardMarkKeepouts,
  type IMovementTrace,
} from '../movementTraceModel';

const from = { q: 0, r: 0 };
const to = { q: 0, r: 1 };
const made: IMovementTrace = {
  id: 'atlas',
  friendly: true,
  path: [from, to],
  jumping: false,
  backwardLegs: [1],
};

it('keeps room beside a leg walked backwards, clear of both hex centres', () => {
  const projection = createTabletopProjection([from, to], new Map(), 0);
  const room = backwardMarkKeepouts([made], projection, 1);
  expect(room).toHaveLength(2);
  const [box, leg] = room;
  for (const hex of [from, to]) {
    const { x, y } = projection.screen(hex);
    expect(
      x >= box.x &&
        x <= box.x + box.width &&
        y >= box.y &&
        y <= box.y + box.height,
    ).toBe(false);
  }
  const middle = (projection.screen(from).y + projection.screen(to).y) / 2;
  expect(box.y + box.height / 2).toBeCloseTo(middle, 0);
  // The last leg itself, from its start to beside the unit.
  const start = projection.screen(from);
  expect(leg.y).toBeLessThan(start.y);
  expect(leg.y + leg.height).toBeGreaterThan(middle);
  expect(leg.x).toBeLessThan(start.x);
  expect(leg.x + leg.width).toBeGreaterThan(start.x);

  expect(
    backwardMarkKeepouts(
      [
        { ...made, backwardLegs: undefined },
        { ...made, draft: true },
      ],
      projection,
      1,
    ),
  ).toEqual([]);
});
