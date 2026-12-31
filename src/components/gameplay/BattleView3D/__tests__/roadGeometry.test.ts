/** @spec docs/features/playing-a-battle.md */
import { TerrainType, type IHexTerrain } from '@/types/gameplay';

import {
  BRIDGE,
  ROAD,
  roadHalfWidth,
} from '../../terrain/TerrainRoadNetwork.model';
import { BAND_TINT_LIFT } from '../bandGeometry';
import {
  buildBoard3D,
  hexToWorld,
  WATER_HALF_HEIGHT,
} from '../battleView3d.model';
import { buildRoadGeometry } from '../roadGeometry';

function road(q: number, r: number, elevation = 0): IHexTerrain {
  return {
    coordinate: { q, r },
    elevation,
    features: [{ type: TerrainType.Road, level: 1 }],
  };
}
const axis = (vertices: readonly number[], n: number) =>
  vertices.filter((_, i) => i % 3 === n);

describe('Orbit roads', () => {
  it('leaves ordinary land alone', () => {
    expect(buildRoadGeometry(buildBoard3D(2, []))).toHaveLength(0);
  });

  it('runs an isolated road north to south under tactical overlays', () => {
    const layers = buildRoadGeometry(buildBoard3D(1, [road(0, 0)]));
    expect(layers.map((l) => l.colour)).toEqual([
      ROAD.shoulder.color,
      ROAD.asphalt.color,
      ROAD.centre.color,
    ]);
    const verts = layers[0].positions;
    expect(Math.max(...axis(verts, 0))).toBeCloseTo(roadHalfWidth(false));
    expect(Math.min(...axis(verts, 2))).toBeCloseTo(-Math.sqrt(3) / 2);
    expect(Math.max(...axis(verts, 2))).toBeCloseTo(Math.sqrt(3) / 2);
    for (const { positions } of layers) {
      expect(positions.length % 9).toBe(0);
      expect(Math.min(...axis(positions, 1))).toBeGreaterThan(0);
      expect(Math.max(...axis(positions, 1))).toBeLessThan(BAND_TINT_LIFT);
    }
  });

  it('joins both sides of the same diagonal edge at negative coordinates', () => {
    const roads = [road(-2, 0), road(-1, 0)];
    const layers = buildRoadGeometry(buildBoard3D(2, roads));
    expect(buildRoadGeometry(buildBoard3D(2, [...roads].reverse()))).toEqual(
      layers,
    );
    const a = hexToWorld(roads[0].coordinate);
    const b = hexToWorld(roads[1].coordinate);
    const positions = layers[0].positions;
    for (const side of [-1, 1]) {
      const w = side * roadHalfWidth(false);
      const x = (a.x + b.x) / 2 - w / 2;
      const z = (a.z + b.z) / 2 + (Math.sqrt(3) * w) / 2;
      const touching = new Set<number>();
      for (let i = 0; i < positions.length; i += 9) {
        for (let j = i; j < i + 9; j += 3) {
          if (Math.hypot(positions[j] - x, positions[j + 2] - z) < 1e-6) {
            touching.add(
              Math.sign(
                (positions[i] + positions[i + 3] + positions[i + 6]) / 3 -
                  (a.x + b.x) / 2,
              ),
            );
          }
        }
      }
      expect(touching).toEqual(new Set([-1, 1]));
    }
  });

  it('keeps bridge planks above the water and below movement tint', () => {
    const bridge = {
      ...road(0, 0),
      features: [
        { type: TerrainType.Water, level: 2 },
        { type: TerrainType.Bridge, level: 1 },
      ],
    };
    const layers = buildRoadGeometry(buildBoard3D(1, [bridge]));
    expect(layers.map((l) => l.colour)).toEqual([
      BRIDGE.rail.color,
      BRIDGE.deck.color,
      BRIDGE.planks.color,
    ]);
    for (const { positions } of layers) {
      expect(Math.min(...axis(positions, 1))).toBeGreaterThan(
        WATER_HALF_HEIGHT,
      );
      expect(Math.max(...axis(positions, 1))).toBeLessThan(
        WATER_HALF_HEIGHT + BAND_TINT_LIFT,
      );
    }
  });
});
