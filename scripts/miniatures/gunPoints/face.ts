/**
 * The armor of one mech as a gun sees it along one firing direction: where a
 * full size gun finds armor under its whole rear end, and the flat plate it
 * would stand on. Location, section and motion group of every spot come from
 * the gallery's own classification of the armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { rotation } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { ISeatSample, ISeatView } from '../gallery/seatProjection';
import type { IGunShape, IRectangle } from './gunShape';

/** Why a spot cannot take the gun, before anything is drawn there. */
export enum Refusal {
  Elsewhere = 'the middle of the gun is on another location',
  Hole = 'no armor under the whole rear end',
  Split = 'the rear end lies across another location or section',
  Uneven = 'the armor under the gun is too uneven or something stands in front',
  Overhang = 'the gun would hang off the edge of the armor',
  Loose = 'the rear end is not buried in the body',
}

export interface IPlate {
  readonly id: number;
  /** Middle and size of the flat patch, across the bore. */
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
}

export interface IFace {
  readonly view: ISeatView;
  readonly right: FrameVec3;
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  /** Right, along the bore and up of a body point. */
  local(point: readonly number[]): FrameVec3;
  world(x: number, depth: number, z: number): FrameVec3;
  /** -1 outside the picture. */
  pixel(x: number, z: number): number;
  plate(location: MechLocation, pixel: number): IPlate | undefined;
  /** Every plate of a location. */
  plates(location: MechLocation): readonly IPlate[];
  /** Middles of every pixel of a location, across the bore. */
  spots(location: MechLocation): readonly (readonly [number, number])[];
}

/** A step or a turn of the surface which ends a flat patch. */
const STEP = 0.45;
const TURN = 0.55;
/** Patches smaller than this many pixels are trim, not plates. */
const SMALLEST_PLATE = 12;

