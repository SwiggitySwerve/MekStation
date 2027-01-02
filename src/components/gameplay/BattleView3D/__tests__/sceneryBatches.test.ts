/** @spec docs/features/playing-a-battle.md */
import { createRoot, extend } from '@react-three/fiber';
import { act } from '@testing-library/react';
import { createElement } from 'react';
import * as THREE from 'three';

import type {
  IHexTerrain,
  ITerrainFeature,
  IUnitToken,
} from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { TERRAIN_COLORS } from '@/constants/terrain';
import { GameSide, TerrainType } from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';

import { makeToken } from '../../HexMapDisplay/__tests__/mapFixtures.test-helpers';
import {
  SCENERY_OCCUPIED_CLEAR_RADIUS,
  SCENERY_OCCUPIED_MAX_HEIGHT,
} from '../../tabletop/sceneryModel';
import { SCENERY_BUNKER } from '../../tabletop/sceneryPalette';
import {
  RAMPART_BANK,
  RAMPART_EDGE,
  RAMPART_HATCHES,
} from '../../terrain/RampartBank';
import { roadHalfWidth } from '../../terrain/TerrainRoadNetwork.model';
import { TRENCH_POINTS, TRENCH_STROKES } from '../../terrain/TrenchLine';
import {
  buildBoard3D,
  buildTokens3D,
  type IBoardHex3D,
} from '../battleView3d.model';
import { BattlefieldScenery } from '../BattleView3D.scenery';
import { OrbitShape, sceneryBatches } from '../sceneryBatches';

function cell(
  q: number,
  type: TerrainType,
  extra: readonly ITerrainFeature[] = [],
  level = 1,
): IBoardHex3D {
  const terrain: IHexTerrain = {
    coordinate: { q, r: 0 },
    elevation: 2,
    features: [{ type, level }, ...extra],
  };
  return buildBoard3D(0, [terrain]).byKey.get(`${q},0`)!;
}

const empty = new Set<string>();
const woods = (q: number) => cell(q, TerrainType.HeavyWoods);
const pieces = (hex: IBoardHex3D, occupied = empty) =>
  [...sceneryBatches([hex], occupied)].flatMap(([kind, instances]) =>
    instances.map((p) => ({
      ...p,
      radius: [
        OrbitShape.Box,
        OrbitShape.Gable,
        OrbitShape.Hip,
        OrbitShape.Shed,
      ].includes(kind)
        ? Math.hypot(p.width, p.depth) / 2
        : Math.max(p.width, p.depth) / 2,
    })),
  );

async function forest() {
  const hex = woods(0);
  const board = buildBoard3D(0, [hex.terrain!]);
  const scene = new THREE.Scene();
  extend({
    Group: THREE.Group,
    InstancedMesh: THREE.InstancedMesh,
    MeshBasicMaterial: THREE.MeshBasicMaterial,
    MeshStandardMaterial: THREE.MeshStandardMaterial,
  });
  const root = createRoot(document.createElement('canvas'));
  // jsdom has no WebGL context. Fiber and Three still build real meshes.
  const gl = { render() {}, setSize() {}, setPixelRatio() {} };
  await root.configure({ scene, gl, frameloop: 'never' });
  const draw = async (...units: IUnitToken[]) => {
    const tokens = buildTokens3D(units, board);
    await act(async () => {
      root.render(createElement(BattlefieldScenery, { board, tokens }));
    });
    const trunks = scene.getObjectByName('battle-scenery-trunk');
    if (!(trunks instanceof THREE.InstancedMesh))
      throw new Error('Missing trunks');
    return trunks;
  };
  const unmount = async () => {
    await act(async () => {
      root.unmount();
    });
  };
  return { draw, unmount, hex, scene };
}

