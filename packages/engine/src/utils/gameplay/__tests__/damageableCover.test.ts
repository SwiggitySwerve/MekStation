/**
 * Pure damageable-cover owner tests (F1/F2/F3).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - `megamek/src/megamek/common/LosEffects.java:245,1526-1534,1578,1771-1809`
 * - `megamek/src/megamek/common/actions/WeaponAttackAction.java:783-804`
 * - `megamek/src/megamek/common/actions/compute/ComputeToHit.java:699-710`
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:241-281`
 * - `megamek/src/megamek/common/weapons/handlers/WeaponHandler.java:1607-1656,1668-1692`
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:29027-29075`
 */

import type { IHex, IHexGrid } from '@/types/gameplay';
import type { ILOSDamageableCoverProvider } from '@/utils/gameplay/lineOfSight';

import { TerrainType } from '@/types/gameplay';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import {
  computeDamageableCoverTerrainChange,
  resolveTargetDamageableCoverProvider,
  type IResolveTargetDamageableCoverProviderInput,
} from '../damageableCover';
import { getTargetCoverInfo, type ITargetCoverOptions } from '../terrainCover';

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
  occupantId: string | null = null,
): IHex {
  return { coord: { q, r }, occupantId, terrain, elevation };
}

function gridWith(hexes: readonly IHex[]): IHexGrid {
  return {
    config: { radius: 4 },
    hexes: new Map(hexes.map((hex) => [`${hex.coord.q},${hex.coord.r}`, hex])),
  };
}

const ELIGIBLE_MEK_COVER: ITargetCoverOptions = {
  horizontalCoverEligible: true,
  targetHexWaterCoverEligible: true,
  targetHexBuildingCoverEligible: true,
};

const INELIGIBLE_COVER: ITargetCoverOptions = {
  horizontalCoverEligible: false,
  targetHexWaterCoverEligible: false,
  targetHexBuildingCoverEligible: false,
};

