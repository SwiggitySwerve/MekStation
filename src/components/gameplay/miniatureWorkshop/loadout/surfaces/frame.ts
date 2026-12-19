/** Placement and clearance for detail that sits on another part's face.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type {
  IMechPart,
  MechPartMaterial,
  Vec3,
} from '../../../tabletop/mechKitParts';

import {
  chamfer,
  dot,
  orient,
  type V3,
} from '../../../tabletop/mechMeshGround';

/** Part-local face: the axis it faces along and the direction. */
export type Face = '+x' | '-x' | '+y' | '-y' | '+z';

const AXIS: Record<Face, readonly [normal: 0 | 1 | 2, sign: 1 | -1]> = {
  '+x': [0, 1],
  '-x': [0, -1],
  '+y': [1, 1],
  '-y': [1, -1],
  '+z': [2, 1],
};

// The shape is immutable. A weak key lets the browser release earlier edits.
interface IFrame {
  readonly axes: readonly Vec3[];
  readonly extent: Vec3;
}
const frames = new WeakMap<IMechPart, IFrame>();
function frameOf(part: IMechPart): IFrame {
  const cached = frames.get(part);
  if (cached) return cached;
  const axes = [
    orient([1, 0, 0], part),
    orient([0, 1, 0], part),
    orient([0, 0, 1], part),
  ];
  const half = (k: number) =>
    axes.reduce(
      (sum, axis, i) => sum + (Math.abs(axis[k]!) * part.size[i]!) / 2,
      0,
    );
  const frame: IFrame = { axes, extent: [half(0), half(1), half(2)] };
  frames.set(part, frame);
  return frame;
}

/** Intersect a model-space line through a mounting point with this tilted
 * box. Bounds are conservative over a bevel, so the socket can seat below it. */
export function depthAt(
  part: IMechPart,
  x: number,
  z: number,
): readonly [number, number] | undefined {
  const { axes, extent } = frameOf(part);
  const dx = x - part.center[0],
    dz = z - part.center[2];
  if (Math.abs(dx) > extent[0] || Math.abs(dz) > extent[2]) return;
  let near = -Infinity,
    far = Infinity;
  for (let k = 0; k < 3; k++) {
    const [u, v, w] = axes[k]!;
    const offset = dx * u + dz * w;
    const half = part.size[k]! / 2;
    if (Math.abs(v) < 1e-9) {
      if (Math.abs(offset) > half) return;
    } else {
      const a = (-half - offset) / v;
      const b = (half - offset) / v;
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
      if (near > far) return;
    }
  }
  return [part.center[1] + near, part.center[1] + far];
}

/**
 * Minimum outward travel for an axis-aligned voxel fitting. Each pair of
 * blocks sharing an X/Z footprint forbids an open interval of Y offsets.
 * Walk the intervals containing the current offset and stop at the first
 * clear face, even when another limb is farther out on the same line.
 */
