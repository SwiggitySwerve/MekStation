/** @spec docs/features/playing-a-battle.md */
import type { IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';

import { buildBoard3D, hexToWorld } from '../battleView3d.model';
import { groundMaterials } from '../groundMaterial';
import { paintGround, type IGroundTexture } from '../groundTexture';

const tile = (
  q: number,
  r: number,
  type: TerrainType,
  level = 1,
  elevation = 0,
): IHexTerrain =>
  ({
    coordinate: { q, r },
    elevation,
    features: [{ type, level }],
  }) as IHexTerrain;

function pixel(image: IGroundTexture, x: number, z: number) {
  // Sample the texel on the positive side of an exact pixel boundary.
  const u = Math.floor((x - image.x) * image.scale + 1e-8);
  const v = Math.floor((z - image.z) * image.scale + 1e-8);
  const index = 4 * (v * image.width + u);
  return [...image.data.slice(index, index + 3)];
}

const patch = (image: IGroundTexture, q: number, r: number) => {
  const { x, z } = hexToWorld({ q, r });
  return Array.from({ length: 21 }, (_, i) =>
    pixel(image, x + (i - 10) / 18, z),
  );
};

const brightness = (color: number[]) => color.reduce((a, b) => a + b, 0);

describe('Orbit board texture', () => {
  it('projects the same image across land and water, with north at the first row', () => {
    const image = paintGround(buildBoard3D(1, [tile(0, 0, TerrainType.Water)]));
    const { land, water, map } = groundMaterials(image);
    expect(land.uniforms.groundMap.value).toBe(map);
    expect(water.uniforms.groundMap.value).toBe(map);
    expect(map.image.data).toBe(image.data);
    expect(map.flipY).toBe(false);
    expect(map.generateMipmaps).toBe(true);
    expect(land.uniforms.bounds.value.toArray()).toEqual([
      image.x,
      image.z,
      image.scale / image.width,
      image.scale / image.height,
    ]);
    expect(water.transparent).toBe(true);
    expect(water.depthWrite).toBe(false);
    expect(land.depthWrite).toBe(true);
    land.dispose();
    water.dispose();
    map.dispose();
  });

  it('paints the details of each material family from its own inks', () => {
    const kinds = [
      TerrainType.Clear,
      TerrainType.LightWoods,
      TerrainType.Rough,
      TerrainType.Rubble,
      TerrainType.Pavement,
      TerrainType.Water,
      TerrainType.Sand,
      TerrainType.Mud,
      TerrainType.Snow,
      TerrainType.Ice,
      TerrainType.Swamp,
      TerrainType.PlantedField,
      TerrainType.HeavyIndustrial,
    ];
    const samples = kinds.map((type) =>
      patch(paintGround(buildBoard3D(0, [tile(0, 0, type)])), 0, 0),
    );
    expect(new Set(samples.map((s) => JSON.stringify(s))).size).toBe(
      kinds.length,
    );
    for (const sample of samples)
      expect(new Set(sample.map(brightness)).size).toBeGreaterThan(4);
  });

  it('anchors irregular brushwork in world space regardless of instance order or board origin', () => {
    const board = buildBoard3D(2, []);
    const a = paintGround(board);
    const reordered = paintGround({
      ...board,
      hexes: [...board.hexes].reverse(),
    });
    const expanded = paintGround(buildBoard3D(3, []));
    expect(Buffer.from(a.data).equals(Buffer.from(reordered.data))).toBe(true);
    expect(patch(expanded, -1, 0)).toEqual(patch(a, -1, 0));
    expect(patch(a, -1, 0)).not.toEqual(patch(a, 1, 0));
    expect(new Set(patch(a, 0, 0).map(brightness)).size).toBeGreaterThan(8);
  });

  it('carries the wash across same-level ground and feathers a material change from both sides', () => {
    const grass = paintGround(buildBoard3D(1, []));
    const sand = paintGround(buildBoard3D(1, [tile(0, 1, TerrainType.Sand)]));
    const edge = Math.sqrt(3) / 2;
    expect(pixel(sand, 0, 0)).toEqual(pixel(grass, 0, 0));
    expect(pixel(sand, 0, edge - 0.045)).not.toEqual(
      pixel(grass, 0, edge - 0.045),
    );
    const solid = paintGround(
      buildBoard3D(1, [
        tile(0, 0, TerrainType.Sand),
        tile(0, 1, TerrainType.Sand),
      ]),
    );
    expect(pixel(sand, 0, edge + 0.045)).not.toEqual(
      pixel(solid, 0, edge + 0.045),
    );
  });

  it.each([
    ['pavement', TerrainType.Pavement, []],
    ['industry', TerrainType.HeavyIndustrial, []],
    [
      'a building',
      TerrainType.Sand,
      [{ type: TerrainType.Building, level: 2 }],
    ],
  ] as const)('keeps the edge of %s crisp on both sides', (_, type, extra) => {
    const building = { type: TerrainType.Building, level: 2 };
    const ground = tile(0, 1, type);
    const block = { ...ground, features: [...ground.features, ...extra] };
    const snow = tile(0, 1, TerrainType.Snow);
    const other = { ...snow, features: [...snow.features, building] };
    const strip = (rows: IHexTerrain[], offset: number) => {
      const image = paintGround(buildBoard3D(1, rows));
      return Array.from({ length: 25 }, (_unused, i) =>
        pixel(image, (i - 12) / 36, Math.sqrt(3) / 2 + offset),
      );
    };
    // Neither side changes with the material across a clean edge.
    expect(strip([block], -0.045)).toEqual(strip([other], -0.045));
    expect(strip([block], 0.045)).toEqual(
      strip([block, tile(0, 0, TerrainType.Snow)], 0.045),
    );
  });

  it('lets a natural boundary wander across the grid while leaving the cell interiors distinct', () => {
    const mixed = paintGround(buildBoard3D(1, [tile(0, 1, TerrainType.Snow)]));
    const bare = paintGround(buildBoard3D(1, []));
    const snow = paintGround(
      buildBoard3D(1, [
        tile(0, 0, TerrainType.Snow),
        tile(0, 1, TerrainType.Snow),
      ]),
    );
    const edge = Math.sqrt(3) / 2;
    const cover = Array.from({ length: 25 }, (_, i) => {
      const x = (i - 12) / 36;
      const sample = (texture: IGroundTexture) =>
        brightness(pixel(texture, x, edge - 0.035));
      return (sample(mixed) - sample(bare)) / (sample(snow) - sample(bare));
    });
    expect(Math.max(...cover)).toBeGreaterThan(0.5);
    expect(Math.min(...cover)).toBeLessThan(0.35);
  });

  it('shows shallows, deep water and surf only where water reaches shore', () => {
    const pond = paintGround(buildBoard3D(1, [tile(0, 0, TerrainType.Water)]));
    const lake = paintGround(
      buildBoard3D(1, [
        tile(0, 0, TerrainType.Water),
        tile(0, 1, TerrainType.Water),
      ]),
    );
    const deep = paintGround(
      buildBoard3D(1, [tile(0, 0, TerrainType.Water, 2)]),
    );
    expect(brightness(pixel(pond, 0, 0))).toBeGreaterThan(
      brightness(pixel(deep, 0, 0)),
    );
    expect(pixel(pond, 0, -0.78)).toEqual(pixel(lake, 0, -0.78));
    expect(brightness(pixel(pond, 0, 0.8))).toBeGreaterThan(
      brightness(pixel(lake, 0, 0.8)),
    );
    expect(pixel(pond, 0, 0.94)).not.toEqual(pixel(lake, 0, 0.94));
  });

  it('casts a short shadow at raised edges while keeping the center readable', () => {
    const flat = paintGround(buildBoard3D(1, []));
    const hill = paintGround(
      buildBoard3D(1, [tile(0, 1, TerrainType.Clear, 0, 2)]),
    );
    expect(pixel(hill, 0, 0)).toEqual(pixel(flat, 0, 0));
    expect(brightness(pixel(hill, 0, 0.8))).toBeLessThan(
      brightness(pixel(flat, 0, 0.8)),
    );
  });

  it('keeps outlying cells in bounds when the GPU limits texture dimensions', () => {
    const board = buildBoard3D(1, [
      tile(-40, 1, TerrainType.Rough),
      tile(3, 32, TerrainType.Snow),
    ]);
    const image = paintGround(board, 256);
    expect(Math.max(image.width, image.height)).toBeLessThanOrEqual(256);
    for (const {
      world: { x, z },
    } of board.hexes) {
      expect(pixel(image, x, z)).toHaveLength(3);
      expect(brightness(pixel(image, x, z))).toBeGreaterThan(0);
    }
  });
});
