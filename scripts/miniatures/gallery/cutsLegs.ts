/**
 * Partition the contacts at the bottom of a print in its +Y forward frame.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCutBounds } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';

type Axis = 0 | 1;

interface ILane extends ISectionCutBounds {
  readonly points: readonly FrameVec3[];
}

interface ILegLane {
  readonly bounds: ISectionCutBounds;
  readonly sole: number;
}

interface IDivision {
  readonly axis: Axis;
  readonly gap: number;
  readonly mid: number;
}

/** Look between the feet, away from the outer edges where sparse claws
 * and extraneous little details would otherwise dominate the measurement. */
function division({ points, lo, hi }: ILane, axis: Axis): IDivision {
  const values = points.map((p) => p[axis]).sort((a, b) => a - b);
  const min = values[0] ?? lo[axis];
  const max = values[values.length - 1] ?? hi[axis];
  const middle = (min + max) / 2;
  let best = { axis, gap: 0, mid: middle };
  for (let i = 1; i < values.length; i++) {
    const gap = values[i] - values[i - 1];
    const mid = (values[i - 1] + values[i]) / 2;
    if (Math.abs(mid - middle) > (max - min) * 0.3) continue;
    if (
      gap > best.gap ||
      (gap === best.gap && Math.abs(mid - middle) < Math.abs(best.mid - middle))
    ) {
      best = { axis, gap, mid };
    }
  }
  return best;
}

function divide(lane: ILane, { axis, mid }: IDivision): [ILane, ILane] {
  const lo = [...lane.lo] as [number, number, number];
  const hi = [...lane.hi] as [number, number, number];
  lo[axis] = hi[axis] = mid;
  return [
    { lo: lane.lo, hi, points: lane.points.filter((p) => p[axis] < mid) },
    { lo, hi: lane.hi, points: lane.points.filter((p) => p[axis] >= mid) },
  ];
}

function bestGap(lane: ILane) {
  const x = division(lane, 0),
    y = division(lane, 1);
  return x.gap >= y.gap ? x : y;
}

const centerX = (lane: ILane) =>
  lane.points.length
    ? lane.points.reduce((sum, p) => sum + p[0], 0) / lane.points.length
    : (lane.lo[0] + lane.hi[0]) / 2;

/** On a long stride both toes can cross the same X coordinates. The
 * apparent gaps between adjacent vertices then vary with decimation.
 * Use the daylight between the soles if it clearly separates both feet.
 * The forward foot can belong to either side. */
function bipedLanes(lane: ILane, hip: number): [ILane, ILane] {
  const x = division(lane, 0);
  const ankle = (hip - lane.lo[2]) * 0.1;
  const soles = {
    ...lane,
    points: lane.points.filter((p) => p[2] <= lane.lo[2] + ankle),
  };
  const y = division(soles, 1);
  if (y.gap > Math.max(2 * x.gap, ankle)) {
    const [back, front] = divide(soles, y);
    const stride = centerX(front) - centerX(back);
    if (Math.abs(stride) > ankle) {
      const [rearLane, frontLane] = divide(lane, y);
      return stride < 0 ? [frontLane, rearLane] : [rearLane, frontLane];
    }
  }
  return divide(lane, x);
}

/** On a tripod two feet can overlap in x while being fully separated in y.
 * Split the pair on the axis with the most daylight between the contacts. */
function tripodLanes(left: ILane, right: ILane) {
  const l = bestGap(left),
    r = bestGap(right);
  const three =
    l.gap >= r.gap ? [...divide(left, l), right] : [left, ...divide(right, r)];
  return three.sort((a, b) => centerX(a) - centerX(b));
}

/** A bent shin can reach well beyond its own sole into the space between
 * feet. Move the divider only if it crosses a lower leg shell and a single
 * clear gap between those shells preserves every original foot contact. */
function quadLanes(lane: ILane, mesh: IStripMesh, knee: number) {
  const split = division(lane, 1);
  const pair = divide(lane, split);
  const shells = mesh.shells.filter(
    (s) => s.lo[2] < knee && s.hi[0] >= lane.lo[0] && s.lo[0] <= lane.hi[0],
  );
  if (
    !split.gap ||
    shells.some((s) => s.lo[0] < lane.lo[0] || s.hi[0] > lane.hi[0]) ||
    !shells.some((s) => s.lo[1] < split.mid && s.hi[1] > split.mid)
  )
    return pair;
  const rear = pair[0].points.reduce((v, p) => Math.max(v, p[1]), -Infinity);
  const front = pair[1].points.reduce((v, p) => Math.min(v, p[1]), Infinity);
  let end = -Infinity;
  let gap: IDivision | undefined;
  for (const { lo, hi } of shells.sort((a, b) => a.lo[1] - b.lo[1])) {
    if (end >= rear && end < lo[1] && lo[1] <= front) {
      if (gap) return pair;
      gap = { axis: 1, mid: (end + lo[1]) / 2, gap: lo[1] - end };
    }
    end = Math.max(end, hi[1]);
  }
  return gap ? divide(lane, gap) : pair;
}

export function legBounds(
  surfaces: readonly IMiniatureSurface[],
  bounds: ISectionCutBounds,
  hip: number,
  legCount: number,
  mesh: IStripMesh,
  knee: number,
): ReadonlyMap<L, ILegLane> {
  const points: FrameVec3[] = [];
  const contactBand = bounds.lo[2] + (hip - bounds.lo[2]) * 0.3;
  for (const s of surfaces) {
    if (s.group !== MechPartGroup.Lower) continue;
    for (const index of s.indices) {
      const v = index * 3;
      if (s.positions[v + 2] <= contactBand)
        points.push([s.positions[v], s.positions[v + 1], s.positions[v + 2]]);
    }
  }
  const base = { ...bounds, points };
  const [left, right] =
    legCount === 2 ? bipedLanes(base, hip) : divide(base, division(base, 0));
  const windows = new Map<L, ILegLane>();
  const set = (location: L, { lo, hi, points: contacts }: ILane) => {
    // The lifted diagonal pair on a walking quad can be above the other
    // pair's ankles. Preserve the full cut box but measure each leg locally.
    const sole = contacts.reduce((min, p) => Math.min(min, p[2]), Infinity);
    windows.set(location, {
      bounds: { lo, hi },
      sole: Number.isFinite(sole) ? sole : lo[2],
    });
  };
  if (legCount === 4) {
    const [rearLeft, frontLeft] = quadLanes(left, mesh, knee);
    const [rearRight, frontRight] = quadLanes(right, mesh, knee);
    set(L.FRONT_LEFT_LEG, frontLeft);
    set(L.FRONT_RIGHT_LEG, frontRight);
    set(L.REAR_LEFT_LEG, rearLeft);
    set(L.REAR_RIGHT_LEG, rearRight);
  } else if (legCount === 3) {
    const [a, b, c] = tripodLanes(left, right);
    set(L.LEFT_LEG, a);
    set(L.CENTER_LEG, b);
    set(L.RIGHT_LEG, c);
  } else {
    set(L.LEFT_LEG, left);
    set(L.RIGHT_LEG, right);
  }
  return windows;
}
