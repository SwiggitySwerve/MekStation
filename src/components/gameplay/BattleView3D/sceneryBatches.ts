/**
 * Orbit uses Tabletop's seeded lots, forest layouts and occupied-cell limits.
 * Positions and sizes below stay in Tabletop units until they are batched.
 * @spec docs/features/playing-a-battle.md
 */
import { HEX_SIZE } from '@/constants/hexMap';
import { hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  buildSceneryPlan,
  SceneryPropKind,
  SceneryTreeVariant,
  type ISceneryProp,
} from '../tabletop/sceneryModel';
import {
  SCENERY_BUNKER,
  SCENERY_BUNKER_EDGE,
  SCENERY_CONCRETE,
  SCENERY_GLASS,
  SCENERY_ROCK,
  SCENERY_ROOFS,
  SCENERY_SHADOW,
  SCENERY_TANK,
  SCENERY_TANK_BAND,
  SCENERY_TREES,
  SCENERY_TRUNK,
  SCENERY_WALLS,
  shadeColor,
} from '../tabletop/sceneryPalette';
import { roadHalfWidth } from '../terrain/TerrainRoadNetwork.model';
import { hexToWorld, type IBoardHex3D } from './battleView3d.model';

export enum OrbitShape {
  Trunk = 'trunk',
  Pine = 'pine',
  Facet = 'facet',
  Shade = 'shade',
  Box = 'box',
  Tank = 'tank',
  Gable = 'gable',
  Hip = 'hip',
  Shed = 'shed',
}

export interface ISceneryInstance {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly colour: string;
}

type Batches = Map<OrbitShape, ISceneryInstance[]>;

const roofShapes = {
  flat: OrbitShape.Box,
  gable: OrbitShape.Gable,
  hip: OrbitShape.Hip,
  shed: OrbitShape.Shed,
};

const roadAxes = hexNeighbors({ q: 0, r: 0 }).map((neighbour) => {
  const { x, z } = hexToWorld(neighbour);
  const length = Math.hypot(x, z);
  return { x: x / length, z: z / length };
});

/** Prop centres lie inside the edge midpoints, so only the near end of a
 * road arm needs clamping. Try both shoulders before omitting a blocked prop. */
function besideRoad(
  hex: IBoardHex3D,
  props: readonly ISceneryProp[],
): readonly ISceneryProp[] {
  if (!hex.links.length) return props;
  const half = roadHalfWidth(hex.surface.bridge) * HEX_SIZE;
  const kept: ISceneryProp[] = [];
  for (const prop of props) {
    const angle = Math.atan2(prop.y, prop.x);
    const reach = Math.hypot(prop.x, prop.y);
    for (let step = 0; step < 24; step++) {
      const turn = (Math.ceil(step / 2) * (step % 2 ? 1 : -1) * Math.PI) / 12;
      const x = reach * Math.cos(angle + turn);
      const y = reach * Math.sin(angle + turn);
      const clear = hex.links.every((dir) => {
        const axis = roadAxes[dir];
        const along = Math.max(0, x * axis.x + y * axis.z);
        return (
          Math.hypot(x - along * axis.x, y - along * axis.z) >=
          half + prop.radius
        );
      });
      if (
        !clear ||
        kept.some(
          (other) =>
            Math.hypot(other.x - x, other.y - y) < other.radius + prop.radius,
        )
      )
        continue;
      kept.push({ ...prop, x, y });
      break;
    }
  }
  return kept;
}

