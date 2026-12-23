/**
 * Subtract the portion of a solid within the cut region. Every additional
 * half-space may expose its own side wall, even when the main cut plane
 * misses all vertices of the selected panel.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { FrameVec3 } from './frames';
import type {
  ISectionCut,
  ISectionCutBounds,
  ISectionCutPlane,
} from './hardpoints';

import { groupBounds, merge } from '../miniatureAssets/surfaces';
import { MechPartMaterial } from '../tabletop/mechKitParts';
import { edgeSplits, pointKey, type SplitEdge } from './clipEdgeSplits';
import { PointWeld } from './pointWeld';

export interface IPlaneSplit {
  readonly caps?: WeakSet<IMiniatureSurface>;
  readonly snaps?: Map<string, FrameVec3>;
  readonly skipCaps?: boolean;
  /** Keep every face that lies in the plane, as a plain cut does. The two
   * halves of a boxed cut must instead share such faces between them. */
  readonly keepsFlat?: boolean;
  readonly onSplit?: SplitEdge;
  readonly onContourSplit?: SplitEdge;
}

export interface IClipResult {
  readonly surfaces: IMiniatureSurface[];
  readonly removedTriangles: number;
  readonly capTriangles: number;
  /** What the cut leaves without the repair, when the outline needed one. */
  readonly plain?: readonly IMiniatureSurface[];
}

export interface IPlaneClip extends IClipResult {
  /** Length of the outline that the cap leaves open; 0 when not measured. */
  readonly open: number;
}

type ClipPlane = (
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  split: IPlaneSplit,
) => IPlaneClip;

function reverse(normal: FrameVec3): FrameVec3 {
  return [-normal[0], -normal[1], -normal[2]];
}

function invertWall(surface: IMiniatureSurface): IMiniatureSurface {
  const indices = surface.indices.slice();
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    indices[i] = indices[i + 1];
    indices[i + 1] = a;
  }
  return { ...surface, indices, normals: surface.normals.map((n) => -n) };
}

function sharesVertex(a: IMiniatureSurface, b: IMiniatureSurface): boolean {
  const [small, large] = a.indices.length <= b.indices.length ? [a, b] : [b, a];
  const weld = new PointWeld(small.positions.length / 3);
  const add = (p: Float32Array, i: number) =>
    weld.add(p[3 * i], p[3 * i + 1], p[3 * i + 2]);
  for (const i of small.indices) add(small.positions, i);
  // From here on, ids go to points that only the large surface has.
  const known = weld.size;
  const xs = new Set<number>();
  for (const i of small.indices) xs.add(small.positions[3 * i]);
  return large.indices.some(
    (i) => xs.has(large.positions[3 * i]) && add(large.positions, i) < known,
  );
}

/** How far the box extends past the plane; negative when it stays behind. */
export function reachPastPlane(
  box: ISectionCutBounds,
  { normal, point }: ISectionCutPlane,
): number {
  return normal.reduce(
    (d, n, k) => d + n * ((n > 0 ? box.hi[k] : box.lo[k]) - point[k]),
    0,
  );
}

export function reachesCut(
  box: ISectionCutBounds,
  plane: ISectionCutPlane,
): boolean {
  return reachPastPlane(box, plane) > 0;
}

/** An independent limb outside the box keeps its original triangulation.
 * A welded paint panel, however, can be part of the same contour even if
 * that panel itself lies outside a later box plane. */
function selectSurfaces(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  bounds: ISectionCutBounds,
) {
  const active = new Set<IMiniatureSurface>();
  const boxes = new Map<IMiniatureSurface, ISectionCutBounds>();
  for (const s of surfaces) {
    if (s.group !== cut.group || !s.indices.length) continue;
    const box = groupBounds([s], cut.group);
    boxes.set(s, box);
    if (
      reachesCut(box, cut.plane) &&
      box.lo.every((v, k) => v <= bounds.hi[k] && box.hi[k] >= bounds.lo[k])
    )
      active.add(s);
  }
  for (const panel of active) {
    if (active.size === boxes.size) break;
    const first = boxes.get(panel)!;
    for (const [s, box] of boxes) {
      if (
        active.has(s) ||
        box.lo.some((v, k) => v > first.hi[k] || box.hi[k] < first.lo[k])
      )
        continue;
      if (sharesVertex(s, panel)) active.add(s);
    }
  }
  return active;
}

/** Move every point of a repaired outline onto the point it now shares. */
function snapPoints(
  pieces: readonly IMiniatureSurface[],
  snaps: ReadonlyMap<string, FrameVec3>,
): void {
  if (!snaps.size) return;
  for (const { positions: p } of pieces) {
    for (let i = 0; i < p.length; i += 3) {
      const target = snaps.get(pointKey(p[i], p[i + 1], p[i + 2]));
      if (target) p.set(target, i);
    }
  }
}

