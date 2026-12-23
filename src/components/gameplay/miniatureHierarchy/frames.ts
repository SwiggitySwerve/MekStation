/**
 * Single-owner right-handed frame math (+X right, +Y forward, +Z up) and
 * hierarchical section-joint composition from PELVIS down to any section.
 * Moved verbatim from scripts/miniatures/mounts/contract.ts so floating-point
 * evaluation order stays identical.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { SectionId, sectionParent } from './sectionHierarchy';

export type FrameVec3 = readonly [number, number, number];
export type FrameMatrix = readonly [FrameVec3, FrameVec3, FrameVec3];

/** A placement: `point = origin + scale × R × p` with `R = [forward × up,
 * forward, up]`. Parsed records are assignable to it. */
export interface IFrame {
  readonly origin: FrameVec3;
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  readonly scale: number;
}

const EPS = 1e-9;
export const dot = (a: FrameVec3, b: FrameVec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: FrameVec3, b: FrameVec3): FrameVec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const scaled = (a: FrameVec3, s: number): FrameVec3 => [
  a[0] * s,
  a[1] * s,
  a[2] * s,
];
const added = (a: FrameVec3, b: FrameVec3): FrameVec3 => [
  a[0] + b[0],
  a[1] + b[1],
  a[2] + b[2],
];
const finite = (v: readonly number[]) => v.every(Number.isFinite);

/** Columns `[right, forward, up]` with `right = forward × up`. */
export function rotation(frame: Pick<IFrame, 'forward' | 'up'>): FrameMatrix {
  return [cross(frame.forward, frame.up), frame.forward, frame.up];
}
export function determinant([a, b, c]: FrameMatrix): number {
  return dot(a, cross(b, c));
}
const times = ([a, b, c]: FrameMatrix, [x, y, z]: FrameVec3): FrameVec3 => [
  a[0] * x + b[0] * y + c[0] * z,
  a[1] * x + b[1] * y + c[1] * z,
  a[2] * x + b[2] * y + c[2] * z,
];

export function frameErrors(frame: IFrame): string[] {
  const errors: string[] = [];
  const { origin, forward, up, scale } = frame;
  if (![origin, forward, up].every(finite) || !Number.isFinite(scale))
    return ['Non-finite frame value'];
  if (!(scale > 0)) errors.push('Scale must be positive');
  if (Math.abs(Math.hypot(...forward) - 1) > EPS)
    errors.push('Forward is not a unit vector');
  if (Math.abs(Math.hypot(...up) - 1) > EPS)
    errors.push('Up is not a unit vector');
  if (Math.abs(dot(forward, up)) > EPS)
    errors.push('Forward and up are not perpendicular');
  if (!errors.length && Math.abs(determinant(rotation(frame)) - 1) > EPS)
    errors.push('Frame is not a proper rotation');
  return errors;
}

/** `origin + scale × R × p`. */
export function applyFrame(frame: IFrame, p: FrameVec3): FrameVec3 {
  return added(frame.origin, scaled(times(rotation(frame), p), frame.scale));
}
/** Rotate a direction, without translation or scale. */
export function rotateDirection(frame: IFrame, n: FrameVec3): FrameVec3 {
  return times(rotation(frame), n);
}

/** `applyFrame` for a packed list of points, or `rotateDirection` for a list
 * of directions. The sums run in the same order, so every bit agrees. */
export function applyFrameToAll(
  frame: IFrame,
  source: ArrayLike<number>,
  kind: 'points' | 'directions',
): Float32Array {
  const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = rotation(frame);
  const {
    origin: [ox, oy, oz],
    scale,
  } = frame;
  const out = new Float32Array(source.length);
  const directions = kind === 'directions';
  for (let i = 0; i < out.length; i += 3) {
    const x = source[i],
      y = source[i + 1],
      z = source[i + 2];
    const px = ax * x + bx * y + cx * z,
      py = ay * x + by * y + cy * z,
      pz = az * x + bz * y + cz * z;
    out[i] = directions ? px : ox + px * scale;
    out[i + 1] = directions ? py : oy + py * scale;
    out[i + 2] = directions ? pz : oz + pz * scale;
  }
  return out;
}

