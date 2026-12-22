/**
 * A launcher insert measured in the seat's local X/Z plane. The lip may
 * have chamfers and reentrant notches. Each well is a circular opening.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '../miniatureAssets/weapons/styles';

import {
  isLauncherStyle,
  launcherOpenings,
} from '../miniatureAssets/weapons/layout';
import { rotation, type IFrame } from './frames';

type Point = readonly [number, number];
export interface IPodWell {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Measured distance ahead of the main plate along the bore axis. */
  readonly extension?: number;
}
/** Above the bend the casing recedes along Y while the tubes stay parallel. */
export interface IPodRamp {
  readonly bend: number;
  readonly grade: number;
}
/** Distance to the steel return from each lip, in seat units. A null cell
 * retains its entire original cavity. Only identical limits share a row. */
export interface IBoreLimits {
  readonly styles: readonly ModuleStyle[];
  readonly depths: readonly (number | null)[];
}
export interface IPodProfile {
  readonly outline: readonly Point[];
  readonly wells?: readonly IPodWell[];
  /** Local dx/dy and dz/dy for straight bores through a canted plate. */
  readonly boreSlope?: Point;
  readonly ramp?: IPodRamp;
  /** Only this stock launcher retains wells ahead of the main plate. */
  readonly raisedStyle?: ModuleStyle;
  /** Extra vertical room on the same flat backing, at the original center.
   * Only larger replacement racks may use it. */
  readonly bayHeight?: number;
  /** Mirrored chest plates meet at the centerline behind their front rims. */
  readonly centerSeam?: true;
  /** Distance back from the lip to retained armor under the launcher.
   * A fitted blank can measure this gap without identifying stock wells. */
  readonly shieldClearance?: number;
  /** Axial room for the entire sleeve, including the buried heel, when
   * the surrounding wall converges behind stock and replacement mouths. */
  readonly maxSleeveDepth?: number;
  /** Depth limits for armor behind individual stock or replacement wells. */
  readonly boreLimits?: readonly IBoreLimits[];
  /** Height of a retaining tab above replacement tubes. Stock wells keep
   * their measured positions and the entire plate supports the tab. */
  readonly replacementTopInset?: number;
}

/** The seat rotates with the armor. The measured drill runs along model +Y. */
export function forwardBoreSlope(frame: IFrame): Point {
  const [right, forward, up] = rotation(frame);
  return [right[1] / forward[1], up[1] / forward[1]];
}

export function matchesBoreSlope(frame: IFrame, slope: Point): boolean {
  const [x, z] = forwardBoreSlope(frame);
  return frame.forward[1] > 0 && Math.hypot(x - slope[0], z - slope[1]) < 1e-6;
}

/** Depth relative to the face at the seat's local Z=0. */
export function podOffset(ramp: IPodRamp | undefined, z: number): number {
  return ramp
    ? ramp.grade * (Math.max(0, ramp.bend) - Math.max(z, ramp.bend))
    : 0;
}

/** Split the backing at the measured change of slope. Lofting a single
 * polygon across the fold would cut through the lower row of tubes. */
export function podPanels({
  outline,
  ramp,
}: IPodProfile): readonly (readonly Point[])[] {
  return ramp ? splitOutline(outline, ramp.bend) : [outline];
}

function splitOutline(outline: readonly Point[], bend: number) {
  const panels: Point[][] = [[], []];
  for (const [i, a] of outline.entries()) {
    const b = outline[(i + 1) % outline.length];
    if (a[1] <= bend) panels[0].push(a);
    if (a[1] >= bend) panels[1].push(a);
    if ((a[1] - bend) * (b[1] - bend) < 0) {
      const t = (bend - a[1]) / (b[1] - a[1]);
      const p: Point = [a[0] + t * (b[0] - a[0]), bend];
      for (const panel of panels) panel.push(p);
    }
  }
  return panels;
}

/** Limit the grid, leaving the backing under the overhanging tab intact. */
export function replacementRim({
  outline,
  replacementTopInset,
}: IPodProfile): readonly Point[] {
  return replacementTopInset
    ? splitOutline(outline, podBounds(outline).top - replacementTopInset)[0]
    : outline;
}

