/**
 * A gun clearly thinner than the printed one leaves the flat cut face of the
 * body around it. A plate in the shape of that face closes it. The face is
 * measured once from the body and stored with the seat. Where the face cannot
 * be told apart from the armour around it, there is no plate.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '../miniatureHierarchy/frames';
import type {
  IChassisHardpointTable,
  ICoverPlate,
  ISeatHardpoint,
} from '../miniatureHierarchy/hardpoints';
import type { IMiniatureSurface } from './format';
import type { ModuleStyle } from './weapons';

import { invertFrame } from '../miniatureHierarchy/frames';
import { HEEL_INSET, isPrimarySeat } from '../miniatureHierarchy/hardpoints';
import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { transformByFrame } from './weaponGeometry';
import { isLauncherStyle } from './weapons/layout';
import { gunBox, type IGunSizing } from './weaponSize';

/** How far the plate stands in front of the cut face. */
const LIFT = 0.22;
/** The wall ends this far inside the face, so the plate touches the body. */
const SINK = 0.05;
/** A printed gun this many times as thick as the drawn one shows its face. */
const CLEARLY_THINNER = 1.15;
/** The cut face passes this close to where the barrel met the body. */
const ON_CUT = 0.1;
/** Corners this close to the plane of a face belong to it. */
const FLAT = 0.08;
/** A cut face spans this much of the printed barrel, across and up. More is
 * armour nobody cut open, less is a scrap of it. */
const SMALLEST = 0.75;
const LARGEST = 1.5;
/** Its middle lies this close to the barrel's axis, in barrel sizes. */
const OFF_AXIS = 0.12;
/** Its area against the barrel's cross section: less is a thin rim, more is a
 * broad face only part of which was cut. */
const THINNEST = 0.35;
const BROADEST = 1.5;

type Vec = readonly [number, number, number];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Vec): Vec => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

interface IFacet {
  readonly corners: readonly Vec[];
  /** The corners as text: triangles which share one are one face. */
  readonly keys: readonly string[];
  readonly normal: Vec;
  readonly area: number;
}

const rounded = (v: number) => Math.round(v * 1000) / 1000;

function facets(surfaces: readonly IMiniatureSurface[]): IFacet[] {
  const found: IFacet[] = [];
  for (const { positions, indices } of surfaces) {
    const at = (n: number): Vec => [
      positions[n * 3],
      positions[n * 3 + 1],
      positions[n * 3 + 2],
    ];
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [0, 1, 2].map((k) => at(indices[i + k]));
      const [a, b, c] = corners;
      const n = cross(sub(b, a), sub(c, a));
      const length = Math.hypot(...n);
      if (!length) continue;
      const keys = corners.map((corner) => corner.map(rounded).join());
      found.push({ corners, keys, normal: unit(n), area: length / 2 });
    }
  }
  return found;
}

/** The triangles of one flat face: in the plane of the seed and joined to it. */
function faceOf(seed: IFacet, all: readonly IFacet[]): IFacet[] {
  const offset = dot(seed.normal, seed.corners[0]);
  const flat = all.filter(
    ({ normal, corners }) =>
      dot(normal, seed.normal) > 0.9 &&
      corners.every((c) => Math.abs(dot(seed.normal, c) - offset) < FLAT),
  );
  const byCorner = new Map<string, IFacet[]>();
  for (const facet of flat)
    for (const key of facet.keys)
      byCorner.set(key, [...(byCorner.get(key) ?? []), facet]);
  const face = new Set([seed]);
  // A set also yields what is added to it while it is walked.
  face.forEach(({ keys }) =>
    keys.forEach((key) => byCorner.get(key)?.forEach((f) => face.add(f))),
  );
  return Array.from(face);
}

/** The flat face a measured printed barrel was cut from, in seat
 * coordinates: through the barrel's contact point, about its axis and about
 * its size. */
export function measureCoverPlate(
  seat: ISeatHardpoint,
  body: readonly IMiniatureSurface[],
): ICoverPlate | undefined {
  const fit = seat.barrelFit;
  if (!fit || fit.estimated) return;
  const { scale } = seat.anchor.rest;
  const width = fit.width * scale;
  const height = fit.height * scale;
  const contact = HEEL_INSET * scale;
  const all = facets(
    transformByFrame(
      body.filter((surface) => surface.group === seat.group),
      invertFrame({ ...seat.anchor.rest, scale: 1 }),
    ),
  );
  const fits = (face: readonly IFacet[], axis: 0 | 2, size: number) => {
    const values = face.flatMap(({ corners }) => corners.map((c) => c[axis]));
    const lo = values.reduce((a, b) => Math.min(a, b));
    const hi = values.reduce((a, b) => Math.max(a, b));
    return (
      hi - lo >= size * SMALLEST &&
      hi - lo <= size * LARGEST &&
      Math.abs(hi + lo) / 2 <= size * OFF_AXIS
    );
  };
  // Faces which look forward and pass through the contact, largest first.
  const seeds = all
    .filter(({ normal, corners }) => {
      if (normal[1] < 0.95) return false;
      const onAxis = dot(normal, corners[0]) / normal[1];
      return (
        Math.abs(onAxis - contact) <= ON_CUT &&
        corners.some((c) => Math.abs(c[0]) <= width && Math.abs(c[2]) <= height)
      );
    })
    .sort((a, b) => b.area - a.area);
  const seen = new Set<IFacet>();
  for (const seed of seeds) {
    if (seen.has(seed)) continue;
    const face = faceOf(seed, all);
    face.forEach((facet) => seen.add(facet));
    const area = face.reduce((sum, facet) => sum + facet.area, 0);
    if (
      area >= width * height * THINNEST &&
      area <= width * height * BROADEST &&
      fits(face, 0, width) &&
      fits(face, 2, height)
    )
      return flattened(seed, face);
  }
}

