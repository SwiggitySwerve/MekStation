/**
 * The shape of islands: one under each start row, others beside them, and small
 * ones in the strait between.
 */
import { noiseField, spreadFrom } from '../board';
import {
  type IBattlefieldDraft,
  DRY,
  between,
  clamp,
  isStart,
  pick,
  range,
  wetHexes,
} from '../draft';
import { sea } from '../water';
import { type Direction, bearing, steepParts } from './shapeTools';

/** Start hexes of each side that are land whatever else is drawn. */
const BEACHHEAD = 8;

/** Hexes to each side of the strait's middle that stay water, */
const CHANNEL = 1.3;
/** unless the noise of the shore is this high there. */
const NECK = 0.45;

/** 0, 20 and 40 degrees from the line of a start row, either way. */
const TILTS: readonly Direction[] = [
  [1, 0],
  [0.9396926, 0.3420201],
  [0.9396926, -0.3420201],
  [0.7660444, 0.6427876],
  [0.7660444, -0.6427876],
];

interface IIsle {
  readonly u: number;
  readonly v: number;
  readonly size: number;
  readonly axis: Direction;
  /** How much longer than wide it is, along `axis`. */
  readonly long: number;
}

/**
 * The islands: one under each start row and, in pairs on opposite sides of the
 * middle, one to three more, one to two on a map of radius 8 or below.
 */
function isles(draft: IBattlefieldDraft): IIsle[] {
  const { board, random } = draft;
  const R = board.radius;
  const isle = (u: number, v: number, size: number, long: number): IIsle => ({
    u,
    v,
    size,
    axis: bearing(random),
    long,
  });
  // South first, then north: each under the row its side starts on.
  const out = [board.rows.south, board.rows.north].map((row) => ({
    ...isle(
      between(random, -0.3, 0.3) * R,
      row * 0.866 + Math.sign(row) * between(random, 0.3, 1.8),
      R * 0.18 + between(random, 1.8, 3),
      between(random, 1.4, 2.6),
    ),
    // Near the line of the row, so that it has room to start on.
    axis: pick(random, TILTS),
  }));
  const pairs = R <= 8 ? 1 + random.nextInt(2) : 2 + random.nextInt(2);
  for (let n = 0; n < pairs; n++) {
    const u = between(random, -0.85, 0.85) * R;
    const v = between(random, 0, 0.5) * R;
    for (const side of [1, -1])
      out.push(
        isle(
          side * u + between(random, -0.1, 0.1) * R,
          side * v + between(random, -0.1, 0.1) * R,
          R * between(random, 0.14, 0.3),
          between(random, 1, 2.5),
        ),
      );
  }
  return out;
}

/**
 * The strait between the start islands: how much it slants across the map and
 * how far to each side of its middle it takes land away.
 */
interface IStrait {
  readonly slant: number;
  readonly half: number;
}

/**
 * Stepping stones in the strait: high wooded islets, one to a small map and two
 * or three to a larger one, spread from flank to flank.
 */
function stones(draft: IBattlefieldDraft, { slant }: IStrait): IIsle[] {
  const { board, random } = draft;
  const R = board.radius;
  const count = R <= 8 ? 1 : 2 + random.nextInt(2);
  return Array.from({ length: count }, (_, n) => {
    const u = ((n + between(random, 0.15, 0.85)) / count - 0.5) * 1.5 * R;
    return {
      u,
      v: u * slant + between(random, -1, 1),
      size: between(random, 1.5, 2.2),
      axis: bearing(random),
      long: between(random, 1, 2),
    };
  });
}

/** 1 in the middle of an isle, 0 on its rim and below 0 outside it. */
function within(u: number, v: number, isle: IIsle): number {
  const { size, axis, long } = isle;
  const x = u - isle.u;
  const y = v - isle.v;
  const along = x * axis[0] + y * axis[1];
  const across = y * axis[0] - x * axis[1];
  const far = (along * along) / long + across * across * long;
  return 1 - far / (size * size);
}

/**
 * How much like land each hex is: the isle it lies deepest in, roughened by
 * noise, with the start hexes nearest each start isle above all else.
 */
function landness(
  draft: IBattlefieldDraft,
  { slant, half }: IStrait,
  steps: readonly IIsle[],
): number[] {
  const { board, random } = draft;
  const all = isles(draft);
  const shore = noiseField(board, random, 4, 3);
  // A winding strait through the middle keeps the two start islands apart.
  const bend = noiseField(board, random, Math.max(4, board.radius * 0.5));
  const score = range(board.count).map((i) => {
    const u = board.u[i]!;
    const v = board.v[i]!;
    const most = Math.max(...all.map((isle) => within(u, v, isle)));
    // The rows are as far apart on every board, so the strait swings no wider
    // on a large one.
    const reach = Math.min(12, board.radius);
    const off = v - clamp(u, -reach, reach) * slant + bend[i]! * reach * 0.25;
    const strait = Math.max(0, 1 - (off * off) / (half * half));
    const rough = shore[i]! * 0.6;
    // Its middle stays water, but for a neck of land where the shore bulges.
    // Outright: far out on a large board the land ends below any mere penalty.
    const deep = Math.abs(off) < CHANNEL && shore[i]! < NECK;
    const other = deep ? -Infinity : most - strait * 1.3 + rough;
    const stone = Math.max(...steps.map((isle) => within(u, v, isle)));
    if (stone > 0) return Math.max(other, stone + rough * 0.5);
    // A ring of water round each stone, so that it joins no other ground.
    const ring = steps.some(
      (isle) => within(u, v, { ...isle, size: isle.size + 1.6 }) > 0,
    );
    return ring ? -Infinity : other;
  });
  for (const [n, side] of [1, -1].entries())
    range(board.count)
      .filter((i) => isStart(board, i, side))
      .toSorted(
        (i, j) =>
          Math.abs(board.u[i]! - all[n]!.u) - Math.abs(board.u[j]! - all[n]!.u),
      )
      .slice(0, BEACHHEAD)
      .forEach((i) => (score[i] = Infinity));
  return score;
}

/**
 * Lays 42 to 58 hexes in 100 under the sea, those that are least like land, and
 * lets the islands rise from their beaches, two levels steep in places.
 */
export function islands(draft: IBattlefieldDraft): void {
  const { board, random, site } = draft;
  const strait: IStrait = {
    slant: between(random, -0.25, 0.25),
    half: between(random, 2.6, 4),
  };
  const steps = stones(draft, strait);
  const score = landness(draft, strait, steps);
  const wet = Math.round(board.count * between(random, 0.42, 0.58));
  const level = score.toSorted((x, y) => x - y)[wet]!;
  // Where the strait alone is more than the share, the level is -Infinity.
  sea(draft, (i) => score[i]! < level || score[i] === -Infinity);
  const { gap } = spreadFrom(board, wetHexes(draft));
  const noise = noiseField(board, random, 4);
  for (let i = 0; i < board.count; i++)
    if (draft.depth[i] === DRY)
      draft.height[i] =
        0.6 +
        clamp(
          (gap[i]! - 1) * (0.35 + site.relief) + noise[i]! * 0.7,
          0,
          1.5 + site.relief * 4,
        );
  steepParts(draft, 2, 0.4);
  // The stepping stones stand a level higher, and take jungle first.
  for (let i = 0; i < board.count; i++)
    if (
      draft.depth[i] === DRY &&
      steps.some((isle) => within(board.u[i]!, board.v[i]!, isle) > 0)
    ) {
      draft.height[i]! += 1;
      draft.grove.add(i);
    }
}
