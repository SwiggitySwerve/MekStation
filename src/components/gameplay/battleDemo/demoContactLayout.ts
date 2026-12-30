/** Where a melee blow lands and where its loss badge sits, in the effects
 * layer's upright world units.
 */
import type { IMechToken } from '@/types/gameplay';

import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { type ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { LABEL_VIEWPORT_INSET_PX } from '@/components/gameplay/tabletop/labelMetrics';
import {
  rectInside,
  rectsIntersect,
} from '@/components/gameplay/tabletop/labelSlots';
import { type ILabelRect } from '@/components/gameplay/tabletop/labelTypes';
import { tabletopLabelModelBounds } from '@/components/gameplay/tabletop/TabletopLabels.modelBounds';
import { cameraWorldSize } from '@/components/gameplay/turnSequence/movementTraceModel';

import {
  DemoFigurePick,
  demoFigurePoint,
  type DemoMiniatures,
  type IPoint,
} from './demoFigureAnchors';

// The badge is a screen-sized readout: these are CSS pixels.
const FONT_PX = 13;
const HEIGHT_PX = 20;
/** Advance of one bold digit or minus sign at FONT_PX, rounded up. */
const CHAR_PX = 8;
const PADDING_PX = 10;
const CORNER_PX = 4;
const GAP_PX = 4;
/** World units per CSS pixel stop growing here, so a far zoom-out shrinks
 * the badge rather than letting it bury the hexes. */
const SCREEN_SIZE = { min: 1, max: 1, maxWorld: 4 } as const;
const FLAT_HALF_WIDTH = 18;

/** The centre torso of a fitted model, or the tactical marker's plate. */
export function demoContactPoint(
  token: IMechToken,
  projection: ITabletopProjection | null,
  spacing: ReadonlyMap<string, number>,
  miniatures: DemoMiniatures,
): IPoint {
  if (projection)
    return demoFigurePoint(
      token,
      projection,
      spacing,
      miniatures,
      DemoFigurePick.Contact,
    );
  const flat = hexToPixel(token.position);
  return { x: flat.x + (spacing.get(token.unitId) ?? 0), y: flat.y };
}

/** Everything the badge layout reads from the map. */
export interface IDemoLossFrame {
  readonly projection: ITabletopProjection | null;
  readonly spacing: ReadonlyMap<string, number>;
  readonly miniatures: DemoMiniatures;
  /** Screen pixels per world unit (the map's TabletopScaleContext). */
  readonly scale: number;
  /** The visible world rect; null until the map measures it. */
  readonly viewport: ILabelRect | null;
  /**
   * What the map already drew in its projected CSS pixels
   * (TabletopFootprintsContext): models, name plates and HUD controls.
   */
  readonly drawn?: readonly ILabelRect[];
}

/** One unit's armor loss: struck at `at` by a blow from `other`. */
export interface IDemoLossTarget {
  readonly token: IMechToken;
  readonly amount: number;
  readonly at: IPoint;
  readonly other: IPoint;
}

export interface IDemoLossBadge {
  readonly unitId: string;
  readonly label: string;
  readonly centre: IPoint;
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly font: number;
  readonly corner: number;
}

/** The figure's silhouette box in world units: its fitted print or marker. */
function figureBox(token: IMechToken, frame: IDemoLossFrame) {
  const ground = (frame.projection?.screen ?? hexToPixel)(token.position);
  const x = ground.x + (frame.spacing.get(token.unitId) ?? 0);
  if (!frame.projection)
    return {
      x,
      ground: ground.y,
      halfWidth: FLAT_HALF_WIDTH,
      top: -FLAT_HALF_WIDTH,
      bottom: FLAT_HALF_WIDTH,
    };
  const bounds = tabletopLabelModelBounds(
    token,
    frame.projection.rotationStep,
    frame.miniatures.get(token.unitId)?.parts,
  );
  return { x, ground: ground.y, ...bounds };
}

function boxRect(box: ReturnType<typeof figureBox>): ILabelRect {
  return {
    x: box.x - box.halfWidth,
    y: box.ground + box.top,
    width: box.halfWidth * 2,
    height: box.bottom - box.top,
  };
}

function badgeRect(badge: IDemoLossBadge): ILabelRect {
  return {
    x: badge.centre.x - badge.halfWidth,
    y: badge.centre.y - badge.halfHeight,
    width: badge.halfWidth * 2,
    height: badge.halfHeight * 2,
  };
}

/** The map's CSS pixels back in the effects layer's world units. */
function drawnInWorld({ drawn, scale }: IDemoLossFrame): ILabelRect[] {
  if (!drawn?.length || !(scale > 0) || !Number.isFinite(scale)) return [];
  return drawn.map((r) => ({
    x: r.x / scale,
    y: r.y / scale,
    width: r.width / scale,
    height: r.height / scale,
  }));
}

/** Level with the struck point, but wholly between the top of the measured
 * model box, where head-slot nameplates begin, and the hex anchor. */
function badgeY(
  contact: number,
  ground: number,
  top: number,
  halfHeight: number,
): number {
  const high = ground + top + halfHeight;
  const low = ground - halfHeight;
  if (high > low) return (high + low) / 2;
  return Math.min(low, Math.max(high, contact));
}

/**
 * A badge per loss, at a constant on-screen size, beside its struck figure:
 * away from the blow first, else on the near side, then lower on either
 * side, then under the plinth, then above or diagonally beside it when the
 * map published where its name plates are. When every spot would leave the
 * visible map or cover a figure, a drawn name plate or HUD control, or
 * another badge, the badge is left out; the caption states every loss.
 */
export function demoLossBadges(
  losses: readonly IDemoLossTarget[],
  figures: readonly IMechToken[],
  frame: IDemoLossFrame,
): readonly IDemoLossBadge[] {
  const unit = cameraWorldSize(1, frame.scale, SCREEN_SIZE);
  const halfHeight = (HEIGHT_PX / 2) * unit;
  const others = figures.map((token) => ({
    id: token.unitId,
    rect: boxRect(figureBox(token, frame)),
  }));
  const drawn = drawnInWorld(frame);
  const placed: ILabelRect[] = [];
  const badges: IDemoLossBadge[] = [];
  for (const loss of losses) {
    const label = '−' + loss.amount;
    const halfWidth = ((label.length * CHAR_PX + PADDING_PX) / 2) * unit;
    const box = figureBox(loss.token, frame);
    const reach = box.halfWidth + GAP_PX * unit + halfWidth;
    const y = frame.projection
      ? badgeY(loss.at.y, box.ground, box.top, halfHeight)
      : loss.at.y;
    const away = loss.at.x < loss.other.x ? -1 : 1;
    const avoid = [
      boxRect(box),
      ...others.filter((o) => o.id !== loss.token.unitId).map((o) => o.rect),
      ...drawn,
      ...placed,
    ];
    // Torso height on each side, then level with the plinth, then under it.
    const low = Math.max(y, box.ground + box.bottom - halfHeight);
    const below = box.ground + box.bottom + GAP_PX * unit + halfHeight;
    const above = box.ground + box.top - GAP_PX * unit - halfHeight;
    const spots: readonly IPoint[] = [
      { x: box.x + away * reach, y },
      { x: box.x - away * reach, y },
      { x: box.x + away * reach, y: low },
      { x: box.x - away * reach, y: low },
      { x: box.x, y: below },
      // A head-slot plate may sit here unless the map says where plates are.
      ...(frame.drawn
        ? [
            { x: box.x, y: above },
            // A wide nameplate can leave a free corner next to the model.
            { x: box.x + away * reach, y: below },
            { x: box.x + away * reach, y: above },
            { x: box.x - away * reach, y: below },
            { x: box.x - away * reach, y: above },
            // At an edge the nominal gap may push the badge off the map.
            // Try the visible space beside the figure, subject to the same
            // model, label and control collision checks as every other spot.
            ...[away, -away].flatMap((direction) => {
              if (!frame.viewport) return [];
              const side = box.x + direction * reach;
              const inset = halfWidth + LABEL_VIEWPORT_INSET_PX * unit;
              const x = Math.min(
                frame.viewport.x + frame.viewport.width - inset,
                Math.max(frame.viewport.x + inset, side),
              );
              return [
                y,
                low,
                above,
                below,
                above - halfHeight * 2,
                below + halfHeight * 2,
              ].map((level) => ({ x, y: level }));
            }),
          ]
        : []),
    ];
    const badge = spots
      .map(
        (centre): IDemoLossBadge => ({
          unitId: loss.token.unitId,
          label,
          centre,
          halfWidth,
          halfHeight,
          font: FONT_PX * unit,
          corner: CORNER_PX * unit,
        }),
      )
      .find((candidate) => {
        const rect = badgeRect(candidate);
        if (
          frame.viewport &&
          !rectInside(rect, frame.viewport, LABEL_VIEWPORT_INSET_PX * unit)
        )
          return false;
        return !avoid.some((r) => rectsIntersect(rect, r));
      });
    if (!badge) continue;
    placed.push(badgeRect(badge));
    badges.push(badge);
  }
  return badges;
}
