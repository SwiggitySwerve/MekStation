/**
 * Tabletop mech mesh ground pass — the single vertex path shared by the full
 * mesh and the bounds-only measure in `mechMesh.ts`: bevelled part boxes,
 * part tilt and posture in model space, the ground rotation through the
 * injected projector basis, and each face's outward unit normal. Pure.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { MechPartGroup, type IMechPart } from './mechKit';

/** Shared projector signature: ground x/y, height, rotation in 60° steps. */
export type TabletopVertexProjector = (
  x: number,
  y: number,
  height: number,
  rotationSteps: number,
) => { x: number; y: number };

export enum MechPosture {
  Standing = 'standing',
  Prone = 'prone',
  Wrecked = 'wrecked',
}

export interface IMechPose {
  /** Camera rotation steps plus the body facing, in 60° steps. */
  readonly headingSteps: number;
  /** Upper-body turn relative to the legs, in 60° steps. */
  readonly twistSteps: number;
  readonly posture: MechPosture;
}

export type V3 = [number, number, number];

const PRONE_PITCH_DEG = 84;
const WRECK_PITCH_DEG = -18;
const WRECK_SINK = 2.5;

export function normalize(v: V3): V3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function pitch(v: V3, deg: number): V3 {
  if (!deg) return v;
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0], v[1] * c + v[2] * s, -v[1] * s + v[2] * c];
}

function roll(v: V3, deg: number): V3 {
  if (!deg) return v;
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

function yaw(v: V3, deg: number): V3 {
  if (!deg) return v;
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
}

/** Part tilt in authoring order: pitch, then roll, then yaw. */
function orient(v: V3, part: IMechPart): V3 {
  return yaw(roll(pitch(v, part.pitch ?? 0), part.roll ?? 0), part.yaw ?? 0);
}

function ring(w: number, d: number, c: number): Array<[number, number]> {
  const x = w / 2;
  const y = d / 2;
  if (c <= 0) {
    return [
      [-x, -y],
      [x, -y],
      [x, y],
      [-x, y],
    ];
  }
  return [
    [-x + c, -y],
    [x - c, -y],
    [x, -y + c],
    [x, y - c],
    [x - c, y],
    [-x + c, y],
    [-x, y - c],
    [-x, -y + c],
  ];
}

/** Bevelled box as local vertices plus faces (vertex index loops). */
function bevelBox(part: IMechPart): { verts: V3[]; faces: number[][] } {
  const [w, d, h] = part.size;
  const b = Math.min(part.bevel, 0.3 * Math.min(w, d, h));
  const verts: V3[] = [];
  const addRing = (pts: Array<[number, number]>, z: number): number[] =>
    pts.map(([x, y]) => verts.push([x, y, z]) - 1);
  const r0 = addRing(ring(w, d, b), -h / 2);
  const r1 = addRing(ring(w, d, b), h / 2 - b);
  const rings = [r0, r1];
  if (b > 0) {
    const inset = b * 0.6;
    rings.push(addRing(ring(w - 2 * inset, d - 2 * inset, b * 0.5), h / 2));
  }
  const n = r0.length;
  const faces: number[][] = [[...r0].reverse()];
  for (let k = 0; k + 1 < rings.length; k++) {
    const lo = rings[k]!;
    const hi = rings[k + 1]!;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      faces.push([lo[i]!, lo[j]!, hi[j]!, hi[i]!]);
    }
  }
  faces.push(rings[rings.length - 1]!);
  return { verts, faces };
}

interface IProjectorBasis {
  readonly ex: { x: number; y: number };
  readonly ey: { x: number; y: number };
}

/** One part's faces on the ground, each with its outward unit normal. */
export interface IGroundPart {
  readonly part: IMechPart;
  /** Part centre on the ground; its depth is the fallback paint order. */
  readonly centre: V3;
  readonly verts: readonly V3[];
  readonly faces: ReadonlyArray<{
    readonly pts: readonly V3[];
    readonly n: V3;
    readonly centroid: V3;
  }>;
}

export interface IGroundModel {
  readonly camera: V3;
  readonly toScreen: (g: V3) => [number, number];
  readonly parts: readonly IGroundPart[];
}