interface IPodBounds {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function podBounds(outline: readonly Point[]): IPodBounds {
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  for (const [x, z] of outline) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    bottom = Math.min(bottom, z);
    top = Math.max(top, z);
  }
  return {
    left,
    right,
    bottom,
    top,
    width: right - left,
    height: top - bottom,
  };
}

const turn = ([x, z]: Point, [u, v]: Point, [p, q]: Point) =>
  (u - x) * (q - z) - (v - z) * (p - x);

/** One contiguous inward step can justify staggered rows on a flat plate.
 * Ignore chamfers shallower than half a well radius. The outline is CCW. */
export function hasSinglePodNotch(
  outline: readonly Point[],
  radius: number,
): boolean {
  const n = outline.length;
  const inward = outline.map((p, i) => {
    const a = outline[(i + n - 1) % n],
      b = outline[(i + 1) % n];
    const chord = Math.hypot(a[0] - b[0], a[1] - b[1]);
    return turn(a, b, p) > (chord * radius) / 2;
  });
  return (
    inward.filter((inside, i) => inside && !inward[(i + n - 1) % n]).length ===
    1
  );
}

/** Distance to the nearest edge, or zero outside (including notches). */
export function rimClearance(
  outline: readonly Point[],
  x: number,
  z: number,
): number {
  let inside = false,
    nearest = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const [a, b] = outline[i],
      [c, d] = outline[(i + 1) % outline.length];
    if (b > z !== d > z && x < a + ((z - b) * (c - a)) / (d - b))
      inside = !inside;
    const dx = c - a,
      dz = d - b;
    const t = Math.max(
      0,
      Math.min(1, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz)),
    );
    nearest = Math.min(nearest, (x - a - t * dx) ** 2 + (z - b - t * dz) ** 2);
  }
  return inside ? Math.sqrt(nearest) : 0;
}

function validOutline(points: readonly Point[]) {
  if (
    points.length < 3 ||
    !points.every(
      (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
    )
  )
    return false;
  let area = 0;
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length];
    if (a[0] === b[0] && a[1] === b[1]) return false;
    area += a[0] * b[1] - a[1] * b[0];
    for (let j = i + 2; j < points.length; j++) {
      if (!i && j === points.length - 1) continue;
      const c = points[j],
        d = points[(j + 1) % points.length];
      if (
        [0, 1].some(
          (k) =>
            Math.max(a[k], b[k]) < Math.min(c[k], d[k]) ||
            Math.max(c[k], d[k]) < Math.min(a[k], b[k]),
        )
      )
        continue;
      if (
        turn(a, b, c) * turn(a, b, d) <= 0 &&
        turn(c, d, a) * turn(c, d, b) <= 0
      )
        return false;
    }
  }
  return area > 0;
}

function validBoreLimits(limits: readonly IBoreLimits[]): boolean {
  if (!Array.isArray(limits) || !limits.length) return false;
  const seen = new Set<ModuleStyle>();
  for (const group of limits) {
    if (
      !group ||
      !Array.isArray(group.styles) ||
      !group.styles.length ||
      !Array.isArray(group.depths)
    )
      return false;
    for (const style of group.styles) {
      if (
        !isLauncherStyle(style) ||
        seen.has(style) ||
        group.depths.length !== launcherOpenings(style)
      )
        return false;
      seen.add(style);
    }
    let limited = false;
    for (const depth of group.depths) {
      if (depth === null) continue;
      if (!Number.isFinite(depth) || depth <= 0) return false;
      limited = true;
    }
    if (!limited) return false;
  }
  return true;
}

