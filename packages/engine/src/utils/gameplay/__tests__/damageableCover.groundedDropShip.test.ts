import type {
  IHexCoordinate,
  ITerrainFeature,
  IUnitGameState,
} from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GameSide, TerrainType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { resolveTargetDamageableCoverProvider } from '../damageableCover';
import { calculateLOS } from '../lineOfSight';
import {
  losOptionsForEndpoints,
  resolveOccupiedLineOfSightContext,
} from '../lineOfSight.occupied';
import { createGridFromHexTerrain } from '../sessionTerrain';
import {
  getTargetCoverInfo,
  targetCoverOptionsForUnitState,
} from '../terrainCover';

const origin = { q: 0, r: 0 };
const target = { q: 4, r: 0 };
const secondary = { q: 3, r: 0 };
const lowBuilding = {
  type: TerrainType.Building,
  level: 1,
  buildingId: 'hangar',
  constructionFactor: 15,
};
function trace({
  ship = { q: 2, r: 1 },
  to = target,
  at = secondary,
  a = 9,
  t = 9,
  diagram = false,
  indirect = false,
  attacker = {},
  defender = {},
  occupant = {},
  cover = [],
  atTarget = [],
}: {
  ship?: IHexCoordinate;
  to?: IHexCoordinate;
  at?: IHexCoordinate;
  a?: number;
  t?: number;
  diagram?: boolean;
  indirect?: boolean;
  attacker?: Partial<IUnitGameState>;
  defender?: Partial<IUnitGameState>;
  occupant?: Partial<IUnitGameState>;
  cover?: ITerrainFeature[];
  atTarget?: ITerrainFeature[];
} = {}) {
  const units = {
    a: {
      ...createMinimalUnitState('a', GameSide.Player, origin),
      unitType: UnitType.BATTLEMECH,
      ...attacker,
    },
    t: {
      ...createMinimalUnitState('t', GameSide.Opponent, to),
      unitType: UnitType.BATTLEMECH,
      ...defender,
    },
    ds: {
      ...createMinimalUnitState('ds', GameSide.Opponent, ship),
      unitType: UnitType.DROPSHIP,
      ...occupant,
    },
  };
  const grid = createGridFromHexTerrain(7, [
    { coordinate: origin, elevation: a, features: [] },
    { coordinate: to, elevation: t, features: atTarget },
    { coordinate: at, elevation: 0, features: cover },
  ]);
  const ctx = resolveOccupiedLineOfSightContext({
    grid,
    units,
    optionalRules: diagram ? ['advanced_combat_tac_ops_los1'] : [],
  });
  const losOptions = losOptionsForEndpoints(ctx, 'a', 't', units);
  const los = calculateLOS(
    origin,
    to,
    ctx.grid,
    undefined,
    undefined,
    losOptions,
  );
  const coverOptions = targetCoverOptionsForUnitState(units.t);
  const input = {
    grid: ctx.grid,
    attackerPosition: origin,
    targetPosition: to,
    coverOptions,
    losOptions,
    directLosResult: los,
    isIndirect: indirect,
  };
  return {
    los,
    input,
    info: getTargetCoverInfo(grid, origin, to, coverOptions, los),
    provider: resolveTargetDamageableCoverProvider(input),
  };
}

// MegaMek 48fcb2f64a1b LosEffects.java:1526-1548,1771-1810 and WeaponHandler.java:1607-1641,1668-1692.
describe('the chosen occupied sight line supplies cover and the damage recipient', () => {
  it.each([{ features: [] }, { features: [lowBuilding] }])(
    'selects a secondary ship hex over any lower building (%#)',
    ({ features }) => {
      const { info, provider } = trace({ cover: features });
      expect(info).toMatchObject({
        partialCover: true,
        modifier: 1,
        reason: expect.stringContaining('DropShip'),
      });
      expect(provider).toMatchObject({
        kind: 'grounded-dropship',
        unitId: 'ds',
        side: 'target',
        coord: secondary,
      });
    },
  );
  it.each([
    [
      { q: 2, r: 0 },
      { q: 1, r: 0 },
    ],
    [
      { q: 0, r: 2 },
      { q: 0, r: 1 },
    ],
  ])('respects the chosen side of divided sight via %p', (ship, at) => {
    const { info, provider } = trace({ ship, at, to: { q: 1, r: 1 } });
    expect(info.partialCover).toBe(true);
    expect(provider).toMatchObject({
      kind: 'grounded-dropship',
      unitId: 'ds',
      coord: at,
    });
  });
  it.each([
    ['height-10 building', { ...lowBuilding, level: 10 }, 'building'],
    [
      'height-10 tank',
      { ...lowBuilding, level: 0, fuelTankElevation: 10, fuelTankId: 'tank' },
      'fuel-tank',
    ],
  ] as const)('prefers a %s on the same hex', (_, feature, kind) => {
    const { info, provider } = trace({ cover: [feature] });
    expect(info.terrain).toBe(TerrainType.Building);
    expect(provider).toMatchObject({ kind, coord: secondary });
  });
  it('honors local water and target-hex building precedence', () => {
    const wet = trace({ atTarget: [{ type: TerrainType.Water, level: 1 }] });
    expect(wet.info.terrain).toBe(TerrainType.Water);
    expect(wet.provider).toBeUndefined();
    expect(trace({ atTarget: [lowBuilding] }).provider).toMatchObject({
      kind: 'building',
      coord: target,
    });
  });
  it('does not redirect an indirect shot or trust a ship absent from the supplied occupancy', () => {
    const { input } = trace({ indirect: true });
    expect(resolveTargetDamageableCoverProvider(input)).toBeUndefined();
    expect(
      resolveTargetDamageableCoverProvider({
        ...input,
        isIndirect: false,
        losOptions: {},
      }),
    ).toBeUndefined();
  });
  it('keeps TW and TacOps diagram sight separate on a slope', () => {
    const standard = trace({ a: 0 });
    expect(standard.los.hasLOS).toBe(true);
    expect(standard.info.partialCover).toBe(true);
    expect(standard.provider?.unitId).toBe('ds');
    const diagram = trace({ a: 0, diagram: true });
    expect(diagram.los.hasLOS).toBe(false);
    expect(diagram.info.partialCover).toBe(false);
    expect(diagram.provider).toBeUndefined();
  });
  it('blocks a level-ground shot instead of granting cover', () => {
    const { los, info, provider } = trace({ a: 0, t: 0 });
    expect(los.hasLOS).toBe(false);
    expect(info.partialCover).toBe(false);
    expect(provider).toBeUndefined();
  });
  it.each([
    { a: 10 },
    { occupant: { destroyed: true } },
    { occupant: { hasRetreated: true } },
    { occupant: { isAirborne: true } },
    { attacker: { unitType: UnitType.AEROSPACE, isAirborne: true } },
    { defender: { prone: true } },
    { defender: { unitType: UnitType.PROTOMECH } },
    { defender: { unitType: UnitType.INFANTRY } },
    { defender: { unitType: UnitType.VEHICLE } },
  ])('does not create cover or an intercept for %j', (options) => {
    const { info, provider } = trace(options);
    expect(info.partialCover).toBe(false);
    expect(provider).toBeUndefined();
  });
});
