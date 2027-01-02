/**
 * Tabletop Tile Model
 *
 * Pure presentation geometry for one raised hex on the tabletop board:
 * which side faces the camera, how far each exposed wall drops to the
 * lower neighbour or the board plinth, where the fine strata joints sit,
 * and where raised edges cast shadows. Wall details use a seed derived
 * from the coordinate.
 *
 * Local space is the flat-top axial hex centred on 0,0 with radius
 * HEX_SIZE (the same space as `hexPath`). Wall points are screen-aligned
 * world units around the tile's lifted centre (the `projection.upright`
 * space), produced by the caller's projector.
 */

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

export interface ITabletopPoint {
  readonly x: number;
  readonly y: number;
}

/** Ground point in tile-local space → screen-aligned point (no lift). */
export type TabletopProjectPoint = (x: number, y: number) => ITabletopPoint;

export type TabletopWallKind = 'step' | 'rim';

/** Screen orientation of a visible face: right, front or left. */
export type TabletopWallFacing = 0 | 1 | 2;

export interface ITabletopWall {
  /** Local edge index: between hex vertices `edge` and `edge + 1`. */
  readonly edge: number;
  /** `hexNeighbors` index of the neighbour across the edge. */
  readonly direction: number;
  readonly kind: TabletopWallKind;
  readonly facing: TabletopWallFacing;
  /** Screen drop in world units from the top edge to the wall foot. */
  readonly drop: number;
  /** Top-left, top-right, foot-right, foot-left in upright space. */
  readonly points: readonly [
    ITabletopPoint,
    ITabletopPoint,
    ITabletopPoint,
    ITabletopPoint,
  ];
}

/** Extra plinth below the lowest on-board top, so level ground has a rim. */
export const TABLETOP_PLINTH_DEPTH = 9;

/** Walls thinner than this are rounding noise between equal levels. */
const MIN_WALL_DROP = 0.05;

/** Local vertex `i` of the flat-top hex (wraps modulo 6). */
export function tabletopHexVertex(index: number): ITabletopPoint {
  const angle = (Math.PI / 3) * (((index % 6) + 6) % 6);
  return { x: HEX_SIZE * Math.cos(angle), y: HEX_SIZE * Math.sin(angle) };
}

/**
 * The `hexNeighbors` direction a local edge faces. Neighbour N (index 0)
 * lies at 270° on screen, so its edge is the one whose outward normal is
 * 270°: edge 4. Each later direction turns 60° clockwise.
 */
export function tabletopDirectionForEdge(edge: number): number {
  return (((edge + 2) % 6) + 6) % 6;
}

/** Where an edge lies on the screen, clockwise from the lower right; half an edge
 * further round where the hex stands on a point. */
function screenEdgeIndex(edge: number, rotationStep: number): number {
  return (((edge + rotationStep) % 6) + 6) % 6;
}

/**
 * Whether an edge's outward normal points down the screen after the
 * camera turns `rotationStep` × 60°. Three edges qualify, or two where the hex
 * stands on a point and its sides are seen edge on.
 */
export function isTabletopEdgeVisible(
  edge: number,
  rotationStep: number,
): boolean {
  return screenEdgeIndex(edge, rotationStep) <= 2;
}

/** The two walls of a hex on its point face right and left: none faces front. */
function wallFacing(edge: number, rotationStep: number): TabletopWallFacing {
  const screen = screenEdgeIndex(edge, rotationStep);
  return (
    Number.isInteger(screen) ? screen : screen < 1 ? 0 : 2
  ) as TabletopWallFacing;
}

/** Whether an edge turns to the light, which comes from the upper left. */
const turnsToLight = (screen: number): boolean => Math.abs(screen - 3.5) < 1.5;

export interface ITabletopWallInput {
  readonly hex: IHexCoordinate;
  readonly rotationStep: number;
  readonly project: TabletopProjectPoint;
  /** Signed screen rise of a hex (projection.lift). */
  readonly liftOf: (hex: IHexCoordinate) => number;
  /** Playable-board membership; omitted means every neighbour is on board. */
  readonly contains?: (hex: IHexCoordinate) => boolean;
  /** Plinth drop used for faces at the real board edge. */
  readonly rimDrop: number;
}

