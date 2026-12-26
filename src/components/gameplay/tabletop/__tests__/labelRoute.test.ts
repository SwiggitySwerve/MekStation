import type { ILabelRect } from '../labelTypes';

import { labelRoutes } from '../labelRoute';
import { leaderSpans, rectsIntersect } from '../labelSlots';

const box = (
  x: number,
  y: number,
  width: number,
  height: number,
): ILabelRect => ({ x, y, width, height });
const viewport = box(0, 0, 300, 200);
const model = box(100, 100, 30, 30);

/** Place a 60 by 24 name that keeps off every obstacle. */
function plan(obstacles: readonly ILabelRect[], view = viewport) {
  return labelRoutes(model, obstacles, view).plan(
    60,
    24,
    (rect) => !obstacles.some((o) => rectsIntersect(o, rect)),
  );
}

describe('labelRoutes', () => {
  it('takes the gap just off the model before a farther plate', () => {
    // 28px of open map under the model, then a wall across the view.
    const found = plan([box(0, 0, 300, 98), box(0, 158, 300, 42)])!;
    expect(found.rect.y - (model.y + model.height)).toBeGreaterThan(0);
    expect(found.rect.y - (model.y + model.height)).toBeLessThan(4);
    expect(found.leader.bends).toHaveLength(0);
  });

  it('turns a connector around a wall and ends it on the model', () => {
    // The only open space for a plate is behind the wall on the right.
    const obstacles = [
      box(0, 0, 300, 98),
      box(0, 98, 98, 102),
      box(98, 150, 72, 50),
      box(140, 98, 30, 36),
    ];
    const { rect, leader } = plan(obstacles)!;
    expect(rect.x).toBeGreaterThanOrEqual(170);
    expect(leader.bends.length).toBeGreaterThan(0);
    for (const leg of leaderSpans(leader))
      expect(obstacles.filter((o) => rectsIntersect(o, leg))).toEqual([]);
    expect(rectsIntersect(box(leader.to.x, leader.to.y, 0, 0), model)).toBe(
      true,
    );
    expect(
      [rect.x, rect.x + rect.width].includes(leader.from.x) ||
        [rect.y, rect.y + rect.height].includes(leader.from.y),
    ).toBe(true);
  });

  it('gives no plate when walls enclose the model', () => {
    const ring = [
      box(90, 90, 50, 5),
      box(90, 135, 50, 5),
      box(90, 90, 5, 50),
      box(135, 90, 5, 50),
    ];
    expect(plan(ring)).toBeNull();
  });

  it('gives no plate when the view is too small for one', () => {
    expect(plan([], box(95, 95, 50, 40))).toBeNull();
  });
});
