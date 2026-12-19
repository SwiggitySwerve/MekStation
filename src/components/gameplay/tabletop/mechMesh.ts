/**
 * Tabletop mech mesh — turns kit parts into culled, depth-sorted, shaded SVG
 * polygons. Pure; the camera projection is injected so the shared projector
 * stays the single owner of rotation, foreshortening and lift.
 *
 * Rotated ground frame: x east, y south (toward the camera), z up. The
 * camera looks north and down, so a face is visible when its normal has a
 * positive component toward (0, vertical, depth).
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { MechPartMaterial, type IMechPart } from './mechKit';
import {
  dot,
  faceVisible,
  normalize,
  placeOnGround,
  transformMeshVectors,
  type IMechPose,
  type TabletopVertexProjector,
  type V3,
} from './mechMeshGround';
import { tabletopChannels, tabletopHex } from './tabletopColor';

export {
  MechPosture,
  type IMechPose,
  type TabletopVertexProjector,
} from './mechMeshGround';

export type IMechMaterialPalette = Readonly<Record<MechPartMaterial, string>>;

export interface IMechFace {
  readonly partId: string;
  readonly fill: string;
  /** One or more closed polygons in screen-aligned world units. */
  readonly d: string;
}

export interface IMechMeshBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface IMechMesh {
  readonly faces: readonly IMechFace[];
  /** Every visible face as one path, for a single silhouette keyline. */
  readonly outline: string;
  readonly bounds: IMechMeshBounds;
}

const AMBIENT = 0.5;
const DIFFUSE = 0.5;
const SHADE_LEVELS = 16;
const LIGHT: V3 = normalize([-0.55, 0.35, 0.76]);

function shade(hex: string, intensity: number): string {
  const lift = Math.max(0, intensity - 0.92) * 2.2;
  return tabletopHex(
    tabletopChannels(hex).map((channel) => {
      const v = channel * Math.min(intensity, 1);
      return v + (255 - v) * lift;
    }),
  );
}

const round = (v: number): number => Math.round(v * 100) / 100;

interface IMechBoxBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const emptyBounds = (): IMechBoxBounds => ({
  minX: Infinity,
  maxX: -Infinity,
  minY: Infinity,
  maxY: -Infinity,
});

function growBounds(box: IMechBoxBounds, x: number, y: number): void {
  box.minX = Math.min(box.minX, x);
  box.maxX = Math.max(box.maxX, x);
  box.minY = Math.min(box.minY, y);
  box.maxY = Math.max(box.maxY, y);
}

/**
 * Screen bounds use actual skin vertices when present. Unskinned parts
 * keep the vector projector's face bounds without shading or path strings.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */
export function measureMechModelBounds(
  parts: readonly IMechPart[],
  pose: IMechPose,
  project: TabletopVertexProjector,
): IMechMeshBounds {
  const {
    camera,
    toScreen,
    axesOf,
    parts: ground,
  } = placeOnGround(parts, pose, project);
  const bounds = emptyBounds();
  for (const item of ground) {
    const { part, centre } = item;
    if (part.skin) {
      const points = transformMeshVectors(
        part.skin.positions,
        axesOf(part),
        centre,
        part.size,
      );
      for (let i = 0; i < points.length; i += 3) {
        const [x, y] = toScreen([points[i], points[i + 1], points[i + 2]]);
        growBounds(bounds, x, y);
      }
      continue;
    }
    for (const { pts, n } of item.faces) {
      if (!faceVisible(n, camera)) continue;
      for (const p of pts) {
        const [x, y] = toScreen(p);
        growBounds(bounds, x, y);
      }
    }
  }
  return bounds;
}

/**
 * Project kit parts for one pose. Deterministic for identical input, so a
 * caller can memoise on the pose and palette.
 */