describe('Orbit terrain props', () => {
  it('batches the forest without intercepting picks through a tree', async () => {
    const { draw, unmount, hex, scene } = await forest();
    try {
      const trunks = await draw();
      expect(trunks.count).toBe(hex.treeCount);
      const matrix = new THREE.Matrix4();
      trunks.getMatrixAt(0, matrix);
      const origin = new THREE.Vector3().setFromMatrixPosition(matrix);
      origin.y += 2;
      const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0));
      // Prove the ray crosses a real trunk before checking the opt-out.
      const hits: THREE.Intersection[] = [];
      THREE.InstancedMesh.prototype.raycast.call(trunks, ray, hits);
      expect(hits.length).toBeGreaterThan(0);
      expect(ray.intersectObject(scene, true).length).toBe(0);
    } finally {
      await unmount();
    }
  });

  it('opens a clearing only at the projected contact and restores it when lost', async () => {
    const { draw, unmount, hex } = await forest();
    try {
      const layout = async (...units: IUnitToken[]) =>
        Array.from((await draw(...units)).instanceMatrix.array);
      const full = await layout();
      const opponent = makeToken({
        side: GameSide.Opponent,
        position: hex.coordinate,
      });
      const occupied = await layout(opponent);
      expect(occupied).not.toEqual(full);
      const contact = { ...opponent, fogStatus: 'lastKnown' as const };
      const elsewhere = { q: 1, r: 0 };
      expect(
        await layout({ ...contact, lastKnownPosition: elsewhere }),
      ).toEqual(full);
      expect(
        await layout({
          ...contact,
          position: elsewhere,
          lastKnownPosition: hex.coordinate,
        }),
      ).toEqual(occupied);
      expect(await layout({ ...opponent, fogStatus: 'hidden' })).toEqual(full);
    } finally {
      await unmount();
    }
  });

  it('keeps clear terrain, water and bridges free of standing scenery', () => {
    const wet = cell(0, TerrainType.Water, [
      { type: TerrainType.Bridge, level: 1 },
    ]);
    expect(sceneryBatches([cell(1, TerrainType.Clear), wet], empty).size).toBe(
      0,
    );
  });

  it('anchors varied layered trees to each hex, independently of board order', () => {
    const a = woods(-3);
    const b = woods(5);
    const both = sceneryBatches([a, b], empty);
    const one = sceneryBatches([a], empty);
    for (const [kind, parts] of one) {
      expect(both.get(kind)?.filter((p) => p.x < 0)).toEqual(parts);
      expect(
        sceneryBatches([b, a], empty)
          .get(kind)
          ?.filter((p) => p.x < 0),
      ).toEqual(parts);
    }
    const trunks = both.get(OrbitShape.Trunk)!;
    expect(trunks.length).toBeGreaterThan(0);
    expect(new Set(trunks.map((t) => t.yaw)).size).toBeGreaterThan(2);
    const pines = both.get(OrbitShape.Pine)!;
    expect(new Set(pines.map((t) => t.colour)).size).toBeGreaterThan(2);
    expect(both.get(OrbitShape.Shade)!.length).toBeGreaterThanOrEqual(
      trunks.length,
    );
    for (const stem of trunks) {
      expect(stem.y - stem.height / 2).toBeCloseTo(a.topY);
      const tiers = [OrbitShape.Pine, OrbitShape.Facet].flatMap((kind) =>
        (both.get(kind) ?? []).filter((t) => t.x === stem.x && t.z === stem.z),
      );
      expect(tiers.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps heavy woods denser than light, and jungle visibly wooded', () => {
    const count = (hex: IBoardHex3D) =>
      sceneryBatches([hex], empty).get(OrbitShape.Trunk)!.length;
    expect(count(woods(2))).toBeGreaterThan(
      count(cell(2, TerrainType.LightWoods)),
    );
    expect(count(cell(2, TerrainType.Jungle, [], 3))).toBeGreaterThan(
      count(woods(2)),
    );
  });

  it.each([
    TerrainType.HeavyWoods,
    TerrainType.Building,
    TerrainType.Rough,
    TerrainType.HeavyIndustrial,
  ])(
    'leaves the visible miniature clear and keeps %s grounded on its own hex',
    (type) => {
      const hex = cell(0, type);
      const occupied = pieces(hex, new Set([hex.key]));
      expect(occupied.length).toBeGreaterThan(0);
      for (const part of occupied) {
        const distance = Math.hypot(part.x, part.z);
        expect(distance - part.radius).toBeGreaterThanOrEqual(
          SCENERY_OCCUPIED_CLEAR_RADIUS / HEX_SIZE - 1e-6,
        );
        expect(distance + part.radius).toBeLessThan(Math.sqrt(3) / 2);
        expect(part.y + part.height / 2).toBeLessThanOrEqual(
          hex.topY + SCENERY_OCCUPIED_MAX_HEIGHT / HEX_SIZE + 1e-6,
        );
      }
    },
  );

  it('builds a bunker dark with a yellow edge, round a unit and beside a road', () => {
    const bunker = cell(0, TerrainType.Clear, [bunkerAt(0, 0)]);
    const colours = (hex: IBoardHex3D, occupied = empty) =>
      sceneryBatches([hex], occupied)
        .get(OrbitShape.Box)!
        .map(({ colour }) => colour);
    const { wall, slit, edge, roof } = SCENERY_BUNKER;
    expect(colours(bunker)).toEqual([wall, slit, edge, roof]);
    const around = sceneryBatches([bunker], new Set([bunker.key])).get(
      OrbitShape.Box,
    )!;
    expect(around).toHaveLength(6 * 4);
    for (const { x, z, depth } of around)
      expect(Math.hypot(x, z) - depth / 2).toBeGreaterThanOrEqual(
        SCENERY_OCCUPIED_CLEAR_RADIUS / HEX_SIZE,
      );
    const road = cell(0, TerrainType.Road, [bunkerAt(0, 0)]);
    expect(road.links).toEqual([0, 3]);
    expect(colours(road)).toContain(edge);
    for (const part of pieces(road))
      expect(Math.abs(part.x) - part.radius).toBeGreaterThanOrEqual(
        roadHalfWidth(false) - 1e-6,
      );
  });

  it('leaves a lane for every road arm including the isolated north-south road', () => {
    const road = cell(0, TerrainType.HeavyWoods, [
      { type: TerrainType.Road, level: 1 },
    ]);
    expect(road.links).toEqual([0, 3]);
    const width = roadHalfWidth(false);
    const roadside = pieces(road);
    expect(roadside.length).toBeGreaterThan(0);
    for (const part of roadside)
      expect(Math.abs(part.x) - part.radius).toBeGreaterThanOrEqual(
        width - 1e-6,
      );
    const fork = pieces({ ...road, links: [1, 3, 5] });
    expect(fork.length).toBeGreaterThan(0);
    for (const part of fork) {
      for (const angle of [-Math.PI / 6, Math.PI / 2, (-5 * Math.PI) / 6]) {
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        const t = Math.max(0, part.x * dx + part.z * dz);
        expect(
          Math.hypot(part.x - t * dx, part.z - t * dz) - part.radius,
        ).toBeGreaterThanOrEqual(width - 1e-6);
      }
    }
  });

  it('distinguishes rocks, broken masonry, rooftops and industrial storage', () => {
    const batches = (type: TerrainType) =>
      sceneryBatches([cell(1, type)], empty);
    expect(batches(TerrainType.Rough).has(OrbitShape.Facet)).toBe(true);
    expect(batches(TerrainType.Rough).has(OrbitShape.Box)).toBe(false);
    expect(batches(TerrainType.Rubble).has(OrbitShape.Box)).toBe(true);
    expect(batches(TerrainType.HeavyIndustrial).has(OrbitShape.Tank)).toBe(
      true,
    );
    expect(
      new Set(
        batches(TerrainType.Building)
          .get(OrbitShape.Box)!
          .map((p) => p.colour),
      ).size,
    ).toBeGreaterThan(1);
  });
});

