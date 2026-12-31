/**
 * Road and bridge paint in world coordinates. Each arm meets the neighbouring
 * hex at the edge midpoint. Steps follow the exposed face of a terrace.
 * @spec docs/features/playing-a-battle.md
 */
import { HEX_SIZE } from '@/constants/hexMap';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { BRIDGE, ROAD } from '../terrain/TerrainRoadNetwork.model';
import {
  BRIDGE_LIFT,
  hexToWorld,
  renderedTop,
  type IBoard3D,
} from './battleView3d.model';

interface IRoadLayer {
  readonly colour: string;
  readonly positions: number[];
}

type Point = readonly [number, number, number];

/** One batch per paint colour, packed into one mesh on the GPU. */
export function buildRoadGeometry(board: IBoard3D): readonly IRoadLayer[] {
  const layers = new Map<string, IRoadLayer>();
  for (const hex of board.hexes) {
    if (!hex.links.length) continue;
    const { x, z } = hex.world;
    const neighbours = hexNeighbors(hex.coordinate);
    const arms = hex.links.map((direction) => {
      const next = neighbours[direction];
      const other = board.byKey.get(coordToKey(next));
      const end = hexToWorld(next);
      const dx = (end.x - x) / 2;
      const dz = (end.z - z) / 2;
      const length = Math.hypot(dx, dz);
      const rise = other?.links.length
        ? renderedTop(other) - renderedTop(hex)
        : 0;
      return { ux: dx / length, uz: dz / length, length, rise };
    });

    // Leave room for the movement tint, contour, and path above these layers.
    const paint = (
      stroke: { color: string; width: number; dash?: string },
      lift: number,
    ) => {
      const layer = layers.get(stroke.color) ?? {
        colour: stroke.color,
        positions: [],
      };
      layers.set(stroke.color, layer);
      const { positions } = layer;
      const y = renderedTop(hex) + lift;
      const half = stroke.width / (2 * HEX_SIZE);
      const dash = stroke.dash?.split(' ').map((v) => Number(v) / HEX_SIZE);
      // A rounded join fills the gap at bends and caps a dead end.
      if (!dash) {
        const rim = (i: number): Point => [
          x + half * Math.cos((i * Math.PI) / 6),
          y,
          z + half * Math.sin((i * Math.PI) / 6),
        ];
        for (let i = 0; i < 12; i++)
          positions.push(x, y, z, ...rim(i), ...rim(i + 1));
      }
      for (const { ux, uz, length, rise } of arms) {
        const point = (d: number, offset: number, h: number): Point => [
          x + d * ux - offset * uz,
          h,
          z + d * uz + offset * ux,
        ];
        const strip = (a: number, b: number, high = y) => {
          const left = point(a, -half, y);
          const right = point(a, half, y);
          const farLeft = point(b, -half, high);
          const farRight = point(b, half, high);
          positions.push(
            ...left,
            ...right,
            ...farLeft,
            ...farLeft,
            ...right,
            ...farRight,
          );
        };
        if (dash) {
          const [mark, gap] = dash;
          for (let d = 0; d < length; d += mark + gap)
            strip(d, Math.min(length, d + mark));
        } else {
          strip(0, length);
          // A slight setback keeps the stripe clear of the cliff face.
          if (rise > 0) strip(length - lift, length - lift, y + rise);
        }
      }
    };
    if (hex.surface.bridge) {
      paint(BRIDGE.rail, BRIDGE_LIFT.rail);
      paint(BRIDGE.deck, BRIDGE_LIFT.deck);
      paint(BRIDGE.planks, BRIDGE_LIFT.planks);
    } else {
      paint(ROAD.shoulder, 0.002);
      paint(ROAD.asphalt, 0.005);
      paint(ROAD.centre, 0.008);
    }
  }
  return [...layers.values()];
}
