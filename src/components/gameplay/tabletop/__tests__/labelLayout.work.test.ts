/**
 * How much work one layout does, counted in obstacle checks and not in time.
 * A name that finds no room beside its unit searches thousands of plates. If
 * each of them tries every lane past every obstacle, one camera move stalls
 * a phone.
 */
import {
  LabelDetail,
  layoutTabletopScene,
  type ILabelLayoutItem,
} from '../labelLayout';
import { leaderSpans, rectsIntersect } from '../labelSlots';

/** A hosted match on a 390 px phone with Details open, from the page corner. */
const CONTROLS = [
  { x: 8.0, y: 8.0, width: 44, height: 200 },
  { x: 147.0, y: 546.0, width: 96, height: 44 },
  { x: 113.875, y: 8.0, width: 162.25, height: 44 },
  { x: 338.0, y: 8.0, width: 44, height: 200 },
  { x: 8.0, y: 502.0, width: 140.39, height: 44 },
  { x: 120.9, y: 58.0, width: 148.2, height: 146 },
];

const unit = (id: string, x: number, y: number): ILabelLayoutItem => ({
  id,
  anchor: { x, y },
  priority: 4,
  fullText: id,
  shortText: id.slice(0, 4),
  namesAllowed: true,
  protectCosts: true,
  model: { top: -21.924, bottom: 22.224, halfWidth: 32.159 },
});

describe('work in one label layout', () => {
  // Boards on which the search used to look at each control 3.6 and 0.5
  // million times.
  it.each([
    {
      board: 'two units, one half under the open panel',
      // The Atlas base extends just past the panel. Its rim is reachable
      // without crossing the panel, even though its centre is covered.
      names: 2,
      corner: { x: -202.081, y: -329.441 },
      units: [
        unit('Atlas', -42.737, -131.267),
        unit('Marauder', -106.843, 103.139),
      ],
    },
    {
      board: 'eight units',
      names: 7,
      corner: { x: -120.785, y: -431.677 },
      units: [
        unit('Atlas 1', -21.369, -140.643),
        unit('Marauder 1', 85.474, 75.01),
        unit('Locust 1', 0, 93.762),
        unit('Awesome 1', -64.106, 65.634),
        unit('Atlas 2', -106.843, 84.386),
        unit('Marauder 2', -42.737, -37.505),
        unit('Locust 2', 85.474, -56.257),
        unit('Awesome 2', 21.369, 84.386),
      ],
    },
  ])('looks at each control a bounded number of times: $board', (scene) => {
    const { corner, names, units } = scene;
    const controls = CONTROLS.map((rect) => ({
      ...rect,
      x: rect.x + corner.x,
      y: rect.y + corner.y,
    }));
    let looks = 0;
    const { placements } = layoutTabletopScene(units, {
      scale: 0.3561426479809567,
      viewport: { ...corner, width: 390, height: 598 },
      nearbyNames: true,
      requireClearNames: true,
      keepouts: controls.map((rect) => ({
        ...rect,
        get x() {
          looks += 1;
          return rect.x;
        },
      })),
    });
    const named = placements.filter((p) => p.detail !== LabelDetail.Arrow);
    expect(named).toHaveLength(names);
    for (const { rect, leader } of named) {
      const parts = leader ? [rect, ...leaderSpans(leader)] : [rect];
      for (const part of parts)
        expect(controls.filter((c) => rectsIntersect(part, c))).toEqual([]);
    }
    expect(looks / controls.length).toBeLessThan(5_000);
  });
});
