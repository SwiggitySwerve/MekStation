/**
 * terrainCover - partial-cover-from-terrain tests.
 *
 * `hexProvidesPartialCover` reads the source-pinned target-hex partial-cover
 * subset. Woods/smoke target terrain modifiers are intentionally kept out of
 * true partial cover so hit-location behavior stays rules-backed.
 *
 * @spec openspec/changes/complete-partial-cover-rules/specs/to-hit-resolution/spec.md
 */

import type { IHex, IHexGrid } from '@/types/gameplay';

import { CoverLevel, TerrainType, TokenUnitType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import {
  gameUnitUsesMekHorizontalCover,
  gameUnitUsesMekWaterCover,
  getHexCoverInfo,
  getTargetCoverInfo,
  hexProvidesPartialCover,
  targetCoverOptionsForUnitState,
  terrainTagOffersCover,
  tokenUsesMekHorizontalCover,
  tokenUsesMekWaterCover,
} from '../terrainCover';

/** Build an `IHex` with the given terrain at the origin. */
function hex(terrain: string): IHex {
  return {
    coord: { q: 0, r: 0 },
    occupantId: null,
    terrain,
    elevation: 0,
  };
}

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation: number = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

function gridWith(hexes: readonly IHex[]): IHexGrid {
  return {
    config: { radius: 2 },
    hexes: new Map(hexes.map((h) => [`${h.coord.q},${h.coord.r}`, h])),
  };
}

describe('hexProvidesPartialCover', () => {
  it('returns true for source-pinned target-hex partial-cover terrain', () => {
    for (const t of [TerrainType.Water, TerrainType.Building]) {
      expect(hexProvidesPartialCover(hex(t))).toBe(true);
    }
  });

  it('returns false for open terrain and target terrain modifiers', () => {
    // Audit 2026-06-09 C-7: Swamp moved here — MegaMek grants no swamp partial
    // cover (LosEffects has no swamp cover source), so swamp must not produce
    // the +1 cover modifier or the leg-hit conversion.
    for (const t of [
      TerrainType.Clear,
      TerrainType.Pavement,
      TerrainType.Road,
      TerrainType.Rough,
      TerrainType.Rubble,
      TerrainType.Swamp,
      TerrainType.LightWoods,
      TerrainType.Smoke,
    ]) {
      expect(hexProvidesPartialCover(hex(t))).toBe(false);
    }
  });

  it('reports no cover metadata for a swamp target hex (audit 2026-06-09 C-7)', () => {
    // Shared gate for both the to-hit +1 and the hit-location leg-hit
    // conversion: weaponAttack and InteractiveSession both route through
    // getHexCoverInfo / hexProvidesPartialCover.
    expect(getHexCoverInfo(hex(TerrainType.Swamp))).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    });
  });

  it('returns false for full-cover terrain (Partial means partial, not full)', () => {
    // Heavy woods is Full cover - not Partial - so this helper reports false.
    expect(hexProvidesPartialCover(hex(TerrainType.HeavyWoods))).toBe(false);
  });

  it('returns false for an unrecognised terrain string', () => {
    expect(hexProvidesPartialCover(hex('asteroid_field'))).toBe(false);
  });

  it('returns false for an undefined hex', () => {
    expect(hexProvidesPartialCover(undefined)).toBe(false);
  });

  it('reads encoded multi-feature terrain when deriving target partial cover', () => {
    const tag = terrainStringFromFeatures([
      { type: TerrainType.LightWoods, level: 1 },
      { type: TerrainType.Building, level: 1 },
    ]);

    expect(hexProvidesPartialCover(hex(tag))).toBe(true);
    expect(getHexCoverInfo(hex(tag))).toMatchObject({
      terrain: TerrainType.Building,
      partialCover: true,
      modifier: 1,
      reason: 'Target in building partial cover (+1)',
    });
  });

  it('does not grant water partial cover for deep water or ineligible targets', () => {
    const deepWater = terrainStringFromFeatures([
      { type: TerrainType.Water, level: 2 },
    ]);

    expect(hexProvidesPartialCover(hex(deepWater))).toBe(false);
    expect(
      hexProvidesPartialCover(hex(TerrainType.Water), {
        targetHexWaterCoverEligible: false,
      }),
    ).toBe(false);
  });

  it('treats encoded full-cover terrain as cover for AI movement scoring', () => {
    const tag = terrainStringFromFeatures([
      { type: TerrainType.Rough, level: 1 },
      { type: TerrainType.HeavyWoods, level: 1 },
    ]);

    expect(hexProvidesPartialCover(hex(tag))).toBe(false);
    expect(terrainTagOffersCover(tag)).toBe(true);
  });
});