function wallPoints(
  edge: number,
  drop: number,
  project: TabletopProjectPoint,
): ITabletopWall['points'] {
  const start = tabletopHexVertex(edge);
  const end = tabletopHexVertex(edge + 1);
  const a = project(start.x, start.y);
  const b = project(end.x, end.y);
  return [a, b, { x: b.x, y: b.y + drop }, { x: a.x, y: a.y + drop }];
}

/**
 * Exposed side walls of one tile, ordered by edge. Only camera-facing
 * edges qualify; a wall drops to a strictly lower on-board neighbour or,
 * at the real board edge, to the shared plinth floor.
 */
export function buildTabletopWalls({
  hex,
  rotationStep,
  project,
  liftOf,
  contains,
  rimDrop,
}: ITabletopWallInput): readonly ITabletopWall[] {
  const neighbours = hexNeighbors(hex);
  const ownLift = liftOf(hex);
  const walls: ITabletopWall[] = [];
  for (let edge = 0; edge < 6; edge++) {
    if (!isTabletopEdgeVisible(edge, rotationStep)) continue;
    const direction = tabletopDirectionForEdge(edge);
    const neighbour = neighbours[direction];
    const offBoard = contains !== undefined && !contains(neighbour);
    const kind: TabletopWallKind = offBoard ? 'rim' : 'step';
    const drop = offBoard ? rimDrop : ownLift - liftOf(neighbour);
    if (drop <= MIN_WALL_DROP) continue;
    walls.push({
      edge,
      direction,
      kind,
      facing: wallFacing(edge, rotationStep),
      drop,
      points: wallPoints(edge, drop, project),
    });
  }
  return walls;
}

/** Edges (any side) whose neighbour lies outside the playable board. */
export function tabletopRimEdges(
  hex: IHexCoordinate,
  contains?: (hex: IHexCoordinate) => boolean,
): readonly number[] {
  if (!contains) return [];
  const neighbours = hexNeighbors(hex);
  const edges: number[] = [];
  for (let edge = 0; edge < 6; edge++) {
    if (!contains(neighbours[tabletopDirectionForEdge(edge)])) edges.push(edge);
  }
  return edges;
}

/**
 * Lowest top on the board (never above level 0, since missing cells are
 * level 0). The plinth hangs a fixed depth below it so every rim wall
 * reaches the same floor line.
 */
export function tabletopBoardFloorLift(
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
  liftOf: (hex: IHexCoordinate) => number,
  contains?: (hex: IHexCoordinate) => boolean,
): number {
  let floor = 0;
  terrainLookup.forEach((terrain) => {
    if (contains && !contains(terrain.coordinate)) return;
    floor = Math.min(floor, liftOf(terrain.coordinate));
  });
  return floor;
}

function seededFraction(hex: IHexCoordinate, salt: number): number {
  const hash =
    Math.imul(hex.q + 31 * salt, 73856093) ^
    Math.imul(hex.r - 17 * salt, 19349663) ^
    Math.imul(salt + 7, 83492791);
  return (Math.abs(hash) % 1000) / 1000;
}

