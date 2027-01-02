/** The shapes of the land past the edge in the 3D view. */
import type { IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { hexNeighbors, coordToKey } from '@/utils/gameplay/hexMath';

import { generateHexesInRadius } from '../../HexMapDisplay/renderHelpers';
import { tabletopHex } from '../../tabletop/tabletopColor';
import {
  buildBoard3D,
  hexToWorld,
  landBoard3D,
  renderedTop,
} from '../battleView3d.model';
import { edgeLine, landBlocks } from '../edgeGeometry';
import { paintLand } from '../groundTexture';

const RADIUS = 6;
const ground = (
  elevation: (q: number, r: number) => number,
  extra: IHexTerrain['features'] = [],
): IHexTerrain[] =>
  generateHexesInRadius(RADIUS).map((coordinate) => ({
    coordinate,
    elevation: elevation(coordinate.q, coordinate.r),
    features: [
      ...(coordinate.q > 4 ? [{ type: TerrainType.Water, level: 1 }] : []),
      ...extra,
    ],
  }));
const board = buildBoard3D(
  RADIUS,
  ground((q, r) => (q > 4 ? 0 : Math.abs(q - r) % 4)),
);
const land = landBoard3D(board);

it('runs one closed line along every outer side, at the height of its hex', () => {
  const points = edgeLine(board);
  const ends = new Map<string, number>();
  for (let i = 0; i < points.length; i += 3) {
    const key = points
      .slice(i, i + 3)
      .map((value) => Math.round(value * 1000))
      .join();
    ends.set(key, (ends.get(key) ?? 0) + 1);
  }
  // Each end of a piece meets another one: no gap where the height changes.
  for (const count of ends.values()) expect(count).toBe(2);
  const level = points.filter((_, i) => i % 6 === 1).length;
  const sides = board.hexes.flatMap((hex) =>
    hexNeighbors(hex.coordinate).filter(
      (next) => !board.byKey.has(coordToKey(next)),
    ),
  );
  expect(level).toBeGreaterThan(sides.length);
  for (const hex of board.hexes) {
    const out = hexNeighbors(hex.coordinate).find(
      (next) => !board.byKey.has(coordToKey(next)),
    );
    if (!out) continue;
    const to = hexToWorld(out);
    const middle = { x: (hex.world.x + to.x) / 2, z: (hex.world.z + to.z) / 2 };
    let found = false;
    for (let i = 0; i < points.length; i += 6) {
      const at = (k: number) => (points[i + k] + points[i + 3 + k]) / 2;
      if (Math.hypot(at(0) - middle.x, at(2) - middle.z) > 1e-6) continue;
      found = true;
      expect(at(1)).toBeGreaterThan(renderedTop(hex));
      expect(at(1)).toBeLessThan(renderedTop(hex) + 0.02);
    }
    expect(found).toBe(true);
  }
});

it('stands a block on each near hex and fewer, wider ones further out', () => {
  const blocks = landBlocks(land);
  const at = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;
  const near = new Map(
    blocks.filter(({ size }) => size === 1).map((b) => [at(b.x, b.z), b]),
  );
  const far = blocks.filter(({ size }) => size > 1);
  land.beyond.cells.forEach(({ ring }, i) => {
    const hex = land.hexes[i];
    const top = renderedTop(hex);
    const block = near.get(at(hex.world.x, hex.world.z));
    if (ring <= 6) expect(block?.top).toBe(top);
    else {
      expect(block).toBeUndefined();
      // Some wide block covers the middle of every far hex.
      const reach = ({ x, z, size }: (typeof far)[number]) =>
        Math.hypot(x - hex.world.x, z - hex.world.z) <= size;
      expect(far.some(reach)).toBe(true);
    }
  });
  // None of them stands above a near hex that it reaches under.
  for (const wide of far)
    for (const hex of near.values())
      if (Math.hypot(wide.x - hex.x, wide.z - hex.z) < wide.size - 1)
        expect(wide.top).toBeLessThan(hex.top);
  const hexes = land.beyond.cells.filter(({ ring }) => ring > 6).length;
  expect(far.length).toBeLessThan(hexes / 4);
});

it('carries a shore and its water over the edge', () => {
  const sea = board.hexes.filter(
    (hex) => hex.coordinate.q === RADIUS && Math.abs(hex.coordinate.r + 3) < 2,
  );
  expect(sea).not.toHaveLength(0);
  for (const hex of sea) expect(hex.shores).toEqual([]);
});

it('keeps the drawn land when smoke and mines come onto the board', () => {
  const before = ground(() => 1);
  const clear = landBoard3D(buildBoard3D(RADIUS, before));
  const smoke = ground(
    () => 1,
    [
      { type: TerrainType.Smoke, level: 1 },
      { type: TerrainType.Mines, level: 1 },
    ],
  );
  expect(landBoard3D(buildBoard3D(RADIUS, smoke))).toBe(clear);
  expect(
    landBoard3D(
      buildBoard3D(
        RADIUS,
        ground(() => 2),
      ),
    ),
  ).not.toBe(clear);
});

it('leaves the frame of the camera to the board', () => {
  const furthest = Math.max(
    ...board.hexes.map(({ world }) => Math.hypot(world.x, world.z)),
  );
  expect(board.extent).toBe(furthest);
  expect(board.hexes).toHaveLength(generateHexesInRadius(RADIUS).length);
});

it('paints every hex of the land, with ink on the near ones only', () => {
  const image = paintLand(land, 2048);
  const inks = new Map<boolean, number>([
    [true, 0],
    [false, 0],
  ]);
  land.hexes.forEach((hex, i) => {
    const near = land.beyond.cells[i].ring <= 6;
    const colours = new Set<string>();
    for (const [dx, dz] of [
      [0, 0],
      [0.4, 0.2],
      [-0.4, 0.3],
      [0.1, -0.5],
    ]) {
      const x = Math.floor((hex.world.x + dx - image.x) * image.scale);
      const z = Math.floor((hex.world.z + dz - image.z) * image.scale);
      const at = 4 * (x + z * image.width);
      const texel = image.data.slice(at, at + 4);
      expect(texel[3]).toBe(255);
      colours.add(tabletopHex([...texel.slice(0, 3)]));
    }
    if (!near) expect([...colours]).toEqual([hex.colour]);
    inks.set(near, inks.get(near)! + Number(colours.size > 1));
  });
  expect(inks.get(true)).toBeGreaterThan(50);
});