describe('getTargetCoverInfo', () => {
  it('grants target partial cover behind an adjacent level-1 hill', () => {
    const cover = getTargetCoverInfo(
      gridWith([
        makeHex(0, 0),
        makeHex(1, 0, TerrainType.Clear, 1),
        makeHex(2, 0),
      ]),
      { q: 0, r: 0 },
      { q: 2, r: 0 },
    );

    expect(cover).toMatchObject({
      partialCover: true,
      modifier: 1,
      reason: expect.stringContaining('elevation +1'),
    });
  });

  it('uses the same provider coordinate before and after serializing signed zero', () => {
    const from = { q: 0, r: 0 };
    const to = { q: 2, r: 0 };
    const hill = makeHex(1, -0, TerrainType.Clear, 1);
    const grid = gridWith([makeHex(0, 0), hill, makeHex(2, 0)]);
    const los = {
      ...calculateLOS(from, to, grid),
      interveningHexes: [hill.coord],
    };
    const cover = getTargetCoverInfo(grid, from, to, {}, los);
    expect(cover.providerHex).toStrictEqual({ q: 1, r: 0 });
    expect(cover.providerHex).toStrictEqual(
      JSON.parse(JSON.stringify(cover)).providerHex,
    );
    expect(hill.coord.r).toBe(-0);
  });

  it('grants target partial cover behind an adjacent level-1 building', () => {
    const building = terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1 },
    ]);
    const cover = getTargetCoverInfo(
      gridWith([makeHex(0, 0), makeHex(1, 0, building), makeHex(2, 0)]),
      { q: 0, r: 0 },
      { q: 2, r: 0 },
    );

    expect(cover).toMatchObject({
      terrain: TerrainType.Building,
      partialCover: true,
      modifier: 1,
      reason: expect.stringContaining('building partial cover'),
    });
  });

  it('does not grant horizontal cover when the attacker is above the target', () => {
    const cover = getTargetCoverInfo(
      gridWith([
        makeHex(0, 0, TerrainType.Clear, 2),
        makeHex(1, 0, TerrainType.Clear, 1),
        makeHex(2, 0),
      ]),
      { q: 0, r: 0 },
      { q: 2, r: 0 },
    );

    expect(cover).toMatchObject({
      partialCover: false,
      modifier: 0,
    });
  });

  it('does not grant horizontal cover when the target class is not eligible', () => {
    const cover = getTargetCoverInfo(
      gridWith([
        makeHex(0, 0),
        makeHex(1, 0, TerrainType.Clear, 1),
        makeHex(2, 0),
      ]),
      { q: 0, r: 0 },
      { q: 2, r: 0 },
      { horizontalCoverEligible: false },
    );

    expect(cover).toMatchObject({
      partialCover: false,
      modifier: 0,
    });
  });

  it('keeps target-hex terrain cover when the target hex already grants it', () => {
    const cover = getTargetCoverInfo(
      gridWith([
        makeHex(0, 0),
        makeHex(1, 0, TerrainType.Clear, 1),
        makeHex(2, 0, TerrainType.Water),
      ]),
      { q: 0, r: 0 },
      { q: 2, r: 0 },
    );

    expect(cover).toMatchObject({
      terrain: TerrainType.Water,
      partialCover: true,
      modifier: 1,
      reason: 'Target in water partial cover (+1)',
    });
  });

  it('grants target partial cover behind an adjacent fuel tank using fuelTankElevation (F2)', () => {
    const fuelTank = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 1,
        fuelTankId: 'ft-1',
        constructionFactor: 4,
      },
    ]);
    const cover = getTargetCoverInfo(
      gridWith([makeHex(0, 0), makeHex(1, 0, fuelTank), makeHex(2, 0)]),
      { q: 0, r: 0 },
      { q: 2, r: 0 },
    );

    expect(cover).toMatchObject({
      terrain: TerrainType.Building,
      partialCover: true,
      modifier: 1,
      reason: expect.stringContaining('building partial cover'),
    });

    const zeroHeightFuelTank = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        fuelTankElevation: 0,
        fuelTankId: 'ft-0',
        constructionFactor: 4,
      },
    ]);
    expect(
      getTargetCoverInfo(
        gridWith([
          makeHex(0, 0),
          makeHex(1, 0, zeroHeightFuelTank),
          makeHex(2, 0),
        ]),
        { q: 0, r: 0 },
        { q: 2, r: 0 },
      ),
    ).toMatchObject({
      partialCover: false,
      modifier: 0,
    });

    const tallFuelTank = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 2,
        fuelTankId: 'ft-2',
        constructionFactor: 8,
      },
    ]);
    expect(
      getTargetCoverInfo(
        gridWith([makeHex(0, 0), makeHex(1, 0, tallFuelTank), makeHex(2, 0)]),
        { q: 0, r: 0 },
        { q: 2, r: 0 },
      ),
    ).toMatchObject({
      partialCover: false,
      modifier: 0,
    });
  });

  it('uses combined elevation + building height for horizontal cover and denies elevation cover when a building rises above targetAbsHeight', () => {
    const levelOneBuilding = terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1, constructionFactor: 15 },
    ]);
    // Elevation 1 + building height 1 = totalEl 2 !== targetAbsHeight 1 (blocks LOS).
    expect(
      getTargetCoverInfo(
        gridWith([
          makeHex(0, 0),
          makeHex(1, 0, levelOneBuilding, 1),
          makeHex(2, 0),
        ]),
        { q: 0, r: 0 },
        { q: 2, r: 0 },
      ),
    ).toMatchObject({
      partialCover: false,
      modifier: 0,
    });
  });

  it('grants target-hex short-building cover only for level-1 non-fuel-tank buildings (F3)', () => {
    const shortBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'b-short',
        constructionFactor: 10,
      },
    ]);
    const tallBuilding = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 2,
        buildingId: 'b-tall',
        constructionFactor: 40,
      },
    ]);
    const targetHexFuelTank = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 0,
        fuelTankElevation: 1,
        fuelTankId: 'ft-target',
        constructionFactor: 4,
      },
    ]);

    expect(getHexCoverInfo(hex(shortBuilding))).toMatchObject({
      terrain: TerrainType.Building,
      partialCover: true,
      modifier: 1,
    });
    expect(getHexCoverInfo(hex(tallBuilding))).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    });
    expect(getHexCoverInfo(hex(targetHexFuelTank))).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    });
  });

  it('keeps target-hex woods as target terrain instead of true partial cover', () => {
    const cover = getTargetCoverInfo(
      gridWith([
        makeHex(0, 0),
        makeHex(1, 0),
        makeHex(2, 0, TerrainType.LightWoods),
      ]),
      { q: 0, r: 0 },
      { q: 2, r: 0 },
    );

    expect(cover).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    });
  });
});

