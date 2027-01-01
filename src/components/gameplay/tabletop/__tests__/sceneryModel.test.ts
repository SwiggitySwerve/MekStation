import type { IHexTerrain, ITerrainFeature } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { TerrainType } from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { identitySeed } from '@/utils/gameplay/identitySeed';

import {
  buildSceneryPlan,
  SCENERY_FOOTPRINT_RADIUS,
  SCENERY_OCCUPIED_CLEAR_RADIUS,
  SceneryPropKind,
  type ISceneryPlan,
  type ISceneryProp,
} from '../sceneryModel';

function cell(
  q: number,
  r: number,
  ...features: ITerrainFeature[]
): IHexTerrain {
  return { coordinate: { q, r }, elevation: 0, features };
}

const lightBuilding: ITerrainFeature = {
  type: TerrainType.Building,
  level: 1,
  constructionFactor: 15,
};

function plan(
  terrain: IHexTerrain | undefined,
  options: { occupied?: boolean; subdued?: boolean } = {},
): ISceneryPlan {
  const hex = terrain?.coordinate ?? { q: 0, r: 0 };
  return buildSceneryPlan({
    hex,
    terrain,
    occupied: options.occupied ?? false,
    subdued: options.subdued ?? false,
  });
}

function signature(p: ISceneryPlan): string {
  return p.props
    .map((prop) =>
      prop.kind === SceneryPropKind.Building
        ? `${prop.roof}:${prop.wallTone}:${prop.roofTone}:${prop.width.toFixed(1)}x${prop.depth.toFixed(1)}:${prop.yaw.toFixed(2)}`
        : `${prop.kind}:${prop.variant}`,
    )
    .join('|');
}

function reach(prop: ISceneryProp): number {
  return Math.hypot(prop.x, prop.y) + prop.radius;
}

