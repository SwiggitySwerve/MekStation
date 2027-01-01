import type { IMovementBandCell } from '@/lib/battle-session/planning/movementBands';
/**
 * Placement of the +N evasion marks on the movement band thresholds. Each
 * mark looks for a spot along a threshold side it labels that leaves every
 * compact cost chip readable, comparing both in the screen-upright frame
 * the chips are drawn in.
 */
import type {
  IHexCoordinate,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { ViewBox } from '../HexMapDisplay/useMapInteraction.camera';

import { compactMovementChip } from '../HexMapDisplay/HexCell.compactMovementChip';
import { projectMapPoint } from '../HexMapDisplay/projection';
import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import {
  ARROW_OUTLINE_WIDTH,
  movementArrowScale,
  type IMovementTrace,
} from './movementTraceModel';

type Point = { readonly x: number; readonly y: number };
interface IBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface IMovementBandMark {
  /** The outer cell whose evasion the mark names. */
  readonly key: string;
  readonly evasion: number;
  /** World position before the tabletop transform. */
  readonly at: Point;
}

export interface IMarkView {
  readonly viewport?: ViewBox | null;
  readonly traces?: readonly Pick<IMovementTrace, 'path'>[];
  readonly center: (hex: IHexCoordinate) => Point;
  /** Absent on a flat board that is not turned: world and screen axes agree. */
  readonly rotationStep?: MapIsometricRotationStep;
  /** The step turns a flat board: nothing is foreshortened or raised. */
  readonly flat?: boolean;
  readonly occupied: ReadonlySet<string>;
  readonly scale: number;
  /** Badge size in the upright frame (world units). */
  readonly markSize: (evasion: number) => {
    readonly width: number;
    readonly height: number;
  };
}

/** The original spot first: slightly inside the outer cell, mid side. */
const NUDGES = [0.3, 0.15, 0, 0.45, -0.15].map((n) => n * HEX_SIZE);
// On a clipped band the only clear position may be at the end of the
// segment. Stay just inside it so the mark still names the adjacent hex.
const ALONG = [0.5, 0.35, 0.65, 0.22, 0.78, 0.1, 0.9, 0.01, 0.99];

/** The two corners of `hex` shared with `neighbor`, on `hex`'s own surface. */
export function sharedSide(
  hex: IHexCoordinate,
  neighbor: IHexCoordinate,
  center: Point,
  inset: number,
): readonly [Point, Point] {
  const a = hexToPixel(hex);
  const b = hexToPixel(neighbor);
  const toward = Math.atan2(b.y - a.y, b.x - a.x);
  const corner = (turn: number): Point => ({
    x: center.x + HEX_SIZE * inset * Math.cos(toward + turn),
    y: center.y + HEX_SIZE * inset * Math.sin(toward + turn),
  });
  return [corner(-Math.PI / 6), corner(Math.PI / 6)];
}

const overlap = (a: IBox, b: IBox) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
  Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * One mark per evasion value on a threshold that leads to it, at the first
 * candidate clear of every cost chip and earlier mark, else the least
 * covered one. Values no drawn threshold leads to are labelled at a cell.
 */
export function placeThresholdMarks(
  cells: readonly IMovementBandCell[],
  view: IMarkView,
): readonly IMovementBandMark[] {
  const upright = (p: Point): Point =>
    view.rotationStep === undefined
      ? p
      : projectMapPoint(
          p,
          view.flat ? 'topDown' : 'tabletop',
          view.rotationStep,
        );
  // Use the chip the cell draws, including wider double-digit costs.
  const chips: IBox[] = [];
  for (const cell of cells) {
    if (!cell.movement) continue;
    const chip = compactMovementChip(cell.movement, 0, 0, {
      scale: view.scale,
      occupied: view.occupied,
      ...(view.rotationStep === undefined || view.flat
        ? {}
        : { rotationStep: view.rotationStep }),
    });
    if (!chip) continue;
    const at = upright(view.center(cell.hex));
    chips.push({
      x0: at.x + chip.rect.x,
      y0: at.y + chip.rect.y,
      x1: at.x + chip.rect.x + chip.rect.width,
      y1: at.y + chip.rect.y + chip.rect.height,
    });
  }
  const boxAt = (p: Point, evasion: number): IBox => {
    const { width, height } = view.markSize(evasion);
    const at = upright(p);
    return {
      x0: at.x - width / 2,
      y0: at.y - height / 2,
      x1: at.x + width / 2,
      y1: at.y + height / 2,
    };
  };

  const byKey = new Map(cells.map((cell) => [coordToKey(cell.hex), cell]));
  const ordered = [...cells].sort(
    (a, b) => a.hex.r - b.hex.r || a.hex.q - b.hex.q,
  );
  const candidates = new Map<number, IMovementBandMark[]>();
  const outerKeys = new Set<string>();
  const openBands = new Set<number>();
  for (const cell of ordered) {
    for (const edge of cell.edges) {
      if (edge.kind !== 'evasion') continue;
      const key = coordToKey(edge.neighbor);
      const outer = byKey.get(key);
      if (!outer || outer.evasion <= 0) continue;
      outerKeys.add(key);
      // The inside of a closed contour has no exposed neighbours. Keep
      // those marks between bands, even if the outer ring has a free rim.
      if (
        !openBands.has(outer.evasion) &&
        hexNeighbors(cell.hex).some((n) => !byKey.has(coordToKey(n)))
      )
        openBands.add(outer.evasion);
      const [p, q] = sharedSide(
        cell.hex,
        edge.neighbor,
        view.center(cell.hex),
        1,
      );
      const to = view.center(edge.neighbor);
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const length = Math.hypot(to.x - mid.x, to.y - mid.y) || 1;
      const list = candidates.get(outer.evasion) ?? [];
      for (const t of ALONG)
        for (const nudge of NUDGES)
          list.push({
            key,
            evasion: outer.evasion,
            at: {
              x: p.x + (q.x - p.x) * t + ((to.x - mid.x) * nudge) / length,
              y: p.y + (q.y - p.y) * t + ((to.y - mid.y) * nudge) / length,
            },
          });
      candidates.set(outer.evasion, list);
    }
  }
  for (const cell of ordered) {
    if (cell.evasion > 0 && !candidates.has(cell.evasion)) {
      outerKeys.add(coordToKey(cell.hex));
      candidates.set(cell.evasion, [
        {
          key: coordToKey(cell.hex),
          evasion: cell.evasion,
          at: view.center(cell.hex),
        },
      ]);
    }
  }

  // At a clipped threshold the end may have no space between chip rows.
  // Try the exposed rim of that bracket, starting at the back of the board.
  const rimCells = ordered
    .map((cell) => {
      const center = view.center(cell.hex);
      return { cell, center, depth: upright(center).y };
    })
    .sort((a, b) => a.depth - b.depth);
  for (const { cell, center } of rimCells) {
    const list = candidates.get(cell.evasion);
    if (!list) continue;
    const key = coordToKey(cell.hex);
    const open = openBands.has(cell.evasion);
    if (!outerKeys.has(key) && !open) continue;
    for (const neighbor of hexNeighbors(cell.hex)) {
      const neighborKey = coordToKey(neighbor);
      if (byKey.has(neighborKey) || view.occupied.has(neighborKey)) continue;
      const [p, q] = sharedSide(cell.hex, neighbor, center, 0.99);
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      list.push({ key, evasion: cell.evasion, at: mid });
      if (open) {
        // Follow the edge, sliding along it when the viewport clips one
        // end. Stay within one badge height of the edge.
        const reach = Math.min(
          0.7,
          view.markSize(cell.evasion).height /
            Math.hypot(mid.x - center.x, mid.y - center.y),
        );
        for (const shift of [0, -0.25, 0.25]) {
          list.push({
            key,
            evasion: cell.evasion,
            at: {
              x: mid.x + (mid.x - center.x) * reach + (p.x - q.x) * shift,
              y: mid.y + (mid.y - center.y) * reach + (p.y - q.y) * shift,
            },
          });
        }
      }
    }
  }

  // Reserve each visible leg, including its outline, before choosing which
  // side of a threshold to label. These traces are already viewer-filtered.
  const radius = (ARROW_OUTLINE_WIDTH * movementArrowScale(view.scale)) / 2;
  const routes: IBox[] = [];
  for (const { path } of view.traces ?? []) {
    for (let i = 1; i < path.length; i++) {
      const a = upright(view.center(path[i - 1]));
      const b = upright(view.center(path[i]));
      routes.push({
        x0: Math.min(a.x, b.x) - radius,
        y0: Math.min(a.y, b.y) - radius,
        x1: Math.max(a.x, b.x) + radius,
        y1: Math.max(a.y, b.y) + radius,
      });
    }
  }

  const { viewport } = view;
  const inset = 16 / view.scale;
  const placed: IBox[] = [];
  const marks: IMovementBandMark[] = [];
  for (const evasion of [...candidates.keys()].sort((a, b) => a - b)) {
    const gap = (openBands.has(evasion) ? 9 : 2) / view.scale;
    let best: IMovementBandMark | null = null;
    let bestBox: IBox | null = null;
    let bestCover = Number.POSITIVE_INFINITY;
    let bestCrowding = Number.POSITIVE_INFINITY;
    for (const candidate of candidates.get(evasion)!) {
      const box = boxAt(candidate.at, evasion);
      const padded = {
        x0: box.x0 - gap,
        x1: box.x1 + gap,
        y0: box.y0 - gap,
        y1: box.y1 + gap,
      };
      let cover = 0;
      for (const other of chips) cover += overlap(box, other);
      for (const other of placed) cover += overlap(box, other);
      if (cover > bestCover) continue;
      // Prefer breathing room, but never trade a clear cost for a wider gap.
      let crowding = 0;
      if (viewport) {
        const overflow = Math.max(
          0,
          viewport.x + inset - box.x0,
          viewport.y + inset - box.y0,
          box.x1 - viewport.x - viewport.width + inset,
          box.y1 - viewport.y - viewport.height + inset,
        );
        crowding += overflow * (box.x1 - box.x0);
      }
      for (const other of chips) crowding += overlap(padded, other);
      for (const other of placed) crowding += overlap(padded, other);
      for (const other of routes) crowding += overlap(padded, other);
      if (cover < bestCover || crowding < bestCrowding) {
        best = candidate;
        bestBox = box;
        bestCover = cover;
        bestCrowding = crowding;
        if (cover === 0 && crowding === 0) break;
      }
    }
    marks.push(best!);
    placed.push(bestBox!);
  }
  return marks;
}