function addProp(
  batches: Batches,
  hex: IBoardHex3D,
  prop: ISceneryProp,
  compact: boolean,
): void {
  const x = hex.world.x + prop.x / HEX_SIZE;
  const z = hex.world.z + prop.y / HEX_SIZE;
  const { radius, height, variant } = prop;
  const part = (
    shape: OrbitShape,
    colour: string,
    base: number,
    rise: number,
    width: number,
    depth = width,
  ) => {
    const items = batches.get(shape) ?? [];
    items.push({
      x,
      z,
      y: hex.topY + (base + rise / 2) / HEX_SIZE,
      yaw: -prop.yaw,
      width: width / HEX_SIZE,
      height: rise / HEX_SIZE,
      depth: depth / HEX_SIZE,
      colour,
    });
    batches.set(shape, items);
  };
  // A low, soft contact patch anchors each silhouette without a shadow pass.
  part(OrbitShape.Shade, SCENERY_SHADOW, 0.34, 0, 2 * radius, 1.65 * radius);
  switch (prop.kind) {
    case SceneryPropKind.Tree: {
      // A full forest can rise above the terraces. Shorten it beside a unit.
      const h = compact ? height : 1.8 * height;
      const d = compact ? 2 * radius : 2.6 * radius;
      const tint = SCENERY_TREES[variant];
      const tone = 1 + 0.1 * Math.cos(prop.yaw);
      part(OrbitShape.Trunk, SCENERY_TRUNK, 0, h * 0.57, d * 0.18);
      if (variant === SceneryTreeVariant.Broadleaf) {
        part(
          OrbitShape.Facet,
          shadeColor(tint, tone * 0.81),
          h * 0.25,
          h * 0.56,
          d,
          d * 0.88,
        );
        part(
          OrbitShape.Facet,
          shadeColor(tint, tone * 1.09),
          h * 0.49,
          h * 0.51,
          d * 0.77,
          d * 0.8,
        );
      } else {
        part(
          OrbitShape.Pine,
          shadeColor(tint, tone * 0.76),
          h * 0.18,
          h * 0.61,
          d,
        );
        part(
          OrbitShape.Pine,
          shadeColor(tint, tone * 1.08),
          h * 0.44,
          h * 0.56,
          d * 0.72,
        );
      }
      break;
    }
    case SceneryPropKind.Rock: {
      const h = compact ? height : height * 1.4;
      const d = compact ? 2 * radius : 2.55 * radius;
      // Sink the lower facets into the soil, leaving a low, broken outcrop.
      part(
        OrbitShape.Facet,
        shadeColor(SCENERY_ROCK, 0.75 + variant * 0.11),
        -h * 0.25,
        h * 1.25,
        d,
        d * (0.66 + variant * 0.09),
      );
      break;
    }
    case SceneryPropKind.Block:
      if (prop.bunker) {
        const { wall, slit, edge, roof } = SCENERY_BUNKER;
        const inset = 2 * SCENERY_BUNKER_EDGE;
        const layer = (
          colour: string,
          base: number,
          rise: number,
          narrower: number,
        ) =>
          part(
            OrbitShape.Box,
            colour,
            height * base,
            height * rise,
            prop.width - narrower,
            prop.depth - narrower,
          );
        layer(wall, 0, 0.45, 0);
        // Set back a little, the slit is a shadow all round.
        layer(slit, 0.45, 0.2, 0.8);
        layer(edge, 0.65, 0.3, 0);
        layer(roof, 0.95, 0.05, inset);
        break;
      }
      part(
        OrbitShape.Box,
        SCENERY_CONCRETE[prop.tone],
        0,
        height,
        prop.width,
        prop.depth,
      );
      break;
    case SceneryPropKind.Tank:
      part(OrbitShape.Tank, SCENERY_TANK, 0, height, radius * 1.94);
      part(
        OrbitShape.Tank,
        SCENERY_TANK_BAND,
        height * 0.64,
        height * 0.14,
        radius * 2,
      );
      break;
    case SceneryPropKind.Building: {
      const { width, depth, wallTone, roofTone, roofRise, roof } = prop;
      const top = height * 0.88;
      part(
        OrbitShape.Box,
        SCENERY_WALLS[wallTone],
        0,
        top,
        width * 0.93,
        depth * 0.93,
      );
      part(
        OrbitShape.Box,
        SCENERY_GLASS,
        height * 0.61,
        height * 0.14,
        width * 0.95,
        depth * 0.95,
      );
      part(
        roofShapes[roof],
        SCENERY_ROOFS[roofTone],
        top,
        height - top + roofRise,
        width,
        depth,
      );
      break;
    }
  }
}

/** Only visible model positions (including known contacts) may clear scenery. */
export function sceneryBatches(
  hexes: readonly IBoardHex3D[],
  occupied: ReadonlySet<string>,
): ReadonlyMap<OrbitShape, readonly ISceneryInstance[]> {
  const batches: Batches = new Map();
  for (const hex of hexes) {
    if (!hex.terrain || hex.surface.water) continue;
    const compact = occupied.has(hex.key) || hex.links.length > 0;
    const plan = buildSceneryPlan({
      hex: hex.coordinate,
      terrain: hex.terrain,
      occupied: compact,
      subdued: false,
    });
    let trees = 0;
    for (const prop of besideRoad(hex, plan.props)) {
      // Urban blocks can also have an ornamental tree without a woods level.
      if (prop.kind === SceneryPropKind.Tree && hex.treeCount > 0) {
        if (trees >= hex.treeCount) continue;
        trees++;
      }
      addProp(batches, hex, prop, compact);
    }
  }
  return batches;
}
