/**
 * Tabletop mech mesh ground pass — the single vertex path shared by the full
 * mesh and the bounds-only measure in `mechMesh.ts`: bevelled part boxes,
 * part tilt and posture in model space, the ground rotation through the
 * injected projector basis, and each face's outward unit normal. Pure.
 */

import type { IPartTilt, Vec3 } from './mechKitParts';

import { MechPartGroup, MechPartMaterial, type IMechPart } from './mechKit';
import {
  applyFrame,
  pitchFrame,
  proneRest,
  type IRestFrame,
} from './proneRest';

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
export function orient(v: V3, part: IPartTilt): V3 {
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

/** Actual chamfer of a kit part, also used by surface attachments. */
export function chamfer(part: IMechPart): number {
  return Math.min(part.bevel, 0.3 * Math.min(...part.size));
}

/** Bevelled box as local vertices plus faces (vertex index loops). */
function bevelBox(part: IMechPart): { verts: V3[]; faces: number[][] } {
  const [w, d, h] = part.size;
  const b = chamfer(part);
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

/** A skinned part's vertices in model space, after part tilt. */
function skinVertices(part: IMechPart): V3[] {
  const points = part.skin!.positions;
  const [x, y, z] = part.center,
    [w, d, h] = part.size;
  const out: V3[] = [];
  for (let i = 0; i < points.length; i += 3) {
    const local = orient(
      [points[i] * w, points[i + 1] * d, points[i + 2] * h],
      part,
    );
    out.push([x + local[0], y + local[1], z + local[2]]);
  }
  return out;
}

/** A kit part's bevelled box in model space, after part tilt. */
function boxVertices(part: IMechPart): { verts: V3[]; faces: number[][] } {
  const { verts, faces } = bevelBox(part);
  return {
    verts: verts.map((v) => {
      const t = orient(v, part);
      return [
        t[0] + part.center[0],
        t[1] + part.center[1],
        t[2] + part.center[2],
      ];
    }),
    faces,
  };
}

/** Prone attitude per part list, computed once per model. */
const proneRests = new WeakMap<readonly IMechPart[], IRestFrame>();

/**
 * Attitude in which the figure rests when prone (see `proneRest.ts`), from
 * every drawn vertex, the area-weighted centre of its surface (a uniform
 * shell) as the centre of mass, and the mean of its eye vertices as the
 * head. Twist turns the upper body about the vertical, which changes no
 * height, so one rest serves every heading and twist. Only input without a
 * hull (no area, or flat) keeps the nominal forward pitch.
 */
function proneFrame(parts: readonly IMechPart[]): IRestFrame {
  const cached = proneRests.get(parts);
  if (cached) return cached;
  const legs: number[] = [];
  const points: number[] = [];
  let area = 0,
    cx = 0,
    cy = 0,
    cz = 0;
  const eyes: V3 = [0, 0, 0];
  let eyeCount = 0;
  const triangle = (a: V3, b: V3, c: V3) => {
    const u = sub(b, a),
      v = sub(c, a);
    const s = Math.hypot(
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    );
    area += s;
    cx += (s * (a[0] + b[0] + c[0])) / 3;
    cy += (s * (a[1] + b[1] + c[1])) / 3;
    cz += (s * (a[2] + b[2] + c[2])) / 3;
  };
  for (const part of parts) {
    const lower = part.group === MechPartGroup.Lower ? 1 : 0;
    const eye = part.material === MechPartMaterial.Eye;
    const trace = (v: V3) => {
      legs.push(lower);
      points.push(v[0], v[1], v[2]);
      if (!eye) return;
      eyes[0] += v[0];
      eyes[1] += v[1];
      eyes[2] += v[2];
      eyeCount++;
    };
    if (part.skin) {
      const verts = skinVertices(part);
      verts.forEach(trace);
      const ix = part.skin.indices;
      for (let i = 0; i + 2 < ix.length; i += 3)
        triangle(verts[ix[i]]!, verts[ix[i + 1]]!, verts[ix[i + 2]]!);
      continue;
    }
    const { verts, faces } = boxVertices(part);
    verts.forEach(trace);
    for (const loop of faces)
      for (let k = 1; k + 1 < loop.length; k++)
        triangle(verts[loop[0]!]!, verts[loop[k]!]!, verts[loop[k + 1]!]!);
  }
  const head: V3 | undefined = eyeCount
    ? [eyes[0] / eyeCount, eyes[1] / eyeCount, eyes[2] / eyeCount]
    : undefined;
  const rest =
    (area > 0
      ? proneRest(points, legs, [cx / area, cy / area, cz / area], head)?.frame
      : undefined) ?? pitchFrame(PRONE_PITCH_DEG);
  proneRests.set(parts, rest);
  return rest;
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
  /** A model-space landmark in the body's untwisted frame. */
  readonly projectPoint: (point: Vec3) => [number, number];
  /** Local basis for curved surfaces. Directions omit the offset of a prone pose. */
  readonly axesOf: (part: IMechPart) => readonly [V3, V3, V3];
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
    pose.posture === MechPosture.Wrecked ? WRECK_PITCH_DEG : 0;
  // A prone figure takes its resting attitude; others pitch as authored.
  const rest =
    pose.posture === MechPosture.Prone ? proneFrame(parts) : undefined;
  const posture = (v: V3): V3 =>
    rest ? applyFrame(rest, v) : pitch(v, posturePitch);

  // Pass 1: model-space vertices after part tilt and posture. Only a prone
  // figure needs them up front, for its resting bounds; otherwise the
  // bevelled boxes are built when a caller first reads a part's faces.
  const placeBox = (part: IMechPart) => {
    const { verts, faces } = boxVertices(part);
    const placed = verts.map(posture);
    return { placed, faces };
  };
  const eager = pose.posture === MechPosture.Prone;
  const boxes = parts.map((part) => ({
    part,
    box: eager && !part.skin ? placeBox(part) : undefined,
    centre: posture([...part.center] as V3),
  }));
  let minZ = Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  if (eager)
    for (const { part, box } of boxes) {
      // A tilted casing or a muzzle can touch the ground before its bounding
      // box would. Use the same vertices that will be painted and uploaded.
      if (part.skin)
        for (const model of skinVertices(part)) {
          const v = posture(model);
          minZ = Math.min(minZ, v[2]);
          minY = Math.min(minY, v[1]);
          maxY = Math.max(maxY, v[1]);
        }
      for (const v of box?.placed ?? []) {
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
  const toGround = (v: V3, basis: IProjectorBasis, vector = false): V3 => {
    const x = v[0];
    const y = -(v[1] + (vector ? 0 : dy)); // model forward is map north (−y)
    return [
      x * basis.ex.x + y * basis.ey.x,
      (x * basis.ex.y + y * basis.ey.y) / depthScale,
      v[2] + (vector ? 0 : dz),
    ];
  };
  const toScreen = (g: V3): [number, number] => [
    g[0],
    g[1] * depthScale - g[2] * vertical,
  ];

  const partBasis = (part: IMechPart) =>
    part.group === MechPartGroup.Upper ? upperBasis : lowerBasis;
  return {
    camera,
    toScreen,
    projectPoint: (point) =>
      toScreen(toGround(posture([...point]), lowerBasis)),
    axesOf(part) {
      const axis = (v: V3) =>
        toGround(posture(orient(v, part)), partBasis(part), true);
      return [axis([1, 0, 0]), axis([0, 1, 0]), axis([0, 0, 1])];
    },
    parts: boxes.map(({ part, box, centre }): IGroundPart => {
      const basis = partBasis(part);
      const c = toGround(centre, basis);
      let ground: Pick<IGroundPart, 'verts' | 'faces'> | undefined;
      const build = () => {
        if (ground) return ground;
        const { placed, faces } = box ?? placeBox(part);
        const verts = placed.map((v) => toGround(v, basis));
        ground = {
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
        return ground;
      };
      return {
        part,
        centre: c,
        get verts() {
          return build().verts;
        },
        get faces() {
          return build().faces;
        },
      };
    }),
  };
}

/** Identical vertex placement and precision for bounds, raster and Orbit. */
export function transformMeshVectors(
  local: Float32Array,
  axes: readonly [V3, V3, V3],
  center?: V3,
  size?: Vec3,
): Float32Array {
  const placed = new Float32Array(local.length);
  const [a, b, c] = axes;
  const sx = size?.[0] ?? 1,
    sy = size?.[1] ?? 1,
    sz = size?.[2] ?? 1;
  const dx = center?.[0] ?? 0,
    dy = center?.[1] ?? 0,
    dz = center?.[2] ?? 0;
  for (let k = 0; k < local.length; k += 3) {
    const x = local[k] * sx,
      y = local[k + 1] * sy,
      z = local[k + 2] * sz;
    placed[k] = dx + x * a[0] + y * b[0] + z * c[0];
    placed[k + 1] = dy + x * a[1] + y * b[1] + z * c[1];
    placed[k + 2] = dz + x * a[2] + y * b[2] + z * c[2];
  }
  return placed;
}

function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function dot(a: Readonly<V3>, b: Readonly<V3>): number {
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
export function newell(pts: readonly Readonly<V3>[]): V3 {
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
