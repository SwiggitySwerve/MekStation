/**
 * Terrain Cartography Model
 *
 * Pure presentation rules for the illustrated tactical board: which
 * variant a building, woods or rough hex draws, where roads continue, which
 * terrain gets a drawn texture without a dedicated visual key, how
 * elevation tints the ground, and when a terrain code must stay
 * visible because the art cannot show it.
 *
 * None of these rules read or change game state; they only choose art.
 */

import type {
  IHexCoordinate,
  IHexTerrain,
  ITerrainFeature,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { hexNeighbors } from '@/utils/gameplay/hexMath';
import {
  type TerrainVisualKey,
  symbolIdFor,
  visualKeyFor,
} from '@/utils/terrain/terrainVisualMap';

import { mixTabletopColor } from '../tabletop/tabletopColor';
import { hasRampart } from './RampartBank';
import { hasTrench } from './TrenchLine';

/** Rooftop layouts drawn for each building class. */
export const BUILDING_VARIANT_COUNT = 3;

export type BuildingVisualKey = Extract<TerrainVisualKey, `${string}-building`>;

const BUILDING_VISUAL_KEYS: ReadonlySet<TerrainVisualKey> = new Set([
  'light-building',
  'medium-building',
  'heavy-building',
  'hardened-building',
  'bunker-building',
]);

/** Layouts drawn for terrain whose trees or stones would otherwise repeat.
 * Seven spreads evenly through `terrainVariantIndex`; six alternates. */
export const NATURAL_VARIANT_COUNT = 7;

const NATURAL_VARIANT_KEYS: ReadonlySet<TerrainVisualKey> = new Set([
  'light-woods',
  'heavy-woods',
  'rough',
]);

/** Terrain types that carry a road surface across the hex. */
const ROAD_SURFACE_TYPES: ReadonlySet<TerrainType> = new Set([
  TerrainType.Road,
  TerrainType.Bridge,
]);

/** Neighbouring terrain a road visibly connects into. */
const ROAD_LINK_TYPES: ReadonlySet<TerrainType> = new Set([
  TerrainType.Road,
  TerrainType.Bridge,
  TerrainType.Pavement,
]);

/**
 * Terrain without a visual key that still gets a drawn texture.
 * Mines are deliberately absent: a minefield can be hidden information.
 * Fire and smoke are transient effects and keep their flat treatment.
 */
export const TERRAIN_FEATURE_TEXTURE_TYPES: readonly TerrainType[] = [
  TerrainType.PlantedField,
  TerrainType.Sand,
  TerrainType.Mud,
  TerrainType.Snow,
  TerrainType.Ice,
  TerrainType.Swamp,
  TerrainType.HeavyIndustrial,
];

const FEATURE_TEXTURE_TYPE_SET: ReadonlySet<TerrainType> = new Set(
  TERRAIN_FEATURE_TEXTURE_TYPES,
);

/** Number of layers the art draws (base + secondary). */
const DRAWN_LAYER_LIMIT = 2;

export type TerrainReliefKind = 'raised' | 'sunken';

export interface ITerrainRelief {
  readonly kind: TerrainReliefKind;
  readonly fill: string;
  readonly opacity: number;
}

/**
 * Deterministic variant index for a hex. A small integer hash keeps
 * neighbouring buildings from repeating the same rooftop without any
 * ambient randomness.
 */
export function terrainVariantIndex(
  hex: IHexCoordinate,
  count: number,
): number {
  const hash = Math.imul(hex.q, 73856093) ^ Math.imul(hex.r, 19349663);
  return Math.abs(hash) % count;
}

export function isBuildingVisualKey(
  key: TerrainVisualKey,
): key is BuildingVisualKey {
  return BUILDING_VISUAL_KEYS.has(key);
}

/**
 * Symbol id for a variant of a visual key. Variant 0 is the published
 * `terrain-<key>` id so other consumers of the symbols keep working.
 */
export function variantSymbolIdFor(
  key: TerrainVisualKey,
  variant: number,
): string {
  return variant === 0 ? symbolIdFor(key) : `${symbolIdFor(key)}--v${variant}`;
}

/** How many layouts a visual key is drawn in. */
export function variantCountFor(key: TerrainVisualKey): number {
  if (isBuildingVisualKey(key)) return BUILDING_VARIANT_COUNT;
  return NATURAL_VARIANT_KEYS.has(key) ? NATURAL_VARIANT_COUNT : 1;
}

/** Symbol a hex should reference for a visual key. */
export function symbolIdForHex(
  key: TerrainVisualKey,
  hex: IHexCoordinate,
): string {
  return variantSymbolIdFor(
    key,
    terrainVariantIndex(hex, variantCountFor(key)),
  );
}

export function hasRoadSurface(
  features: readonly ITerrainFeature[] | undefined,
): boolean {
  return (
    features?.some((feature) => ROAD_SURFACE_TYPES.has(feature.type)) ?? false
  );
}

export function hasBridge(
  features: readonly ITerrainFeature[] | undefined,
): boolean {
  return (
    features?.some((feature) => feature.type === TerrainType.Bridge) ?? false
  );
}

/**
 * Neighbour directions (indices into `hexNeighbors`) a road on `hex`
 * continues toward.
 */
export function roadLinkDirections(
  hex: IHexCoordinate,
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
): readonly number[] {
  const directions: number[] = [];
  hexNeighbors(hex).forEach((neighbor, index) => {
    const terrain = terrainLookup.get(`${neighbor.q},${neighbor.r}`);
    if (
      terrain?.features.some((feature) => ROAD_LINK_TYPES.has(feature.type))
    ) {
      directions.push(index);
    }
  });
  return directions;
}

/** Feature types on a hex that get a drawn texture, in feature order. */
export function featureTextureTypes(
  features: readonly ITerrainFeature[] | undefined,
): readonly TerrainType[] {
  if (!features) return [];
  const seen = new Set<TerrainType>();
  for (const feature of features) {
    if (FEATURE_TEXTURE_TYPE_SET.has(feature.type)) seen.add(feature.type);
  }
  return [...seen];
}

export function featureTextureSymbolId(type: TerrainType): string {
  return `terrain-feature-${type}`;
}

/** Whether a hex with no art layer needs illustrated ground under its feature art. */
export function needsIllustratedGround(
  features: readonly ITerrainFeature[] | undefined,
): boolean {
  return (
    hasRoadSurface(features) ||
    featureTextureTypes(features).length > 0 ||
    hasTrench(features) ||
    hasRampart(features)
  );
}

/** Sunlit ground, the wash of every level up to this one. */
export const SUNLIT = { level: 5, fill: '#fff6df', opacity: 0.24 } as const;
/** Bare grey rock, no darker than low grass, so that marks and edges show as
 * well on it. Ground changes no further above this level. */
const PEAK = { level: 20, fill: '#848f9e', opacity: 0.42 } as const;
/** Ground whose heights have colours of their own. */
export type ReliefGround = 'bare' | 'snow' | 'water';

/** The wash from level 5 up, by ground. Snow and ice skip the warm stone, which
 * would look like sand, and open water stays blue. */
const HIGH_WASH: Readonly<
  Record<
    ReliefGround,
    readonly { readonly level: number; readonly fill: string }[]
  >
> = {
  bare: [SUNLIT, { level: 14, fill: '#c8967a' }, PEAK],
  snow: [SUNLIT, PEAK],
  water: [
    SUNLIT,
    { level: 9, fill: '#a8cdd6' },
    { level: PEAK.level, fill: '#5f90a6' },
  ],
};

/** Above the sunlit levels the wash turns to grey rock, or to the blue of deep
 * water, so that two terraces differ however high they are. */
function highRelief(elevation: number, ground: ReliefGround): ITerrainRelief {
  const level = Math.min(elevation, PEAK.level);
  const stops = HIGH_WASH[ground];
  const next = stops.findIndex((stop) => level <= stop.level);
  const from = stops[next - 1];
  const to = stops[next];
  const climbed = (level - SUNLIT.level) / (PEAK.level - SUNLIT.level);
  return {
    kind: 'raised',
    fill: mixTabletopColor(
      from.fill,
      to.fill,
      (level - from.level) / (to.level - from.level),
    ),
    opacity: SUNLIT.opacity + (PEAK.opacity - SUNLIT.opacity) * climbed,
  };
}

/** Elevation relief wash: raised ground lightens up to level 5 and then turns
 * to the colours of `HIGH_WASH`, sunken ground darkens. */
export function reliefFor(
  elevation: number,
  ground: ReliefGround = 'bare',
): ITerrainRelief | null {
  if (elevation > SUNLIT.level) return highRelief(elevation, ground);
  if (elevation > 0) {
    return {
      kind: 'raised',
      fill: SUNLIT.fill,
      opacity: Math.min(0.05 * elevation, SUNLIT.opacity),
    };
  }
  if (elevation < 0) {
    return {
      kind: 'sunken',
      fill: '#17232b',
      opacity: Math.min(0.07 * -elevation, 0.3),
    };
  }
  return null;
}

function featureIsFullyDrawn(feature: ITerrainFeature): boolean {
  if (FEATURE_TEXTURE_TYPE_SET.has(feature.type)) return true;
  if (ROAD_SURFACE_TYPES.has(feature.type)) return true;
  if (feature.type === TerrainType.Trench) return true;
  if (feature.type === TerrainType.Rampart) return true;
  if (feature.type === TerrainType.Water) return feature.level <= 2;
  if (feature.type === TerrainType.Building) return feature.level <= 4;
  return visualKeyFor(feature.type, feature.level) !== null;
}

/**
 * Whether a terrain code must stay visible on the board because the art
 * cannot show it: features without art (fire, smoke, mines), depths or
 * building classes beyond the drawn tiers, or stacks deeper than the
 * drawn base and secondary layers.
 */
export function terrainCodeNeedsInscription(
  features: readonly ITerrainFeature[],
): boolean {
  if (!features.every(featureIsFullyDrawn)) return true;
  const keyed = features.filter(
    (feature) =>
      feature.type !== TerrainType.Clear &&
      visualKeyFor(feature.type, feature.level) !== null,
  );
  return keyed.length > DRAWN_LAYER_LIMIT;
}
