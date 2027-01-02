/**
 * Pure placement model for tabletop scenery props. Positions are ground-plane
 * offsets from the hex centre in world units (x east, y south) before the
 * camera turn. The renderer projects them; nothing here reads the camera.
 * Deterministic per coordinate and terrain, decorative only.
 */
import type { IHexTerrain, ITerrainFeature } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { isBunker } from '@/types/gameplay/Bunker';
import { foliageLevel } from '@/utils/gameplay/foliage';

import { populateScenery } from './sceneryPopulate';
import { createSceneryRandom, type ISceneryRandom } from './sceneryRandom';
import {
  SCENERY_FOOTPRINT_RADIUS,
  SCENERY_OCCUPIED_CLEAR_RADIUS,
  SCENERY_OCCUPIED_MAX_HEIGHT,
  SceneryPropKind,
  type ISceneryBlock,
  type ISceneryPlan,
  type ISceneryPlanInput,
  type ISceneryProp,
  type SceneryTheme,
} from './sceneryTypes';

export * from './sceneryTypes';

function buildingTheme(feature: ITerrainFeature): SceneryTheme {
  const cf = feature.constructionFactor;
  if (cf === undefined)
    return feature.level >= 3 ? 'mediumUrban' : 'lightUrban';
  if (cf <= 15) return 'lightUrban';
  if (cf <= 40) return 'mediumUrban';
  return 'heavyUrban';
}

/** Stacked effects such as smoke do not thin out the trees below. */
export function canopyDensity(features: readonly ITerrainFeature[]): number {
  return Math.max(0, ...features.map(foliageLevel));
}

function themeFor(terrain: IHexTerrain | undefined): SceneryTheme | null {
  if (!terrain) return null;
  const has = (type: TerrainType) =>
    terrain.features.find((feature) => feature.type === type);
  const building = has(TerrainType.Building);
  if (building) return isBunker(building) ? 'bunker' : buildingTheme(building);
  if (has(TerrainType.HeavyIndustrial)) return 'industrial';
  const trees = canopyDensity(terrain.features);
  if (trees > 0) return trees === 1 ? 'lightWoods' : 'heavyWoods';
  if (has(TerrainType.Rubble)) return 'rubble';
  if (has(TerrainType.Rough)) return 'rough';
  return null;
}

const THEME_SALT: Record<Exclude<SceneryTheme, 'bunker'>, number> = {
  lightUrban: 11,
  mediumUrban: 12,
  heavyUrban: 13,
  industrial: 21,
  heavyWoods: 31,
  lightWoods: 32,
  rubble: 41,
  rough: 42,
};

/** A bunker block `away` from the middle of the hex, its width across that line. */
function bunkerBlock(
  angle: number,
  away: number,
  size: { width: number; depth: number; height: number },
): ISceneryBlock {
  return {
    kind: SceneryPropKind.Block,
    bunker: true,
    x: Math.cos(angle) * away,
    y: Math.sin(angle) * away,
    radius: Math.hypot(size.width, size.depth) / 2,
    ...size,
    yaw: angle - Math.PI / 2,
    tone: 0,
    variant: 0,
  };
}

const BUNKER = [
  bunkerBlock(Math.PI / 2, 0, { width: 42, depth: 28, height: 9 }),
];
/**
 * A unit in the bunker hides the middle of it, and shrunk to the edge it would
 * be a crate. So its walls stand round the unit, one along each side of the hex
 * and outside the ring of a selected unit.
 */
const BUNKER_ROUND_UNIT = [1, 3, 5, 7, 9, 11].map((side) =>
  bunkerBlock((side * Math.PI) / 6, 32.4, { width: 26, depth: 4, height: 8 }),
);

function fitEdge(prop: ISceneryProp, fallbackAngle: number): ISceneryProp {
  const band = SCENERY_FOOTPRINT_RADIUS - SCENERY_OCCUPIED_CLEAR_RADIUS;
  const maxRadius = band / 2 - 0.5;
  const scale = Math.min(1, maxRadius / prop.radius);
  const radius = prop.radius * scale;
  const distanceNow = Math.hypot(prop.x, prop.y);
  const angle = distanceNow > 0.5 ? Math.atan2(prop.y, prop.x) : fallbackAngle;
  const distance = Math.min(
    SCENERY_FOOTPRINT_RADIUS - radius,
    Math.max(SCENERY_OCCUPIED_CLEAR_RADIUS + radius, distanceNow),
  );
  const height = Math.min(
    SCENERY_OCCUPIED_MAX_HEIGHT,
    prop.height * (0.55 + 0.45 * scale),
  );
  const moved = {
    ...prop,
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
    radius,
    height,
  };
  if (
    moved.kind === SceneryPropKind.Building ||
    moved.kind === SceneryPropKind.Block
  ) {
    const sized = {
      ...moved,
      width: moved.width * scale,
      depth: moved.depth * scale,
    };
    if (sized.kind === SceneryPropKind.Building) {
      const roofRise = Math.min(
        sized.roofRise * scale,
        SCENERY_OCCUPIED_MAX_HEIGHT - height,
      );
      return { ...sized, roofRise };
    }
    return sized;
  }
  return moved;
}

function clearForUnit(
  props: readonly ISceneryProp[],
  rng: ISceneryRandom,
): ISceneryProp[] {
  const kept: ISceneryProp[] = [];
  props.forEach((prop) => {
    const moved = fitEdge(prop, rng.range(0, Math.PI * 2));
    const clear = kept.every(
      (other) =>
        Math.hypot(other.x - moved.x, other.y - moved.y) >=
        (other.radius + moved.radius) * 0.9,
    );
    if (clear) kept.push(moved);
  });
  return kept;
}

/** Plan scenery props for one hex. Empty for ground without scenery. */
export function buildSceneryPlan(input: ISceneryPlanInput): ISceneryPlan {
  const theme = themeFor(input.terrain);
  if (!theme) return { props: [], subdued: input.subdued };
  if (theme === 'bunker')
    return {
      props: input.occupied ? BUNKER_ROUND_UNIT : BUNKER,
      subdued: input.subdued,
    };
  const { q, r } = input.hex;
  const rng = createSceneryRandom(q, r, THEME_SALT[theme]);
  let props = populateScenery(theme, rng);
  if (input.occupied) props = clearForUnit(props, rng);
  if (input.subdued && props.length > 1) {
    const phase = rng.int(0, 1);
    props = props.filter((_, index) => index % 2 === phase);
  }
  return { props, subdued: input.subdued };
}