/** Clip by one plane without box walls, with the outline repair of a boxed
 * cut. The plain clip leaves a whole outline open in two cases. Neighboring
 * faces can compute one crossing point with different last digits. Or the walk
 * along the outline meets a small loop first, and drops the way it came. */
export function clipRepairedPlane(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  clip: ClipPlane,
): IPlaneClip {
  const snaps = new Map<string, FrameVec3>();
  const contour = edgeSplits();
  const result = clip(surfaces, cut, {
    caps: new WeakSet(),
    snaps,
    keepsFlat: true,
    onContourSplit: contour.record,
  });
  const other = result.surfaces.filter((s) => s.group !== cut.group);
  const pieces = merge(
    result.surfaces.filter((s) => s.group === cut.group).map(contour.stitch),
  );
  snapPoints(pieces, snaps);
  return { ...result, surfaces: [...other, ...pieces] };
}

export function clipBoundedVolume(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  bounds: ISectionCutBounds,
  clip: ClipPlane,
): IClipResult {
  const { group } = cut;
  const active = selectSurfaces(surfaces, cut, bounds);
  const untouched = surfaces.filter((s) => s.group === group && !active.has(s));
  let source = surfaces.filter((s) => active.has(s));
  const box = groupBounds(source, group);
  // Outward normals of the intersection to subtract. Skip box faces on
  // or beyond the model's extent, which need no new wall.
  const planes: ISectionCutPlane[] = [
    { point: cut.plane.point, normal: reverse(cut.plane.normal) },
  ];
  for (const axis of [0, 1, 2]) {
    const normal: [number, number, number] = [0, 0, 0];
    normal[axis] = 1;
    if (bounds.lo[axis] > box.lo[axis])
      planes.push({ point: bounds.lo, normal: reverse(normal) });
    if (bounds.hi[axis] < box.hi[axis])
      planes.push({ point: bounds.hi, normal });
  }

  // A welded visor may help close the initial silhouette. When the box
  // excludes it, slice along that separating wall first. This retains
  // the original visor and matching hull edges on the same side, before
  // the infinite limb plane could subdivide them.
  const eye = groupBounds(
    source.filter((s) => s.material === MechPartMaterial.Eye),
    group,
  );
  if (eye.has && reachesCut(eye, cut.plane)) {
    const barrier = planes.findIndex(
      ({ point, normal }, i) =>
        i > 0 &&
        normal.some((n, d) =>
          n < 0 ? eye.hi[d] < point[d] : n > 0 && eye.lo[d] > point[d],
        ),
    );
    if (barrier > 0) planes.unshift(...planes.splice(barrier, 1));
  }

  const caps = new WeakSet<IMiniatureSurface>();
  const snaps = new Map<string, FrameVec3>();
  const kept: IMiniatureSurface[] = [];
  let inside = source;
  const splits = edgeSplits();
  for (const plane of planes) {
    const slice = { ...cut, bounds: undefined, plane };
    // Only original artist faces may be returned by this step. Temporary
    // caps between two retained portions of the solid would overlap.
    const outside = clip(
      source,
      {
        ...slice,
        plane: { point: plane.point, normal: reverse(plane.normal) },
      },
      { skipCaps: true },
    );
    const contour = edgeSplits();
    const next = clip(inside, slice, {
      caps,
      snaps,
      onSplit: kept.length ? splits.record : undefined,
      onContourSplit(a, b, p) {
        contour.record(a, b, p);
        splits.record(a, b, p);
      },
    });
    kept.push(...outside.surfaces);
    // A retraced rim is shared by both halves. Stitch the inner one
    // before another plane can cross it. Retained pieces are stitched below.
    inside = next.surfaces.map((s) => {
      const aligned = contour.stitch(s);
      if (s !== aligned && caps.has(s)) caps.add(aligned);
      return aligned;
    });
    source = inside.filter((s) => !caps.has(s));
    if (!source.length) {
      return { surfaces: [...surfaces], removedTriangles: 0, capTriangles: 0 };
    }
  }
  const walls = inside.filter((s) => caps.has(s)).map(invertWall);
  const count = (mesh: IMiniatureSurface[]) =>
    mesh.reduce((n, s) => n + s.indices.length / 3, 0);
  const pieces = merge([...untouched, ...kept.map(splits.stitch), ...walls]);
  snapPoints(pieces, snaps);
  return {
    surfaces: [...surfaces.filter((s) => s.group !== group), ...pieces],
    removedTriangles: count(source),
    capTriangles: count(walls),
  };
}
