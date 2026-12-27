/**
 * Geometry checks shared by section cuts, seat hardware and joint frames
 * at the hardpoint table boundary.
 * @spec docs/miniature-weapon-mounts.md
 */

import { applyFrame, cross, type FrameVec3 } from './frames';
import { validateLayouts } from './hardpointLayouts';
import { GunSide } from './hardpointTypes';
import {
  MATERIAL_VALUES,
  isRecord,
  isFiniteVec3,
  isPositiveFinite,
  isFrameShape,
} from './hardpointValues';
import {
  isPodProfile,
  matchesBoreSlope,
  podBounds,
  podOffset,
} from './podProfile';
export { isRecord, isFiniteVec3, validateFrame } from './hardpointValues';
export { wristRadius } from './hardpointLayouts';

const isMaterial = (value: unknown): boolean =>
  typeof value === 'string' && MATERIAL_VALUES.has(value);

function isIdList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((id) => typeof id === 'string' && id) &&
    new Set(value).size === value.length
  );
}

/** A round opening describes its inscribed square; a sleeve has several
 * wells. Both are measurements, so neither can also be estimated. */
function validBarrelOpening(fit: Record<string, unknown>, width: number) {
  const { socketRadius, sleeveWells, height, estimated } = fit;
  if (socketRadius !== undefined)
    return (
      isPositiveFinite(socketRadius) &&
      Math.abs(socketRadius * Math.SQRT2 - width) <= width * 1e-6 &&
      width === height &&
      estimated === undefined &&
      sleeveWells === undefined
    );
  return (
    sleeveWells === undefined ||
    (typeof sleeveWells === 'number' &&
      Number.isSafeInteger(sleeveWells) &&
      sleeveWells >= 2 &&
      estimated === undefined)
  );
}

/** The anchor is the hull contact and can lie outside the lip. Allow two
 * spans of offset per axis and float32 roundoff in the measured span. */
function matchesSpan(lo: number, hi: number, span: number): boolean {
  return (
    Math.abs(hi - lo - span) <= span * 1e-6 &&
    Math.abs((lo + hi) / 2) <= 2 * span
  );
}

function profileFitsSeat(
  profile: unknown,
  anchor: unknown,
  width: number,
  height: number,
  front: number,
  back: number,
): boolean {
  if (!isPodProfile(profile) || !isRecord(anchor) || !isFrameShape(anchor.rest))
    return false;
  if (profile.boreSlope && !matchesBoreSlope(anchor.rest, profile.boreSlope))
    return false;
  const {
    left,
    right,
    bottom,
    top,
    height: measured,
  } = podBounds(profile.outline);
  if (!matchesSpan(left, right, width) || !matchesSpan(bottom, top, height))
    return false;
  if (
    (profile.shieldClearance !== undefined &&
      profile.shieldClearance >= front - back) ||
    (profile.maxSleeveDepth !== undefined &&
      profile.maxSleeveDepth >= front - back)
  )
    return false;

  const { wells, raisedStyle } = profile;
  const extension =
    wells?.reduce((max, well) => Math.max(max, well.extension ?? 0), 0) ?? 0;
  if (extension && !raisedStyle) return false;

  // Every point of the insert lies inside this box. The renderer stores
  // positions in float32 both before and after the affine seat transform.
  const extra = ((profile.bayHeight ?? measured) - measured) / 2;
  const heights = [bottom - extra, top + extra];
  if (profile.ramp) heights.push(profile.ramp.bend);
  for (const x of [left, right]) {
    for (const z of heights) {
      for (const y of [back, front + extension]) {
        const local: FrameVec3 = [
          Math.fround(x),
          Math.fround(y + podOffset(profile.ramp, z)),
          Math.fround(z),
        ];
        if (
          !local.every(Number.isFinite) ||
          !applyFrame(anchor.rest, local).every((v) =>
            Number.isFinite(Math.fround(v)),
          )
        )
          return false;
      }
    }
  }
  return true;
}

/** See IDrumGap. */
function isDrumGap(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { gap, rise, ...others } = value;
  return (
    isPositiveFinite(gap) &&
    isPositiveFinite(rise) &&
    rise <= gap &&
    !Object.keys(others).length
  );
}

/** An extra point states the largest gun measured clear there. */
function validateExtraPoint(
  hp: Record<string, unknown>,
  where: string,
  errors: string[],
): void {
  const room = hp.extraPoint;
  if (room === undefined) return;
  if (
    !isRecord(room) ||
    ![room.width, room.height, room.length].every(isPositiveFinite) ||
    hp.allowed !== undefined ||
    hp.weaponLayouts !== undefined
  )
    errors.push(
      `${where}: extraPoint needs a positive width, height and length on a plain seat`,
    );
  else if (
    room.side !== undefined &&
    !Object.values(GunSide).some((side) => side === room.side)
  )
    errors.push(`${where}: extraPoint names an unknown side of the gun`);
  else if (
    room.drum !== undefined &&
    (room.side !== GunSide.Bottom || !isDrumGap(room.drum))
  )
    errors.push(
      `${where}: a round housing needs a point under the gun and the gap and rise of the two edges beside it, no higher than the gap is wide`,
    );
}

