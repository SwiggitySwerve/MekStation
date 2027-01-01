/** Ground materials and relief tints shared by the battle maps.
 * @spec docs/features/playing-a-battle.md
 */
import type {
  IHexCoordinate,
  IHexTerrain,
  ITerrainFeature,
} from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { TERRAIN_ART_BASE_FILLS } from '@/utils/terrain/terrainVisualMap';

import { resolveBoardTerrainStack } from '../terrain/TerrainArtLayer.model';
import {
  featureTextureTypes,
  hasBridge,
  hasRoadSurface,
  reliefFor,
  type ReliefGround,
  SUNLIT,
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

export interface ITabletopSurface {
  readonly kind: TabletopSurfaceKind;
  readonly fill: string;
  readonly water: boolean;
  readonly road: boolean;
  readonly bridge: boolean;
}

/** Serene ground the muted board fills are pulled toward. */
const SAGE_GROUND = '#53845a';
/** Cool stone keeps the sunlit terraces distinct from grass and bare earth. */
const PAVING_STONE = '#788687';
const COOL_WATER = '#277c95';

type Ground = Pick<ITabletopSurface, 'kind' | 'fill'>;

// Local material colours before relief. Snow and ice stay cool even beside
// grass, while mud, worked fields and sand each have their own soil tone.
const FEATURE_GROUND: Readonly<Partial<Record<TerrainType, Ground>>> = {
  [TerrainType.Sand]: { kind: 'sand', fill: '#ceb179' },
  [TerrainType.Mud]: { kind: 'mud', fill: '#927259' },
  [TerrainType.Snow]: { kind: 'snow', fill: '#d5e2e9' },
  [TerrainType.Ice]: { kind: 'ice', fill: '#9fc5d2' },
  [TerrainType.Swamp]: { kind: 'swamp', fill: '#718956' },
  [TerrainType.PlantedField]: { kind: 'field', fill: '#acaa5e' },
  [TerrainType.HeavyIndustrial]: { kind: 'industrial', fill: '#7a858a' },
};

export function surfaceKindFor(features: readonly ITerrainFeature[]): Ground {
  if (features.some((feature) => feature.type === TerrainType.Ice)) {
    return FEATURE_GROUND[TerrainType.Ice]!;
  }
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
  const ground = textured ? FEATURE_GROUND[textured] : undefined;
  if (ground) return ground;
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

/** Masonry ends in a clean line. Loose ground neither covers it nor
 * takes its colour. */
export function isHardBlock(
  kind: TabletopSurfaceKind,
  terrain: IHexTerrain | undefined,
): boolean {
  return (
    kind === 'pavement' ||
    kind === 'industrial' ||
    (terrain?.features.some(({ type }) => type === TerrainType.Building) ??
      false)
  );
}

/** The share of relief at level 5. Ground above it takes no more, so that its
 * material shows as well on a peak as it does there. */
const MOST_RELIEF = SUNLIT.opacity * 2.9;

const isWater = (kind: TabletopSurfaceKind): boolean =>
  kind === 'shallowWater' || kind === 'deepWater';

/** Which colours the heights of a ground take (`reliefFor`). */
export function reliefGroundFor(kind: TabletopSurfaceKind): ReliefGround {
  if (isWater(kind)) return 'water';
  return kind === 'snow' || kind === 'ice' ? 'snow' : 'bare';
}

/**
 * Muted top surface of a tile. Raised ground lightens toward warm light and
 * then turns to rock, sunken ground cools (the shared `reliefFor` wash), and a
 * seeded tone shift of ±1% stays smaller than the visible change at a single step.
 */
export function tabletopSurfaceFor(
  hex: IHexCoordinate,
  terrain: IHexTerrain | undefined,
): ITabletopSurface {
  const features = terrain?.features ?? [];
  const { kind, fill } = surfaceKindFor(features);
  const relief = reliefFor(terrain?.elevation ?? 0, reliefGroundFor(kind));
  const relieved = relief
    ? mixTabletopColor(
        fill,
        relief.fill,
        relief.kind === 'raised'
          ? Math.min(relief.opacity * 2.9, MOST_RELIEF)
          : relief.opacity * 1.9,
      )
    : fill;
  const tone = 0.99 + terrainVariantIndex(hex, 7) / 300;
  return {
    kind,
    fill: shadeTabletopColor(relieved, tone),
    water: isWater(kind),
    road: hasRoadSurface(features),
    bridge: hasBridge(features),
  };
}