describe('horizontal-cover unit eligibility', () => {
  it('treats BattleMech-style units as horizontal-cover and water-cover eligible', () => {
    expect(
      gameUnitUsesMekHorizontalCover({ unitType: UnitType.BATTLEMECH }),
    ).toBe(true);
    expect(gameUnitUsesMekWaterCover({ unitType: UnitType.BATTLEMECH })).toBe(
      true,
    );
    expect(
      gameUnitUsesMekHorizontalCover({ unitType: UnitType.OMNIMECH }),
    ).toBe(true);
    expect(gameUnitUsesMekHorizontalCover({ unitType: undefined })).toBe(true);
    expect(gameUnitUsesMekWaterCover({ unitType: undefined })).toBe(true);
    expect(gameUnitUsesMekHorizontalCover({ unitType: UnitType.VEHICLE })).toBe(
      false,
    );
    expect(gameUnitUsesMekWaterCover({ unitType: UnitType.VEHICLE })).toBe(
      false,
    );
    expect(
      gameUnitUsesMekHorizontalCover({ unitType: UnitType.BATTLE_ARMOR }),
    ).toBe(false);
    expect(gameUnitUsesMekWaterCover({ unitType: UnitType.BATTLE_ARMOR })).toBe(
      false,
    );
  });

  it('uses token discriminants for UI-side target eligibility', () => {
    expect(tokenUsesMekHorizontalCover({ unitType: TokenUnitType.Mech })).toBe(
      true,
    );
    expect(tokenUsesMekWaterCover({ unitType: TokenUnitType.Mech })).toBe(true);
    expect(
      tokenUsesMekHorizontalCover({ unitType: TokenUnitType.Vehicle }),
    ).toBe(false);
    expect(tokenUsesMekWaterCover({ unitType: TokenUnitType.Vehicle })).toBe(
      false,
    );
  });

  it('derives shared horizontal and water cover options from IUnitGameState family fields', () => {
    expect(
      targetCoverOptionsForUnitState({ unitType: UnitType.BATTLEMECH }),
    ).toEqual({
      horizontalCoverEligible: true,
      targetHexWaterCoverEligible: true,
    });
    expect(
      targetCoverOptionsForUnitState({ unitType: UnitType.INDUSTRIALMECH }),
    ).toEqual({
      horizontalCoverEligible: true,
      targetHexWaterCoverEligible: true,
    });
    expect(targetCoverOptionsForUnitState({ unitType: undefined })).toEqual({
      horizontalCoverEligible: true,
      targetHexWaterCoverEligible: true,
    });
    expect(
      targetCoverOptionsForUnitState({ unitType: UnitType.VEHICLE }),
    ).toEqual({
      horizontalCoverEligible: false,
      targetHexWaterCoverEligible: false,
    });
    expect(
      targetCoverOptionsForUnitState({
        unitType: undefined,
        combatState: { kind: 'vehicle', state: {} as never },
      }),
    ).toEqual({
      horizontalCoverEligible: false,
      targetHexWaterCoverEligible: false,
    });
  });
});