describe('computeDamageableCoverTerrainChange', () => {
  it('reduces building CF purely without mutating grid and preserves elevation and sibling metadata', () => {
    const initialTerrain = terrainStringFromFeatures([
      { type: TerrainType.LightWoods, level: 1 },
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'bldg-a',
        constructionFactor: 12,
        isOnFire: true,
      },
    ]);
    const grid = gridWith([makeHex(1, 0, initialTerrain, 2)]);
    const provider: ILOSDamageableCoverProvider = {
      coord: { q: 1, r: 0 },
      kind: 'building',
      side: 'target',
      terrain: TerrainType.Building,
      height: 1,
      totalElevation: 3,
      buildingId: 'bldg-a',
      constructionFactor: 99, // Stale provider CF must NOT override real hex CF (12)
      buildingClass: 'soft',
    };

    const payload = computeDamageableCoverTerrainChange({
      grid,
      provider,
      attackerId: 'attacker-1',
      damage: 5,
    });

    expect(payload).toEqual({
      hex: { q: 1, r: 0 },
      terrain: terrainStringFromFeatures([
        { type: TerrainType.LightWoods, level: 1 },
        {
          type: TerrainType.Building,
          level: 1,
          buildingId: 'bldg-a',
          constructionFactor: 7,
          isOnFire: true,
        },
      ]),
      elevation: 2,
      previousTerrain: initialTerrain,
      previousElevation: 2,
      reason: 'damageable_cover_hit',
      sourceUnitId: 'attacker-1',
    });
    // Pure: grid must NOT be mutated.
    expect(grid.hexes.get('1,0')?.terrain).toBe(initialTerrain);
  });

  it('turns an exhausted fuel tank to rubble and keeps the other terrain', () => {
    const stackedTerrain = terrainStringFromFeatures([
      { type: TerrainType.Pavement, level: 1 },
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 1,
        fuelTankId: 'ft-1',
        constructionFactor: 4,
      },
    ]);
    const stackedGrid = gridWith([makeHex(1, 0, stackedTerrain, 1)]);
    const provider: ILOSDamageableCoverProvider = {
      coord: { q: 1, r: 0 },
      kind: 'fuel-tank',
      side: 'target',
      terrain: TerrainType.Building,
      height: 1,
      totalElevation: 2,
      fuelTankId: 'ft-1',
      constructionFactor: 4,
      buildingClass: 'soft',
    };

    const stackedPayload = computeDamageableCoverTerrainChange({
      grid: stackedGrid,
      provider,
      attackerId: 'attacker-1',
      damage: 5,
    });
    expect(terrainFeaturesFromString(stackedPayload!.terrain)).toEqual([
      { type: TerrainType.Pavement, level: 1 },
      { type: TerrainType.Rubble, level: 1 },
    ]);
    expect(stackedPayload?.elevation).toBe(1);
    expect(stackedGrid.hexes.get('1,0')?.terrain).toBe(stackedTerrain);

    const soloTerrain = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 1,
        fuelTankId: 'ft-1',
        constructionFactor: 4,
      },
    ]);
    const soloGrid = gridWith([makeHex(1, 0, soloTerrain, 0)]);
    const soloPayload = computeDamageableCoverTerrainChange({
      grid: soloGrid,
      provider: { ...provider, totalElevation: 1 },
      attackerId: 'attacker-1',
      damage: 5,
    });
    expect(soloPayload?.terrain).toBe(TerrainType.Rubble);
  });

  it('distinguishes a building from a fuel tank sharing its footprint and height', () => {
    const building = {
      type: TerrainType.Building,
      level: 1,
      buildingId: 'shared',
      constructionFactor: 12,
    };
    const tank = {
      ...building,
      fuelTankId: 'tank',
      fuelTankElevation: 1,
      constructionFactor: 15,
    };
    const provider: ILOSDamageableCoverProvider = {
      coord: { q: 1, r: 0 },
      kind: 'building',
      side: 'target',
      terrain: TerrainType.Building,
      height: 1,
      totalElevation: 1,
      buildingId: 'shared',
      buildingClass: 'soft',
    };
    const input = {
      attackerId: 'attacker-1',
      damage: 5,
      provider,
      grid: gridWith([
        makeHex(1, 0, terrainStringFromFeatures([tank, building])),
      ]),
    };
    const buildingHit = computeDamageableCoverTerrainChange(input);
    expect(terrainFeaturesFromString(buildingHit?.terrain ?? '')).toEqual([
      tank,
      { ...building, constructionFactor: 7 },
    ]);
    const tankHit = computeDamageableCoverTerrainChange({
      ...input,
      provider: { ...provider, kind: 'fuel-tank', fuelTankId: 'tank' },
    });
    expect(terrainFeaturesFromString(tankHit?.terrain ?? '')).toEqual([
      { ...tank, constructionFactor: 10 },
      building,
    ]);
    expect(
      computeDamageableCoverTerrainChange({
        ...input,
        grid: gridWith([makeHex(1, 0, terrainStringFromFeatures([tank]))]),
      }),
    ).toBeUndefined();
  });

  it('never erases an unknown-strength building with missing CF', () => {
    const simpleBuildingGrid = gridWith([makeHex(1, 0, TerrainType.Building)]);
    const encodedUnknownCfTerrain = terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1, buildingId: 'b-unknown' },
    ]);
    const encodedUnknownCfGrid = gridWith([
      makeHex(1, 0, encodedUnknownCfTerrain),
    ]);

    expect(
      computeDamageableCoverTerrainChange({
        grid: simpleBuildingGrid,
        provider: {
          coord: { q: 1, r: 0 },
          kind: 'building',
          side: 'target',
          terrain: TerrainType.Building,
          height: 1,
          totalElevation: 1,
          buildingClass: 'soft',
        },
        attackerId: 'attacker-1',
        damage: 5,
      }),
    ).toBeUndefined();

    // Even if a stale provider carries a numeric CF, missing hex CF must NOT be erased or synthesized.
    expect(
      computeDamageableCoverTerrainChange({
        grid: encodedUnknownCfGrid,
        provider: {
          coord: { q: 1, r: 0 },
          kind: 'building',
          side: 'target',
          terrain: TerrainType.Building,
          height: 1,
          totalElevation: 1,
          buildingId: 'b-unknown',
          constructionFactor: 10,
          buildingClass: 'soft',
        },
        attackerId: 'attacker-1',
        damage: 10,
      }),
    ).toBeUndefined();
    expect(simpleBuildingGrid.hexes.get('1,0')?.terrain).toBe(
      TerrainType.Building,
    );
    expect(encodedUnknownCfGrid.hexes.get('1,0')?.terrain).toBe(
      encodedUnknownCfTerrain,
    );
  });

  it('rejects grounded dropships, attacker-side providers, wrong provider kinds/IDs, and stale height/elevation', () => {
    const buildingTerrain = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'bldg-a',
        constructionFactor: 15,
      },
    ]);
    const grid = gridWith([makeHex(1, 0, buildingTerrain, 0)]);

    // A ship is an entity, never a terrain change.
    expect(
      computeDamageableCoverTerrainChange({
        grid,
        provider: {
          coord: { q: 1, r: 0 },
          kind: 'grounded-dropship',
          side: 'target',
          height: 10,
          totalElevation: 10,
          unitId: 'ds-1',
          unitType: 'DropShip',
        },
        attackerId: 'attacker-1',
        damage: 5,
      }),
    ).toBeUndefined();

    // Attacker-side provider
    expect(
      computeDamageableCoverTerrainChange({
        grid,
        provider: {
          coord: { q: 1, r: 0 },
          kind: 'building',
          side: 'attacker',
          terrain: TerrainType.Building,
          height: 1,
          totalElevation: 1,
          buildingId: 'bldg-a',
          constructionFactor: 15,
          buildingClass: 'soft',
        },
        attackerId: 'attacker-1',
        damage: 5,
      }),
    ).toBeUndefined();

    // Wrong kind (fuel-tank against building)
    expect(
      computeDamageableCoverTerrainChange({
        grid,
        provider: {
          coord: { q: 1, r: 0 },
          kind: 'fuel-tank',
          side: 'target',
          terrain: TerrainType.Building,
          height: 1,
          totalElevation: 1,
          fuelTankId: 'bldg-a',
          constructionFactor: 15,
          buildingClass: 'soft',
        },
        attackerId: 'attacker-1',
        damage: 5,
      }),
    ).toBeUndefined();

    // Wrong buildingId
    expect(
      computeDamageableCoverTerrainChange({
        grid,
        provider: {
          coord: { q: 1, r: 0 },
          kind: 'building',
          side: 'target',
          terrain: TerrainType.Building,
          height: 1,
          totalElevation: 1,
          buildingId: 'bldg-other',
          constructionFactor: 15,
          buildingClass: 'soft',
        },
        attackerId: 'attacker-1',
        damage: 5,
      }),
    ).toBeUndefined();

    // Stale grid elevation mismatch (provider expects totalElevation 2, hex is 0 + 1 = 1)
    expect(
      computeDamageableCoverTerrainChange({
        grid,
        provider: {
          coord: { q: 1, r: 0 },
          kind: 'building',
          side: 'target',
          terrain: TerrainType.Building,
          height: 1,
          totalElevation: 2,
          buildingId: 'bldg-a',
          constructionFactor: 15,
          buildingClass: 'soft',
        },
        attackerId: 'attacker-1',
        damage: 5,
      }),
    ).toBeUndefined();
  });
});