describe('tabletop scenery model', () => {
  it('draws nothing for open ground, water and missing terrain', () => {
    expect(plan(undefined).props).toEqual([]);
    expect(plan(cell(0, 0)).props).toEqual([]);
    expect(
      plan(cell(0, 0, { type: TerrainType.Water, level: 2 })).props,
    ).toEqual([]);
    expect(
      plan(cell(0, 0, { type: TerrainType.Road, level: 0 })).props,
    ).toEqual([]);
  });

  it('is deterministic for the same coordinate and terrain', () => {
    const a = plan(cell(3, -2, lightBuilding));
    const b = plan(cell(3, -2, lightBuilding));
    expect(a).toEqual(b);
  });

  it('builds a small settlement of several low buildings on light urban hexes', () => {
    const counts = Array.from({ length: 12 }, (_, i) =>
      plan(cell(i, -i, lightBuilding)).props.filter(
        (prop) => prop.kind === SceneryPropKind.Building,
      ),
    );
    for (const buildings of counts) {
      expect(buildings.length).toBeGreaterThanOrEqual(2);
      expect(buildings.length).toBeLessThanOrEqual(3);
    }
    expect(counts.some((b) => b.length === 3)).toBe(true);
    expect(counts.some((b) => b.length === 2)).toBe(true);
  });

  it('groups light urban buildings into one aligned, inset block per hex', () => {
    const yaws = new Set<string>();
    for (let q = -6; q <= 6; q++) {
      for (let r = -6; r <= 6; r++) {
        const props = plan(cell(q, r, lightBuilding)).props;
        expect(props.length).toBeLessThanOrEqual(4);
        const buildings = props.flatMap((p) =>
          p.kind === SceneryPropKind.Building ? [p] : [],
        );
        expect(buildings.length).toBeGreaterThanOrEqual(2);
        expect(buildings.length).toBeLessThanOrEqual(3);
        const yaw = buildings[0].yaw;
        yaws.add(yaw.toFixed(1));
        const local = buildings.map((b) => {
          // One shared street axis per block.
          expect(b.yaw).toBe(yaw);
          // Slightly larger, still low, and held back from the shared edge.
          expect(Math.max(b.width, b.depth)).toBeGreaterThanOrEqual(9.5);
          expect(b.height).toBeLessThanOrEqual(10);
          expect(reach(b)).toBeLessThanOrEqual(SCENERY_FOOTPRINT_RADIUS - 4);
          const u = b.x * Math.cos(yaw) + b.y * Math.sin(yaw);
          const v = -b.x * Math.sin(yaw) + b.y * Math.cos(yaw);
          return {
            u0: u - b.width / 2,
            u1: u + b.width / 2,
            v0: v - b.depth / 2,
            v1: v + b.depth / 2,
          };
        });
        // In the shared frame each building sits within a narrow alley of
        // a neighbour and never overlaps it: a compact block, not a scatter.
        local.forEach((a, i) => {
          const gaps = local
            .filter((_, j) => j !== i)
            .map((b) => {
              const du = Math.max(b.u0 - a.u1, a.u0 - b.u1);
              const dv = Math.max(b.v0 - a.v1, a.v0 - b.v1);
              expect(Math.max(du, dv)).toBeGreaterThanOrEqual(1 - 1e-9);
              return Math.max(du, dv);
            });
          expect(Math.min(...gaps)).toBeLessThanOrEqual(3.5 + 1e-9);
        });
      }
    }
    // Axes still vary across the map.
    expect(yaws.size).toBeGreaterThanOrEqual(4);
  });

  it('never stamps identical settlements across a block of adjacent light urban hexes', () => {
    const block: string[] = [];
    for (let q = -3; q <= 3; q++) {
      for (let r = -3; r <= 3; r++) {
        if (Math.abs(q + r) > 3) continue;
        block.push(signature(plan(cell(q, r, lightBuilding))));
      }
    }
    expect(new Set(block).size).toBe(block.length);
    const roofs = new Set(
      block.flatMap((s) => s.split('|').map((part) => part.split(':')[0])),
    );
    expect(roofs.size).toBeGreaterThanOrEqual(3);
    const tones = new Set(
      block.flatMap((s) => s.split('|').map((part) => part.split(':')[2])),
    );
    expect(tones.size).toBeGreaterThanOrEqual(4);
  });

  it('gives heavier construction fewer, larger, flat-roofed blocks', () => {
    const heavy = plan(
      cell(1, 1, {
        type: TerrainType.Building,
        level: 3,
        constructionFactor: 80,
      }),
    ).props.filter((p) => p.kind === SceneryPropKind.Building);
    const light = plan(cell(1, 1, lightBuilding)).props.filter(
      (p) => p.kind === SceneryPropKind.Building,
    );
    expect(heavy.length).toBeLessThanOrEqual(2);
    const area = (props: readonly ISceneryProp[]) =>
      Math.max(
        ...props.map((p) =>
          p.kind === SceneryPropKind.Building ? p.width * p.depth : 0,
        ),
      );
    expect(area(heavy)).toBeGreaterThan(area(light));
    expect(
      heavy.every(
        (p) => p.kind === SceneryPropKind.Building && p.roof === 'flat',
      ),
    ).toBe(true);
  });

  it('keeps every footprint inside the hex top for every scenery class and coordinate', () => {
    const features: ITerrainFeature[] = [
      lightBuilding,
      { type: TerrainType.Building, level: 2, constructionFactor: 40 },
      { type: TerrainType.Building, level: 4, constructionFactor: 120 },
      { type: TerrainType.LightWoods, level: 1 },
      { type: TerrainType.HeavyWoods, level: 2 },
      { type: TerrainType.Rough, level: 1 },
      { type: TerrainType.Rubble, level: 1 },
      { type: TerrainType.HeavyIndustrial, level: 1 },
    ];
    for (const feature of features) {
      for (let q = -6; q <= 6; q++) {
        for (const occupied of [false, true]) {
          for (const subdued of [false, true]) {
            const p = plan(cell(q, 2 - q, feature), { occupied, subdued });
            for (const prop of p.props) {
              expect(reach(prop)).toBeLessThanOrEqual(
                SCENERY_FOOTPRINT_RADIUS + 1e-9,
              );
            }
          }
        }
      }
    }
  });

  it('stands the trees of jungle as thick as woods of its level', () => {
    const kinds = (type: TerrainType, level: number) =>
      plan(cell(2, 1, { type, level })).props.map(({ kind }) => kind);
    const { HeavyWoods, Jungle, LightWoods } = TerrainType;
    expect(kinds(Jungle, 1)).toEqual(kinds(LightWoods, 1));
    expect(kinds(Jungle, 3)).toEqual(kinds(HeavyWoods, 1));
    expect(kinds(Jungle, 1)).not.toEqual(kinds(HeavyWoods, 1));
  });

  it('keeps the unit footprint clear and props short on occupied hexes', () => {
    for (let q = -5; q <= 5; q++) {
      for (const feature of [
        lightBuilding,
        { type: TerrainType.HeavyWoods, level: 2 },
        { type: TerrainType.Rubble, level: 1 },
        {
          type: TerrainType.Building,
          level: 4,
          constructionFactor: 90,
        },
      ] as ITerrainFeature[]) {
        const free = plan(cell(q, -q, feature));
        const busy = plan(cell(q, -q, feature), { occupied: true });
        expect(busy.props.length).toBeGreaterThan(0);
        for (const prop of busy.props) {
          expect(
            Math.hypot(prop.x, prop.y) - prop.radius,
          ).toBeGreaterThanOrEqual(SCENERY_OCCUPIED_CLEAR_RADIUS - 1e-9);
          expect(prop.height).toBeLessThanOrEqual(11);
        }
        const tallest = (p: ISceneryPlan) =>
          Math.max(...p.props.map((prop) => prop.height));
        expect(tallest(busy)).toBeLessThanOrEqual(tallest(free));
      }
    }
  });

  it('grows heavy woods in taller, denser tiers than light woods', () => {
    let light = 0;
    let heavy = 0;
    let lightTall = 0;
    let heavyTall = 0;
    for (let q = 0; q < 10; q++) {
      const l = plan(cell(q, 1, { type: TerrainType.LightWoods, level: 1 }));
      const h = plan(cell(q, 1, { type: TerrainType.HeavyWoods, level: 2 }));
      light += l.props.length;
      heavy += h.props.length;
      lightTall = Math.max(lightTall, ...l.props.map((p) => p.height));
      heavyTall = Math.max(heavyTall, ...h.props.map((p) => p.height));
      const sizes = new Set(h.props.map((p) => p.height.toFixed(1)));
      expect(sizes.size).toBeGreaterThan(2);
    }
    expect(heavy).toBeGreaterThan(light * 1.4);
    expect(heavyTall).toBeGreaterThan(lightTall);
  });

  it('scatters weathered stones on rough ground and broken walls on rubble', () => {
    const rough = plan(cell(2, 2, { type: TerrainType.Rough, level: 1 }));
    expect(rough.props.length).toBeGreaterThan(1);
    expect(rough.props.every((p) => p.kind === SceneryPropKind.Rock)).toBe(
      true,
    );
    const rubble = plan(cell(2, 2, { type: TerrainType.Rubble, level: 1 }));
    const kinds = new Set(rubble.props.map((p) => p.kind));
    expect(kinds.has(SceneryPropKind.Rock)).toBe(true);
    expect(kinds.has(SceneryPropKind.Block)).toBe(true);
  });

  it('adds minor industrial details on heavy industrial ground', () => {
    const kinds = new Set(
      plan(
        cell(4, 0, { type: TerrainType.HeavyIndustrial, level: 1 }),
      ).props.map((p) => p.kind),
    );
    expect(kinds.has(SceneryPropKind.Tank)).toBe(true);
  });

  it('thins the outside apron and marks it subdued', () => {
    let full = 0;
    let quiet = 0;
    for (let q = 0; q < 10; q++) {
      const feature = { type: TerrainType.HeavyWoods, level: 2 };
      full += plan(cell(q, 0, feature)).props.length;
      const p = plan(cell(q, 0, feature), { subdued: true });
      quiet += p.props.length;
      expect(p.subdued).toBe(true);
    }
    expect(quiet).toBeLessThan(full);
    expect(quiet).toBeGreaterThan(0);
  });
});

