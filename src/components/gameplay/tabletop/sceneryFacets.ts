/**
 * Facet primitives for convex scenery solids: outward orientation, view
 * culling, one directional light per facet and projection through the
 * shared tabletop projector into screen-aligned local points.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';

import { facetBrightness, SCENERY_VIEW, shadeColor } from './sceneryPalette';

export type V3 = readonly [number, number, number];

export type SceneryFaceKind = 'wall' | 'roof' | 'window' | 'detail';

export interface ISceneryFace {
  readonly kind: SceneryFaceKind;
  readonly points: string;
  readonly fill: string;
  readonly brightness: number;
}

export interface IMeshContext {
  readonly step: number;
  readonly cos: number;
  readonly sin: number;
  readonly faces: ISceneryFace[];
}

export function context(step: number): IMeshContext {
  const angle = (step * Math.PI) / 3;
  return { step, cos: Math.cos(angle), sin: Math.sin(angle), faces: [] };
}

/** Camera-frame depth of a ground point; larger is nearer the viewer. */
export function sceneryDepth(
  point: { x: number; y: number },
  step: number,
): number {
  const angle = (step * Math.PI) / 3;
  const rotatedX = point.x * Math.cos(angle) - point.y * Math.sin(angle);
  const rotatedY = point.x * Math.sin(angle) + point.y * Math.cos(angle);
  return rotatedY + rotatedX * 1e-3;
}

export function format(points: readonly V3[], step: number): string {
  return points
    .map((v) => {
      const p = projectTabletopVertex(v[0], v[1], v[2], step);
      return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    })
    .join(' ');
}

function newell(points: readonly V3[]): [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
}

/**
 * Add one facet of a convex solid. Orients it outward from `center`, culls it
 * when it faces away from the viewer and returns its brightness when drawn.
 */
export function facet(
  ctx: IMeshContext,
  points: readonly V3[],
  center: V3,
  base: string,
  kind: SceneryFaceKind,
): number | null {
  let normal = newell(points);
  let ordered = points;
  const centroid = points.reduce<[number, number, number]>(
    (sum, v) => [
      sum[0] + v[0] / points.length,
      sum[1] + v[1] / points.length,
      sum[2] + v[2] / points.length,
    ],
    [0, 0, 0],
  );
  const outward =
    normal[0] * (centroid[0] - center[0]) +
    normal[1] * (centroid[1] - center[1]) +
    normal[2] * (centroid[2] - center[2]);
  if (outward < 0) {
    normal = [-normal[0], -normal[1], -normal[2]];
    ordered = [...points].reverse();
  }
  const view: [number, number, number] = [
    normal[0] * ctx.cos - normal[1] * ctx.sin,
    normal[0] * ctx.sin + normal[1] * ctx.cos,
    normal[2],
  ];
  const facing =
    view[0] * SCENERY_VIEW[0] +
    view[1] * SCENERY_VIEW[1] +
    view[2] * SCENERY_VIEW[2];
  if (facing <= 1e-6) return null;
  const brightness = facetBrightness(view);
  ctx.faces.push({
    kind,
    points: format(ordered, ctx.step),
    fill: shadeColor(base, brightness),
    brightness,
  });
  return brightness;
}

export interface IBoxFrame {
  readonly corners: readonly [V3, V3, V3, V3];
  readonly long: readonly [number, number];
  readonly short: readonly [number, number];
  readonly halfLong: number;
  readonly halfShort: number;
}

export function boxFrame(
  x: number,
  y: number,
  width: number,
  depth: number,
  yaw: number,
): IBoxFrame {
  const u: [number, number] = [Math.cos(yaw), Math.sin(yaw)];
  const v: [number, number] = [-Math.sin(yaw), Math.cos(yaw)];
  const a = width / 2;
  const b = depth / 2;
  const at = (su: number, sv: number): V3 => [
    x + u[0] * a * su + v[0] * b * sv,
    y + u[1] * a * su + v[1] * b * sv,
    0,
  ];
  const longIsU = width >= depth;
  return {
    corners: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)],
    long: longIsU ? u : v,
    short: longIsU ? v : u,
    halfLong: Math.max(a, b),
    halfShort: Math.min(a, b),
  };
}

export const lift = (v: V3, z: number): V3 => [v[0], v[1], z];

/** Walls with per-corner top heights. Returns lit wall spans for windows. */
export function walls(
  ctx: IMeshContext,
  corners: readonly V3[],
  tops: readonly number[],
  center: V3,
  base: string,
): { from: V3; to: V3; brightness: number }[] {
  const lit: { from: V3; to: V3; brightness: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const quad: V3[] = [
      corners[i],
      corners[j],
      lift(corners[j], tops[j]),
      lift(corners[i], tops[i]),
    ];
    const brightness = facet(ctx, quad, center, base, 'wall');
    if (brightness !== null)
      lit.push({ from: corners[i], to: corners[j], brightness });
  }
  return lit;
}
