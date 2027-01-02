/** Renderer-agnostic shapes of the land past the edge: the line on the outer
 * sides of the last playable hexes, and the blocks that stand for the land.
 */
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { tabletopDirectionForEdge } from '../tabletop/TabletopTile.model';
import {
  hexToWorld,
  LEVEL_HEIGHT,
  renderedTop,
  type IBoard3D,
} from './boardGeometry';

/** Clear of the ground, below the movement tint and the routes. */
const LINE_LIFT = 0.01;
/** Rings that keep a block for each hex. */
const NEAR_RINGS = 6;
/** Beyond them one block, this many times as wide, stands for its hexes. */
const FAR_SIZE = 3;

/** Segments (two xyz points each) along every side that ends the board. Where
 * two sides meet at different heights an upright piece joins them. */
export function edgeLine(board: IBoard3D): readonly number[] {
  const segments: number[] = [];
  const corners = new Map<string, readonly number[]>();
  const meet = (at: readonly [number, number, number]) => {
    const key = `${Math.round(at[0] * 100)},${Math.round(at[2] * 100)}`;
    const other = corners.get(key);
    if (!other) corners.set(key, at);
    else if (Math.abs(other[1] - at[1]) > 1e-6) segments.push(...other, ...at);
  };
  for (const hex of board.hexes) {
    const around = hexNeighbors(hex.coordinate);
    const y = renderedTop(hex) + LINE_LIFT;
    const corner = (k: number): [number, number, number] => [
      hex.world.x + Math.cos((Math.PI / 3) * k),
      y,
      hex.world.z + Math.sin((Math.PI / 3) * k),
    ];
    for (let edge = 0; edge < 6; edge++) {
      const next = around[tabletopDirectionForEdge(edge)];
      if (board.byKey.has(coordToKey(next))) continue;
      const from = corner(edge);
      const to = corner(edge + 1);
      segments.push(...from, ...to);
      meet(from);
      meet(to);
    }
  }
  return segments;
}

export interface ILandBlock {
  readonly x: number;
  readonly z: number;
  readonly top: number;
  /** Width in hexes. */
  readonly size: number;
  readonly water: boolean;
}

/** A block for each hex near the edge, and fewer, wider ones further out. */
export function landBlocks(land: IBoard3D): readonly ILandBlock[] {
  const blocks: ILandBlock[] = [];
  const far = new Map<string, ILandBlock & { lowest: number }>();
  land.beyond.cells.forEach(({ ring }, i) => {
    const hex = land.hexes[i];
    const top = renderedTop(hex);
    if (ring <= NEAR_RINGS) {
      blocks.push({ ...hex.world, top, size: 1, water: hex.surface.water });
      if (ring < NEAR_RINGS) return;
    }
    const centre = nearestFar(hex.coordinate);
    const key = coordToKey(centre);
    const known = far.get(key);
    const lowest = Math.min(known?.lowest ?? top, top);
    far.set(key, {
      ...hexToWorld(centre),
      size: FAR_SIZE,
      lowest,
      // Just below its hexes, so that it never covers a near one.
      top: lowest - 0.02,
      water: hex.surface.water,
    });
  });
  return [...blocks, ...far.values()];
}

/** The middle of the wide block that holds a hex. */
function nearestFar({ q, r }: { q: number; r: number }) {
  const fq = q / FAR_SIZE;
  const fr = r / FAR_SIZE;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(-fq - fr);
  const dq = Math.abs(rq - fq);
  const dr = Math.abs(rr - fr);
  const ds = Math.abs(rs + fq + fr);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq * FAR_SIZE, r: rr * FAR_SIZE };
}

/** Blocks reach this far down, below the lowest of them. */
export const landFloor = (land: IBoard3D): number => land.floorY - LEVEL_HEIGHT;