function lerpPoint(
  a: ITabletopPoint,
  b: ITabletopPoint,
  t: number,
): ITabletopPoint {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function fixed(value: number): string {
  return (Math.round(value * 100) / 100).toString();
}

/**
 * Fine strata of one wall as a single path: a level joint at every whole
 * level below the lip, and one short vertical joint per band laid in a
 * seeded running bond so neighbouring walls never repeat exactly.
 */
export function tabletopWallDetailPath(
  wall: ITabletopWall,
  levelHeight: number,
  hex: IHexCoordinate,
): string {
  const [a, b] = wall.points;
  const band = wall.kind === 'rim' ? Math.max(levelHeight, 4) : levelHeight;
  const safeBand = band > 0.5 ? band : wall.drop;
  const bandCount = Math.max(1, Math.round(wall.drop / safeBand));
  const bandHeight = wall.drop / bandCount;
  const parts: string[] = [];
  for (let level = 1; level < bandCount; level++) {
    const y = level * bandHeight;
    parts.push(
      `M${fixed(a.x)},${fixed(a.y + y)}L${fixed(b.x)},${fixed(b.y + y)}`,
    );
  }
  const offset = seededFraction(hex, wall.edge + 1);
  for (let level = 0; level < bandCount; level++) {
    const t = 0.22 + ((offset + level * 0.5) % 1) * 0.56;
    const top = lerpPoint(a, b, t);
    const y0 = top.y + level * bandHeight + bandHeight * 0.18;
    const y1 = top.y + (level + 1) * bandHeight - bandHeight * 0.18;
    parts.push(`M${fixed(top.x)},${fixed(y0)}V${fixed(y1)}`);
  }
  return parts.join('');
}

/** Polygon path for a list of points. */
export function tabletopPolygonPath(points: readonly ITabletopPoint[]): string {
  return `M${points.map((p) => `${fixed(p.x)},${fixed(p.y)}`).join('L')}Z`;
}

/** Local path along the given hex edges (each its own segment). */
export function tabletopEdgesPath(
  edges: readonly number[],
  project?: TabletopProjectPoint,
): string {
  return edges
    .map((edge) => {
      const s = tabletopHexVertex(edge);
      const e = tabletopHexVertex(edge + 1);
      const a = project ? project(s.x, s.y) : s;
      const b = project ? project(e.x, e.y) : e;
      return `M${fixed(a.x)},${fixed(a.y)}L${fixed(b.x)},${fixed(b.y)}`;
    })
    .join('');
}

/** Light catches the up-left lip; down-right edges fall into soft shade. */
export function tabletopLitEdges(rotationStep: number): {
  readonly lit: readonly number[];
  readonly shaded: readonly number[];
} {
  const lit: number[] = [];
  const shaded: number[] = [];
  for (let edge = 0; edge < 6; edge++) {
    const screen = screenEdgeIndex(edge, rotationStep);
    if (turnsToLight(screen)) lit.push(edge);
    else if (turnsToLight((screen + 3) % 6)) shaded.push(edge);
  }
  return { lit, shaded };
}

/** Sunlight picks out a step even when its vertical face points away. */
export function tabletopReliefEdges(
  hex: IHexCoordinate,
  rotationStep: number,
  liftOf: (hex: IHexCoordinate) => number,
  contains?: (hex: IHexCoordinate) => boolean,
): { crest: number[]; contact: number[] } {
  const neighbours = hexNeighbors(hex);
  const own = liftOf(hex);
  const crest: number[] = [];
  const contact: number[] = [];
  for (let edge = 0; edge < 6; edge++) {
    const neighbour = neighbours[tabletopDirectionForEdge(edge)];
    if (contains && !contains(neighbour)) continue;
    const drop = own - liftOf(neighbour);
    if (drop > MIN_WALL_DROP) crest.push(edge);
    if (drop < -MIN_WALL_DROP && !isTabletopEdgeVisible(edge, rotationStep))
      contact.push(edge);
  }
  return { crest, contact };
}

/**
 * Short cast shadows on the receiving ground, in flat tile coordinates.
 * The light comes from screen upper left. Casting toward screen vertex 1
 * makes the north and northwest ledges shade the floor at every heading.
 * Clip to the tile so the next crest and occupied bases remain legible.
 */
export function tabletopCastShadow(
  hex: IHexCoordinate,
  contacts: readonly number[],
  step: number,
  liftOf: (hex: IHexCoordinate) => number,
): string {
  if (!contacts.length) return '';
  const direction = tabletopHexVertex(1 - step);
  const neighbours = hexNeighbors(hex);
  const origin = liftOf(hex);
  return contacts
    .map((edge) => {
      if (!turnsToLight(screenEdgeIndex(edge, step))) return '';
      const delta = liftOf(neighbours[tabletopDirectionForEdge(edge)]) - origin;
      const length = Math.min(15, delta * 1.2) / HEX_SIZE;
      const cast = (point: ITabletopPoint) => ({
        x: point.x + direction.x * length,
        y: point.y + direction.y * length,
      });
      const a = tabletopHexVertex(edge);
      const b = tabletopHexVertex(edge + 1);
      return tabletopPolygonPath([a, b, cast(b), cast(a)]);
    })
    .join('');
}

/** Water edges that meet dry or off-board ground: a pale shore line. */
export function tabletopShoreEdges(
  hex: IHexCoordinate,
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): readonly number[] {
  const neighbours = hexNeighbors(hex);
  const edges: number[] = [];
  for (let edge = 0; edge < 6; edge++) {
    const neighbour = terrainLookup.get(
      coordToKey(neighbours[tabletopDirectionForEdge(edge)]),
    );
    const wet = neighbour?.features.some(
      (feature) => feature.type === TerrainType.Water,
    );
    if (!wet) edges.push(edge);
  }
  return edges;
}
