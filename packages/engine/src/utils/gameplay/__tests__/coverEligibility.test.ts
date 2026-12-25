/**
 * Scoped cover-eligibility & target cover-defense tests (Finding 3 cover portion).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` goalPins.megamek):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - `megamek/src/megamek/common/PartialCover.java:59-64,83-93`
 * - `megamek/src/megamek/common/LosEffects.java:717,1771-1781`
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:240-291`
 * - `megamek/src/megamek/common/units/Mek.java:2161-2164`
 * - `megamek/src/megamek/common/units/QuadVee.java:435-440`
 * - `megamek/src/megamek/common/units/LandAirMek.java:1136-1141`
 *
 * Deliberate MekStation v1 defaults preserved (`CAMPAIGN-HOUSE-RULES.md:22`):
 * - Standing eligible BattleMechs with `hullDown && partialCover` take `+2`
 *   in place of `+1` while retaining raw `partialCover: true`.
 * - Standing eligible BattleMechs in a `TerrainType.Building` hex keep
 *   target-hex partial cover; non-Mechs and prone/height-0
 *   Mechs do not.
 */
import type {
  IAttackerState,
  IGameState,
  IHex,
  IHexGrid,
  ITargetState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  CoverLevel,
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  RangeBracket,
  TerrainType,
  TokenUnitType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';

import { deriveCombatRangeHexes } from '../combatProjection.rangeHex';
import { deriveTargetCoverState } from '../combatProjection.rangeHexState';
import {
  getHexCoverInfo,
  getTargetCoverInfo,
  hexProvidesPartialCover,
  targetCoverOptionsForUnitState,
  tokenUsesMekHorizontalCover,
  tokenUsesMekWaterCover,
} from '../terrainCover';
import { calculateToHit } from '../toHit/calculate';
import {
  applyTargetCoverDefenseToCoverInfo,
  resolveTargetCoverDefenseModifiers,
} from '../toHit/targetCoverDefense';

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
    config: { radius: 3 },
    hexes: new Map(hexes.map((hex) => [`${hex.coord.q},${hex.coord.r}`, hex])),
  };
}

function makeAttacker(overrides: Partial<IAttackerState> = {}): IAttackerState {
  return {
    gunnery: 4,
    movementType: MovementType.Stationary,
    heat: 0,
    damageModifiers: [],
    ...overrides,
  };
}

function makeTarget(overrides: Partial<ITargetState> = {}): ITargetState {
  return {
    unitType: UnitType.BATTLEMECH,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    prone: false,
    immobile: false,
    partialCover: false,
    ...overrides,
  };
}

function makeWeapon(): IWeaponStatus {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    location: 'right_torso',
    damage: 5,
    heat: 3,
    ranges: { short: 3, medium: 6, long: 9 },
    destroyed: false,
    firedThisTurn: false,
  };
}

function makeToken(
  overrides: Partial<
    Pick<
      IUnitToken,
      'unitId' | 'side' | 'position' | 'isSelected' | 'unitType' | 'isProne'
    >
  > = {},
): IUnitToken {
  return {
    unitId: 'attacker',
    name: 'Test Unit',
    unitType: TokenUnitType.Mech,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    isSelected: false,
    isDestroyed: false,
    isValidTarget: true,
    designation: 'TST',
    ...overrides,
  } as IUnitToken;
}

function makeCombatState(
  targetOverrides: Partial<IGameState['units'][string]> = {},
  attackerOverrides: Partial<IGameState['units'][string]> = {},
): IGameState {
  return {
    gameId: 'cover-eligibility-test',
    turn: 1,
    phase: GamePhase.WeaponAttack,
    status: GameStatus.Active,
    activationIndex: 0,
    turnEvents: [],
    units: {
      attacker: {
        ...createMinimalUnitState('attacker', GameSide.Player, { q: 0, r: 0 }),
        facing: Facing.Southeast,
        secondaryFacing: Facing.Southeast,
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
        ...attackerOverrides,
      },
      target: {
        ...createMinimalUnitState('target', GameSide.Opponent, { q: 2, r: 0 }),
        facing: Facing.Southwest,
        secondaryFacing: Facing.Southwest,
        unitType: UnitType.BATTLEMECH,
        ...targetOverrides,
      },
    },
  };
}

