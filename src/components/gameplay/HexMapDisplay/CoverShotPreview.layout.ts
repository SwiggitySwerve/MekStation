/**
 * Put prices around the same silhouettes and name plates the map drew.
 * All placements are local to one render, in projected CSS pixels.
 */
import { useContext } from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';

import type { ILabelRect } from '../tabletop/labelTypes';
import type {
  IOverlayPoint,
  ITabletopOverlayProjection,
} from './Overlays.tabletopAnchor';

import { liftClear, rectsOverlap } from '../tabletop/labelReserve';
import { rectInside } from '../tabletop/labelSlots';
import {
  useOverlayTabletopProjection,
  useUnitShift,
} from './Overlays.tabletopAnchor';
import { hexToPixel } from './renderHelpers';
import {
  TabletopFootprintsContext,
  useHexStacks,
  useTabletopScale,
} from './TabletopContext';

export const CHIP_HEIGHT = 18;
export const CHIP_GAP = 3;
const BELOW = 22;
const ABOVE = -38;

export function shotReticleRadius(scale: number): number {
  return Math.max(12, Math.min(40, HEX_SIZE * scale));
}

type BadgeKind = 'cover' | 'roll';

/** Stay on the cover hex if possible. The backup positions leave room
 * for a short leader to the actual hex. */
function offsets(kind: BadgeKind, width: number): IOverlayPoint[] {
  const slots =
    kind === 'cover'
      ? [{ x: 0, y: 0 }]
      : [
          { x: 0, y: BELOW },
          { x: 0, y: ABOVE },
        ];
  for (const gap of [14, 25, 38]) {
    const side = width / 2 + gap;
    const y = kind === 'cover' ? 0 : -6;
    slots.push({ x: -side, y }, { x: side, y });
    if (kind === 'cover' || gap > 14)
      slots.push({ x: 0, y: gap + 10 }, { x: 0, y: -gap - 10 });
  }
  return slots;
}

/** Try the closest free gap bounded by nearby labels or HUD controls. A
 * centre or an obstacle edge defines each axis of the closest rectangle.
 * Cap the length of the leader so the association stays unambiguous. */
function nearbyGap(
  anchor: IOverlayPoint,
  width: number,
  obstacles: readonly ILabelRect[],
  viewport?: ILabelRect | null,
  hexRadius = 0,
): ILabelRect | undefined {
  const cx = width / 2,
    cy = CHIP_HEIGHT / 2;
  // At high zoom a heading can extend beyond the fixed sight radius.
  // A split number may use the whole hex to clear it.
  const maxX = cx + Math.max(44, hexRadius);
  const xs = new Set([0]),
    ys = new Set([0]);
  for (const r of obstacles) {
    const left = r.x - anchor.x - cx - CHIP_GAP;
    const right = r.x + r.width - anchor.x + cx + CHIP_GAP;
    const above = r.y - anchor.y - cy - CHIP_GAP;
    const below = r.y + r.height - anchor.y + cy + CHIP_GAP;
    if (Math.abs(left) <= maxX) xs.add(left);
    if (Math.abs(right) <= maxX) xs.add(right);
    if (Math.abs(above) <= 65) ys.add(above);
    if (Math.abs(below) <= 65) ys.add(below);
  }
  let best: ILabelRect | undefined;
  let distance = Infinity;
  for (const x of xs) {
    for (const y of ys) {
      const d = x * x + y * y;
      if (d >= distance || d < 14 ** 2) continue;
      const rect = {
        x: anchor.x + x - cx,
        y: anchor.y + y - cy,
        width,
        height: CHIP_HEIGHT,
      };
      if (viewport && !rectInside(rect, viewport)) continue;
      if (obstacles.some((r) => rectsOverlap(r, rect))) continue;
      best = rect;
      distance = d;
    }
  }
  return best;
}

