/**
 * Faceted low-poly meshes for tabletop scenery. Builds ground-frame solids,
 * culls facets turned from the camera, lights each facet once and projects it
 * into screen-aligned local points through the shared tabletop projector.
 * Every solid here is convex, so culling alone gives a correct paint order.
 */
import type { ISceneryBlock, ISceneryBuilding } from './sceneryTypes';

import {
  boxFrame,
  context,
  facet,
  format,
  lift,
  walls,
  type IBoxFrame,
  type IMeshContext,
  type ISceneryFace,
  type SceneryFaceKind,
  type V3,
} from './sceneryFacets';
import {
  SCENERY_BUNKER,
  SCENERY_BUNKER_EDGE,
  SCENERY_CONCRETE,
  SCENERY_GLASS,
  SCENERY_LAMP,
  SCENERY_ROOFS,
  SCENERY_WALLS,
  shadeColor,
} from './sceneryPalette';

export { footprintShadow, isBoxProp } from './sceneryShadow';
export { sceneryDepth } from './sceneryFacets';
export type { ISceneryFace, SceneryFaceKind } from './sceneryFacets';

function roofFaces(
  ctx: IMeshContext,
  b: ISceneryBuilding,
  frame: IBoxFrame,
  center: V3,
  wall: string,
  roof: string,
): void {
  const h = b.height;
  const top = h + b.roofRise;
  const [c0, c1, c2, c3] = frame.corners;
  if (b.roof === 'flat') {
    facet(
      ctx,
      [lift(c0, h), lift(c1, h), lift(c2, h), lift(c3, h)],
      center,
      roof,
      'roof',
    );
    // Inset parapet well: a darker inner panel reads as a raised rim.
    const inset = (c: V3): V3 => [
      b.x + (c[0] - b.x) * 0.76,
      b.y + (c[1] - b.y) * 0.76,
      h,
    ];
    const panel = [inset(c0), inset(c1), inset(c2), inset(c3)];
    ctx.faces.push({
      kind: 'detail',
      points: format(panel, ctx.step),
      fill: shadeColor(roof, 0.86),
      brightness: 0.86,
    });
    if (b.variant % 2 === 0) {
      const unit = boxFrame(
        b.x + frame.long[0] * frame.halfLong * 0.35,
        b.y + frame.long[1] * frame.halfLong * 0.35,
        2.6,
        2,
        b.yaw,
      );
      const unitCenter: V3 = [
        b.x + frame.long[0] * frame.halfLong * 0.35,
        b.y + frame.long[1] * frame.halfLong * 0.35,
        h + 0.8,
      ];
      const lifted = unit.corners.map((c) => lift(c, h)) as V3[];
      walls(
        ctx,
        lifted,
        [h + 1.6, h + 1.6, h + 1.6, h + 1.6],
        unitCenter,
        SCENERY_CONCRETE[0],
      );
      facet(
        ctx,
        lifted.map((c) => lift(c, h + 1.6)),
        unitCenter,
        SCENERY_CONCRETE[2],
        'roof',
      );
    }
    return;
  }
  const L = frame.long;
  const S = frame.short;
  const A = frame.halfLong;
  const B = frame.halfShort;
  const corner = (sl: number, ss: number): V3 => [
    b.x + L[0] * A * sl + S[0] * B * ss,
    b.y + L[1] * A * sl + S[1] * B * ss,
    h,
  ];
  if (b.roof === 'shed') {
    facet(
      ctx,
      [
        corner(1, -1),
        corner(-1, -1),
        lift(corner(-1, 1), top),
        lift(corner(1, 1), top),
      ],
      center,
      roof,
      'roof',
    );
    return;
  }
  const ridgeHalf = b.roof === 'hip' ? Math.max(0.8, A - B) : A;
  const ridge = (sl: number): V3 => [
    b.x + L[0] * ridgeHalf * sl,
    b.y + L[1] * ridgeHalf * sl,
    top,
  ];
  facet(
    ctx,
    [corner(1, 1), corner(-1, 1), ridge(-1), ridge(1)],
    center,
    roof,
    'roof',
  );
  facet(
    ctx,
    [corner(-1, -1), corner(1, -1), ridge(1), ridge(-1)],
    center,
    roof,
    'roof',
  );
  const endKind: SceneryFaceKind = b.roof === 'hip' ? 'roof' : 'wall';
  const endBase = b.roof === 'hip' ? roof : wall;
  facet(ctx, [corner(1, -1), corner(1, 1), ridge(1)], center, endBase, endKind);
  facet(
    ctx,
    [corner(-1, 1), corner(-1, -1), ridge(-1)],
    center,
    endBase,
    endKind,
  );
}

const MAX_WINDOWS = 5;