/** A seat may stand somewhere else at one detail level. */
export function validateOrigins(
  origins: unknown,
  where: string,
  errors: string[],
): void {
  if (
    origins !== undefined &&
    (!isRecord(origins) ||
      !Object.entries(origins).every(
        ([level, origin]) =>
          (level === 'board' || level === 'studio') && isFiniteVec3(origin),
      ))
  )
    errors.push(
      `${where}: origins must hold a finite point for board or studio`,
    );
}

/** Whole triangles which together face one way. A sculpted face may hold
 * slivers without an area, so only the sum has to have one. */
function isCoverPlate(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const { points, triangles } = value;
  if (
    !Array.isArray(points) ||
    points.length % 3 !== 0 ||
    !points.every(Number.isFinite) ||
    !Array.isArray(triangles) ||
    triangles.length % 3 !== 0 ||
    !triangles.every(
      (n) => Number.isInteger(n) && n >= 0 && n < points.length / 3,
    )
  )
    return false;
  const side = (from: number, to: number): FrameVec3 => [
    points[to * 3] - points[from * 3],
    points[to * 3 + 1] - points[from * 3 + 1],
    points[to * 3 + 2] - points[from * 3 + 2],
  ];
  const sum = [0, 0, 0];
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    cross(side(a, b), side(a, c)).forEach((v, k) => (sum[k] += v));
  }
  return Math.hypot(...sum) > 1e-6;
}

/** A plate centered on the bore must reach through the back of the gun. */
export function isCenteredBacking(saddle: unknown): boolean {
  return (
    isRecord(saddle) &&
    saddle.mouth === undefined &&
    isFiniteVec3(saddle.center) &&
    isFiniteVec3(saddle.size) &&
    saddle.center[0] === 0 &&
    saddle.center[2] === 0 &&
    saddle.center[1] <= 0 &&
    saddle.center[1] + saddle.size[1] / 2 > 0
  );
}

function validMouth(
  mouth: unknown,
  center: FrameVec3,
  size: FrameVec3,
): boolean {
  return (
    center[0] === 0 &&
    center[2] === 0 &&
    size[0] === size[2] &&
    Array.isArray(mouth) &&
    mouth.length === 2 &&
    isPositiveFinite(mouth[0]) &&
    mouth[0] < size[0] / 2 &&
    isPositiveFinite(mouth[1]) &&
    mouth[1] < size[1]
  );
}