export function useShotPlacement(occupied: readonly IHexCoordinate[] = []): {
  readonly projection: ITabletopOverlayProjection | null;
  readonly place: (
    hex: IHexCoordinate,
    width: number,
    kind: BadgeKind,
    leadingWidth?: number,
  ) => IOverlayPoint | undefined;
  readonly placeNumber: (
    hex: IHexCoordinate,
    id: string,
    width: number,
  ) => IOverlayPoint | undefined;
} {
  const projection = useOverlayTabletopProjection();
  const scale = useTabletopScale();
  const unitShift = useUnitShift();
  const stacks = useHexStacks();
  const scene = useContext(TabletopFootprintsContext);
  const screen = projection?.screen ?? hexToPixel;
  // In the flat view there are no tabletop plates or measured silhouettes.
  const obstacles =
    scene?.occupied ??
    occupied.map((hex) => {
      const p = screen(hex);
      return {
        x: p.x * scale - 10,
        y: p.y * scale - 16,
        width: 20,
        height: 20,
      };
    });
  const placed: ILabelRect[] = [];
  function place(
    hex: IHexCoordinate,
    width: number,
    kind: BadgeKind,
    leadingWidth = width,
  ) {
    const p = screen(hex);
    const avoid = [...obstacles, ...placed];
    let highSlot: ILabelRect | undefined;
    const anchor = { x: p.x * scale, y: p.y * scale };
    function reserve(rect: ILabelRect) {
      const x = rect.x + width / 2 - anchor.x;
      const y = rect.y + CHIP_HEIGHT / 2 - anchor.y;
      // Judge a combined row by the roll itself. If the extra badges
      // push it away from the sights, let targetRows try separate gaps.
      const rollX = x - (width - leadingWidth) / 2;
      if (
        leadingWidth < width &&
        Math.hypot(rollX, y) >
          Math.max(2.5 * CHIP_HEIGHT, shotReticleRadius(scale) + CHIP_HEIGHT)
      )
        return undefined;
      placed.push(rect);
      return { x, y };
    }
    for (const offset of offsets(kind, width)) {
      const preferred = {
        x: p.x * scale + offset.x - width / 2,
        y: p.y * scale + offset.y - CHIP_HEIGHT / 2,
        width,
        height: CHIP_HEIGHT,
      };
      // Allow the upper reading to move just past a heading disc.
      const rect = offset.y === ABOVE ? liftClear(preferred, avoid) : preferred;
      if (!rect || (scene?.viewport && !rectInside(rect, scene.viewport)))
        continue;
      if (rect === preferred && avoid.some((r) => rectsOverlap(rect, r)))
        continue;
      // A distant roll above another Mech looks like that Mech's price.
      // Prefer a nearby side with a leader, retaining this slot as a fallback.
      if (kind === 'roll' && preferred.y - rect.y > CHIP_HEIGHT) {
        highSlot = rect;
        continue;
      }
      if (kind === 'roll' && Math.abs(offset.x) > width / 2 + 14) {
        const closer = nearbyGap(anchor, width, avoid, scene?.viewport);
        if (closer) {
          const x = closer.x + width / 2 - anchor.x;
          const y = closer.y + CHIP_HEIGHT / 2 - anchor.y;
          if (Math.hypot(x, y) < Math.hypot(offset.x, offset.y)) {
            return reserve(closer);
          }
        }
      }
      return reserve(rect);
    }
    const rect = nearbyGap(anchor, width, avoid, scene?.viewport) ?? highSlot;
    // The complete numbers remain available along the edge of the board.
    if (!rect) return undefined;
    return reserve(rect);
  }
  // The roll and cover have first choice. Keep each number tangent to its
  // own sights, clear of heading arrows, other numbers and the preview.
  function placeNumber(hex: IHexCoordinate, id: string, width: number) {
    const p = screen(hex);
    const shift = unitShift(hex, id);
    const radius = shotReticleRadius(scale);
    const side = radius + width / 2 + 1;
    const avoid = [...obstacles, ...placed];
    // With no measured figure to keep clear of, a number could still stand
    // nearer to another unit of the hex than to its own.
    const others = scene
      ? []
      : stacks
          .flatMap(({ unitIds }) => (unitIds.includes(id) ? unitIds : []))
          .filter((unitId) => unitId !== id)
          .map((unitId) => unitShift(hex, unitId));
    for (const y of [-radius / 4, 0, -radius, radius / 2]) {
      for (const x of [shift.x - side, shift.x + side]) {
        const rect = {
          x: p.x * scale + x - width / 2,
          y: p.y * scale + shift.y + y - 7,
          width,
          height: 14,
        };
        if (scene?.viewport && !rectInside(rect, scene.viewport)) continue;
        const own = Math.hypot(x - shift.x, y);
        if (others.some((at) => Math.hypot(x - at.x, shift.y + y - at.y) < own))
          continue;
        if (avoid.some((r) => rectsOverlap(rect, r))) continue;
        placed.push(rect);
        return { x, y: shift.y + y };
      }
    }
    const gap = nearbyGap(
      { x: p.x * scale + shift.x, y: p.y * scale + shift.y },
      width,
      avoid,
      scene?.viewport,
      HEX_SIZE * scale,
    );
    if (!gap) return undefined;
    placed.push(gap);
    return {
      x: gap.x + width / 2 - p.x * scale,
      y: gap.y + gap.height / 2 - p.y * scale,
    };
  }
  return { projection, place, placeNumber };
}