describe('field works', () => {
  const works = (type: TerrainType, extra: readonly ITerrainFeature[] = []) =>
    pieces(cell(0, type, extra));

  it('lays the trench along the zigzag of the Tabletop, in its two colours', () => {
    const drawn = works(TerrainType.Trench).filter(({ colour }) =>
      TRENCH_STROKES.some((stroke) => stroke.color === colour),
    );
    expect(drawn.length).toBeGreaterThan(0);
    for (const { color } of TRENCH_STROKES) {
      const line = drawn.filter(({ colour }) => colour === color);
      expect(line).toHaveLength(TRENCH_POINTS.length - 1);
      line.forEach((part, index) => {
        const [x, y] = TRENCH_POINTS[index];
        const [nextX, nextY] = TRENCH_POINTS[index + 1];
        expect(part.x).toBeCloseTo((x + nextX) / 2 / HEX_SIZE);
        expect(part.z).toBeCloseTo((y + nextY) / 2 / HEX_SIZE);
        // Its length runs along the stretch.
        expect(Math.cos(part.yaw)).toBeCloseTo(
          (nextX - x) / Math.hypot(nextX - x, nextY - y),
        );
      });
    }
  });

  it('draws the bank of a rampart in the colours of the Tabletop, as wide as there', () => {
    const drawn = works(TerrainType.Rampart);
    const bank = drawn.filter(
      ({ colour }) => colour === TERRAIN_COLORS[TerrainType.Rampart],
    );
    expect(bank).toHaveLength(1);
    expect(bank[0].width * HEX_SIZE).toBeCloseTo(
      RAMPART_BANK[3][0] - RAMPART_BANK[0][0],
    );
    const ribs = drawn.filter(
      ({ colour, width, depth }) =>
        colour === RAMPART_EDGE && Math.min(width, depth) * HEX_SIZE < 10,
    );
    expect(ribs).toHaveLength(RAMPART_HATCHES.length);
  });

  it.each([TerrainType.Trench, TerrainType.Rampart])(
    'stands the %s on the height of its hex',
    (type) => {
      const hex = cell(0, type);
      expect(hex.topY).toBeGreaterThan(0);
      for (const { y, height } of works(type))
        expect(y - height / 2).toBeCloseTo(hex.topY);
    },
  );

  it('shows works on ground that holds something else, and none without them', () => {
    const kinds = (parts: ReturnType<typeof works>) =>
      parts.filter(({ colour }) => colour === TRENCH_STROKES[0].color).length;
    expect(
      kinds(
        works(TerrainType.LightWoods, [{ type: TerrainType.Trench, level: 1 }]),
      ),
    ).toBe(TRENCH_POINTS.length - 1);
    expect(kinds(works(TerrainType.LightWoods))).toBe(0);
    expect(kinds(works(TerrainType.Clear))).toBe(0);
  });
});