const dot = (a: readonly number[], b: readonly number[]) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Label the flat patches of one location in one view. */
function findPlates(
  { view }: Pick<IFace, 'view'>,
  location: MechLocation,
  centre: (pixel: number) => readonly [number, number],
): { readonly of: Map<number, IPlate>; readonly all: IPlate[] } {
  const { width, depth, samples, density } = view;
  const own = (p: number) => samples[p]?.location === location;
  const slope = (p: number, step: number) => {
    const a = own(p - step) ? depth[p - step] : depth[p];
    const b = own(p + step) ? depth[p + step] : depth[p];
    const span = (own(p - step) ? 1 : 0) + (own(p + step) ? 1 : 0);
    return span ? ((b - a) * density) / span : 0;
  };
  const of = new Map<number, IPlate>();
  const all: IPlate[] = [];
  const seen = new Set<number>();
  for (const sample of view.visible.get(location) ?? []) {
    const seed = sample.pixel;
    if (seen.has(seed)) continue;
    const gx = slope(seed, 1),
      gz = slope(seed, width);
    const members = [seed];
    seen.add(seed);
    for (let i = 0; i < members.length; i++) {
      const p = members[i];
      for (const step of [1, -1, width, -width]) {
        const q = p + step;
        if (seen.has(q) || !own(q)) continue;
        if (Math.abs(depth[q] - depth[p]) > STEP) continue;
        if (Math.hypot(slope(q, 1) - gx, slope(q, width) - gz) > TURN) continue;
        seen.add(q);
        members.push(q);
      }
    }
    if (members.length < SMALLEST_PLATE) continue;
    let x0 = Infinity,
      x1 = -Infinity,
      z0 = Infinity,
      z1 = -Infinity;
    for (const p of members) {
      const [x, z] = centre(p);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    const plate: IPlate = {
      id: all.length,
      x: (x0 + x1) / 2,
      z: (z0 + z1) / 2,
      width: x1 - x0 + 1 / density,
      height: z1 - z0 + 1 / density,
    };
    all.push(plate);
    for (const p of members) of.set(p, plate);
  }
  return { of, all };
}

export function faceOf(view: ISeatView): IFace {
  const { forward, up, width, density, depth } = view;
  const [right] = rotation({ forward, up });
  const local = (point: readonly number[]): FrameVec3 => [
    dot(point, right),
    dot(point, forward),
    dot(point, up),
  ];
  // The picture's corner, read back from any sample in it.
  const sample = view.samples.find((s) => s !== undefined) as
    | ISeatSample
    | undefined;
  const [sx, , sz] = sample ? local(sample.at) : [0, 0, 0];
  const column = sample ? sample.pixel % width : 0;
  const row = sample ? Math.floor(sample.pixel / width) : 0;
  const left = sx - (column + 0.5) / density;
  const top = -sz - (row + 0.5) / density;
  const rows = depth.length / width;
  const centre = (p: number): readonly [number, number] => [
    left + ((p % width) + 0.5) / density,
    -(top + (Math.floor(p / width) + 0.5) / density),
  ];
  const labelled = new Map<MechLocation, ReturnType<typeof findPlates>>();
  const platesOf = (location: MechLocation) => {
    let found = labelled.get(location);
    if (!found)
      labelled.set(location, (found = findPlates({ view }, location, centre)));
    return found;
  };
  return {
    view,
    right,
    forward,
    up,
    local,
    world: (x, along, z) =>
      right.map((v, i) => v * x + forward[i] * along + up[i] * z) as [
        number,
        number,
        number,
      ],
    pixel(x, z) {
      const c = Math.floor((x - left) * density);
      const r = Math.floor((-z - top) * density);
      return c < 0 || r < 0 || c >= width || r >= rows ? -1 : r * width + c;
    },
    plate: (location, pixel) => platesOf(location).of.get(pixel),
    plates: (location) => platesOf(location).all,
    spots: (location) =>
      (view.visible.get(location) ?? []).map((s) => centre(s.pixel)),
  };
}

export interface IFootprint {
  /** The armor under the middle of the gun. */
  readonly sample: ISeatSample;
  /** Where the seat stands, along the bore. */
  readonly depth: number;
  /** The armor under the rear end which lies farthest back. */
  readonly back: number;
  /** How much the armor varies under the gun, as a share of what is allowed. */
  readonly uneven: number;
  /** Shares of the rear end on one plate, and of the whole cross section with
   * armor behind it. */
  readonly onPlate: number;
  readonly covered: number;
  readonly plate?: IPlate;
}

/** Calls `visit` for the pixel of every grid step across a rectangle. */
function across(
  face: IFace,
  { x0, x1, z0, z1 }: IRectangle,
  x: number,
  z: number,
  visit: (pixel: number) => void,
): void {
  const step = 1 / face.view.density;
  const columns = Math.max(1, Math.ceil((x1 - x0) / step));
  const rows = Math.max(1, Math.ceil((z1 - z0) / step));
  for (let i = 0; i <= columns; i++)
    for (let j = 0; j <= rows; j++)
      visit(
        face.pixel(
          x + x0 + 0.02 + ((x1 - x0 - 0.04) * i) / columns,
          z + z0 + 0.02 + ((z1 - z0 - 0.04) * j) / rows,
        ),
      );
}

/** The least share of the rear end on the location and section of its
 * middle, and of the cross section with armor behind it. */
const OWN_SHARE = 0.6;
const COVERED_SHARE = 0.8;
export const NICKED = 0.05;

/** What a seat rests on, as shares of the gun which stands there. */
export interface IBearing {
  /** The armor under the bore is of the seat's own location. */
  readonly onLocation: boolean;
  /** Of the rear end: its points inside the body, and its cells over the
   * seat's own location and section. */
  readonly held: number;
  readonly own: number;
  /** Of the cross section: the cells with armor behind them, and the cells
   * which the armor does not reach into. */
  readonly covered: number;
  readonly clear: number;
}

/**
 * Whether a seat is supported at least as well as before: on its own
 * location, as much of its rear end inside the body, and every other share
 * either no smaller than before or enough for an extra point.
 */
export const noLessSupported = (before: IBearing, after: IBearing): boolean =>
  after.onLocation &&
  after.own >= Math.min(before.own, OWN_SHARE) &&
  after.covered >= Math.min(before.covered, COVERED_SHARE) &&
  after.clear >= Math.min(before.clear, 1 - NICKED) &&
  // Last, since it alone casts rays.
  after.held >= before.held;

/** The armor under a gun which stands at this depth, without its held share. */
export function bearing(
  face: IFace,
  shape: IGunShape,
  x: number,
  depth: number,
  z: number,
  location: MechLocation,
  section: string,
): Omit<IBearing, 'held'> {
  const { samples } = face.view;
  let total = 0,
    own = 0,
    back = Infinity;
  across(face, shape.breech, x, z, (p) => {
    total++;
    const d = p < 0 ? -Infinity : face.view.depth[p];
    if (d !== -Infinity) back = Math.min(back, d);
    const at = samples[p];
    if (at?.location === location && at.section === section) own++;
  });
  let covered = 0,
    clear = 0;
  for (const cell of shape.outline) {
    const p = face.pixel(x + cell.x, z + cell.z);
    const d = p < 0 ? -Infinity : face.view.depth[p];
    if (d !== -Infinity && d >= back - HEEL_INSET) covered++;
    if (d <= depth + Math.max(cell.allow, cell.rear)) clear++;
  }
  const cells = shape.outline.length;
  return {
    onLocation: samples[face.pixel(x, z)]?.location === location,
    own: own / total,
    covered: covered / cells,
    clear: clear / cells,
  };
}

/** What a gun of this shape finds with its bore at a spot, or why the spot
 * cannot take it. */
export function footprint(
  face: IFace,
  shape: IGunShape,
  x: number,
  z: number,
  location: MechLocation,
): IFootprint | Refusal {
  const { depth, samples } = face.view;
  const middle = face.pixel(x, z);
  const sample = samples[middle];
  if (sample?.location !== location) return Refusal.Elsewhere;
  const plate = face.plate(location, middle);
  let back = Infinity,
    hole = false,
    total = 0,
    own = 0,
    flat = 0;
  across(face, shape.breech, x, z, (p) => {
    total++;
    const d = p < 0 ? -Infinity : depth[p];
    if (d === -Infinity) hole = true;
    else back = Math.min(back, d);
    const at = samples[p];
    if (at?.location === location && at.section === sample.section) own++;
    if (plate && face.plate(location, p) === plate) flat++;
  });
  if (hole) return Refusal.Hole;
  if (own < total * OWN_SHARE) return Refusal.Split;
  // Over the gun's own outline: how far the armor reaches into it. A part
  // which starts farther forward, such as a collar, may meet more.
  let covered = 0,
    front = -Infinity;
  const reaches: number[] = [];
  const origin = back - HEEL_INSET;
  for (const cell of shape.outline) {
    const p = face.pixel(x + cell.x, z + cell.z);
    const d = p < 0 ? -Infinity : depth[p];
    if (d >= origin) covered++;
    front = Math.max(front, d);
    reaches.push(d - Math.max(cell.allow, cell.rear));
  }
  const cells = shape.outline.length;
  // A corner of the gun may nick a ledge; more of it may not be in armor.
  const reach = reaches.sort((a, b) => b - a)[Math.floor(cells * NICKED)];
  // A slope pushes the seat forward, as long as its rear still sits in armor.
  const along = Math.max(origin, reach + 0.02);
  if (along > back - 0.04) return Refusal.Uneven;
  if (covered < cells * COVERED_SHARE) return Refusal.Overhang;
  return {
    sample,
    depth: along,
    back,
    uneven: (front - back) / shape.allow,
    onPlate: flat / total,
    covered: covered / cells,
    plate,
  };
}

/** Armor this far behind the seat still carries the eye past the gun. */
const BEHIND = 1.5;
/** The least width of the ring around a gun, and its share of the gun. */
const RING = 0.6;
const RING_SHARE = 0.3;
const SIDE = 8;

/**
 * What a gun at a spot hides and what goes on around it: the share of its
 * cross section in front of another location or of a hand it does not stand
 * on, and the share of a ring just outside it with armor of its own location.
 */
export function surroundings(
  face: IFace,
  shape: IGunShape,
  x: number,
  z: number,
  { depth, sample }: Pick<IFootprint, 'depth' | 'sample'>,
  location: MechLocation,
): { readonly hides: number; readonly around: number } {
  const { samples } = face.view;
  const hand = (section: string) => section.endsWith('hand');
  const hidden = shape.outline.filter((cell) => {
    const at = samples[face.pixel(x + cell.x, z + cell.z)];
    return (
      at !== undefined &&
      (at.location !== location || (hand(at.section) && !hand(sample.section)))
    );
  }).length;
  const { x0, x1, z0, z1 } = shape.section;
  const m = Math.max(RING, RING_SHARE * Math.min(x1 - x0, z1 - z0));
  let held = 0,
    ring = 0;
  for (let i = 0; i <= SIDE; i++) {
    const along = x0 - m + ((x1 - x0 + 2 * m) * i) / SIDE;
    const up = z0 - m + ((z1 - z0 + 2 * m) * i) / SIDE;
    for (const [rx, rz] of [
      [along, z0 - m],
      [along, z1 + m],
      [x0 - m, up],
      [x1 + m, up],
    ]) {
      ring++;
      const p = face.pixel(x + rx, z + rz);
      if (
        samples[p]?.location === location &&
        face.view.depth[p] > depth - BEHIND
      )
        held++;
    }
  }
  return { hides: hidden / shape.outline.length, around: held / ring };
}
