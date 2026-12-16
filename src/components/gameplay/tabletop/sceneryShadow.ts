/**
 * Short directional ground shadows for boxy scenery props.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';

import { boxFrame, type V3 } from './sceneryFacets';
import {
  SceneryPropKind,
  type ISceneryBlock,
  type ISceneryBuilding,
  type ISceneryProp,
} from './sceneryTypes';

function hull(points: { x: number; y: number }[]): { x: number; y: number }[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (
    o: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number },
  ) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: { x: number; y: number }[] = [];
  for (const p of sorted) {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0
    )
      lower.pop();
    lower.push(p);
  }
  const upper: { x: number; y: number }[] = [];
  for (const p of [...sorted].reverse()) {
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0
    )
      upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Longest cast shadow, kept short so it never leaves the hex top. */
const MAX_SHADOW = 4.4;

/**
 * Directional ground shadow for a boxy prop: the footprint swept a short way
 * down-right on screen (away from the light), as one convex polygon.
 */
export function footprintShadow(
  prop: ISceneryBuilding | ISceneryBlock,
  step: number,
): string {
  const frame = boxFrame(prop.x, prop.y, prop.width, prop.depth, prop.yaw);
  const length = Math.min(
    MAX_SHADOW,
    (prop.height +
      (prop.kind === SceneryPropKind.Building ? prop.roofRise : 0)) *
      0.26,
  );
  const angle = (step * Math.PI) / 3;
  // Camera-frame direction (right, slightly toward the viewer) back to ground.
  const vx = 0.93 * length;
  const vy = 0.37 * length;
  const gx = vx * Math.cos(angle) + vy * Math.sin(angle);
  const gy = -vx * Math.sin(angle) + vy * Math.cos(angle);
  const ground = [
    ...frame.corners,
    ...frame.corners.map((c): V3 => [c[0] + gx, c[1] + gy, 0]),
  ];
  const projected = ground.map((v) =>
    projectTabletopVertex(v[0], v[1], 0, step),
  );
  return hull(projected)
    .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
    .join(' ');
}

export function isBoxProp(
  prop: ISceneryProp,
): prop is ISceneryBuilding | ISceneryBlock {
  return (
    prop.kind === SceneryPropKind.Building ||
    prop.kind === SceneryPropKind.Block
  );
}
