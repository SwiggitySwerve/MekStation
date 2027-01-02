/**
 * The waypoint tip and its price share one screen-space footprint with the
 * unit-name layout. Each is projected from the last leg, never from the raw
 * axial heading, so a camera turn also turns the free side of the route.
 */
import type { Facing, ILocomotionLeg } from '@/types/gameplay';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import {
  legMpCostForMode,
  movementLegPath,
  turnMpCostForMode,
} from '@/lib/battle-session/planning/movementIntent.composition';
import { MovementType } from '@/types/gameplay';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import type {
  IOverlayPoint,
  ITabletopOverlayProjection,
} from '../HexMapDisplay/Overlays.tabletopAnchor';
import type { ILabelRect } from '../tabletop/labelTypes';

import { overlayMidpoint } from '../HexMapDisplay/Overlays.tabletopAnchor';
import { shownFacing } from '../HexMapDisplay/projection';
import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import { backwardLabel, movementTypeLabel } from '../movementTypeLabels';
import { liftClear, rectsOverlap } from '../tabletop/labelReserve';
import {
  ARROW_OUTLINE_WIDTH,
  movementArrowScale,
} from '../turnSequence/movementTraceModel';

export interface IWaypointRouteTotal {
  readonly mode: MovementType;
  readonly mp: number;
  readonly facing?: Facing;
  /** The board, which says what the facing is called. */
  readonly board?: IBoardSize;
  /** Every leg is walked backwards. */
  readonly backward?: boolean;
  /** What the landing check after a jump may cost, on top of the route. */
  readonly landingMp?: number;
  /** The part of the total that an earlier move of this turn used. */
  readonly used?: IMovementUsed;
}

/** Movement an earlier move of this turn used, and which move it was. */
export interface IMovementUsed {
  readonly mp: number;
  readonly by: string;
}

/** "Run total 3 MP"; Jump is priced as one "Jump route". */
function routePrice(total: IWaypointRouteTotal): string {
  const name =
    total.mode === MovementType.Jump
      ? 'Jump route'
      : `${(total.backward ? backwardLabel : movementTypeLabel)(total.mode)} total`;
  return `${name} ${total.mp} MP`;
}