describe('Cover eligibility — prone BattleMech vs partial cover (3C)', () => {
  it('denies horizontal, water, and building partial cover for a prone BattleMech', () => {
    const proneOptions = targetCoverOptionsForUnitState({
      unitType: UnitType.BATTLEMECH,
      prone: true,
    });
    expect(proneOptions).toEqual({
      horizontalCoverEligible: false,
      targetHexWaterCoverEligible: false,
    });

    const elevationGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, TerrainType.Clear, 1),
      makeHex(2, 0),
    ]);
    expect(
      getTargetCoverInfo(
        elevationGrid,
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        proneOptions,
      ),
    ).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    });

    const adjBuildingGrid = gridWith([
      makeHex(0, 0),
      makeHex(
        1,
        0,
        terrainStringFromFeatures([{ type: TerrainType.Building, level: 1 }]),
      ),
      makeHex(2, 0),
    ]);
    expect(
      getTargetCoverInfo(
        adjBuildingGrid,
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        proneOptions,
      ),
    ).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    });

    const waterGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0),
      makeHex(2, 0, TerrainType.Water),
    ]);
    expect(
      getTargetCoverInfo(
        waterGrid,
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        proneOptions,
      ),
    ).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
    });

    const buildingHexGrid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0),
      makeHex(2, 0, TerrainType.Building),
    ]);
    expect(
      getTargetCoverInfo(
        buildingHexGrid,
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        proneOptions,
      ),
    ).toMatchObject({
      coverLevel: CoverLevel.None,
      partialCover: false,
      modifier: 0,
      reason: undefined,
    });
  });

  it('denies token-level Mek cover helpers when a Mech token is prone', () => {
    expect(
      tokenUsesMekHorizontalCover({
        unitType: TokenUnitType.Mech,
        isProne: true,
      }),
    ).toBe(false);
    expect(
      tokenUsesMekWaterCover({
        unitType: TokenUnitType.Mech,
        isProne: true,
      }),
    ).toBe(false);
    expect(
      tokenUsesMekHorizontalCover({
        unitType: TokenUnitType.Mech,
        isProne: false,
      }),
    ).toBe(true);
    expect(
      tokenUsesMekWaterCover({
        unitType: TokenUnitType.Mech,
      }),
    ).toBe(true);
  });

  it('never stacks Partial Cover (+1) or Hull-Down (+2) onto Target Prone in calculateToHit', () => {
    const atRange = calculateToHit({
      attacker: makeAttacker(),
      target: makeTarget({ prone: true, partialCover: true, hullDown: false }),
      rangeBracket: RangeBracket.Short,
      range: 2,
    });
    expect(atRange.finalToHit).toBe(5);
    expect(atRange.modifiers.map((m) => [m.name, m.value])).not.toContainEqual([
      'Partial Cover',
      1,
    ]);
    expect(atRange.modifiers).toContainEqual(
      expect.objectContaining({ name: 'Target Prone', value: 1 }),
    );

    const proneWithStaleHullDown = calculateToHit({
      attacker: makeAttacker(),
      target: makeTarget({ prone: true, partialCover: true, hullDown: true }),
      rangeBracket: RangeBracket.Short,
      range: 2,
    });
    expect(proneWithStaleHullDown.finalToHit).toBe(5);
    expect(
      proneWithStaleHullDown.modifiers.some(
        (m) => m.name === 'Partial Cover' || m.name === 'Hull-Down',
      ),
    ).toBe(false);

    const adjacent = calculateToHit({
      attacker: makeAttacker(),
      target: makeTarget({ prone: true, partialCover: true }),
      rangeBracket: RangeBracket.Short,
      range: 1,
    });
    expect(adjacent.finalToHit).toBe(2);
  });

  it('keeps a prone BattleMech behind a hill as high as itself at TN 5 in combat projection, and out of sight in depth-1 water', () => {
    const grid = createHexGrid({ radius: 3 });
    for (const key of ['1,0', '2,0'])
      grid.hexes.set(key, { ...grid.hexes.get(key)!, elevation: 1 });

    const state = makeCombatState({ prone: true, hullDown: false });
    const attacker = makeToken({
      unitId: 'attacker',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const target = makeToken({
      unitId: 'target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      isProne: true,
    });

    const projectTarget = () =>
      deriveCombatRangeHexes({
        attacker,
        hexes: Array.from(grid.hexes.values(), (h) => h.coord),
        grid,
        tokens: [attacker, target],
        weapons: [makeWeapon()],
        combatState: state,
      }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

    const projected = projectTarget();
    expect(projected).toBeDefined();
    expect(projected!.targetPartialCover).toBe(false);
    expect(projected!.targetCoverModifier).toBe(0);
    expect(projected!.targetHullDownModifier).toBeUndefined();
    expect(projected!.toHitNumber).toBe(5);

    grid.hexes.set('1,0', { ...grid.hexes.get('1,0')!, elevation: 0 });
    grid.hexes.set('2,0', {
      ...grid.hexes.get('2,0')!,
      elevation: 0,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Water, level: 1 },
      ]),
    });
    expect(projectTarget()!.toHitNumber).toBeUndefined();
  });
});

