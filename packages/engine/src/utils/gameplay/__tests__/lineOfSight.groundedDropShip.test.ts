/**
 * Grounded DropShip and structure LOS geometry.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/units/Dropship.java:581-589` (seven-hex
 *   footprint at altitude 0), `Entity.java:2751` (`getOccupiedCoords`).
 * - `megamek/src/megamek/common/LosEffects.java:1489-1491` (endpoint hexes
 *   ignored), `:1526-1548` (building / fuel tank height first; a grounded
 *   DropShip counts as height 10 only when that height is below 10 and the
 *   ship is neither the attacker nor the target), `:1564-1587` (TacOps LOS1
 *   compares `totalEl >= 1 + interpolated height`; standard TW uses the
 *   endpoint rule), `:1770-1810` (horizontal cover and the DropShip-before-
 *   building cover provider), `:1424-1431` and `:1142-1157` (divided LOS
 *   keeps the side with the larger modifier, partial cover adds +1, ties go
 *   to the attacker's left only when it gives attacker cover).
 * - `megamek/src/megamek/common/board/Coords.java:585-608` (split ordering:
 *   the counter-clockwise hex is MegaMek's "left").
 */

import type {
  IHex,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { coordToKey, hexAdd, hexNeighbors } from '@/utils/gameplay/hexMath';
import {
  calculateLOS,
  type ILOSCalculationOptions,
} from '@/utils/gameplay/lineOfSight';
import {
  losOptionsForEndpoints,
  resolveOccupiedLineOfSightContext,
} from '@/utils/gameplay/lineOfSight.occupied';
import { groundedDropShipFootprint } from '@/utils/gameplay/lineOfSight.terrain';

function hex(
  q: number,
  r: number,
  elevation = 0,
  terrain: string = TerrainType.Clear,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

function radiusGrid(
  radius: number,
  offset: IHexCoordinate,
  overrides: readonly IHex[] = [],
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q += 1) {
    for (let r = -radius; r <= radius; r += 1) {
      if (Math.abs(q + r) > radius) continue;
      const coord = hexAdd({ q, r }, offset);
      hexes.set(coordToKey(coord), hex(coord.q, coord.r));
    }
  }
  for (const override of overrides) {
    const coord = hexAdd(override.coord, offset);
    hexes.set(coordToKey(coord), { ...override, coord });
  }
  return { config: { radius }, hexes };
}

function unit(
  id: string,
  position: IHexCoordinate,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side: GameSide.Opponent,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function dropShip(id: string, position: IHexCoordinate): IUnitGameState {
  return unit(id, position, { unitType: UnitType.DROPSHIP });
}

function building(height: number, extra: Record<string, unknown> = {}) {
  return JSON.stringify([
    { type: TerrainType.Building, level: height, buildingId: 'b', ...extra },
  ]);
}

const OFFSETS: readonly IHexCoordinate[] = [
  { q: 0, r: 0 },
  { q: -7, r: 3 },
  { q: 4, r: -9 },
];

const TW: ILOSCalculationOptions = { tacOpsLosDiagram: false };
const LOS1: ILOSCalculationOptions = { tacOpsLosDiagram: true };

// LosEffects.java:1565-1595 (48fcb2f64) uses one elevation test for
// structures and bare hills. At q=2 the interpolated height is 2.2.
it.each([
  { q: 1, level: 2, tw: false, diagram: true },
  { q: 2, level: 3, tw: true, diagram: true },
  { q: 2, level: 4, tw: true, diagram: false },
  { q: 2, level: 5, tw: false, diagram: false },
])(
  'compares a bare level-$level hill at q=$q with the chosen LOS rule',
  ({ q, level, tw, diagram }) => {
    const from = { q: 0, r: 0 },
      to = { q: 5, r: 0 };
    const grid = radiusGrid(6, from, [hex(q, 0, level)]);
    for (const [options, clear] of [
      [TW, tw],
      [LOS1, diagram],
    ] as const) {
      expect(calculateLOS(from, to, grid, 1, 4, options).hasLOS).toBe(clear);
      expect(calculateLOS(to, from, grid, 4, 1, options).hasLOS).toBe(clear);
    }
  },
);

describe('grounded DropShip footprint owner', () => {
  it.each(OFFSETS)('returns the centre then six neighbours at %p', (c) => {
    expect(groundedDropShipFootprint(c)).toEqual([c, ...hexNeighbors(c)]);
  });
});

describe('seven-hex occupied LOS with endpoint exclusion', () => {
  const through: IHexCoordinate = { q: 1, r: 0 };

  describe.each(OFFSETS)('board offset %p', (offset) => {
    const at = (c: IHexCoordinate) => hexAdd(c, offset);
    const grid = radiusGrid(4, offset);

    it.each(hexNeighbors(through).map((centre) => [centre]))(
      'blocks flat ground when the intervening hex is a footprint hex of a ship centred at %p',
      (centre) => {
        const ctx = resolveOccupiedLineOfSightContext({
          grid,
          units: { ds: dropShip('ds', at(centre)) },
          optionalRules: [],
        });
        const los = calculateLOS(
          at({ q: 0, r: 0 }),
          at({ q: 2, r: 0 }),
          ctx.grid,
          undefined,
          undefined,
          ctx.losOptions,
        );
        expect(los.hasLOS).toBe(false);
        expect(los.blockedBy).toEqual(at(through));
      },
    );

    it.each<[string, { attackerId?: string; targetId?: string }, boolean]>([
      ['attacker', { attackerId: 'ds' }, true],
      ['target', { targetId: 'ds' }, true],
      ['unrelated unit', { attackerId: 'mech', targetId: 'other' }, false],
      ['no identity', {}, false],
    ])(
      'excludes the ship from its own LOS when it is the %s',
      (_label, endpoints, expected) => {
        const ctx = resolveOccupiedLineOfSightContext({
          grid,
          units: { ds: dropShip('ds', at({ q: 1, r: 1 })) },
          optionalRules: [],
        });
        const los = calculateLOS(
          at({ q: 0, r: 0 }),
          at({ q: 2, r: 0 }),
          ctx.grid,
          undefined,
          undefined,
          losOptionsForEndpoints(ctx, endpoints.attackerId, endpoints.targetId),
        );
        expect(los.hasLOS).toBe(expected);
      },
    );

    it('still blocks with a second ship sharing the excluded ship footprint hex', () => {
      const ctx = resolveOccupiedLineOfSightContext({
        grid,
        units: {
          'ds-a': dropShip('ds-a', at({ q: 1, r: -1 })),
          'ds-b': dropShip('ds-b', at({ q: 1, r: 1 })),
        },
        optionalRules: [],
      });
      for (const [attackerId, expectedUnit] of [
        ['ds-a', 'ds-b'],
        ['ds-b', 'ds-a'],
      ] as const) {
        const los = calculateLOS(
          at({ q: 0, r: 0 }),
          at({ q: 2, r: 0 }),
          ctx.grid,
          10,
          10,
          losOptionsForEndpoints(ctx, attackerId),
        );
        expect(los.hasLOS).toBe(true);
        expect(los.damageableCoverProviders).toEqual([
          expect.objectContaining({
            kind: 'grounded-dropship',
            unitId: expectedUnit,
            coord: at(through),
          }),
        ]);
      }
    });
  });

  it('ignores footprint hexes off the board and units without a position', () => {
    const grid = radiusGrid(1, { q: 0, r: 0 });
    const ctx = resolveOccupiedLineOfSightContext({
      grid,
      units: {
        edge: dropShip('edge', { q: 1, r: 0 }),
        lost: {
          ...dropShip('lost', { q: 0, r: 0 }),
          position: undefined,
        } as unknown as IUnitGameState,
      },
      optionalRules: [],
    });
    expect(ctx.grid.hexes.size).toBe(grid.hexes.size);
    expect(ctx.grid.hexes.get('2,0')).toBeUndefined();
    expect(ctx.grid.hexes.get('0,0')?.occupantId).toBe('edge');
    expect(ctx.grid.hexes.get('-1,0')?.occupantId).toBeNull();
    expect(ctx.losOptions.occupantIdsByHex?.get('2,0')).toBeUndefined();
  });

  it('returns the shared options object when no endpoint identity is supplied', () => {
    const ctx = resolveOccupiedLineOfSightContext({
      grid: radiusGrid(2, { q: 0, r: 0 }),
      units: { ds: dropShip('ds', { q: 0, r: 0 }) },
      optionalRules: [],
    });
    expect(losOptionsForEndpoints(ctx)).toBe(ctx.losOptions);
    const withIds = losOptionsForEndpoints(ctx, 'a', 't');
    expect(withIds).toEqual({
      ...ctx.losOptions,
      attackerId: 'a',
      targetId: 't',
    });
    expect(ctx.losOptions.attackerId).toBeUndefined();
  });
});

describe('structure precedence in one intervening hex', () => {
  // Attacker on level 9 (height 10), ship hex level 0, target on level 9.
  function legacyShipLos(
    terrain: string,
    options: ILOSCalculationOptions = TW,
  ) {
    const grid: IHexGrid = {
      config: { radius: 3 },
      hexes: new Map([
        ['0,0', hex(0, 0, 9)],
        ['1,0', { ...hex(1, 0, 0, terrain), occupantId: 'ds' }],
        ['2,0', hex(2, 0, 9)],
      ]),
    };
    return calculateLOS(
      { q: 0, r: 0 },
      { q: 2, r: 0 },
      grid,
      undefined,
      undefined,
      {
        ...options,
        occupants: { ds: { id: 'ds', unitType: 'DropShip', grounded: true } },
      },
    );
  }

  it.each([1, 2, 5, 9])(
    'a height-%i building loses to the ship (only the ship provides cover)',
    (height) => {
      const los = legacyShipLos(building(height, { constructionFactor: 20 }));
      expect(los.hasLOS).toBe(true);
      expect(los.targetPartialCover).toBe(true);
      expect(los.damageableCoverProviders.map((p) => p.kind)).toEqual([
        'grounded-dropship',
      ]);
    },
  );

  it('a height-10 building beats the ship', () => {
    const los = legacyShipLos(building(10, { constructionFactor: 30 }));
    expect(los.hasLOS).toBe(true);
    expect(los.damageableCoverProviders).toEqual([
      expect.objectContaining({ kind: 'building', height: 10, side: 'target' }),
    ]);
  });

  it('a height-10 fuel tank beats the ship', () => {
    const los = legacyShipLos(
      building(0, { fuelTankElevation: 10, fuelTankId: 'ft' }),
    );
    expect(los.damageableCoverProviders).toEqual([
      expect.objectContaining({ kind: 'fuel-tank', fuelTankId: 'ft' }),
    ]);
  });

  it('a height-12 building blocks as a building, with no fabricated cover', () => {
    const los = legacyShipLos(building(12));
    expect(los.hasLOS).toBe(false);
    expect(los.blockingTerrain).toBe(TerrainType.Building);
    expect(los.damageableCoverProviders).toEqual([]);
    expect(los.targetPartialCover).toBeUndefined();
  });
});

describe('TacOps LOS1 slope for buildings and grounded DropShips', () => {
  // Cases from the DropShip report section 1.1, verified against
  // LosEffects.java:1564-1587.
  function line(
    elevations: readonly number[],
    obstacleIndex: number,
    obstacle: 'ship' | 'building',
    options: ILOSCalculationOptions,
  ) {
    const hexes = new Map<string, IHex>();
    elevations.forEach((elevation, q) => {
      const terrain =
        obstacle === 'building' && q === obstacleIndex
          ? building(10)
          : TerrainType.Clear;
      hexes.set(`${q},0`, {
        ...hex(q, 0, elevation, terrain),
        occupantId: obstacle === 'ship' && q === obstacleIndex ? 'ds' : null,
      });
    });
    return calculateLOS(
      { q: 0, r: 0 },
      { q: elevations.length - 1, r: 0 },
      { config: { radius: 5 }, hexes },
      undefined,
      undefined,
      {
        ...options,
        occupants: { ds: { id: 'ds', unitType: 'DropShip', grounded: true } },
      },
    );
  }

  describe.each(['ship', 'building'] as const)('%s', (obstacle) => {
    it('attacker one level below the target at distance 2: TW blocks, LOS1 clears with cover', () => {
      expect(line([8, 0, 9], 1, obstacle, TW).hasLOS).toBe(false);
      const los1 = line([8, 0, 9], 1, obstacle, LOS1);
      expect(los1.hasLOS).toBe(true);
      expect(los1.targetPartialCover).toBe(true);
    });

    it('low attacker at distance 3: TW clears with cover, LOS1 blocks without cover', () => {
      const tw = line([0, 0, 0, 9], 2, obstacle, TW);
      expect(tw.hasLOS).toBe(true);
      expect(tw.targetPartialCover).toBe(true);
      expect(tw.damageableCoverProviders).toHaveLength(1);
      const los1 = line([0, 0, 0, 9], 2, obstacle, LOS1);
      expect(los1.hasLOS).toBe(false);
      expect(los1.targetPartialCover).toBeUndefined();
      expect(los1.damageableCoverProviders).toEqual([]);
    });

    it('LOS1 blocks when the top equals the corrected sightline exactly', () => {
      // (9 + 9) / 2 + 1 = 10 >= 10.
      expect(line([8, 0, 8], 1, obstacle, LOS1).hasLOS).toBe(false);
      // (9 + 10) / 2 + 1 = 10.5 > 10.
      expect(line([8, 0, 9], 1, obstacle, LOS1).hasLOS).toBe(true);
    });

    it('attacker above the target: clear, but no target cover', () => {
      const los = line([10, 0, 9], 1, obstacle, TW);
      expect(los.hasLOS).toBe(true);
      expect(los.targetPartialCover).toBeUndefined();
      expect(
        los.damageableCoverProviders.filter((p) => p.side === 'target'),
      ).toEqual([]);
    });
  });
});

describe('cover is never fabricated at distance or on blocked paths', () => {
  it('a structure level with the target but not adjacent to it gives no cover', () => {
    const grid: IHexGrid = {
      config: { radius: 4 },
      hexes: new Map([
        ['0,0', hex(0, 0, 9)],
        ['1,0', hex(1, 0, 0, building(10))],
        ['2,0', hex(2, 0, 0)],
        ['3,0', hex(3, 0, 9)],
      ]),
    };
    const los = calculateLOS({ q: 0, r: 0 }, { q: 3, r: 0 }, grid, 10, 10, TW);
    expect(los.hasLOS).toBe(true);
    expect(los.targetPartialCover).toBeUndefined();
    expect(
      los.damageableCoverProviders.filter((p) => p.side === 'target'),
    ).toEqual([]);
  });

  it('drops attacker-side providers when a later hex blocks', () => {
    const grid: IHexGrid = {
      config: { radius: 4 },
      hexes: new Map([
        ['0,0', hex(0, 0, 9)],
        ['1,0', hex(1, 0, 0, building(10))],
        ['2,0', hex(2, 0, 30)],
        ['3,0', hex(3, 0, 9)],
      ]),
    };
    const los = calculateLOS({ q: 0, r: 0 }, { q: 3, r: 0 }, grid, 10, 10, TW);
    expect(los.hasLOS).toBe(false);
    expect(los.blockingElevation).toBe(30);
    expect(los.damageableCoverProviders).toEqual([]);
    expect(los.attackerPartialCover).toBeUndefined();
  });

  it('flags a pure hill level with the target as target cover', () => {
    const grid: IHexGrid = {
      config: { radius: 3 },
      hexes: new Map([
        ['0,0', hex(0, 0, 9)],
        ['1,0', hex(1, 0, 10)],
        ['2,0', hex(2, 0, 9)],
      ]),
    };
    const los = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 10, 10, TW);
    expect(los.hasLOS).toBe(true);
    expect(los.targetPartialCover).toBe(true);
    expect(los.damageableCoverProviders).toEqual([]);
  });

  it('does not flag cover for endpoints that cannot take partial cover', () => {
    const grid: IHexGrid = {
      config: { radius: 3 },
      hexes: new Map([
        ['0,0', hex(0, 0, 9)],
        ['1,0', hex(1, 0, 10)],
        ['2,0', hex(2, 0, 9)],
      ]),
    };
    const los = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 10, 10, {
      ...TW,
      attackerCanTakePartialCover: false,
      targetCanTakePartialCover: false,
    });
    expect(los.hasLOS).toBe(true);
    expect(los.targetPartialCover).toBeUndefined();
    expect(los.attackerPartialCover).toBeUndefined();
  });
});