export function validateSeatGeometry(
  hp: Record<string, unknown>,
  where: string,
  errors: string[],
  shoulderHeel?: number,
): void {
  validateExtraPoint(hp, where, errors);
  if (hp.collarFront !== undefined && !Number.isFinite(hp.collarFront)) {
    errors.push(`${where}: collarFront must be finite`);
  }
  if (hp.muzzle !== undefined && !isPositiveFinite(hp.muzzle)) {
    errors.push(`${where}: muzzle must be a positive finite number`);
  }
  if (hp.coverPlate !== undefined && !isCoverPlate(hp.coverPlate)) {
    errors.push(`${where}: coverPlate needs whole triangles with an area`);
  }
  if (hp.supportMaterial !== undefined && !isMaterial(hp.supportMaterial)) {
    errors.push(
      `${where}: invalid supportMaterial ${String(hp.supportMaterial)}`,
    );
  }
  if (hp.heelDepth !== undefined && !isPositiveFinite(hp.heelDepth)) {
    errors.push(`${where}: heelDepth must be a positive finite number`);
  }
  if (hp.coveredLengths !== undefined && !isIdList(hp.coveredLengths)) {
    errors.push(`${where}: coveredLengths must name seats, each once`);
  }
  if (
    hp.lensLengths !== undefined &&
    (!isRecord(hp.lensLengths) ||
      !isIdList(Object.keys(hp.lensLengths)) ||
      !Object.values(hp.lensLengths).every(isIdList))
  ) {
    errors.push(`${where}: lensLengths must name weapon styles per lens seat`);
  }
  if (hp.weaponLayouts !== undefined)
    validateLayouts(
      hp.weaponLayouts,
      where + ' weaponLayouts',
      errors,
      hp.barrelFit,
      shoulderHeel,
    );
  const saddle = hp.saddle;
  const backing = isCenteredBacking(saddle);
  if (hp.barrelFit !== undefined) {
    const fit = hp.barrelFit;
    if (
      !isRecord(fit) ||
      !isPositiveFinite(fit.width) ||
      !isPositiveFinite(fit.height) ||
      !isPositiveFinite(fit.front) ||
      (fit.estimated !== undefined && fit.estimated !== true) ||
      [fit.width, fit.height, fit.front].some(
        (v) => !isPositiveFinite(Math.fround(v)),
      ) ||
      !validBarrelOpening(fit, fit.width) ||
      hp.podFace !== undefined ||
      (saddle !== undefined && (!backing || fit.estimated)) ||
      // Only an estimated envelope may carry a plain cover, drawn while the
      // seat is empty. On a measured bore it would change gun assignment.
      (hp.emptyCover !== undefined &&
        (fit.estimated !== true ||
          !isRecord(hp.emptyCover) ||
          hp.emptyCover.retainDoor !== undefined))
    ) {
      errors.push(
        `${where}: barrelFit needs positive finite dimensions and a dedicated seat`,
      );
    }
  }
  if (saddle !== undefined) {
    if (
      !isRecord(saddle) ||
      !isFiniteVec3(saddle.center) ||
      !isFiniteVec3(saddle.size) ||
      !saddle.size.every(isPositiveFinite) ||
      (saddle.mouth === undefined
        ? saddle.center[0] === 0 && !backing
        : saddle.rake !== undefined ||
          (isRecord(hp.extraPoint) &&
            (hp.extraPoint.side !== undefined ||
              hp.extraPoint.cradle !== undefined)) ||
          !validMouth(saddle.mouth, saddle.center, saddle.size)) ||
      (saddle.rake !== undefined &&
        (!Array.isArray(saddle.rake) ||
          saddle.rake.length !== 2 ||
          !saddle.rake.every(Number.isFinite) ||
          // The back must stay behind the front even where a side bracket
          // extends beyond its stated width to meet the bore at x = 0.
          Math.max(
            (Math.abs(saddle.rake[0]) * saddle.size[0]) / 2,
            -saddle.center[0] * saddle.rake[0],
          ) +
            (Math.abs(saddle.rake[1]) * saddle.size[2]) / 2 >=
            saddle.size[1]))
    ) {
      errors.push(
        `${where}: saddle requires a lateral offset, centered backing or round mouth, finite center and positive finite size with a non-intersecting rear face`,
      );
    }
  }
  if (hp.launcherFace !== undefined) {
    const own = hp.launcherFace;
    const pair = (value: unknown) =>
      Array.isArray(value) &&
      value.length === 2 &&
      value.every(Number.isFinite);
    if (
      !isRecord(own) ||
      !Number.isInteger(own.most) ||
      !isPositiveFinite(own.most) ||
      !pair(own.center) ||
      !Number.isFinite(own.roll) ||
      !isRecord(own.foot) ||
      !pair(own.foot.center) ||
      !isPositiveFinite(own.foot.width) ||
      !isPositiveFinite(own.foot.height) ||
      !isRecord(hp.podFace) ||
      !isRecord(hp.emptyCover)
    )
      errors.push(
        `${where}: launcherFace needs a printed bay with a cover and a foot on it`,
      );
  }
  if (hp.podFace !== undefined) {
    const face = hp.podFace;
    if (
      !isRecord(face) ||
      !isPositiveFinite(face.width) ||
      !isPositiveFinite(face.height) ||
      typeof face.front !== 'number' ||
      !Number.isFinite(face.front)
    ) {
      errors.push(
        `${where}: podFace requires positive finite dimensions and a finite front`,
      );
    } else if (
      !isRecord(hp.emptyCover) ||
      !isPositiveFinite(hp.emptyCover.depth) ||
      hp.emptyCover.depth <= face.front
    ) {
      errors.push(
        `${where}: podFace needs backing that reaches behind the seat`,
      );
    } else if (
      face.profile !== undefined &&
      !profileFitsSeat(
        face.profile,
        hp.anchor,
        face.width,
        face.height,
        face.front,
        face.front - hp.emptyCover.depth,
      )
    ) {
      errors.push(`${where}: invalid launcher profile`);
    }
  }
  if (hp.emptyCover !== undefined) {
    if (!isRecord(hp.emptyCover)) {
      errors.push(`${where}: emptyCover must be an object`);
    } else {
      if (
        !isPositiveFinite(hp.emptyCover.width) ||
        !isPositiveFinite(hp.emptyCover.height) ||
        !isPositiveFinite(hp.emptyCover.depth)
      ) {
        errors.push(
          `${where}: emptyCover width, height, and depth must be positive finite numbers`,
        );
      }
      if (
        hp.emptyCover.material !== undefined &&
        !isMaterial(hp.emptyCover.material)
      ) {
        errors.push(
          `${where}: invalid emptyCover material ${String(hp.emptyCover.material)}`,
        );
      }
    }
  }
}
