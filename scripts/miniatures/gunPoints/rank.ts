/**
 * Which of the spots a gun fits looks most as if an artist had placed it:
 * straight ahead, in line with or stacked on the first gun, close to it,
 * alone or together centered on its plate, and mirrored like the other side.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */

/** A gun which already stands near, across the same bore. */
export interface INeighbor {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  /** It stands on the same plate as the spot. */
  readonly samePlate: boolean;
  /** How far the spot lies behind it; below zero the spot lies in front. */
  readonly behind: number;
}

export interface ISpot {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
  /** Degrees between the bore and straight ahead. */
  readonly angle: number;
  readonly plate?: {
    readonly x: number;
    readonly z: number;
    readonly width: number;
    readonly height: number;
  };
  readonly neighbors: readonly INeighbor[];
  /** See IFootprint. */
  readonly uneven: number;
  readonly onPlate: number;
  readonly covered: number;
  /** It is the mirror image of a gun of the other side. */
  readonly mirrored: boolean;
  /** The other side needs a gun too and its mirror image would fit there. */
  readonly pairs: boolean;
  /** An arm gun which is not on the forearm. */
  readonly offForearm: boolean;
  /** How far behind the nearest front gun of its own location it stands, also
   * one too far behind to count as a neighbor. */
  readonly setBack: number;
}

/** Lower is better. Undefined for a spot inside a gun which is there. */
export function spotScore(spot: ISpot): number | undefined {
  const size = Math.max(spot.width, spot.height);
  let beside = Infinity;
  for (const other of spot.neighbors) {
    const dx = Math.abs(spot.x - other.x),
      dz = Math.abs(spot.z - other.z);
    // The free space between the two boxes; below zero they overlap.
    const gap = Math.max(
      dx - (spot.width + other.width) / 2,
      dz - (spot.height + other.height) / 2,
    );
    if (gap < -0.05) return undefined;
    // In line: level with it, or exactly above or below it.
    // A gun set far back, on a roof or a step, looks stuck on: that counts
    // twice as much as one which stands out in front.
    const step = Math.max(2 * other.behind, -other.behind);
    beside = Math.min(beside, (2 * Math.min(dx, dz) + gap + step) / size);
  }
  let score = spot.neighbors.length ? Math.min(beside, 4) * 2 : 0;
  if (spot.plate) {
    const group = [spot, ...spot.neighbors.filter((n) => n.samePlate)];
    const middle = (of: (g: { x: number; z: number }) => number) =>
      group.reduce((sum, g) => sum + of(g), 0) / group.length;
    const off = Math.hypot(
      (middle((g) => g.x) - spot.plate.x) / Math.max(spot.plate.width, size),
      (middle((g) => g.z) - spot.plate.z) / Math.max(spot.plate.height, size),
    );
    score += off * 4;
  } else score += 2;
  // Straight ahead matters more than armor a little flatter.
  score += spot.angle / 3;
  score += Math.min(spot.uneven, 1) * 1.5;
  score += Math.min(spot.setBack, 10) * 0.3;
  score += (1 - spot.onPlate) * 2;
  score += (1 - spot.covered) * 6;
  if (spot.mirrored) score -= 3;
  if (spot.pairs) score -= 1.5;
  if (spot.offForearm) score += 5;
  return score;
}