export function fittingClearance(
  solids: readonly IMechPart[],
  body: readonly IMechPart[],
  dir: 1 | -1,
): number {
  const epsilon = 1e-8;
  const blocked: [start: number, end: number][] = [];
  for (const { center, size } of solids) {
    for (const part of body) {
      if (
        Math.abs(part.center[0] - center[0]) >=
          (part.size[0] + size[0]) / 2 - epsilon ||
        Math.abs(part.center[2] - center[2]) >=
          (part.size[2] + size[2]) / 2 - epsilon
      )
        continue;
      const offset = dir * (part.center[1] - center[1]);
      const reach = (part.size[1] + size[1]) / 2;
      if (offset + reach > epsilon)
        blocked.push([offset - reach, offset + reach]);
    }
  }
  let travel = 0;
  for (const [start, end] of blocked.sort(([a], [b]) => a - b)) {
    if (start >= travel - epsilon) break;
    travel = Math.max(travel, end);
  }
  return travel;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** True when two solid boxes share volume. Touching faces do not count. */
export function overlaps(a: IMechPart, b: IMechPart): boolean {
  const { axes: ea, extent: ba } = frameOf(a);
  const { axes: eb, extent: bb } = frameOf(b);
  // Disjoint model-space bounds cannot overlap along the tilted box axes.
  for (let k = 0; k < 3; k++) {
    if (Math.abs(b.center[k]! - a.center[k]!) >= ba[k]! + bb[k]!) return false;
  }
  const gap: Vec3 = [
    b.center[0] - a.center[0],
    b.center[1] - a.center[1],
    b.center[2] - a.center[2],
  ];
  const tests: Vec3[] = [...ea, ...eb];
  for (const u of ea)
    for (const v of eb) {
      const c = cross(u, v);
      if (Math.hypot(...c) > 1e-6) tests.push(c);
    }
  const reach = (part: IMechPart, e: readonly Vec3[], n: Vec3) =>
    e.reduce(
      (sum, axis, k) => sum + Math.abs(dot(axis, n)) * (part.size[k]! / 2),
      0,
    );
  return tests.every((n) => {
    const scale = Math.hypot(...n);
    return (
      reach(a, ea, n) + reach(b, eb, n) - Math.abs(dot(gap, n)) > 1e-4 * scale
    );
  });
}

const floorTo = (value: number, step: number) =>
  Math.floor(value / step + 1e-9) * step;

export interface IPlate {
  readonly name: string;
  readonly face: Face;
  /** Centre on the face, along the two remaining part axes in x, y, z order. */
  readonly at: readonly [number, number];
  /** Extent along the same two axes before fitting. */
  readonly span: readonly [number, number];
  readonly thickness: number;
  readonly material: MechPartMaterial;
}

/**
 * A slab resting on the flat region of a host face, carrying the host tilt.
 * Extents snap down to the step and shrink to stay off chamfers; a plate
 * that would shrink to a lone cube or less returns null instead.
 */
export function plateOn(
  host: IMechPart,
  id: string,
  plate: IPlate,
  step: number,
): IMechPart | null {
  const [normal, sign] = AXIS[plate.face];
  const tangents = [0, 1, 2].filter((k) => k !== normal);
  const bevel = chamfer(host);
  const local: V3 = [0, 0, 0];
  const size: V3 = [0, 0, 0];
  local[normal] = sign * (host.size[normal]! / 2 + plate.thickness / 2);
  size[normal] = plate.thickness;
  for (let i = 0; i < 2; i++) {
    const k = tangents[i]!;
    const half = host.size[k]! / 2;
    // Side faces keep their full lower edge; every other edge is chamfered.
    const low = k === 2 && normal !== 2 ? -half : -half + bevel;
    const high = half - bevel;
    const centre = Math.max(low, Math.min(high, plate.at[i]!));
    const room = Math.min(centre - low, high - centre) * 2;
    const span = floorTo(Math.min(plate.span[i]!, room), step);
    if (span < step - 1e-9) return null;
    local[k] = centre;
    size[k] = span;
  }
  // A strip may be one step wide, never a lone cube.
  if (Math.max(size[tangents[0]!]!, size[tangents[1]!]!) < step * 2 - 1e-9)
    return null;
  const offset = orient(local, host);
  return {
    id,
    material: plate.material,
    group: host.group,
    center: [
      host.center[0] + offset[0],
      host.center[1] + offset[1],
      host.center[2] + offset[2],
    ],
    size,
    bevel: 0,
    ...(host.section !== undefined ? { section: host.section } : {}),
    ...(host.pitch ? { pitch: host.pitch } : {}),
    ...(host.roll ? { roll: host.roll } : {}),
    ...(host.yaw ? { yaw: host.yaw } : {}),
  };
}

/** Lowest point of a part after its tilt. */
export function floorOf(part: IMechPart): number {
  return part.center[2] - frameOf(part).extent[2];
}

/** Accepts detail only when it is grounded, new and clear of every part. */
export class DetailSheet {
  private readonly all: IMechPart[];
  private readonly ids: Map<string, IMechPart>;
  readonly added: IMechPart[] = [];

  constructor(base: readonly IMechPart[]) {
    this.all = [...base];
    this.ids = new Map(base.map((part) => [part.id, part]));
  }

  get(id: string): IMechPart | undefined {
    return this.ids.get(id);
  }

  place(candidate: IMechPart | null): IMechPart | null {
    return this.placeAll([candidate]) ? candidate : null;
  }

  /** Places every candidate, or none of them when any one fails. */
  placeAll(candidates: ReadonlyArray<IMechPart | null>): boolean {
    const accepted: IMechPart[] = [];
    for (const candidate of candidates) {
      if (!candidate || this.ids.has(candidate.id)) return false;
      if (accepted.some((part) => part.id === candidate.id)) return false;
      if (floorOf(candidate) < -1e-9) return false;
      if (
        this.all.some((part) => overlaps(part, candidate)) ||
        accepted.some((part) => overlaps(part, candidate))
      )
        return false;
      accepted.push(candidate);
    }
    for (const candidate of accepted) {
      this.all.push(candidate);
      this.added.push(candidate);
      this.ids.set(candidate.id, candidate);
    }
    return true;
  }
}
