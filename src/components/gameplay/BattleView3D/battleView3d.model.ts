/**
 * Pure view-model derivations for the opt-in 3D battle view.
 *
 * Everything here is renderer-agnostic (no three.js import) so it can be unit
 * tested and so the lazily loaded scene only does geometry upload. The inputs
 * are the same props `HexMapDisplay` renders: board radius, `IHexTerrain[]`
 * and `IUnitToken[]`.
 */

import type {
  GameSide,
  IHexCoordinate,
  IHexTerrain,
  IUnitToken,
  MapIsometricRotationStep,
} from '@/types/gameplay';

import { HEX_COLORS, HEX_SIZE } from '@/constants/hexMap';
import { TERRAIN_COLORS } from '@/constants/terrain';
import { WeightClass } from '@/types/enums/WeightClass';
import { TerrainType, TokenUnitType } from '@/types/gameplay';
import { foliageLevel } from '@/utils/gameplay/foliage';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { getPrimaryTerrainFeature } from '@/utils/gameplay/terrainMovementCost';
import { TERRAIN_ART_BASE_FILLS } from '@/utils/terrain/terrainVisualMap';

import { fogContactFromToken, isTokenVisibleToViewer } from '../fogVisibility';
import { hexPlaces, hexStackKey, hexStacks } from '../HexMapDisplay/hexStack';
import { generateHexesInRadius } from '../HexMapDisplay/renderHelpers';
import { sideLook } from '../sideLook';
import { resolveTerrainStack } from '../terrain/TerrainArtLayer.model';
import {
  ACTIVE_TARGET_RING_COLOR,
  SECONDARY_TARGET_RING_COLOR,
  selectionTargetRingColor,
  tokenSideBodyColor,
} from '../UnitToken/tokenVisuals';

/** World units per elevation level (a hex is 1 unit centre-to-vertex). */
export const LEVEL_HEIGHT = 0.4;
/** Prism depth below the lowest hex top so every hex has a visible side. */
const PRISM_FLOOR_LEVELS = 2;

export interface IWorldPoint {
  readonly x: number;
  readonly z: number;
}

/**
 * Flat-top axial layout with size 1; the same maths as `hexToPixel`, with
 * pixel y mapped to world z so north (screen up) is world -z.
 */
export function hexToWorld({ q, r }: IHexCoordinate): IWorldPoint {
  return { x: 1.5 * q, z: (Math.sqrt(3) / 2) * q + Math.sqrt(3) * r };
}

export interface IBoardHex3D {
  readonly coordinate: IHexCoordinate;
  readonly key: string;
  readonly world: IWorldPoint;
  /** Height of the hex top surface (the ground units stand on). */
  readonly topY: number;
  readonly colour: string;
  readonly terrainType: TerrainType;
  /** Water surface height when the hex holds water, else null. */
  readonly waterSurfaceY: number | null;
  /** Number of tree cones to scatter (woods and jungle). */
  readonly treeCount: number;
}

export interface IBoard3D {
  readonly hexes: readonly IBoardHex3D[];
  readonly byKey: ReadonlyMap<string, IBoardHex3D>;
  /** Bottom of every hex prism. */
  readonly floorY: number;
  /** Distance from the board centre to the furthest hex centre. */
  readonly extent: number;
}

