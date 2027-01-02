import type {
  Facing,
  IHexCoordinate,
  IHexTerrain,
  ITerrainFeature,
  IUnitToken,
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';
import type { MapEdge } from '@/types/gameplay/GameSessionStatusEvents';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { HEX6_LABELS } from '@/lib/battle-session/facingRules';
import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { getFacingName } from '@/utils/gameplay/unitPosition';
import { viewerKnownTokenPosition } from '@/utils/gameplay/viewerTokenVisibility';

/** Shared projection coefficients for the SVG board and its camera.
 */
export const TABLETOP_DEPTH = 0.76;
export const TABLETOP_VERTICAL = Math.sqrt(1 - TABLETOP_DEPTH ** 2);
const LEGACY_OBLIQUE = { shear: 0.28, depth: 0.72 };
const ORTHOGRAPHIC = { shear: 0, depth: TABLETOP_DEPTH };

function planeFor(mode: Exclude<MapProjectionMode, 'topDown'>) {
  return mode === 'tabletop' ? ORTHOGRAPHIC : LEGACY_OBLIQUE;
}

export function getMapProjectionTransform(
  mode: MapProjectionMode,
  rotationStep: MapIsometricRotationStep = 0,
): string | undefined {
  // A flat board that is not turned carries no transform at all.
  if (mode === 'topDown')
    return rotationStep === 0 ? undefined : `rotate(${rotationStep * 60})`;
  const { shear, depth } = planeFor(mode);
  // SVG applies transforms from right to left. Rotate the world before
  // foreshortening it so the camera and ground depth order stay in sync.
  const plane =
    shear === 0 ? `scale(1 ${depth})` : `matrix(1 0 ${shear} ${depth} 0 0)`;
  return `${plane} rotate(${rotationStep * 60})`;
}

/**
 * The heading a board is shown on until the player turns it. The rows of a
 * rectangle are drawn 30 degrees off level. One turn lays a long one level, with
 * the player at the left. Half a turn back lays a wide one level, with the
 * player at the bottom.
 */
export const homeHeading = ({
  radius,
  halfWidth,
}: IBoardSize): MapIsometricRotationStep =>
  halfWidth === undefined ? 0 : radius > halfWidth ? 1 : 5.5;

/** Whether the hexes stand on a point at a heading, not on a flat side. */
export const standsOnPoint = (step: number): boolean => !Number.isInteger(step);

/**
 * The quarter turn nearest to a heading. Floating-point noise is rounded away
 * first, so that an exact tie always goes clockwise.
 */
export const quarterTurns = (step: number): number =>
  Math.round(Math.round(step * 60 * 1e6) / 90e6);

/**
 * How many quarter turns clockwise the recorded north of a board lies from up,
 * at a heading. The ends of a rectangle point 30 degrees clockwise of up on the
 * board that is not turned, those of a hexagon straight up. Opposite edges lie
 * half a turn apart and neighbours a quarter on the ground, so this gives every
 * edge a side of its own. Foreshortening does not change which side is nearest
 * to all four together.
 */
export const edgeQuarterTurns = (step: number, size?: IBoardSize): number =>
  quarterTurns(step + (size?.halfWidth === undefined ? 0 : 0.5));

/** Clockwise, as they lie on a board that is not turned. */
const EDGES: readonly MapEdge[] = ['north', 'east', 'south', 'west'];

/**
 * What an edge is called to people: where it lies on the board as it opens, up
 * being north. A record, an order and a test id keep the recorded edge. Turning
 * the camera changes no name. Without a size it is called as on a hexagon, and
 * what is no edge comes back as it is.
 */
export function edgeName(edge: MapEdge, size?: IBoardSize): MapEdge {
  const at = EDGES.indexOf(edge);
  if (!size || at < 0) return edge;
  return EDGES[(at + quarterTurns(homeHeading(size))) % EDGES.length];
}

/** The words for the headings half way between two sides of a flat hex. */
const HALF_HEADINGS: Readonly<
  Record<number, { readonly label: string; readonly name: string }>
> = {
  0.5: { label: 'NE', name: 'Northeast' },
  1.5: { label: 'E', name: 'East' },
  2.5: { label: 'SE', name: 'Southeast' },
  3.5: { label: 'SW', name: 'Southwest' },
  4.5: { label: 'W', name: 'West' },
  5.5: { label: 'NW', name: 'Northwest' },
};

/** Where `facing` points on the board as it opens, in turns of 60 degrees from
 * up. Without a size that is as on a hexagon; what is no facing stays as it is. */
const shownHeading = (facing: Facing, size?: IBoardSize): number =>
  size && facing in HEX6_LABELS
    ? normalizeRotationStep(facing + homeHeading(size))
    : facing;

/** The words for a heading half way between two sides; what is no facing has none. */
const halfWayWords = (facing: Facing, heading: number) =>
  facing in HEX6_LABELS ? HALF_HEADINGS[heading] : undefined;

/**
 * The letters that say where `facing` points on the board as it opens. They are
 * for people alone: an order, a record and an arrow take the facing itself.
 */
export function facingLabel(facing: Facing, size?: IBoardSize): string {
  const heading = shownHeading(facing, size);
  return halfWayWords(facing, heading)?.label ?? HEX6_LABELS[heading as Facing];
}

/** `facingLabel` as a whole word. */
export function facingName(facing: Facing, size?: IBoardSize): string {
  const heading = shownHeading(facing, size);
  return (
    halfWayWords(facing, heading)?.name ?? getFacingName(heading as Facing)
  );
}

/** Wraps any count of 60-degree turns into one round. */
export function normalizeRotationStep(step: number): MapIsometricRotationStep {
  return (((step % 6) + 6) % 6) as MapIsometricRotationStep;
}

export function isIsometricProjection(mode: MapProjectionMode): boolean {
  return mode === 'isometric2d' || mode === 'isometricPreview';
}

/** Rotate once in the ground plane before depth sorting or foreshortening. */
export function rotateMapPoint(
  point: { readonly x: number; readonly y: number },
  rotationStep: number,
): { x: number; y: number } {
  const theta = (rotationStep * Math.PI) / 3;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

type GroundVector = { readonly x: number; readonly y: number };

/** The visible board's ground axes, without translation, zoom or elevation. */
export interface IBoardDirections {
  /** Clockwise turns of 60 degrees. Orbit can be between two headings.
   * Undefined on a flat board that is not turned. */
  readonly step: number | undefined;
  readonly project: (point: GroundVector) => GroundVector;
}

export function mapDirections(
  mode: MapProjectionMode,
  step = 0,
): IBoardDirections {
  return {
    step: mode === 'topDown' ? step || undefined : step,
    project: (point) => projectMapPoint(point, mode, step),
  };
}

/** Invert the board's linear projection once for a camera or a group of marks.
 * The input is a screen displacement before pan and zoom. */
export function groundFromScreen(
  view: IBoardDirections,
): (point: GroundVector) => GroundVector {
  const a = view.project({ x: 1, y: 0 });
  const b = view.project({ x: 0, y: 1 });
  const det = a.x * b.y - b.x * a.y;
  return (point) => ({
    x: (point.x * b.y - b.x * point.y) / det,
    y: (a.x * point.y - point.x * a.y) / det,
  });
}

/** Clockwise from screen up, including the camera's foreshortening. */
export function facingDegrees(view: IBoardDirections, facing: number): number {
  const { x, y } = view.project(rotateMapPoint({ x: 0, y: -1 }, facing));
  return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
}

/** The camera rests on a heading. Animated vertices can pass any part of one. */
export function projectMapPoint(
  point: { readonly x: number; readonly y: number },
  mode: MapProjectionMode,
  rotationStep = 0,
): { x: number; y: number } {
  if (mode === 'topDown' && rotationStep === 0)
    return { x: point.x, y: point.y };
  const rotated = rotateMapPoint(point, rotationStep);
  if (mode === 'topDown') return rotated;
  const { shear, depth } = planeFor(mode);
  return { x: rotated.x + shear * rotated.y, y: depth * rotated.y };
}

/** The axial place a hex takes after whole turns of the camera. */
export function rotateAxialCamera(
  hex: IHexCoordinate,
  rotationStep: number,
): IHexCoordinate {
  let x = hex.q;
  let z = hex.r;
  let y = -x - z;
  for (let i = 0; i < rotationStep; i++) {
    const nextX = -z;
    const nextY = -x;
    const nextZ = -y;
    x = nextX;
    y = nextY;
    z = nextZ;
  }
  return { q: x, r: z };
}

/**
 * Where a hex lies as the camera has turned the ground: `across` in columns of a
 * hex on its flat side, `depth` toward the viewer in halves of its height. Half
 * way between two headings it is the sum of both places, scaled to one length,
 * so hexes beside each other tie exactly at every heading.
 */
export function cameraPlace(
  hex: IHexCoordinate,
  step: number,
): { readonly across: number; readonly depth: number } {
  const { q, r } = rotateAxialCamera(hex, Math.floor(step));
  if (!standsOnPoint(step)) return { across: q, depth: r * 2 + q };
  const next = rotateAxialCamera(hex, Math.ceil(step));
  return {
    across: (q + next.q) / Math.sqrt(3),
    depth: (r * 2 + q + next.r * 2 + next.q) / Math.sqrt(3),
  };
}

export function isometricDepthKey(
  hex: IHexCoordinate,
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
  rotationStep: number,
): number {
  const terrain = terrainLookup.get(coordToKey(hex));
  const elevation = terrain
    ? getIsometricTerrainEffectiveHeight({
        elevation: terrain.elevation,
        terrainFeatures: terrain.features,
      })
    : 0;
  return cameraPlace(hex, rotationStep).depth * 100 + elevation;
}

export interface IsometricTerrainOcclusionInfo {
  readonly unitId: string;
  readonly occluderHex: IHexCoordinate;
  readonly occluderElevation: number;
  readonly unitElevation: number;
  readonly rotationStep: number;
  readonly reason: string;
}

export interface IsometricTerrainOccluderInfo {
  readonly occluderHex: IHexCoordinate;
  readonly occluderElevation: number;
  readonly rotationStep: number;
  readonly occludedUnitIds: readonly string[];
  readonly reasons: readonly string[];
}

function formatSignedElevation(elevation: number): string {
  return elevation >= 0 ? `+${elevation}` : `${elevation}`;
}

function maxBuildingLevel(terrainFeatures: readonly ITerrainFeature[]): number {
  return Math.max(
    0,
    ...terrainFeatures
      .filter((feature) => feature.type === TerrainType.Building)
      .map((feature) => feature.level),
  );
}

export function getIsometricTerrainEffectiveHeight({
  elevation,
  terrainFeatures,
}: {
  readonly elevation: number;
  readonly terrainFeatures: readonly ITerrainFeature[];
}): number {
  return elevation + maxBuildingLevel(terrainFeatures);
}

function isTerrainInFrontOfUnit(
  unitHex: IHexCoordinate,
  terrainHex: IHexCoordinate,
  rotationStep: number,
): boolean {
  const unit = cameraPlace(unitHex, rotationStep);
  const terrain = cameraPlace(terrainHex, rotationStep);
  const depthDelta = terrain.depth - unit.depth;
  if (depthDelta <= 0 || depthDelta > 3) return false;
  return Math.abs(terrain.across - unit.across) <= 1;
}

export function deriveIsometricTerrainOcclusionInfo({
  tokens,
  terrainLookup,
  rotationStep,
}: {
  readonly tokens: readonly IUnitToken[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly rotationStep: number;
}): readonly IsometricTerrainOcclusionInfo[] {
  const info: IsometricTerrainOcclusionInfo[] = [];

  for (const token of tokens) {
    // Only a hex the viewer may know the unit by; never a fogged live hex.
    const position = viewerKnownTokenPosition(token);
    if (!position) continue;
    const unitElevation =
      terrainLookup.get(coordToKey(position))?.elevation ?? 0;

    terrainLookup.forEach((terrain) => {
      const occluderElevation = getIsometricTerrainEffectiveHeight({
        elevation: terrain.elevation,
        terrainFeatures: terrain.features,
      });
      if (occluderElevation - unitElevation < 2) return;
      if (hexDistance(position, terrain.coordinate) > 2) return;
      if (isTerrainInFrontOfUnit(position, terrain.coordinate, rotationStep)) {
        info.push({
          unitId: token.unitId,
          occluderHex: terrain.coordinate,
          occluderElevation,
          unitElevation,
          rotationStep,
          reason: `Elevated terrain ${formatSignedElevation(occluderElevation)} at (${terrain.coordinate.q}, ${terrain.coordinate.r}) may hide unit at elevation ${formatSignedElevation(unitElevation)}`,
        });
      }
    });
  }

  return info;
}

export function deriveIsometricTerrainOccluderInfo(
  terrainOcclusionInfo: readonly IsometricTerrainOcclusionInfo[],
): ReadonlyMap<string, IsometricTerrainOccluderInfo> {
  const lookup = new Map<
    string,
    {
      occluderHex: IHexCoordinate;
      occluderElevation: number;
      rotationStep: number;
      occludedUnitIds: string[];
      reasons: string[];
    }
  >();

  for (const info of terrainOcclusionInfo) {
    const key = coordToKey(info.occluderHex);
    let occluder = lookup.get(key);
    if (!occluder) {
      occluder = {
        occluderHex: info.occluderHex,
        occluderElevation: info.occluderElevation,
        rotationStep: info.rotationStep,
        occludedUnitIds: [],
        reasons: [],
      };
      lookup.set(key, occluder);
    }
    if (!occluder.occludedUnitIds.includes(info.unitId)) {
      occluder.occludedUnitIds.push(info.unitId);
    }
    if (!occluder.reasons.includes(info.reason)) {
      occluder.reasons.push(info.reason);
    }
  }

  return lookup;
}

export function deriveIsometricTerrainOcclusionInfoByUnit(
  terrainOcclusionInfo: readonly IsometricTerrainOcclusionInfo[],
): ReadonlyMap<string, readonly IsometricTerrainOcclusionInfo[]> {
  const lookup = new Map<string, IsometricTerrainOcclusionInfo[]>();

  for (const info of terrainOcclusionInfo) {
    const unitInfo = lookup.get(info.unitId) ?? [];
    unitInfo.push(info);
    lookup.set(info.unitId, unitInfo);
  }

  return lookup;
}