/** The face as a plate: pressed into its plane, one point per corner, without
 * the slivers whose corners are one point. */
function flattened(seed: IFacet, face: readonly IFacet[]): ICoverPlate {
  const offset = dot(seed.normal, seed.corners[0]);
  const points: number[] = [];
  const known = new Map<string, number>();
  const triangles: number[] = [];
  for (const { corners } of face) {
    const [a, b, c] = corners.map((corner) => {
      const off = dot(seed.normal, corner) - offset;
      const point = corner.map((v, k) => rounded(v - seed.normal[k] * off));
      const key = point.join();
      let index = known.get(key);
      if (index === undefined) {
        index = points.length / 3;
        points.push(...point);
        known.set(key, index);
      }
      return index;
    });
    if (a !== b && b !== c && c !== a) triangles.push(a, b, c);
  }
  return { points, triangles };
}

/** Every measured barrel seat of a table, with the face under it. */
export function withCoverPlates<T extends IChassisHardpointTable>(
  table: T,
  body: readonly IMiniatureSurface[],
): T {
  let changed = false;
  const hardpoints = table.hardpoints.map((seat) => {
    const coverPlate = isPrimarySeat(seat)
      ? measureCoverPlate(seat, body)
      : undefined;
    if (!coverPlate) return seat;
    changed = true;
    return { ...seat, coverPlate };
  });
  return changed ? { ...table, hardpoints } : table;
}

const drawnPlates = new WeakSet<IMiniatureSurface>();

/** Whether a surface of a seat's hardware is its cover plate. The plate is
 * the body's cut face, not a part of any gun. */
export const isCoverPlate = (surface: IMiniatureSurface): boolean =>
  drawnPlates.has(surface);

/** The plate of a seat for the gun drawn there, in body coordinates. */
export function coverPlateSurface(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  sizing: IGunSizing,
): IMiniatureSurface | undefined {
  const { coverPlate, barrelFit } = seat;
  if (!coverPlate || !barrelFit || barrelFit.estimated) return;
  if (isLauncherStyle(style)) return;
  const drawn = gunBox(style, sizing);
  const thicker =
    seat.anchor.rest.scale *
    Math.sqrt(
      (barrelFit.width * barrelFit.height) / (drawn.width * drawn.height),
    );
  if (thicker <= CLEARLY_THINNER) return;

  const { points, triangles } = coverPlate;
  const at = (n: number): Vec => [
    points[n * 3],
    points[n * 3 + 1],
    points[n * 3 + 2],
  ];
  let sum: Vec = [0, 0, 0];
  const edges = new Map<string, readonly [number, number]>();
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    const n = cross(sub(at(b), at(a)), sub(at(c), at(a)));
    sum = [sum[0] + n[0], sum[1] + n[1], sum[2] + n[2]];
    for (const [m, o] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      // An edge shared by two triangles is inside the outline.
      if (!edges.delete(o + '/' + m)) edges.set(m + '/' + o, [m, o]);
    }
  }
  const out = unit(sum);
  const along = (p: Vec, distance: number): Vec => [
    p[0] + out[0] * distance,
    p[1] + out[1] * distance,
    p[2] + out[2] * distance,
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const add = (normal: Vec, ...corners: Vec[]) => {
    for (const corner of corners) {
      positions.push(...corner);
      normals.push(...normal);
    }
  };
  for (let i = 0; i < triangles.length; i += 3)
    add(out, ...triangles.slice(i, i + 3).map((n) => along(at(n), LIFT)));
  for (const [m, n] of Array.from(edges.values())) {
    const low = [along(at(m), -SINK), along(at(n), -SINK)];
    const high = [along(at(m), LIFT), along(at(n), LIFT)];
    const side = unit(cross(sub(at(n), at(m)), out));
    // An edge from a point to itself has no wall.
    if (Math.hypot(...side))
      add(side, low[0], low[1], high[1], low[0], high[1], high[0]);
  }
  const mesh: IMiniatureSurface = {
    group: seat.group,
    material: M.Armor,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
  };
  const frame = { ...seat.anchor.rest, scale: 1 };
  const [drawnPlate] = transformByFrame([mesh], {
    ...frame,
    origin: frame.origin as FrameVec3,
  });
  drawnPlates.add(drawnPlate);
  return drawnPlate;
}