describe('Cover eligibility — non-Mech targets in building hexes & Mek hull-down gating (3B)', () => {
  const nonMechUnitTypes: readonly string[] = [
    UnitType.VEHICLE,
    'Combat Vehicle',
    'Tank',
    UnitType.VTOL,
    UnitType.SUPPORT_VEHICLE,
    UnitType.PROTOMECH,
    UnitType.INFANTRY,
    UnitType.BATTLE_ARMOR,
    UnitType.AEROSPACE,
    UnitType.CONVENTIONAL_FIGHTER,
    UnitType.SMALL_CRAFT,
    UnitType.DROPSHIP,
    UnitType.JUMPSHIP,
    UnitType.WARSHIP,
    UnitType.SPACE_STATION,
  ];

  it.each(nonMechUnitTypes)(
    'denies target-hex building partial cover and Mek hull-down for %s',
    (unitType) => {
      const options = targetCoverOptionsForUnitState({ unitType });
      const buildingHex = makeHex(2, 0, TerrainType.Building);
      const multiFeatureBuildingHex = makeHex(
        2,
        0,
        terrainStringFromFeatures([
          { type: TerrainType.LightWoods, level: 1 },
          { type: TerrainType.Building, level: 1 },
        ]),
      );

      expect(hexProvidesPartialCover(buildingHex, options)).toBe(false);
      expect(getHexCoverInfo(buildingHex, options)).toMatchObject({
        terrain: TerrainType.Building,
        coverLevel: CoverLevel.None,
        partialCover: false,
        modifier: 0,
        reason: undefined,
      });
      expect(hexProvidesPartialCover(multiFeatureBuildingHex, options)).toBe(
        false,
      );

      const grid = gridWith([makeHex(0, 0), makeHex(1, 0), buildingHex]);
      expect(
        getTargetCoverInfo(grid, { q: 0, r: 0 }, { q: 2, r: 0 }, options),
      ).toMatchObject({
        partialCover: false,
        modifier: 0,
      });

      const defense = resolveTargetCoverDefenseModifiers({
        partialCover: true,
        hullDown: true,
        targetUnitType: unitType,
      });
      expect(defense).toEqual({
        partialCoverModifier: null,
        hullDownModifier: null,
        appliedModifiers: [],
        totalModifier: 0,
        hullDownReplacedPartialCover: false,
      });

      const toHit = calculateToHit({
        attacker: makeAttacker(),
        target: makeTarget({
          unitType,
          partialCover: true,
          hullDown: true,
        }),
        rangeBracket: RangeBracket.Short,
        range: 2,
      });
      // MegaMek 48fcb2f64, ComputeTargetToHitMods.java:321-324. The
      // non-infantry attacker's Battle Armor penalty also applies in the open.
      const open = calculateToHit({
        attacker: makeAttacker(),
        target: makeTarget({ unitType }),
        rangeBracket: RangeBracket.Short,
        range: 2,
      });
      const battleArmor = unitType === UnitType.BATTLE_ARMOR;
      expect(open.finalToHit).toBe(battleArmor ? 5 : 4);
      expect(toHit.finalToHit).toBe(open.finalToHit);
      expect(toHit.modifiers).toEqual(open.modifiers);
      expect(
        toHit.modifiers.filter((m) => m.name === 'Battle Armor Target'),
      ).toEqual(battleArmor ? [expect.objectContaining({ value: 1 })] : []);
      expect(
        toHit.modifiers.some(
          (m) => m.name === 'Partial Cover' || m.name === 'Hull-Down',
        ),
      ).toBe(false);
    },
  );

  it('denies target-hex building cover when combatState identifies a non-Mech with omitted unitType', () => {
    const buildingHex = makeHex(2, 0, TerrainType.Building);
    for (const kind of [
      'vehicle',
      'proto',
      'platoon',
      'squad',
      'aero',
    ] as const) {
      const options = targetCoverOptionsForUnitState({
        unitType: undefined,
        combatState: { kind, state: {} as never },
      });
      expect(hexProvidesPartialCover(buildingHex, options)).toBe(false);
    }
  });

  it('denies building cover and Mek hull-down in deriveTargetCoverState and deriveCombatRangeHexes for Vehicle targets', () => {
    const grid = createHexGrid({ radius: 3 });
    grid.hexes.set('2,0', {
      ...grid.hexes.get('2,0')!,
      terrain: TerrainType.Building,
    });

    const vehicleState = makeCombatState({
      unitType: UnitType.VEHICLE,
      hullDown: true,
      combatState: {
        kind: 'vehicle',
        state: { armor: {}, motive: { immobilized: false } } as never,
      },
    });
    const attacker = makeToken({
      unitId: 'attacker',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const vehicleToken = makeToken({
      unitId: 'target',
      unitType: TokenUnitType.Vehicle,
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
    });

    const coverState = deriveTargetCoverState({
      grid,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 2, r: 0 },
      visibleTargetToken: vehicleToken,
      projectedTargetUnit: vehicleState.units.target,
    });
    expect(coverState.targetCover.partialCover).toBe(false);
    expect(coverState.targetCover.modifier).toBe(0);
    expect(coverState.targetHullDownModifier).toBeNull();

    // Token-only vehicle projection without projectedTargetUnit also denies building cover.
    const tokenOnlyCover = deriveTargetCoverState({
      grid,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 2, r: 0 },
      visibleTargetToken: vehicleToken,
    });
    expect(tokenOnlyCover.targetCover.partialCover).toBe(false);
    expect(tokenOnlyCover.targetCover.modifier).toBe(0);

    const projected = deriveCombatRangeHexes({
      attacker,
      hexes: Array.from(grid.hexes.values(), (h) => h.coord),
      grid,
      tokens: [attacker, vehicleToken],
      weapons: [makeWeapon()],
      combatState: vehicleState,
    }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

    expect(projected).toBeDefined();
    expect(projected!.targetPartialCover).toBe(false);
    expect(projected!.targetCoverModifier).toBe(0);
    expect(projected!.targetHullDownModifier).toBeUndefined();
    expect(projected!.toHitNumber).toBe(4);
  });

  it('honors explicit targetHexBuildingCoverEligible option overrides', () => {
    const buildingHex = makeHex(2, 0, TerrainType.Building);
    expect(
      hexProvidesPartialCover(buildingHex, {
        targetHexBuildingCoverEligible: false,
      }),
    ).toBe(false);
    expect(
      hexProvidesPartialCover(buildingHex, {
        horizontalCoverEligible: false,
        targetHexWaterCoverEligible: false,
        targetHexBuildingCoverEligible: true,
      }),
    ).toBe(true);
  });
});

describe('Cover eligibility — Mek variants, conversion modes, airborne, legacy unknowns, and terrain overrides', () => {
  it('supports standing Mek-family variants and legacy untyped BattleMechs', () => {
    const mechTypes: readonly (string | undefined)[] = [
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
      'QuadMech',
      'TripodMech',
      'LAM',
      'QuadVee',
      'SuperHeavyMech',
      undefined,
    ];
    const grid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, TerrainType.Clear, 1),
      makeHex(2, 0),
    ]);

    for (const unitType of mechTypes) {
      const options = targetCoverOptionsForUnitState({ unitType });
      expect(options).toEqual({
        horizontalCoverEligible: true,
        targetHexWaterCoverEligible: true,
      });
      expect(
        getTargetCoverInfo(grid, { q: 0, r: 0 }, { q: 2, r: 0 }, options),
      ).toMatchObject({ partialCover: true, modifier: 1 });
      expect(
        resolveTargetCoverDefenseModifiers({
          partialCover: true,
          hullDown: true,
          targetUnitType: unitType,
        }),
      ).toMatchObject({
        partialCoverModifier: null,
        hullDownModifier: { name: 'Hull-Down', value: 2 },
        totalModifier: 2,
        hullDownReplacedPartialCover: true,
      });
    }
  });

  it('denies Mek partial cover and Mek hull-down for QuadVee in vehicle mode and LAM in AirMek/Fighter mode', () => {
    const grid = gridWith([
      makeHex(0, 0),
      makeHex(1, 0, TerrainType.Clear, 1),
      makeHex(2, 0),
    ]);

    const ineligibleModes = [
      { unitType: 'QuadVee', conversionMode: 'vehicle' as const },
      { unitType: 'QuadVee', conversionMode: 'tracked' as const },
      { unitType: 'QuadVee', conversionMode: 1 as unknown as 'vehicle' },
      { unitType: 'LAM', conversionMode: 'airmek' as const },
      { unitType: 'LAM', conversionMode: 'airmech' as const },
      { unitType: 'LAM', conversionMode: 'fighter' as const },
      { unitType: 'LAM', conversionMode: 1 as unknown as 'airmek' },
      { unitType: 'LAM', conversionMode: 2 as unknown as 'fighter' },
      { unitType: 'LAM', lamAirMekAltitude: 2 },
      { unitType: UnitType.BATTLEMECH, unitHeight: 0 },
      { unitType: UnitType.BATTLEMECH, isAirborne: true },
    ];

    for (const unit of ineligibleModes) {
      const options = targetCoverOptionsForUnitState(unit);
      expect(options).toEqual({
        horizontalCoverEligible: false,
        targetHexWaterCoverEligible: false,
      });
      expect(
        getTargetCoverInfo(grid, { q: 0, r: 0 }, { q: 2, r: 0 }, options),
      ).toMatchObject({ partialCover: false, modifier: 0 });
    }

    const quadVeeVehicleCoverState = deriveTargetCoverState({
      grid,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 2, r: 0 },
      projectedTargetUnit: makeCombatState({
        unitType: 'QuadVee',
        conversionMode: 'vehicle',
        hullDown: true,
      }).units.target,
    });
    expect(quadVeeVehicleCoverState.targetCover.partialCover).toBe(false);
    expect(quadVeeVehicleCoverState.targetHullDownModifier).toBeNull();
  });

  it('strips ineligible partial cover in applyTargetCoverDefenseToCoverInfo while preserving hull-down replace for standing Mechs', () => {
    const rawCover = {
      terrain: TerrainType.Building,
      coverLevel: CoverLevel.Partial,
      partialCover: true,
      modifier: 1,
      reason: 'Target in building partial cover (+1)',
    };

    const ineligibleVehicle = applyTargetCoverDefenseToCoverInfo(
      rawCover,
      true,
      { targetUnitType: UnitType.VEHICLE },
    );
    expect(ineligibleVehicle.targetCover).toMatchObject({
      partialCover: false,
      modifier: 0,
      reason: undefined,
    });
    expect(ineligibleVehicle.coverDefense.totalModifier).toBe(0);

    const eligibleMech = applyTargetCoverDefenseToCoverInfo(rawCover, true, {
      targetUnitType: UnitType.BATTLEMECH,
      targetProne: false,
    });
    expect(eligibleMech.targetCover).toMatchObject({
      partialCover: true,
      modifier: 0,
      reason: 'Target in building partial cover',
    });
    expect(eligibleMech.coverDefense.totalModifier).toBe(2);
    expect(eligibleMech.coverDefense.hullDownReplacedPartialCover).toBe(true);
  });

  it('respects explicit terrain overrides on the grid and keeps higher LOS blockers separate from partial cover', () => {
    const baseGrid = createHexGrid({ radius: 3 });
    const overriddenGrid = applyTerrainOverridesToGrid(baseGrid, {
      '1,0': { hex: { q: 1, r: 0 }, terrain: TerrainType.Clear, elevation: 1 },
    });
    expect(
      getTargetCoverInfo(overriddenGrid, { q: 0, r: 0 }, { q: 2, r: 0 }),
    ).toMatchObject({
      partialCover: true,
      modifier: 1,
    });

    // Elevation +2 blocks LOS for a standing level-0 Mech (targetAbsHeight = 1);
    // LOS blocking is separate from horizontal partial cover (totalEl === targetAbsHeight).
    const losBlockerGrid = applyTerrainOverridesToGrid(baseGrid, {
      '1,0': { hex: { q: 1, r: 0 }, terrain: TerrainType.Clear, elevation: 2 },
    });
    expect(
      getTargetCoverInfo(losBlockerGrid, { q: 0, r: 0 }, { q: 2, r: 0 }),
    ).toMatchObject({
      partialCover: false,
      modifier: 0,
    });

    // Depth-1 water cover still applies to a standing BattleMech when attacker is higher
    // (PartialCover.java:73-74), while remaining false for a prone BattleMech.
    const highAttackerWaterGrid = gridWith([
      makeHex(0, 0, TerrainType.Clear, 2),
      makeHex(1, 0),
      makeHex(2, 0, TerrainType.Water, 0),
    ]);
    expect(
      getTargetCoverInfo(
        highAttackerWaterGrid,
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        targetCoverOptionsForUnitState({ unitType: UnitType.BATTLEMECH }),
      ),
    ).toMatchObject({ partialCover: true, modifier: 1 });
    expect(
      getTargetCoverInfo(
        highAttackerWaterGrid,
        { q: 0, r: 0 },
        { q: 2, r: 0 },
        targetCoverOptionsForUnitState({
          unitType: UnitType.BATTLEMECH,
          prone: true,
        }),
      ),
    ).toMatchObject({ partialCover: false, modifier: 0 });
  });
});