function shadeHex(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number): number => {
    const c = (n >> shift) & 0xff;
    const shaded = amount < 0 ? c * (1 + amount) : c + (255 - c) * amount;
    return Math.max(0, Math.min(255, Math.round(shaded)));
  };
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0))
    .toString(16)
    .padStart(6, '0')}`;
}

/**
 * Ground colour for a hex: the background fill of the terrain art the SVG
 * board draws for it (the woods symbol over a clear base wins, as it paints
 * on top), or the flat `TERRAIN_COLORS` fallback the SVG uses for terrain
 * without art. Hexes with no terrain read as clear. Land is darkened by
 * elevation so height reads at a glance.
 */
export function terrainColour(terrain: IHexTerrain | undefined): string {
  const feature = getPrimaryTerrainFeature(terrain);
  const stack = resolveTerrainStack(terrain?.features);
  const artKey = stack.secondary ?? stack.base;
  const base = artKey
    ? TERRAIN_ART_BASE_FILLS[artKey]
    : feature
      ? (TERRAIN_COLORS[feature.type] ?? HEX_COLORS.hexFill)
      : TERRAIN_ART_BASE_FILLS.clear;
  if (feature?.type === TerrainType.Water) return base;
  return shadeHex(base, -0.06 * (terrain?.elevation ?? 0));
}

/** Three trees for each level of woods or jungle. */
const TREES_PER_LEVEL = 3;

/**
 * Every hex inside the board radius, plus any terrain hex outside it, with
 * world position, heights and colour. Missing terrain is clear level 0, as on
 * the SVG board.
 */
export function buildBoard3D(
  radius: number,
  hexTerrain: readonly IHexTerrain[],
): IBoard3D {
  const terrainByKey = new Map<string, IHexTerrain>();
  for (const terrain of hexTerrain) {
    terrainByKey.set(coordToKey(terrain.coordinate), terrain);
  }
  const coords = new Map<string, IHexCoordinate>();
  for (const coord of generateHexesInRadius(radius)) {
    coords.set(coordToKey(coord), coord);
  }
  terrainByKey.forEach((terrain, key) => {
    if (!coords.has(key)) coords.set(key, terrain.coordinate);
  });

  const hexes: IBoardHex3D[] = [];
  let minTop = 0;
  let extent = 0;
  coords.forEach((coordinate, key) => {
    const terrain = terrainByKey.get(key);
    const feature = getPrimaryTerrainFeature(terrain);
    const elevation = terrain?.elevation ?? 0;
    const terrainType = feature?.type ?? TerrainType.Clear;
    const isWater = terrainType === TerrainType.Water;
    const depth = isWater ? (feature?.level ?? 0) : 0;
    const topY = (elevation - depth) * LEVEL_HEIGHT;
    const world = hexToWorld(coordinate);
    minTop = Math.min(minTop, topY);
    extent = Math.max(extent, Math.hypot(world.x, world.z));
    hexes.push({
      coordinate,
      key,
      world,
      topY,
      colour: terrainColour(terrain),
      terrainType,
      waterSurfaceY: isWater ? elevation * LEVEL_HEIGHT : null,
      treeCount: feature ? foliageLevel(feature) * TREES_PER_LEVEL : 0,
    });
  });

  const byKey = new Map(hexes.map((hex) => [hex.key, hex]));
  return {
    hexes,
    byKey,
    floorY: minTop - PRISM_FLOOR_LEVELS * LEVEL_HEIGHT,
    extent,
  };
}

/** Side colours: the SVG token palette (`tokenSideBodyColor`). */
export function tokenBodyColour(
  token: IUnitToken,
  viewer: GameSide | null = null,
): string {
  return tokenSideBodyColor(
    sideLook(token.side, viewer).paint,
    token.isDestroyed,
  );
}

/**
 * Only MechToken draws target-lock markers; every other SVG token type rings
 * a locked or secondary target like any valid target.
 */
function drawsLockMarkers(token: IUnitToken): boolean {
  return token.unitType === TokenUnitType.Mech;
}

/**
 * Flat ring under the token, as on the SVG board: yellow when selected, flat
 * red for a valid target (for a 'Mech, one that is not the locked target),
 * otherwise none. Side is carried by the body colour, so untargeted units get
 * no ring. `isValidTarget` is the board's projected flag (see `buildTokens3D`).
 */
export function tokenSelectionRingColour(
  token: IUnitToken,
  isValidTarget: boolean,
): string | null {
  const colour = selectionTargetRingColor({
    isSelected: token.isSelected,
    isValidTarget:
      isValidTarget && !(drawsLockMarkers(token) && token.isActiveTarget),
  });
  return colour === 'transparent' ? null : colour;
}

/**
 * Target lock marker, as MechToken draws it: the locked target gets a larger,
 * thicker ring that pulses (static under reduced motion); a secondary target
 * gets a dashed ring. Destroyed units and non-'Mech units carry neither.
 */
export type TargetMark3D = 'active' | 'secondary';

export const TARGET_MARK_COLOURS: Readonly<Record<TargetMark3D, string>> = {
  active: ACTIVE_TARGET_RING_COLOR,
  secondary: SECONDARY_TARGET_RING_COLOR,
};

export function tokenTargetMark(token: IUnitToken): TargetMark3D | null {
  if (token.isDestroyed || !drawsLockMarkers(token)) return null;
  if (token.isActiveTarget) return 'active';
  if (token.isSecondaryTarget) return 'secondary';
  return null;
}

/** MechToken's pulse: 1.1 s period, the ring grows and fades, then returns. */
export const PULSE_PERIOD_S = 1.1;
const PULSE_GROW = 0.14;
const PULSE_FADE = 0.7;

export interface RingPulse {
  readonly grow: number;
  readonly opacity: number;
}

/** The locked-target ring at rest: full size, opaque. */
export const STATIC_RING_PULSE: RingPulse = { grow: 1, opacity: 1 };

/**
 * Locked-target ring pulse at time `nowMs`, or null when it must not animate
 * (reduced motion, or no locked target). Null means: draw the ring at
 * `STATIC_RING_PULSE` and request no frames, so an idle board stays idle.
 */
export function lockedTargetPulse(
  nowMs: number,
  {
    reducedMotion,
    lockedTargets,
  }: { readonly reducedMotion: boolean; readonly lockedTargets: number },
): RingPulse | null {
  if (reducedMotion || lockedTargets === 0) return null;
  const phase = (nowMs / 1000 / PULSE_PERIOD_S) % 1; // 0..1 per period
  const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  return { grow: 1 + PULSE_GROW * wave, opacity: 1 - PULSE_FADE * wave };
}

/** `contact`: the neutral marker for a unit fog withholds from the viewer. */
export type TokenShape3D = 'mech' | 'vehicle' | 'small' | 'contact';

const WEIGHT_SCALE: Partial<Record<WeightClass, number>> = {
  [WeightClass.LIGHT]: 0.72,
  [WeightClass.MEDIUM]: 0.86,
  [WeightClass.HEAVY]: 1,
  [WeightClass.ASSAULT]: 1.16,
  [WeightClass.SUPERHEAVY]: 1.26,
};

export interface IToken3D {
  readonly unitId: string;
  readonly name: string;
  readonly hex: IHexCoordinate;
  readonly world: IWorldPoint;
  readonly baseY: number;
  /** Rotation about the vertical axis; facing 0 (north) looks toward -z. */
  readonly rotationY: number;
  readonly scale: number;
  readonly shape: TokenShape3D;
  readonly hasShoulderPods: boolean;
  readonly bodyColour: string;
  /** Selection / valid-target ring colour, or null for no ring. */
  readonly selectionRingColour: string | null;
  readonly targetMark: TargetMark3D | null;
  readonly isSelected: boolean;
  /** Current activation, independent of selection and target lock. */
  readonly isActive: boolean;
  /** Fog-limited contacts (hidden / last known) are drawn dimmed. */
  readonly dimmed: boolean;
}

function shapeFor(token: IUnitToken): TokenShape3D {
  if (token.unitType === TokenUnitType.Mech) return 'mech';
  if (token.unitType === TokenUnitType.Vehicle) return 'vehicle';
  return 'small';
}

/** Neutral colour and size of a withheld contact (no side or weight). */
const CONTACT_COLOUR = '#64748b';
const CONTACT_SCALE = 0.8;
const CONTACT_NAME = 'Unknown contact';

function baseYAt(board: IBoard3D, hex: IHexCoordinate): number {
  return board.byKey.get(coordToKey(hex))?.topY ?? 0;
}

/**
 * A unit the viewer cannot see (`isTokenVisibleToViewer` false) as a neutral
 * marker at its recorded hex (`fogContactFromToken`), carrying only its id:
 * no name, type, weight, side, heading, selection or target state. Null when
 * fog leaves no known hex, so the unit is not drawn at all.
 */
function withheldContact3D(
  token: IUnitToken,
  board: IBoard3D,
): IToken3D | null {
  const { lastKnown } = fogContactFromToken(token);
  if (!lastKnown) return null;
  const hex = lastKnown.position;
  return {
    unitId: token.unitId,
    name: CONTACT_NAME,
    hex,
    world: hexToWorld(hex),
    baseY: baseYAt(board, hex),
    rotationY: 0,
    scale: CONTACT_SCALE,
    shape: 'contact',
    hasShoulderPods: false,
    bodyColour: CONTACT_COLOUR,
    selectionRingColour: null,
    targetMark: null,
    isSelected: false,
    isActive: false,
    dimmed: true,
  };
}

/**
 * Project tokens to 3D placements. A unit the viewer can see is drawn at its
 * hex with its real model; a withheld contact becomes a neutral marker at
 * its last known hex, or is left out when it has none (`withheldContact3D`).
 * `validTargetUnitIds` is the SVG board's combat-projection target set; when
 * it is absent each token's own `isValidTarget` applies, as on the SVG board.
 */
export function buildTokens3D(
  tokens: readonly IUnitToken[],
  board: IBoard3D,
  validTargetUnitIds?: ReadonlySet<string>,
  viewer: GameSide | null = null,
): readonly IToken3D[] {
  const placed: IToken3D[] = [];
  const places = hexPlaces(hexStacks(hexStackKey(tokens)));
  /** The unit at its own place in a hex that it shares. */
  const settle = (unit: IToken3D): IToken3D => {
    const place = places.get(unit.unitId);
    if (!place) return unit;
    const world = {
      x: unit.world.x + place.x / HEX_SIZE,
      z: unit.world.z + place.y / HEX_SIZE,
    };
    return { ...unit, world, scale: unit.scale * place.scale };
  };
  for (const token of tokens) {
    if (!isTokenVisibleToViewer(token)) {
      const contact = withheldContact3D(token, board);
      if (contact) placed.push(settle(contact));
      continue;
    }
    const hex = token.position;
    const weightClass =
      token.unitType === TokenUnitType.Mech ? token.weightClass : undefined;
    const unit: IToken3D = {
      unitId: token.unitId,
      name: token.name,
      hex,
      world: hexToWorld(hex),
      baseY: baseYAt(board, hex),
      rotationY: (-token.facing * Math.PI) / 3,
      scale: WEIGHT_SCALE[weightClass ?? WeightClass.MEDIUM] ?? 0.86,
      shape: shapeFor(token),
      hasShoulderPods:
        weightClass === WeightClass.HEAVY ||
        weightClass === WeightClass.ASSAULT ||
        weightClass === WeightClass.SUPERHEAVY,
      bodyColour: tokenBodyColour(token, viewer),
      selectionRingColour: tokenSelectionRingColour(
        token,
        validTargetUnitIds?.has(token.unitId) ?? token.isValidTarget,
      ),
      targetMark: tokenTargetMark(token),
      isSelected: token.isSelected,
      isActive: token.isActiveUnit === true && !token.isDestroyed,
      dimmed: false,
    };
    placed.push(settle(unit));
  }
  return placed;
}

// ---------------------------------------------------------------- camera

// Only use projected pieces. A last-known contact must never get a name.
export function orbitFocus(tokens: readonly IToken3D[]): IToken3D | undefined {
  return (
    tokens.find((token) => token.isActive && !token.dimmed) ??
    tokens.find((token) => token.isSelected && !token.dimmed)
  );
}

/** Tilt toward overhead on tall displays to use more of the vertical field
 * without zooming past the outside hexes. Dragging overrides this default. */
export function restingPolarAngle(aspect: number): number {
  return 0.9 - Math.min(0.35, Math.max(0, (1 - aspect) * 0.65));
}

export const HEADING_COUNT = 6;
const HEADING_STEP_RADIANS = Math.PI / 3;

/** Camera azimuth for a heading step; step k matches isometric step k. */
export function headingToAzimuth(step: number): number {
  return step * HEADING_STEP_RADIANS;
}

export function normaliseHeading(step: number): MapIsometricRotationStep {
  return (((Math.round(step) % HEADING_COUNT) + HEADING_COUNT) %
    HEADING_COUNT) as MapIsometricRotationStep;
}

/** Nearest heading step to a free azimuth (after a drag orbit). */
export function nearestHeading(azimuth: number): MapIsometricRotationStep {
  return normaliseHeading(azimuth / HEADING_STEP_RADIANS);
}

/** Signed shortest turn from one angle to another, in (-PI, PI]. */
export function shortestTurn(from: number, to: number): number {
  const full = Math.PI * 2;
  let delta = (to - from) % full;
  if (delta > Math.PI) delta -= full;
  if (delta <= -Math.PI) delta += full;
  return delta;
}

export const ORBIT_FOV = 40;

/** Keep the normal tabletop framing when it fits. The
 * horizontal frustum must clear the board, including the outer hex edges,
 * at every orbit heading. The side plane is distance * sin(half-angle)
 * from the centre, not distance * tan(half-angle). */
export function fitCameraDistance(extent: number, aspect: number): number {
  const halfAngle = Math.atan(aspect * Math.tan((ORBIT_FOV * Math.PI) / 360));
  const horizontalFit = (extent + 1) / Math.sin(halfAngle);
  return Math.min(
    90 / Math.min(1, aspect),
    Math.max(10, extent * 2 + 4, horizontalFit),
  );
}

/** Use spare space on a tall screen without losing a unit as the board turns.
 * Manual zoom remains relative to this resting distance. */
export function inspectionDistance(
  extent: number,
  outerUnit: number,
  aspect: number,
): number {
  const board = fitCameraDistance(extent, aspect);
  if (aspect >= 1) return board;
  const pieces = fitCameraDistance(outerUnit + 1, aspect);
  return Math.min(board, Math.max(board * Math.max(0.76, aspect), pieces));
}

export interface IOrbitAnchor extends IWorldPoint {
  readonly baseY?: number;
}

// Orbit uses one world unit from the hex centre to each vertex.
export const HEX_CORNERS = Array.from({ length: 6 }, (_, i) => ({
  x: Math.cos(headingToAzimuth(i)),
  z: Math.sin(headingToAzimuth(i)),
}));

/** On a phone, fit the opening formation in the current camera axes. An
 * end-on view can use the long axis instead of fitting an empty board rim.
 * The projection is perspective: a nearer unit needs extra distance. */
export function orbitFrame(
  extent: number,
  units: readonly IOrbitAnchor[],
  width: number,
  height: number,
  azimuth: number,
  phone: boolean,
): { center: IWorldPoint; distance: number; lift: number; shift: number } {
  const aspect = width / height;
  if (!phone || !units.length) {
    const outer = units.reduce((r, p) => Math.max(r, Math.hypot(p.x, p.z)), 0);
    return {
      center: { x: 0, z: 0 },
      distance: inspectionDistance(extent, outer, aspect),
      lift: 0,
      shift: 0,
    };
  }
  const xs = units.map((p) => p.x);
  const zs = units.map((p) => p.z);
  const center = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    z: (Math.min(...zs) + Math.max(...zs)) / 2,
  };
  const tilt = restingPolarAngle(aspect);
  const tan = Math.tan((ORBIT_FOV * Math.PI) / 360);
  const c = Math.cos(azimuth);
  const s = Math.sin(azimuth);
  // Leave room for tags above and the controls below the formation.
  const landscape = aspect > 1;
  // The View flyout occupies one side in landscape. On the smallest
  // upright boards only an end-on view needs room beside the movement pad.
  const right = landscape
    ? Math.min(236, width * 0.42)
    : Math.max(0, 376 - width) * c * c;
  const shift = (right / height) * tan;
  const lift = Math.min(0.1, 72 / height);
  const horizontal = tan * Math.max(0.1, (width - right - 40) / height);
  const vertical = tan * Math.max(0.3, 1 - lift - 100 / height);
  let distance = Math.max(10, Math.min(landscape ? 18 : 29, extent * 2.6 + 4));
  for (const unit of units) {
    const y = unit.baseY ?? 0;
    for (const corner of HEX_CORNERS) {
      const dx = unit.x + corner.x - center.x;
      const dz = unit.z + corner.z - center.z;
      const across = dx * c - dz * s;
      const along = dx * s + dz * c;
      const depth = along * Math.sin(tilt) + y * Math.cos(tilt);
      const down = along * Math.cos(tilt) - y * Math.sin(tilt);
      // Fit the actual hex top, including the near corners that project
      // farther from the optical axis than the ground anchor does.
      distance = Math.max(
        distance,
        depth +
          Math.max(
            Math.abs(across - depth * shift) / horizontal,
            Math.abs(down - depth * lift * tan) / vertical,
          ),
      );
    }
  }
  return { center, distance, lift: lift * tan, shift };
}