describe('resolveTargetDamageableCoverProvider', () => {
  it('supports the minimal session caller contract for adjacent buildings and distinct fuel-tank elevation (F1/F2)', () => {
    const fuelTankTerrain = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 1,
        fuelTankId: 'ft-1',
        constructionFactor: 4,
      },
    ]);
    const grid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, fuelTankTerrain),
      makeHex(2, 0),
    ]);

    const minimalInput: IResolveTargetDamageableCoverProviderInput = {
      grid,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 2, r: 0 },
      coverOptions: ELIGIBLE_MEK_COVER,
    };

    const provider = resolveTargetDamageableCoverProvider(minimalInput);
    expect(provider).toMatchObject({
      coord: { q: 1, r: 0 },
      kind: 'fuel-tank',
      side: 'target',
      terrain: TerrainType.Building,
      height: 1,
      totalElevation: 1,
      fuelTankId: 'ft-1',
      constructionFactor: 4,
    });
  });

  it('resolves target-hex level-1 short buildings for both direct and indirect fire (F3), rejecting tall buildings and fuel tanks', () => {
    const shortBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'short-target-bldg',
        constructionFactor: 10,
      },
    ]);
    const tallBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 2,
        buildingId: 'tall-target-bldg',
        constructionFactor: 40,
      },
    ]);
    const directGrid = gridWith([
      makeHex(0, 0, TerrainType.Clear, 2), // Even when attacker is higher (ComputeToHit.java:699-710)
      makeHex(1, 0),
      makeHex(2, 0, shortBuilding),
    ]);

    const directProvider = resolveTargetDamageableCoverProvider({
      grid: directGrid,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 2, r: 0 },
      coverOptions: ELIGIBLE_MEK_COVER,
    });
    expect(directProvider).toMatchObject({
      coord: { q: 2, r: 0 },
      kind: 'building',
      side: 'target',
      terrain: TerrainType.Building,
      height: 1,
      totalElevation: 1,
      buildingId: 'short-target-bldg',
      constructionFactor: 10,
    });

    // Indirect fire over a level-4 hill into a target-hex short building still damages the target-hex building.
    const indirectGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, TerrainType.Clear, 4),
      makeHex(2, 0, shortBuilding),
    ]);
    const indirectProvider = resolveTargetDamageableCoverProvider({
      grid: indirectGrid,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 2, r: 0 },
      coverOptions: ELIGIBLE_MEK_COVER,
      isIndirect: true,
    });
    expect(indirectProvider).toMatchObject({
      coord: { q: 2, r: 0 },
      kind: 'building',
      buildingId: 'short-target-bldg',
      constructionFactor: 10,
    });

    const change = computeDamageableCoverTerrainChange({
      grid: indirectGrid,
      provider: indirectProvider,
      attackerId: 'attacker-1',
      damage: 5,
    });
    expect(terrainFeaturesFromString(change?.terrain ?? '')[0]).toMatchObject({
      type: TerrainType.Building,
      buildingId: 'short-target-bldg',
      constructionFactor: 5,
    });

    // Tall target-hex building is NOT a short cover building (WeaponAttackAction.java:803).
    const tallGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0),
      makeHex(2, 0, tallBuilding),
    ]);
    expect(
      resolveTargetDamageableCoverProvider({
        grid: tallGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
      }),
    ).toBeUndefined();
  });

  it('prefers the actual cover feature and never damages unrelated buildings behind water, elevation, long intervening lines, indirect fire, or grounded DropShips', () => {
    const adjacentBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'adjacent-bldg',
        constructionFactor: 15,
      },
    ]);

    // 1. Target in Depth-1 water with adjacent building: water supplies cover -> no building damage.
    const waterBehindBuildingGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, adjacentBuilding),
      makeHex(2, 0, TerrainType.Water),
    ]);
    expect(
      getTargetCoverInfo(
        waterBehindBuildingGrid,
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        ELIGIBLE_MEK_COVER,
      ),
    ).toMatchObject({ terrain: TerrainType.Water, partialCover: true });
    expect(
      resolveTargetDamageableCoverProvider({
        grid: waterBehindBuildingGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
      }),
    ).toBeUndefined();

    // 2. Pure elevation hill with height-0 fuel tank on top -> elevation supplies cover, not fuel tank.
    const hillWithFlatTank = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 0,
        fuelTankId: 'flat-tank',
        constructionFactor: 10,
      },
    ]);
    const hillGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, hillWithFlatTank, 1),
      makeHex(2, 0),
    ]);
    expect(
      resolveTargetDamageableCoverProvider({
        grid: hillGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
      }),
    ).toBeUndefined();

    // 3. Long intervening line with non-adjacent buildings behind an adjacent elevation hill.
    const longLineGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, adjacentBuilding),
      makeHex(2, 0, adjacentBuilding),
      makeHex(3, 0, TerrainType.Clear, 1),
      makeHex(4, 0),
    ]);
    expect(
      resolveTargetDamageableCoverProvider({
        grid: longLineGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 4, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
      }),
    ).toBeUndefined();

    // 4. Indirect fire never damages adjacent intervening buildings.
    const adjacentOnlyGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, adjacentBuilding),
      makeHex(2, 0),
    ]);
    expect(
      resolveTargetDamageableCoverProvider({
        grid: adjacentOnlyGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
        isIndirect: true,
      }),
    ).toBeUndefined();

    // 5. A stored sight result alone does not prove current occupancy.
    const dropShipGrid = gridWith([
      makeHex(0, 0, TerrainType.Clear, 9),
      makeHex(1, 0, TerrainType.Clear, 0, 'ds-1'),
      makeHex(2, 0, TerrainType.Clear, 9),
    ]);
    const dropShipLos = calculateLOS(
      { q: 0, r: 0 },
      { q: 2, r: 0 },
      dropShipGrid,
      undefined,
      undefined,
      {
        occupants: {
          'ds-1': { id: 'ds-1', unitType: 'DropShip', grounded: true },
        },
      },
    );
    expect(dropShipLos.damageableCoverProviders).toHaveLength(1);
    expect(
      resolveTargetDamageableCoverProvider({
        grid: dropShipGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
        directLosResult: dropShipLos,
      }),
    ).toBeUndefined();

    // 6. Ineligible targets receive no damageable cover provider.
    expect(
      resolveTargetDamageableCoverProvider({
        grid: adjacentOnlyGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: INELIGIBLE_COVER,
      }),
    ).toBeUndefined();
  });

  it('rejects a stale precomputed directLosResult after the building collapses or moves off-line', () => {
    const adjacentBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'bldg-a',
        constructionFactor: 4,
      },
    ]);
    const intactGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, adjacentBuilding),
      makeHex(2, 0),
    ]);
    const staleLos = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, intactGrid);
    expect(staleLos.damageableCoverProviders).toHaveLength(1);

    const collapsedGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, TerrainType.Clear),
      makeHex(2, 0),
    ]);
    expect(
      resolveTargetDamageableCoverProvider({
        grid: collapsedGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
        directLosResult: staleLos,
      }),
    ).toBeUndefined();

    // Spotter LOS passed from a different origin hex whose building is not on attacker -> target line.
    const spotterBuildingGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0),
      makeHex(2, 0),
      makeHex(1, 1, adjacentBuilding),
      makeHex(0, 2),
    ]);
    const spotterLos = calculateLOS(
      { q: 0, r: 2 },
      { q: 2, r: 0 },
      spotterBuildingGrid,
    );
    expect(spotterLos.damageableCoverProviders).toHaveLength(1);
    expect(
      resolveTargetDamageableCoverProvider({
        grid: spotterBuildingGrid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        coverOptions: ELIGIBLE_MEK_COVER,
        directLosResult: spotterLos,
      }),
    ).toBeUndefined();
  });
});