describe('divided LOS keeps the defender-favourable side', () => {
  // Bearing (0,0) -> (1,1) is 150 degrees. Split hexes: (1,0) is
  // counter-clockwise (MegaMek left), (0,1) is clockwise (MegaMek right).
  const ccw = '1,0';
  const cw = '0,1';

  function divided(
    sides: Readonly<Record<string, IHex>>,
    options: ILOSCalculationOptions = TW,
    attackerElevation = 9,
  ) {
    const hexes = new Map<string, IHex>([
      ['0,0', hex(0, 0, attackerElevation)],
      ['1,1', hex(1, 1, 9)],
      [ccw, hex(1, 0, 0)],
      [cw, hex(0, 1, 0)],
    ]);
    for (const [key, value] of Object.entries(sides)) hexes.set(key, value);
    return calculateLOS(
      { q: 0, r: 0 },
      { q: 1, r: 1 },
      { config: { radius: 3 }, hexes },
      undefined,
      undefined,
      options,
    );
  }

  it.each([
    [ccw, hex(1, 0, 0, building(10, { constructionFactor: 15 }))],
    [cw, hex(0, 1, 0, building(10, { constructionFactor: 15 }))],
  ])('keeps the cover side when the structure is on %s', (key, value) => {
    const los = divided({ [key]: value });
    expect(los.hasLOS).toBe(true);
    expect(los.targetPartialCover).toBe(true);
    expect(los.damageableCoverProviders).toEqual([
      expect.objectContaining({ coord: value.coord, side: 'target' }),
    ]);
  });

  it.each([
    ['1,0', { q: 1, r: 0 }],
    ['0,1', { q: 0, r: 1 }],
  ] as const)('keeps a single-hex legacy ship occupant on %s', (key, coord) => {
    const los = divided(
      { [key]: { ...hex(coord.q, coord.r), occupantId: 'ds' } },
      {
        ...TW,
        occupants: { ds: { id: 'ds', unitType: 'DropShip', grounded: true } },
      },
    );
    expect(los.hasLOS).toBe(true);
    expect(los.damageableCoverProviders).toEqual([
      expect.objectContaining({ kind: 'grounded-dropship', coord }),
    ]);
  });

  it('breaks a cover-versus-woods tie towards MegaMek left when it gives attacker cover', () => {
    const los = divided({
      [ccw]: hex(1, 0, 0, building(10, { constructionFactor: 15 })),
      [cw]: hex(0, 1, 9, TerrainType.LightWoods),
    });
    expect(los.targetPartialCover).toBe(true);
    expect(los.attackerPartialCover).toBe(true);
    expect(los.interveningTerrainEffects).toEqual([]);
  });

  it('breaks the mirrored tie towards MegaMek right (clockwise)', () => {
    const los = divided({
      [ccw]: hex(1, 0, 9, TerrainType.LightWoods),
      [cw]: hex(0, 1, 0, building(10, { constructionFactor: 15 })),
    });
    expect(los.targetPartialCover).toBe(true);
    expect(los.interveningTerrainEffects).toEqual([]);
  });

  it('ignores the cover benefit for a target that cannot take partial cover', () => {
    const los = divided(
      {
        [ccw]: hex(1, 0, 0, building(10, { constructionFactor: 15 })),
        [cw]: hex(0, 1, 9, TerrainType.LightWoods),
      },
      {
        ...TW,
        targetCanTakePartialCover: false,
        attackerCanTakePartialCover: false,
      },
    );
    expect(los.targetPartialCover).toBeUndefined();
    expect(los.interveningTerrainEffects).toEqual([
      expect.objectContaining({ terrain: TerrainType.LightWoods, modifier: 1 }),
    ]);
  });
});
