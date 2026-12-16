/** Ground materials and relief tints. @spec openspec/specs/tactical-map-interface/spec.md */
import type {
  IHexCoordinate,
  IHexTerrain,
  ITerrainFeature,
} from '@/types/gameplay';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay';
import { TERRAIN_ART_BASE_FILLS } from '@/utils/terrain/terrainVisualMap';

import { resolveBoardTerrainStack } from '../terrain/TerrainArtLayer.model';
import {
  featureTextureTypes,
  hasBridge,
  hasRoadSurface,
  reliefFor,
  terrainVariantIndex,
} from '../terrain/TerrainCartography.model';
import { mixTabletopColor, shadeTabletopColor } from './tabletopColor';

export type TabletopSurfaceKind =
  | 'grass'
  | 'woods'
  | 'rough'
  | 'rubble'
  | 'pavement'
  | 'shallowWater'
  | 'deepWater'
  | 'sand'
  | 'mud'
  | 'snow'
  | 'ice'
  | 'swamp'
  | 'field'
  | 'industrial';

/** Texture pattern family drawn over the base fill. */
export type TabletopTextureKind =
  | 'grain'
  | 'water'
  | 'slab'
  | 'furrow'
  | 'pebble';

export interface ITabletopSurface {
  readonly kind: TabletopSurfaceKind;
  readonly fill: string;
  readonly texture: TabletopTextureKind;
  /** 0-3: seeded texture variant. */
  readonly variant: number;
  readonly water: boolean;
  readonly road: boolean;
  readonly bridge: boolean;
}

export const TABLETOP_TEXTURE_VARIANTS = 4;

/** Serene ground the muted board fills are pulled toward. */
const SAGE_GROUND = '#53845a';
/** Cool stone keeps the sunlit terraces distinct from grass and bare earth. */
const PAVING_STONE = '#788687';
const COOL_WATER = '#277c95';

const FEATURE_SURFACE_KINDS: Readonly<
  Partial<Record<TerrainType, TabletopSurfaceKind>>
> = {
  [TerrainType.Sand]: 'sand',
  [TerrainType.Mud]: 'mud',
  [TerrainType.Snow]: 'snow',
  [TerrainType.Ice]: 'ice',
  [TerrainType.Swamp]: 'swamp',
  [TerrainType.PlantedField]: 'field',
  [TerrainType.HeavyIndustrial]: 'industrial',
};

const TEXTURE_FOR_KIND: Readonly<
  Record<TabletopSurfaceKind, TabletopTextureKind>
> = {
  grass: 'grain',
  woods: 'grain',
  rough: 'pebble',
  rubble: 'pebble',
  pavement: 'slab',
  shallowWater: 'water',
  deepWater: 'water',
  sand: 'grain',
  mud: 'grain',
  snow: 'grain',
  ice: 'water',
  swamp: 'grain',
  field: 'furrow',
  industrial: 'slab',
};

function surfaceKindFor(features: readonly ITerrainFeature[]): {
  kind: TabletopSurfaceKind;
  fill: string;
} {
  const water = features.find((feature) => feature.type === TerrainType.Water);
  if (water) {
    const deep = water.level >= 2;
    const key = deep ? 'deep-water' : 'shallow-water';
    return {
      kind: deep ? 'deepWater' : 'shallowWater',
      fill: mixTabletopColor(TERRAIN_ART_BASE_FILLS[key], COOL_WATER, 0.25),
    };
  }
  const [textured] = featureTextureTypes(features);
  const featureKind = textured ? FEATURE_SURFACE_KINDS[textured] : undefined;
  if (textured && featureKind) {
    return {
      kind: featureKind,
      fill: mixTabletopColor(TERRAIN_COLORS[textured], SAGE_GROUND, 0.6),
    };
  }
  const stack = resolveBoardTerrainStack(features);
  if (stack.secondary === 'light-woods' || stack.secondary === 'heavy-woods') {
    return { kind: 'woods', fill: TERRAIN_ART_BASE_FILLS[stack.secondary] };
  }
  if (stack.secondary === 'rubble') {
    return { kind: 'rubble', fill: TERRAIN_ART_BASE_FILLS.rubble };
  }
  if (stack.base === 'pavement') {
    return {
      kind: 'pavement',
      fill: mixTabletopColor(
        TERRAIN_ART_BASE_FILLS.pavement,
        PAVING_STONE,
        0.4,
      ),
    };
  }
  if (stack.base === 'rough') {
    return { kind: 'rough', fill: TERRAIN_ART_BASE_FILLS.rough };
  }
  return {
    kind: 'grass',
    fill: mixTabletopColor(TERRAIN_ART_BASE_FILLS.clear, SAGE_GROUND, 0.35),
  };
}

/**
 * Muted top surface of a tile. Raised ground lightens toward warm light,
 * sunken ground cools (the shared `reliefFor` wash), and a seeded tone
 * shift of ±1% stays smaller than the visible change at a single step.
 */
export function tabletopSurfaceFor(
  hex: IHexCoordinate,
  terrain: IHexTerrain | undefined,
): ITabletopSurface {
  const features = terrain?.features ?? [];
  const { kind, fill } = surfaceKindFor(features);
  const relief = reliefFor(terrain?.elevation ?? 0);
  const relieved = relief
    ? mixTabletopColor(
        fill,
        relief.fill,
        relief.opacity * (relief.kind === 'raised' ? 2.9 : 1.9),
      )
    : fill;
  const tone = 0.99 + terrainVariantIndex(hex, 7) / 300;
  return {
    kind,
    fill: shadeTabletopColor(relieved, tone),
    texture: TEXTURE_FOR_KIND[kind],
    variant: terrainVariantIndex(
      { q: hex.q + 5, r: hex.r - 3 },
      TABLETOP_TEXTURE_VARIANTS,
    ),
    water: kind === 'shallowWater' || kind === 'deepWater',
    road: hasRoadSurface(features),
    bridge: hasBridge(features),
  };
}