function windowFaces(
  ctx: IMeshContext,
  b: ISceneryBuilding,
  lit: readonly { from: V3; to: V3; brightness: number }[],
): void {
  if (b.height < 5) return;
  const rows = b.height > 13 ? [0.34, 0.68] : [0.5];
  let drawn = 0;
  let lamp = b.variant === 0;
  for (const span of lit) {
    const dx = span.to[0] - span.from[0];
    const dy = span.to[1] - span.from[1];
    const length = Math.hypot(dx, dy);
    const count = Math.min(b.windows, Math.floor(length / 3.4));
    // Outward along the wall normal: the building centre is on the far side.
    let nx = dy / length;
    let ny = -dx / length;
    const mid = [
      (span.from[0] + span.to[0]) / 2,
      (span.from[1] + span.to[1]) / 2,
    ];
    if (nx * (mid[0] - b.x) + ny * (mid[1] - b.y) < 0) {
      nx = -nx;
      ny = -ny;
    }
    for (const row of rows) {
      for (let k = 0; k < count && drawn < MAX_WINDOWS; k++) {
        const t = (k + 1) / (count + 1);
        const cx = span.from[0] + dx * t + nx * 0.06;
        const cy = span.from[1] + dy * t + ny * 0.06;
        const ux = (dx / length) * 0.75;
        const uy = (dy / length) * 0.75;
        const zc = b.height * row;
        const quad: V3[] = [
          [cx - ux, cy - uy, zc - 1.05],
          [cx + ux, cy + uy, zc - 1.05],
          [cx + ux, cy + uy, zc + 1.05],
          [cx - ux, cy - uy, zc + 1.05],
        ];
        const fill = lamp
          ? SCENERY_LAMP
          : shadeColor(SCENERY_GLASS, 0.85 + 0.25 * span.brightness);
        lamp = false;
        ctx.faces.push({
          kind: 'window',
          points: format(quad, ctx.step),
          fill,
          brightness: span.brightness,
        });
        drawn++;
      }
    }
  }
}

/** Visible, lit facets of one building, back to front, in screen-local points. */
export function buildingFaces(
  b: ISceneryBuilding,
  step: number,
): ISceneryFace[] {
  const ctx = context(step);
  const frame = boxFrame(b.x, b.y, b.width, b.depth, b.yaw);
  const wall = SCENERY_WALLS[b.wallTone % SCENERY_WALLS.length];
  const roof = SCENERY_ROOFS[b.roofTone % SCENERY_ROOFS.length];
  const center: V3 = [b.x, b.y, (b.height + b.roofRise) / 2];
  let tops = [b.height, b.height, b.height, b.height];
  if (b.roof === 'shed') {
    const S = frame.short;
    tops = frame.corners.map((c) =>
      (c[0] - b.x) * S[0] + (c[1] - b.y) * S[1] > 0
        ? b.height + b.roofRise
        : b.height,
    );
  }
  const lit = walls(ctx, frame.corners, tops, center, wall);
  roofFaces(ctx, b, frame, center, wall, roof);
  // Visible facets of a convex solid never overlap, so windows lying inside
  // their wall facets can simply follow the solid.
  windowFaces(ctx, b, lit);
  return ctx.faces;
}

/** One long firing slit in each wall in view, and the roof inside its edge. */
function bunkerFaces(
  ctx: IMeshContext,
  block: ISceneryBlock,
  lit: readonly { from: V3; to: V3 }[],
): void {
  const { height } = block;
  const detail = (points: readonly V3[], fill: string) =>
    ctx.faces.push({
      kind: 'detail',
      points: format(points, ctx.step),
      fill,
      brightness: 1,
    });
  for (const { from, to } of lit) {
    const at = (along: number, up: number): V3 => [
      from[0] + (to[0] - from[0]) * along,
      from[1] + (to[1] - from[1]) * along,
      height * up,
    ];
    detail(
      [at(0.15, 0.4), at(0.85, 0.4), at(0.85, 0.7), at(0.15, 0.7)],
      SCENERY_BUNKER.slit,
    );
  }
  const roof = boxFrame(
    block.x,
    block.y,
    block.width - 2 * SCENERY_BUNKER_EDGE,
    block.depth - 2 * SCENERY_BUNKER_EDGE,
    block.yaw,
  );
  detail(
    roof.corners.map((corner) => lift(corner, height)),
    SCENERY_BUNKER.roof,
  );
}

/** Visible facets of a concrete block: a rubble chunk, a shed or a bunker. */
export function blockFaces(block: ISceneryBlock, step: number): ISceneryFace[] {
  const ctx = context(step);
  const frame = boxFrame(block.x, block.y, block.width, block.depth, block.yaw);
  const base = block.bunker
    ? SCENERY_BUNKER.wall
    : SCENERY_CONCRETE[block.tone % SCENERY_CONCRETE.length];
  const center: V3 = [block.x, block.y, block.height / 2];
  const h = block.height;
  const lit = walls(ctx, frame.corners, [h, h, h, h], center, base);
  facet(
    ctx,
    frame.corners.map((c) => lift(c, h)),
    center,
    block.bunker ? SCENERY_BUNKER.edge : base,
    'roof',
  );
  if (block.bunker) bunkerFaces(ctx, block, lit);
  return ctx.faces;
}