export function isPodProfile(input: unknown): input is IPodProfile {
  if (!input || typeof input !== 'object') return false;
  const {
    outline,
    wells,
    bayHeight,
    ramp,
    raisedStyle,
    centerSeam,
    shieldClearance,
    maxSleeveDepth,
    boreLimits,
    replacementTopInset,
    boreSlope,
  } = input as Partial<IPodProfile>;
  if (
    boreLimits !== undefined &&
    (!Array.isArray(wells) ||
      boreSlope !== undefined ||
      centerSeam !== undefined ||
      !validBoreLimits(boreLimits))
  )
    return false;
  if (replacementTopInset !== undefined && shieldClearance === undefined)
    return false;
  if (
    maxSleeveDepth !== undefined &&
    (!Number.isFinite(maxSleeveDepth) ||
      maxSleeveDepth <= 0 ||
      shieldClearance !== undefined ||
      centerSeam !== undefined ||
      boreSlope !== undefined)
  )
    return false;
  const flatOnly =
    maxSleeveDepth !== undefined ||
    centerSeam !== undefined ||
    shieldClearance !== undefined ||
    boreSlope !== undefined;
  if (
    boreSlope !== undefined &&
    (!Array.isArray(boreSlope) ||
      boreSlope.length !== 2 ||
      !Number.isFinite(boreSlope[0]) ||
      !Number.isFinite(boreSlope[1]) ||
      Math.hypot(...boreSlope) === 0 ||
      Math.hypot(...boreSlope) > 0.6 ||
      centerSeam !== undefined ||
      shieldClearance !== undefined)
  )
    return false;
  // A flat cover over molded armor can bound the depth of every tube.
  // A tab, slope or individual depth still needs measured openings.
  const blankShield =
    wells === undefined &&
    shieldClearance !== undefined &&
    replacementTopInset === undefined;
  if (
    flatOnly &&
    ((!blankShield && !Array.isArray(wells)) ||
      ramp !== undefined ||
      raisedStyle !== undefined ||
      bayHeight !== undefined ||
      (centerSeam !== undefined && centerSeam !== true) ||
      (shieldClearance !== undefined &&
        (centerSeam ||
          !Number.isFinite(shieldClearance) ||
          shieldClearance <= 0)))
  )
    return false;
  if (!Array.isArray(outline) || !validOutline(outline)) return false;
  if (bayHeight !== undefined) {
    const { width, height } = podBounds(outline);
    if (
      !wells ||
      !Number.isFinite(bayHeight) ||
      bayHeight <= height ||
      bayHeight > width
    )
      return false;
  }
  if (wells === undefined)
    return ramp === undefined && raisedStyle === undefined;
  if (!Array.isArray(wells) || !wells.length) return false;
  for (const [i, well] of wells.entries()) {
    if (!well || typeof well !== 'object') return false;
    const { x, z, radius: r, extension } = well;
    if (
      ![x, z, r].every(Number.isFinite) ||
      (extension !== undefined &&
        (ramp !== undefined ||
          flatOnly ||
          !Number.isFinite(extension) ||
          extension <= 0)) ||
      r <= 0 ||
      rimClearance(outline, x, z) < r
    )
      return false;
    for (let j = 0; j < i; j++) {
      const q = wells[j];
      if (Math.hypot(x - q.x, z - q.z) < r + q.radius) return false;
    }
  }
  if (replacementTopInset !== undefined) {
    if (!Number.isFinite(replacementTopInset) || replacementTopInset <= 0)
      return false;
    const limit = podBounds(outline).top - replacementTopInset;
    if (wells.some((well) => well.z >= limit) || !validSplit(outline, limit))
      return false;
  }
  // Raw measured lips precede stock identification. When a style has
  // been assigned it must account for both levels of the whole bank.
  if (
    raisedStyle !== undefined &&
    (!isLauncherStyle(raisedStyle) ||
      launcherOpenings(raisedStyle) !== wells.length ||
      !wells.some((w) => w.extension !== undefined) ||
      !wells.some((w) => w.extension === undefined))
  )
    return false;
  if (ramp === undefined) return true;
  return (
    !!ramp &&
    bayHeight === undefined &&
    Number.isFinite(ramp.bend) &&
    Number.isFinite(ramp.grade) &&
    ramp.grade > 0 &&
    wells.some((w) => w.z < ramp.bend) &&
    wells.some((w) => w.z > ramp.bend) &&
    validSplit(outline, ramp.bend)
  );
}

function validSplit(outline: readonly Point[], bend: number) {
  return splitOutline(outline, bend).every(
    (panel) =>
      panel.filter(([, z]) => z === bend).length === 2 && validOutline(panel),
  );
}