export const IDENTITY_FRAME: IFrame = {
  origin: [0, 0, 0],
  forward: [0, 1, 0],
  up: [0, 0, 1],
  scale: 1,
};

/** `outer × inner`: apply `inner`, then `outer`. */
export function composeFrames(outer: IFrame, inner: IFrame): IFrame {
  const R = rotation(outer);
  return {
    origin: applyFrame(outer, inner.origin),
    forward: times(R, inner.forward),
    up: times(R, inner.up),
    scale: outer.scale * inner.scale,
  };
}

export function invertFrame(frame: IFrame): IFrame {
  const [r, f, u] = rotation(frame);
  // The inverse rotation is the transpose.
  const t = (v: FrameVec3): FrameVec3 => [dot(r, v), dot(f, v), dot(u, v)];
  const s = 1 / frame.scale;
  return {
    origin: scaled(t(frame.origin), -s),
    forward: t([0, 1, 0]),
    up: t([0, 0, 1]),
    scale: s,
  };
}

/** `module_to_parent = seat × inverse(plug)`. */
export const moduleToParent = (seat: IFrame, plug: IFrame): IFrame =>
  composeFrames(seat, invertFrame(plug));

/** `child_to_body = parent_to_body × module_to_parent × child_to_module`. */
export const childToBody = (
  parentToBody: IFrame,
  module: IFrame,
  childToModule: IFrame,
): IFrame => composeFrames(composeFrames(parentToBody, module), childToModule);

/** Accept a linear map only as a uniform scale times a proper rotation.
 * Columns are the images of +X, +Y and +Z. */
export function frameFromMatrix(
  columns: FrameMatrix,
  origin: FrameVec3,
): IFrame {
  if (!columns.every(finite) || !finite(origin))
    throw Error('Non-finite transform');
  const [x, y, z] = columns;
  const scale = Math.hypot(...y);
  if (!(scale > 0)) throw Error('Degenerate transform');
  if ([x, z].some((c) => Math.abs(Math.hypot(...c) - scale) > EPS * scale))
    throw Error('Non-uniform scale');
  if (
    [dot(x, y), dot(y, z), dot(z, x)].some(
      (d) => Math.abs(d) > EPS * scale * scale,
    )
  )
    throw Error('Skewed transform');
  if (determinant(columns) < 0) throw Error('Reflection');
  const frame = {
    origin,
    forward: scaled(y, 1 / scale),
    up: scaled(z, 1 / scale),
    scale,
  };
  const errors = frameErrors(frame);
  if (errors.length) throw Error(errors.join('; '));
  return frame;
}

export interface ISectionJoint {
  readonly section: SectionId;
  readonly parent: SectionId;
  /** The child section's joint frame in its parent section's frame. */
  readonly rest: IFrame;
}

/** Composes joints from PELVIS (identity) down to `section`. A section with
 * no joint shares its parent's frame. */
export function sectionToBody(
  joints: readonly ISectionJoint[],
  section: SectionId,
): IFrame {
  if (section === SectionId.PELVIS || joints.length === 0) {
    return IDENTITY_FRAME;
  }
  const jointBySection = new Map<SectionId, ISectionJoint>();
  for (const joint of joints) {
    jointBySection.set(joint.section, joint);
  }
  const chain: SectionId[] = [];
  let cursor: SectionId | null = section;
  while (cursor !== null && cursor !== SectionId.PELVIS) {
    chain.push(cursor);
    cursor = sectionParent(cursor);
  }
  let frame = IDENTITY_FRAME;
  for (let i = chain.length - 1; i >= 0; i--) {
    const joint = jointBySection.get(chain[i]);
    if (joint) {
      frame = composeFrames(frame, joint.rest);
    }
  }
  return frame;
}