export function waypointRouteTotalLabel(total: IWaypointRouteTotal): string {
  return [
    routePrice(total),
    total.landingMp && `Landing ${total.landingMp} MP`,
    total.used && `${total.used.mp} Used`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function waypointRouteDescription(total: IWaypointRouteTotal): string {
  const label = [
    routePrice(total),
    total.landingMp && `Landing costs ${total.landingMp} MP`,
    total.used && movementUsedSentence(total.used),
  ]
    .filter(Boolean)
    .join('. ');
  return total.facing === undefined
    ? label
    : `${label}, facing ${getFacingName(shownFacing(total.facing, total.board))}`;
}

export const movementUsedSentence = ({ mp, by }: IMovementUsed): string =>
  `${mp} MP of it went to ${by}`;

export const LAST_WAYPOINT_RADIUS = 11;
const COST_CHIP_MIN_ZOOM = 0.75;

export interface IWaypointPath {
  readonly legs: readonly ILocomotionLeg[];
  readonly zoom: number;
  readonly routeTotal?: IWaypointRouteTotal;
  readonly totalInSummary?: boolean;
}

export function showTipBadge({
  legs,
  zoom,
  routeTotal,
  totalInSummary,
}: IWaypointPath): boolean {
  return (
    !!legs.length &&
    // The summary does not say that a route is walked backwards, what a landing
    // costs or what an earlier move used.
    !(
      totalInSummary &&
      routeTotal?.facing != null &&
      !routeTotal.backward &&
      !routeTotal.landingMp &&
      !routeTotal.used
    ) &&
    (!!routeTotal || (legs.length === 1 && zoom >= COST_CHIP_MIN_ZOOM))
  );
}

export function showLegPrices({ legs, zoom }: IWaypointPath): boolean {
  return legs.length > 1 && zoom >= COST_CHIP_MIN_ZOOM;
}

function legPrice(mp: number): string {
  return `Leg ${mp} MP`;
}

interface ILegPriceChip {
  readonly mp: number;
  readonly anchor: IOverlayPoint;
  readonly label: string;
  readonly rect: ILabelRect;
}

interface IPivotPrice {
  readonly label: string;
  readonly baseline: number;
  readonly fontSize: number;
  readonly rect: ILabelRect;
}

/** The same local bounds drive the SVG and its projected label exclusions. */
export function legPriceChip(
  leg: ILocomotionLeg,
  center: ITabletopOverlayProjection['center'],
  mode?: MovementType,
): ILegPriceChip {
  const mp = legMpCostForMode(leg, mode);
  const label = legPrice(mp);
  const width = Math.max(30, label.length * 7);
  return {
    mp,
    anchor: overlayMidpoint(center(leg.from.hex), center(leg.to.hex)),
    label,
    rect: { x: -width / 2, y: -10, width, height: 18 },
  };
}

export function pivotPrice(
  leg: ILocomotionLeg,
  mode?: MovementType,
): IPivotPrice | undefined {
  const mp = turnMpCostForMode(leg.to.facingChange, mode);
  if (!mp || mp <= 0) return undefined;
  const label = `↻ ${mp} MP`;
  const baseline = -16;
  const fontSize = 11;
  const width = label.length * 7;
  return {
    label,
    baseline,
    fontSize,
    rect: {
      x: -width / 2,
      y: baseline - fontSize,
      width,
      height: fontSize + 3,
    },
  };
}

const PRICE_GAP = 3;
const NO_SHIFT: IOverlayPoint = { x: 0, y: 0 };

function moved(rect: ILabelRect, by: IOverlayPoint): ILabelRect {
  return { ...rect, x: rect.x + by.x, y: rect.y + by.y };
}

/**
 * The shortest move that takes a price off the prices placed before it,
 * landing on neither a price nor a marker. No move when no price is under it.
 */
function clearShift(
  box: ILabelRect,
  prices: readonly ILabelRect[],
  markers: readonly ILabelRect[],
): IOverlayPoint {
  const free = (at: ILabelRect, taken: readonly ILabelRect[]) =>
    !taken.some((other) => rectsOverlap(at, other));
  if (free(box, prices)) return NO_SHIFT;
  const taken = [...prices, ...markers];
  const length = ({ x, y }: IOverlayPoint) => Math.abs(x) + Math.abs(y);
  return taken
    .flatMap((other) => [
      { x: 0, y: other.y + other.height + PRICE_GAP - box.y },
      { x: 0, y: other.y - PRICE_GAP - box.y - box.height },
      { x: other.x + other.width + PRICE_GAP - box.x, y: 0 },
      { x: other.x - PRICE_GAP - box.x - box.width, y: 0 },
    ])
    .filter((shift) => free(moved(box, shift), taken))
    .sort((a, b) => length(a) - length(b))[0];
}

/**
 * How far each leg's turn price and cost chip move from their usual spots so
 * that no two prices of the route lie on each other. Legs are placed in route
 * order, so adding a leg moves no earlier price.
 */
export function routePriceShifts(
  path: IWaypointPath,
  screen: ITabletopOverlayProjection['screen'],
): { readonly pivot: IOverlayPoint; readonly chip: IOverlayPoint }[] {
  const mode = path.routeTotal?.mode;
  const prices: ILabelRect[] = [];
  const markers: ILabelRect[] = [];
  const place = (at: IOverlayPoint, rect: ILabelRect) => {
    const box = moved(rect, at);
    const shift = clearShift(box, prices, markers);
    prices.push(moved(box, shift));
    return shift;
  };
  return path.legs.map((leg) => {
    const at = screen(leg.to.hex);
    const size = 2 * LAST_WAYPOINT_RADIUS;
    markers.push(
      moved({ x: -size / 2, y: -size / 2, width: size, height: size }, at),
    );
    const turn = pivotPrice(leg, mode);
    const pivot = turn ? place(at, turn.rect) : NO_SHIFT;
    if (!showLegPrices(path)) return { pivot, chip: NO_SHIFT };
    const cost = legPriceChip(leg, screen, mode);
    return { pivot, chip: place(cost.anchor, cost.rect) };
  });
}

/**
 * Follow the same routed hexes and outline as GroundArrow. Subdivide only
 * oblique segments so a diagonal doesn't reserve the rest of its hex.
 */
function routeKeepouts(
  path: IWaypointPath,
  projection: ITabletopOverlayProjection,
  scale: number,
): ILabelRect[] {
  const boxes: ILabelRect[] = [];
  const hexes = movementLegPath(path.legs[0].from.hex, path.legs);
  const radius = (ARROW_OUTLINE_WIDTH / 2) * movementArrowScale(scale);
  let from = projection.screen(hexes[0]);
  for (const hex of hexes.slice(1)) {
    const to = projection.screen(hex);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const count = Math.max(
      1,
      Math.ceil(Math.min(Math.abs(dx), Math.abs(dy)) / radius),
    );
    const stepX = dx / count;
    const stepY = dy / count;
    for (let i = 0; i < count; i++) {
      boxes.push({
        x: (from.x + i * stepX + Math.min(0, stepX) - radius) * scale,
        y: (from.y + i * stepY + Math.min(0, stepY) - radius) * scale,
        width: (Math.abs(stepX) + 2 * radius) * scale,
        height: (Math.abs(stepY) + 2 * radius) * scale,
      });
    }
    from = to;
  }
  return boxes;
}

export function waypointKeepouts(
  path: IWaypointPath | undefined,
  projection: ITabletopOverlayProjection | null,
  scale: number,
): ILabelRect[] | undefined {
  if (!path || !projection || !path.legs.length) return undefined;
  const boxes = routeKeepouts(path, projection, scale);
  const reserve = (at: IOverlayPoint, rect: ILabelRect) => {
    boxes.push({
      x: (at.x + rect.x) * scale,
      y: (at.y + rect.y) * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    });
  };
  const shifts = routePriceShifts(path, projection.screen);
  for (const [index, leg] of path.legs.entries()) {
    const at = projection.screen(leg.to.hex);
    const radius = LAST_WAYPOINT_RADIUS * scale + 2;
    boxes.push({
      x: at.x * scale - radius,
      y: at.y * scale - radius,
      width: 2 * radius,
      height: 2 * radius,
    });
    const pivot = pivotPrice(leg, path.routeTotal?.mode);
    if (pivot) reserve(at, moved(pivot.rect, shifts[index].pivot));
    if (showLegPrices(path)) {
      const chip = legPriceChip(leg, projection.screen, path.routeTotal?.mode);
      reserve(chip.anchor, moved(chip.rect, shifts[index].chip));
    }
  }
  return boxes;
}

export interface IWaypointBadge {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly font: number;
  readonly headingWidth: number;
  readonly offset: IOverlayPoint;
  readonly rect: ILabelRect;
}

export function waypointBadge(
  leg: ILocomotionLeg,
  total: IWaypointRouteTotal | undefined,
  projection: ITabletopOverlayProjection | null,
  scale: number,
  viewport?: ILabelRect | null,
  obstacles: readonly ILabelRect[] = [],
): IWaypointBadge {
  const screen = projection?.screen ?? hexToPixel;
  const from = screen(leg.from.hex);
  const to = screen(leg.to.hex);
  const label = total ? waypointRouteTotalLabel(total) : legPrice(leg.mpCost);
  const unit = 1 / (scale > 0 ? scale : 1);
  const font = 12 * unit;
  const headingWidth = total?.facing === undefined ? 0 : 18 * unit;
  const width = (label.length * 7 + 14) * unit + headingWidth;
  const height = 20 * unit;
  const gap = LAST_WAYPOINT_RADIUS + 6 * unit;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const left = dx < 0 ? -1 : 1;
  const up = dy < 0 ? -1 : 1;
  const reach = width / 2 + gap;
  const rise = height / 2 + gap;
  // Carry an oblique approach out past the tip. Keep the full price in
  // the viewport even when the last visible hex touches its edge.
  const vertical = {
    x: dy === 0 ? 0 : left * Math.min(reach, rise * Math.abs(dx / dy)),
    y: up * rise,
  };
  const horizontal = { x: left * reach, y: 0 };
  const options =
    Math.abs(dx) * rise > Math.abs(dy) * reach
      ? [horizontal, vertical]
      : [vertical, horizontal];
  options.push({ x: vertical.x, y: -vertical.y }, { x: -horizontal.x, y: 0 });
  const fits = (point: IOverlayPoint) =>
    !viewport ||
    (to.x + point.x - width / 2 >= viewport.x &&
      to.x + point.x + width / 2 <= viewport.x + viewport.width &&
      to.y + point.y - height / 2 >= viewport.y &&
      to.y + point.y + height / 2 <= viewport.y + viewport.height);
  const screenRect = (point: IOverlayPoint): ILabelRect => ({
    x: (to.x + point.x - width / 2) / unit,
    y: (to.y + point.y - height / 2) / unit,
    width: width / unit,
    height: height / unit,
  });
  // Keep the price next to its marker. Try both forward positions before
  // lifting a price onto a neighbouring tile, then try the opposite sides.
  const clearSlot = (slots: readonly IOverlayPoint[]) => {
    const visible = slots.filter(fits);
    const clear = visible.find((point) => {
      const box = screenRect(point);
      return !obstacles.some((other) => rectsOverlap(box, other));
    });
    if (clear) return clear;
    for (const point of visible) {
      if (point.y > 0) continue;
      const box = screenRect(point);
      const lifted = liftClear(box, obstacles);
      if (!lifted) continue;
      const candidate = { x: point.x, y: point.y + (lifted.y - box.y) * unit };
      if (fits(candidate)) return candidate;
    }
    return undefined;
  };
  const offset =
    clearSlot(options.slice(0, 2)) ??
    clearSlot(options.slice(2)) ??
    options.find(fits) ??
    options[0];
  const rect = screenRect(offset);
  return { label, width, height, font, headingWidth, offset, rect };
}
