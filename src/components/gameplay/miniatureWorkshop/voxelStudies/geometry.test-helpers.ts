/**
 * Orthogonal slices of assembled workshop voxels. Include the low edge
 * and exclude the high edge so a touching pair never counts twice.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMechPart } from '../../tabletop/mechKitParts';

interface IPartBounds {
  readonly part: IMechPart;
  readonly low: readonly number[];
  readonly high: readonly number[];
}

export function bounds(part: IMechPart): IPartBounds {
  const corner = (sign: number) =>
    part.center.map((c, i) => c + (sign * part.size[i]) / 2);
  return { part, low: corner(-1), high: corner(1) };
}

// Collapse depth or width to inspect the outline without relying on names or paint.
export function section(
  parts: readonly IMechPart[],
  axis: 0 | 1,
  z: number,
  at?: number,
): number[][] {
  const spans: number[][] = [];
  const boxes = parts.map(bounds).sort((a, b) => a.low[axis] - b.low[axis]);
  for (const { low, high } of boxes) {
    if (z < low[2] || z >= high[2]) continue;
    const other = axis === 0 ? 1 : 0;
    if (at !== undefined && (at < low[other] || at >= high[other])) continue;
    const last = spans[spans.length - 1];
    if (last && last[1] >= low[axis]) last[1] = Math.max(last[1], high[axis]);
    else spans.push([low[axis], high[axis]]);
  }
  return spans;
}

export const top = (parts: readonly IMechPart[]): number =>
  Math.max(...parts.map((p) => bounds(p).high[2]));
export const getBox = (
  parts: readonly IMechPart[],
  id: string,
): IPartBounds => {
  const part = parts.find((p) => p.id === id);
  if (!part) throw new Error('Missing model part ' + id);
  return bounds(part);
};

// Looked up once: Jest's test environments make each global read dear.
const { max, min } = Math;

/** Length that two boxes share along an axis; negative when they lie apart. */
const sharedOn = (a: IPartBounds, b: IPartBounds, axis: number): number =>
  min(a.high[axis], b.high[axis]) - max(a.low[axis], b.low[axis]);

/** Connected components for axis-aligned voxel runs. Positive contact on
 * two axes joins faces. Contact on a single edge cannot hold a part up. */
export function joinedGeometry(
  parts: readonly IMechPart[],
  tolerance = 0,
): {
  readonly overlaps: readonly string[];
  readonly unmerged: readonly string[];
  readonly detached: readonly string[];
} {
  const boxes = parts.map(bounds);
  const joined = new Set([boxes.find((b) => b.part.id === 'torso')!]);
  const overlaps: string[] = [];
  const unmerged: string[] = [];
  for (const a of joined) {
    for (const b of boxes) {
      if (a === b) continue;
      // Most pairs lie apart on the first axis or two, and a detailed model
      // has many pairs: look at one axis at a time.
      const x = sharedOn(a, b, 0);
      if (x < -tolerance) continue;
      const y = sharedOn(a, b, 1);
      if (y < -tolerance) continue;
      const z = sharedOn(a, b, 2);
      if (z < -tolerance) continue;
      const contact = [x, y, z];
      const sharedAxes = contact.filter((d) => d > tolerance).length;
      if (sharedAxes === 3) overlaps.push(a.part.id + ' / ' + b.part.id);
      if (sharedAxes !== 2) continue;
      joined.add(b);
      // Two entire matching faces can be represented by a single cuboid.
      if (
        a.part.group === b.part.group &&
        a.part.material === b.part.material &&
        contact.every(
          (span, i) =>
            span === 0 || (span === a.part.size[i] && span === b.part.size[i]),
        )
      )
        unmerged.push(a.part.id + ' / ' + b.part.id);
    }
  }

  return {
    overlaps,
    unmerged,
    detached: boxes.filter((b) => !joined.has(b)).map((b) => b.part.id),
  };
}