describe('a bunker', () => {
  const isBunkerArt = (p: ISceneryPlan) =>
    p.props.length > 0 &&
    p.props.every(
      (prop) => prop.kind === SceneryPropKind.Block && prop.bunker === true,
    );
  const house = (
    level: number,
    constructionFactor: number,
  ): ITerrainFeature => ({
    type: TerrainType.Building,
    level,
    constructionFactor,
  });

  it('is one low, wide block, also after damage', () => {
    for (const constructionFactor of [120, 40, 5]) {
      const { props } = plan(
        cell(2, 1, { ...bunkerAt(2, 1), constructionFactor }),
      );
      expect(props).toHaveLength(1);
      const [block] = props;
      if (block.kind !== SceneryPropKind.Block) throw new Error('not a block');
      expect(block.bunker).toBe(true);
      expect(block.width).toBeGreaterThan(3 * block.height);
      expect(block.depth).toBeGreaterThan(2 * block.height);
      expect(reach(block)).toBeLessThanOrEqual(SCENERY_FOOTPRINT_RADIUS);
    }
    expect(isBunkerArt(plan(cell(2, 1, house(1, 120))))).toBe(true);
  });

  it('is no other building', () => {
    for (const feature of [house(1, 40), house(1, 90), house(2, 120)])
      for (const occupied of [false, true])
        expect(isBunkerArt(plan(cell(2, 1, feature), { occupied }))).toBe(
          false,
        );
  });

  it('stands round a unit on its hex, clear of the unit', () => {
    const busy = plan(cell(2, 1, bunkerAt(2, 1)), { occupied: true });
    expect(isBunkerArt(busy)).toBe(true);
    // Something to see on every side, however the camera is turned.
    const sides = new Set(
      busy.props.map(({ x, y }) =>
        Math.round((Math.atan2(y, x) / Math.PI) * 3 - 0.5),
      ),
    );
    expect(sides.size).toBe(6);
    for (const prop of busy.props) {
      if (prop.kind !== SceneryPropKind.Block) throw new Error('not a block');
      const away = Math.hypot(prop.x, prop.y);
      // The wall runs across the line to the unit: outside the ring of a
      // selected unit, which is 30 wide, and inside the hex.
      expect(away - prop.depth / 2).toBeGreaterThanOrEqual(30);
      expect(away + prop.depth / 2).toBeLessThanOrEqual(
        (HEX_SIZE * Math.sqrt(3)) / 2,
      );
      expect(prop.width).toBeLessThan(HEX_SIZE);
      expect(prop.height).toBeLessThanOrEqual(11);
    }
  });
});

// Every other scenery, prop for prop: a new theme must not move a house or tree.
it('leaves the rest of the scenery as it was', () => {
  const features: ITerrainFeature[] = [
    lightBuilding,
    { type: TerrainType.Building, level: 1 },
    { type: TerrainType.Building, level: 1, constructionFactor: 40 },
    { type: TerrainType.Building, level: 1, constructionFactor: 90 },
    { type: TerrainType.Building, level: 2, constructionFactor: 120 },
    { type: TerrainType.LightWoods, level: 1 },
    { type: TerrainType.HeavyWoods, level: 2 },
    { type: TerrainType.Rough, level: 1 },
    { type: TerrainType.Rubble, level: 1 },
    { type: TerrainType.HeavyIndustrial, level: 1 },
  ];
  const props: string[] = [];
  for (const feature of features)
    for (let q = -6; q <= 6; q++)
      for (const occupied of [false, true])
        for (const subdued of [false, true])
          props.push(
            JSON.stringify(
              plan(cell(q, 2 - q, feature), { occupied, subdued }).props,
              (_, value: unknown) =>
                typeof value === 'number' ? value.toFixed(6) : value,
            ),
          );
  expect(identitySeed(props.join())).toBe(3201024506);
});
