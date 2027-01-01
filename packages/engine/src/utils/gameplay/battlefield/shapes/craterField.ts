/** The shape of a crater field: the ground of a world without air. */
import { nearestTo } from '../board';
import { type IBattlefieldDraft, between, range } from '../draft';
import { addNoise, bearing } from './shapeTools';

/**
 * A bowl around a point of the plane, `size` hexes from its middle to its
 * wall: a floor below the ground at the middle as it is now, so that a crater
 * in an older one lies deeper. It is one level deep, two from size 1.4, and
 * three from 2.8: two on low ground (relief under 0.25), four on high (over
 * 0.45). From size 1.7 the ground
 * around it is raised to one level above that, and a slide is cut through the
 * wall; from 4.4 a peak stands in the middle.
 */
function crater(
  draft: IBattlefieldDraft,
  u: number,
  v: number,
  size: number,
): void {
  const { board, height, limit, site } = draft;
  const hills = site.relief < 0.25 ? -1 : site.relief > 0.45 ? 1 : 0;
  const deep = size < 1.4 ? 1 : size < 2.8 ? 2 : 3 + hills;
  const base = height[nearestTo(board, u, v)]!;
  const rimmed = size >= 1.7;
  const rim = 1 + 1.1 / size;
  for (let i = 0; i < board.count; i++) {
    const x = board.u[i]! - u;
    const y = board.v[i]! - v;
    const far = Math.sqrt(x * x + y * y) / size;
    if (far <= 1) {
      // Flat floor, steep wall.
      height[i] = base - deep * (far < 0.55 ? 1 : (1 - far) / 0.45);
      if (size >= 4.4 && far < 0.25) height[i]! += 1.6;
      limit[i] = 2;
    } else if (far < rim && rimmed) {
      height[i] = Math.max(height[i]!, base + 1);
      limit[i] = 2;
    }
  }
  if (rimmed) slide(draft, u, v, size * rim + 1);
}

/**
 * An old slide: a straight way from the middle of a crater `long` hexes out,
 * handed to the lanes, which lower it to steps of one level and clear it, so
 * that wheels and tracks get in and out.
 */
function slide(
  draft: IBattlefieldDraft,
  u: number,
  v: number,
  long: number,
): void {
  const { board, random } = draft;
  const [du, dv] = bearing(random);
  const way: number[] = [];
  for (const step of range(Math.ceil(long * 2) + 1)) {
    const at = nearestTo(board, u + (du * step) / 2, v + (dv * step) / 2);
    if (at !== way.at(-1)) way.push(at);
  }
  for (const i of way) draft.limit[i] = 1;
  draft.lanes.push(way);
}

/**
 * A place for a crater of `size`: of `tries` points, the one farthest from
 * those already taken, so that the large craters stand apart. The points lie
 * within `across` radii of the middle east to west and `down` north to south.
 */
function apart(
  draft: IBattlefieldDraft,
  taken: readonly (readonly [number, number, number])[],
  size: number,
  tries: number,
  [across, down]: readonly [number, number],
): readonly [number, number] {
  const { random, board } = draft;
  const R = board.radius;
  let best: readonly [number, number] = [0, 0];
  let widest = -Infinity;
  for (let n = 0; n < tries; n++) {
    const u = between(random, -across, across) * R;
    const v = between(random, -down, down) * R;
    let gap = Infinity;
    for (const [au, av, other] of taken)
      gap = Math.min(
        gap,
        Math.sqrt((u - au) * (u - au) + (v - av) * (v - av)) - size - other,
      );
    if (gap > widest) {
      widest = gap;
      best = [u, v];
    }
  }
  return best;
}

/**
 * Bowls with a raised rim over gently uneven ground: the large ones first and
 * apart from each other, then middle ones and small ones, each cut over what
 * was there.
 */
export function craterField(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const R = board.radius;
  // The ground between the craters; the site's relief says how uneven.
  addNoise(draft, 8, 0.2 + site.relief * 1.5);
  const area = board.count / 217;
  // Many of them, as only their rims break the sight between the start rows.
  const big = Math.max(1, Math.floor(area * 1.6 + random.next()));
  const taken: (readonly [number, number, number])[] = [];
  for (let n = 0; n < big; n++) {
    const size = between(random, 3, R <= 8 ? 3.8 : 5.4);
    // On a small map the edge would cut every crater: the first one stays in.
    const reach = Math.max(0, 0.866 * R - size - 1.5) / R;
    const within: readonly [number, number] =
      n === 0 && R <= 8 ? [reach, 0.8 * reach] : [0.8, 0.75];
    const [u, v] = apart(draft, taken, size, 8, within);
    taken.push([u, v, size]);
    crater(draft, u, v, size);
  }
  const anywhere = (count: number, least: number, most: number) => {
    for (let n = 0; n < count; n++)
      crater(
        draft,
        between(random, -1, 1) * R,
        between(random, -0.87, 0.87) * R,
        between(random, least, most),
      );
  };
  anywhere(Math.floor(area * 2.5), 1.7, 2.7);
  anywhere(Math.floor(area * 7), 0.8, 1.4);
}