/** A face is drawn when its outward normal turns toward the camera. */
export const faceVisible = (n: V3, camera: V3): boolean =>
  dot(n, camera) > 1e-6;

/**
 * The single vertex path shared by the full mesh and the bounds-only
 * measure: part tilt and posture in model space, then the ground rotation
 * through the projector basis, with each face's outward normal.
 */
export function placeOnGround(
  parts: readonly IMechPart[],
  pose: IMechPose,
  project: TabletopVertexProjector,
): IGroundModel {
  const depthScale = project(0, 1, 0, 0).y;
  const vertical = -project(0, 0, 1, 0).y;
  const camera: V3 = [0, vertical, depthScale];
  const basisFor = (steps: number): IProjectorBasis => ({
    ex: project(1, 0, 0, steps),
    ey: project(0, 1, 0, steps),
  });
  const lowerBasis = basisFor(pose.headingSteps);
  const upperBasis = pose.twistSteps
    ? basisFor(pose.headingSteps + pose.twistSteps)
    : lowerBasis;
  const posturePitch =
    pose.posture === MechPosture.Prone
      ? PRONE_PITCH_DEG
      : pose.posture === MechPosture.Wrecked
        ? WRECK_PITCH_DEG
        : 0;

  // Pass 1: model-space vertices after part tilt and posture.
  const boxes = parts.map((part) => {
    const { verts, faces } = bevelBox(part);
    const placed = verts.map((v) => {
      const t = orient(v, part);
      return pitch(
        [t[0] + part.center[0], t[1] + part.center[1], t[2] + part.center[2]],
        posturePitch,
      );
    });
    return {
      part,
      placed,
      faces,
      centre: pitch([...part.center] as V3, posturePitch),
    };
  });
  let minZ = Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { placed } of boxes) {
    for (const v of placed) {
      minZ = Math.min(minZ, v[2]);
      minY = Math.min(minY, v[1]);
      maxY = Math.max(maxY, v[1]);
    }
  }
  // A prone figure rests on the ground; a wreck sinks onto buckled knees.
  const dz =
    pose.posture === MechPosture.Prone
      ? -minZ
      : pose.posture === MechPosture.Wrecked
        ? -WRECK_SINK
        : 0;
  const dy = pose.posture === MechPosture.Prone ? -(minY + maxY) / 2 : 0;

  // Pass 2: rotate on the ground through the projector basis.
  const toGround = (v: V3, basis: IProjectorBasis): V3 => {
    const x = v[0];
    const y = -(v[1] + dy); // model forward is map north (−y)
    return [
      x * basis.ex.x + y * basis.ey.x,
      (x * basis.ex.y + y * basis.ey.y) / depthScale,
      v[2] + dz,
    ];
  };
  const toScreen = (g: V3): [number, number] => [
    g[0],
    g[1] * depthScale - g[2] * vertical,
  ];

  return {
    camera,
    toScreen,
    parts: boxes.map(({ part, placed, faces, centre }) => {
      const basis =
        part.group === MechPartGroup.Upper ? upperBasis : lowerBasis;
      const verts = placed.map((v) => toGround(v, basis));
      const c = toGround(centre, basis);
      return {
        part,
        centre: c,
        verts,
        faces: faces.map((loop) => {
          const pts = loop.map((i) => verts[i]!);
          const normal = newell(pts);
          const centroid = average(pts);
          const outward = dot(normal, sub(centroid, c)) < 0 ? -1 : 1;
          const n = normalize([
            normal[0] * outward,
            normal[1] * outward,
            normal[2] * outward,
          ]);
          return { pts, n, centroid };
        }),
      };
    }),
  };
}

function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function average(pts: readonly V3[]): V3 {
  const s: V3 = [0, 0, 0];
  for (const p of pts) {
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
  }
  return [s[0] / pts.length, s[1] / pts.length, s[2] / pts.length];
}

/** Newell polygon normal; tolerant of slightly non-planar quads. */
function newell(pts: readonly V3[]): V3 {
  const n: V3 = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return n;
}
