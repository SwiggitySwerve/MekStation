/**
 * A gun clearly thinner than the printed one leaves the flat cut face of the
 * body around it. A plate in the shape of that face closes it. The face is
 * measured once from the body and stored with the seat.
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
import { isPrimarySeat } from '../miniatureHierarchy/hardpoints';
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
  readonly corners: readonly [Vec, Vec, Vec];
  readonly normal: Vec;
  readonly offset: number;
  readonly area: number;
}

/** The largest flat patch of the body which faces out under a measured
 * printed barrel, in seat coordinates. */
export function measureCoverPlate(
  seat: ISeatHardpoint,
  body: readonly IMiniatureSurface[],
): ICoverPlate | undefined {
  const fit = seat.barrelFit;
  if (!fit || fit.estimated) return;
  const { scale } = seat.anchor.rest;
  const width = fit.width * scale;
  const height = fit.height * scale;
  const local = transformByFrame(
    body.filter((surface) => surface.group === seat.group),
    invertFrame({ ...seat.anchor.rest, scale: 1 }),
  );
  const facets: IFacet[] = [];
  for (const { positions, indices } of local) {
    const at = (n: number): Vec => [
      positions[n * 3],
      positions[n * 3 + 1],
      positions[n * 3 + 2],
    ];
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [
        at(indices[i]),
        at(indices[i + 1]),
        at(indices[i + 2]),
      ] as const;
      const [a, b, c] = corners;
      const n = cross(sub(b, a), sub(c, a));
      const length = Math.hypot(...n);
      if (!length || n[1] / length < 0.8) continue;
      const middle: Vec = [
        (a[0] + b[0] + c[0]) / 3,
        (a[1] + b[1] + c[1]) / 3,
        (a[2] + b[2] + c[2]) / 3,
      ];
      if (
        Math.abs(middle[0]) > width * 0.8 ||
        Math.abs(middle[2]) > height * 0.8 ||
        Math.abs(middle[1]) > 1.6
      )
        continue;
      const normal = unit(n);
      facets.push({
        corners,
        normal,
        offset: dot(normal, middle),
        area: length / 2,
      });
    }
  }
  const flat = (a: IFacet, b: IFacet) =>
    dot(a.normal, b.normal) > 0.995 && Math.abs(a.offset - b.offset) < 0.12;
  let face: IFacet[] = [];
  let most = 0;
  for (const seed of [...facets].sort((a, b) => b.area - a.area).slice(0, 12)) {
    const patch = facets.filter((facet) => flat(seed, facet));
    const area = patch.reduce((sum, facet) => sum + facet.area, 0);
    if (area > most) [most, face] = [area, patch];
  }
  if (!face.length) return;
  const points: number[] = [];
  const known = new Map<string, number>();
  const triangles = face.flatMap(({ corners }) =>
    corners.map((corner) => {
      const rounded = corner.map((v) => Math.round(v * 1000) / 1000);
      const key = rounded.join();
      let index = known.get(key);
      if (index === undefined) {
        index = points.length / 3;
        points.push(...rounded);
        known.set(key, index);
      }
      return index;
    }),
  );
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
  return transformByFrame([mesh], {
    ...frame,
    origin: frame.origin as FrameVec3,
  })[0];
}