export function projectMechModel(
  parts: readonly IMechPart[],
  pose: IMechPose,
  palette: IMechMaterialPalette,
  project: TabletopVertexProjector,
  /** Keep the grounding of the complete model when projecting an inspection layer. */
  include?: (part: IMechPart) => boolean,
): IMechMesh {
  const {
    camera,
    toScreen,
    parts: ground,
  } = placeOnGround(parts, pose, project);

  const visible = include ? ground.filter(({ part }) => include(part)) : ground;
  const drawn: IDrawnPart[] = visible.map(({ part, centre, verts, faces }) => {
    const depth = dot(centre, camera);
    const polys: Array<{ fill: string; pts: Array<[number, number]> }> = [];
    const planes: IPlane[] = [];
    const box = emptyBounds();
    for (const { pts, n, centroid } of faces) {
      planes.push({ n, at: dot(n, centroid), facing: dot(n, camera) });
      if (!faceVisible(n, camera)) continue;
      const base = palette[part.material];
      const fill =
        part.material === MechPartMaterial.Eye ||
        part.material === MechPartMaterial.Glint
          ? base
          : shade(
              base,
              Math.round(
                (AMBIENT + DIFFUSE * Math.max(0, dot(n, LIGHT))) * SHADE_LEVELS,
              ) / SHADE_LEVELS,
            );
      const screen = pts.map(toScreen);
      for (const [x, y] of screen) growBounds(box, x, y);
      polys.push({ fill, pts: screen });
    }
    return { part, depth, polys, planes, verts, box };
  });

  const faces: IMechFace[] = [];
  const outline: string[] = [];
  const bounds = emptyBounds();
  for (const { part, polys } of paintOrder(drawn)) {
    const byFill = new Map<string, string[]>();
    for (const { fill, pts } of polys) {
      const d = `M${pts.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}Z`;
      for (const [x, y] of pts) growBounds(bounds, x, y);
      outline.push(d);
      const list = byFill.get(fill) ?? [];
      list.push(d);
      byFill.set(fill, list);
    }
    for (const [fill, ds] of byFill)
      faces.push({ partId: part.id, fill, d: ds.join('') });
  }
  return { faces, outline: outline.join(''), bounds };
}

interface IPlane {
  readonly n: V3;
  /** Plane offset: points with dot(n, p) > at lie outside the face. */
  readonly at: number;
  /** Positive when the face turns toward the camera. */
  readonly facing: number;
}

interface IDrawnPart {
  readonly part: IMechPart;
  /** Centre depth toward the camera; the fallback order. */
  readonly depth: number;
  readonly polys: ReadonlyArray<{ fill: string; pts: Array<[number, number]> }>;
  readonly planes: readonly IPlane[];
  readonly verts: readonly V3[];
  readonly box: IMechBoxBounds;
}

/** Slack for parts authored flush or slightly sunk into a neighbour. */
const SEPARATION_SLACK = 0.35;

/**
 * +1 when `b` must paint after `a`, -1 when before, 0 when no face plane of
 * either box separates them (interpenetrating joints keep centre order).
 */
function occlusion(a: IDrawnPart, b: IDrawnPart): number {
  const outside = (plane: IPlane, verts: readonly V3[]): boolean =>
    Math.abs(plane.facing) > 1e-6 &&
    verts.every((v) => dot(plane.n, v) >= plane.at - SEPARATION_SLACK);
  for (const plane of a.planes)
    if (outside(plane, b.verts)) return plane.facing > 0 ? 1 : -1;
  for (const plane of b.planes)
    if (outside(plane, a.verts)) return plane.facing > 0 ? -1 : 1;
  return 0;
}

function screenOverlap(a: IDrawnPart, b: IDrawnPart): boolean {
  return (
    a.box.minX < b.box.maxX &&
    b.box.minX < a.box.maxX &&
    a.box.minY < b.box.maxY &&
    b.box.minY < a.box.maxY
  );
}

/**
 * Painter order for convex parts. Where two parts overlap on screen and a
 * face plane separates them, the part on the camera side paints last;
 * otherwise, and to break any cycle, the farther centre paints first.
 */
function paintOrder(parts: readonly IDrawnPart[]): IDrawnPart[] {
  const shown = parts.filter((p) => p.polys.length > 0);
  const after: number[][] = shown.map(() => []);
  const blockers = shown.map(() => 0);
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      if (!screenOverlap(shown[i]!, shown[j]!)) continue;
      const rel = occlusion(shown[i]!, shown[j]!);
      if (rel === 0) continue;
      const [first, last] = rel > 0 ? [i, j] : [j, i];
      after[first]!.push(last);
      blockers[last]! += 1;
    }
  }
  const done = shown.map(() => false);
  const order: IDrawnPart[] = [];
  for (let n = 0; n < shown.length; n++) {
    let pick = -1;
    let fallback = -1;
    for (let i = 0; i < shown.length; i++) {
      if (done[i]) continue;
      const deeper = (k: number): boolean =>
        k < 0 || shown[i]!.depth < shown[k]!.depth;
      if (blockers[i] === 0 && deeper(pick)) pick = i;
      if (deeper(fallback)) fallback = i;
    }
    const next = pick >= 0 ? pick : fallback;
    done[next] = true;
    order.push(shown[next]!);
    for (const k of after[next]!) blockers[k]! -= 1;
  }
  return order;
}
