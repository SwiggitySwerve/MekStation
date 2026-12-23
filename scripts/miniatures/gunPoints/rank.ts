/**
 * Which of the spots a gun fits looks most as if an artist had placed it:
 * straight ahead, in line with or stacked on the first gun, close to it and
 * not set back behind it, on its own plate and limb with nothing hidden, and
 * mirrored like the other side. A spot above the limit looks stuck on, and no
 * point is put there.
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
  /** Degrees between the bore and the first gun's, or straight ahead. */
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
  /** It is the exact mirror image of a gun of the other side. */
  readonly mirrored: boolean;
  /** The other side needs a gun too, and gets the mirror image of this one. */
  readonly pairs: boolean;
  /** The other side needs a gun too. */
  readonly twinNeeds: boolean;
  readonly onArm: boolean;
  /** An arm gun short of the part of the arm which carries its first gun. */
  readonly offArm: boolean;
  /** How far behind the nearest first gun of its location it stands. */
  readonly setBack: number;
  /** How far from the nearest first gun of its location, in gun sizes. */
  readonly far: number;
  /** Share of the cross section in front of another location. */
  readonly hides: number;
  /** Share of the places just around the gun with armor of its location. */
  readonly around: number;
  /** In a location without another side: how far from the centre line and
   * from every first gun's place across, in gun widths. */
  readonly aside: number;
}

/**
 * A spot with more faults than this is not used, mirrored or not. This limit
 * and the weights below were chosen on two thirds of the graded prints and
 * checked on the rest: most points graded bad have more, most good ones less.
 */
export const LOOKS_LIMIT = 12;

/** A nearest first gun within this many gun sizes is beside it. */
const NEAR = 1.2;
/** A gun with less armor than this around it sits on a stub or an edge. */
const SURROUNDED = 0.6;
/** This far off the centre line, in gun widths, still looks centred. */
const CENTRED = 0.15;

/** A part of a score, and why. */
export type SpotCost = readonly [string, number];

/** What counts against a spot; nothing for one inside a gun which is there. */
export function spotCosts(spot: ISpot): SpotCost[] | undefined {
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
  const costs: SpotCost[] = [];
  const add = (why: string, cost: number) => {
    if (cost) costs.push([why, cost]);
  };
  // With none beside it, though the location has a gun, it lines up with none.
  if (!spot.neighbors.length) beside = spot.far ? 4 : 0;
  add('out of line with the guns beside it', Math.min(beside, 4) * 0.75);
  const plate = spot.plate;
  if (plate) {
    const group = [spot, ...spot.neighbors.filter((n) => n.samePlate)];
    const middle = (of: (g: { x: number; z: number }) => number) =>
      group.reduce((sum, g) => sum + of(g), 0) / group.length;
    const off = Math.hypot(
      (middle((g) => g.x) - plate.x) / Math.max(plate.width, size),
      (middle((g) => g.z) - plate.z) / Math.max(plate.height, size),
    );
    add('off the middle of its plate', off * 3);
  } else add('not on a plate', 2);
  add(
    'on a plate smaller than the gun',
    plate
      ? Math.max(0, 1 - plate.width / spot.width) +
          Math.max(0, 1 - plate.height / spot.height)
      : 0,
  );
  add('turned from the first gun', spot.angle / 2);
  add('on uneven armor', Math.min(spot.uneven, 2) * 2);
  add('partly off its plate', 1 - spot.onPlate);
  add('hanging over an edge', (1 - spot.covered) * 4);
  add('on a stub or an edge', Math.max(0, SURROUNDED - spot.around) * 1.5);
  add('in front of another part of the mech', spot.hides * 6);
  // An arm gun belongs right by the one the arm carries.
  const far = Math.max(0, spot.far - NEAR);
  add('off the centre line', Math.max(0, spot.aside - CENTRED) * 6);
  add('far from the first gun', far * (spot.onArm ? 1 : 0.5));
  const back = spot.setBack / size;
  add('set back behind the first gun', back * (spot.onArm ? 2 : 1));
  add('not on the part of the arm which carries its gun', spot.offArm ? 9 : 0);
  const paired = spot.mirrored || spot.pairs;
  add('mirrored', paired ? -4 : 0);
  add('the other side cannot copy it', !paired && spot.twinNeeds ? 0.75 : 0);
  return costs;
}

const sum = (costs: readonly SpotCost[]) =>
  costs.reduce((total, [, cost]) => total + cost, 0);

/** What is wrong with these costs, which the limit is about. */
export const faultsOf = (costs: readonly SpotCost[]): number =>
  sum(costs.filter(([, cost]) => cost > 0));

export function spotFaults(spot: ISpot): number | undefined {
  const costs = spotCosts(spot);
  return costs && faultsOf(costs);
}

/** Lower is better. Undefined for a spot inside a gun which is there. */
export function spotScore(spot: ISpot): number | undefined {
  const costs = spotCosts(spot);
  return costs && sum(costs);
}
