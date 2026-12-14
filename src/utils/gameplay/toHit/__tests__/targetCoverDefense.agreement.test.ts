/**
 * R5 focused agreement tests: single owner for MekStation v1 target cover and
 * hull-down to-hit defense modifiers across `calculateToHit` and
 * `deriveTargetCoverState` / `deriveCombatRangeHexes`.
 *
 * Upstream MegaMek pin (`config/reference-policy/derivation.json` goalPins.megamek):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - `LosEffects.java:1142-1157` + `ComputeTerrainMods.java:155` (+1 partial cover)
 * - `ComputeTerrainMods.java:283-291` (+2 hull-down only when LOS cover > COVER_NONE)
 *
 * Deliberate MekStation v1 default (`docs/audits/2026-12-12-mekstation-direction.md:312-314`,
 * `openspec/planning/CAMPAIGN-HOUSE-RULES.md:22,26`,
 * `openspec/specs/hull-down-position/spec.md:32-48`):
 * - Hull-down requires real partial cover (`+0` without cover).
 * - Hull-down with partial cover applies `+2` in place of `+1` partial cover
 *   (`+2` total), while raw `partialCover` and `coverLevel` remain true/partial
 *   for cover/LOS facts and hit-location rules.
 */
import type {
  IAttackerState,
  IGameState,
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
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { deriveCombatRangeHexes } from '../../combatProjection.rangeHex';
import { deriveTargetCoverState } from '../../combatProjection.rangeHexState';
import { calculateToHit } from '../calculate';
import { resolveTargetCoverDefenseModifiers } from '../targetCoverDefense';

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
    unitType: 'BattleMech',
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    prone: false,
    immobile: false,
    partialCover: false,
    ...overrides,
  };
}

function makeToken(
  overrides: Partial<
    Pick<IUnitToken, 'unitId' | 'side' | 'position' | 'isSelected'>
  > = {},
): IUnitToken {
  return {
    unitId: 'attacker',
    name: 'Test Mech',
    unitType: TokenUnitType.Mech,
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    isSelected: false,
    isDestroyed: false,
    isValidTarget: true,
    designation: 'TST',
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

function makeCombatState(options: {
  readonly targetHullDown?: boolean;
  readonly attackerWounds?: number;
}): IGameState {
  return {
    gameId: 'r5-cover-defense-test',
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
        pilotWounds: options.attackerWounds ?? 0,
      },
      target: {
        ...createMinimalUnitState('target', GameSide.Opponent, { q: 2, r: 0 }),
        hullDown: options.targetHullDown ?? false,
      },
    },
  };
}

function makeGridWithCover(
  kind: 'none' | 'elevation' | 'building-los' | 'water',
) {
  const grid = createHexGrid({ radius: 3 });
  if (kind === 'elevation') {
    const mid = grid.hexes.get('1,0')!;
    grid.hexes.set('1,0', { ...mid, elevation: 1 });
  } else if (kind === 'building-los') {
    const mid = grid.hexes.get('1,0')!;
    grid.hexes.set('1,0', {
      ...mid,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Building, level: 1 },
      ]),
    });
  } else if (kind === 'water') {
    const targetHex = grid.hexes.get('2,0')!;
    grid.hexes.set('2,0', {
      ...targetHex,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Water, level: 1 },
      ]),
    });
  }
  return grid;
}

describe('R5 target cover & hull-down defense single-owner agreement', () => {
  it('resolves all four MekStation v1 partial-cover/hull-down combinations from one pure owner', () => {
    expect(
      resolveTargetCoverDefenseModifiers({
        partialCover: false,
        hullDown: false,
      }),
    ).toEqual({
      partialCoverModifier: null,
      hullDownModifier: null,
      appliedModifiers: [],
      totalModifier: 0,
      hullDownReplacedPartialCover: false,
    });

    expect(
      resolveTargetCoverDefenseModifiers({
        partialCover: true,
        hullDown: false,
      }),
    ).toMatchObject({
      partialCoverModifier: { name: 'Partial Cover', value: 1 },
      hullDownModifier: null,
      totalModifier: 1,
      hullDownReplacedPartialCover: false,
    });

    expect(
      resolveTargetCoverDefenseModifiers({
        partialCover: false,
        hullDown: true,
      }),
    ).toEqual({
      partialCoverModifier: null,
      hullDownModifier: null,
      appliedModifiers: [],
      totalModifier: 0,
      hullDownReplacedPartialCover: false,
    });

    const replaced = resolveTargetCoverDefenseModifiers({
      partialCover: true,
      hullDown: true,
    });
    expect(replaced).toMatchObject({
      partialCoverModifier: null,
      hullDownModifier: { name: 'Hull-Down', value: 2 },
      totalModifier: 2,
      hullDownReplacedPartialCover: true,
    });
    expect(replaced.appliedModifiers.map((m) => [m.name, m.value])).toEqual([
      ['Hull-Down', 2],
    ]);
  });

  it('suppresses partial cover modifier while preserving raw partial cover facts when hull-down has real cover', () => {
    const grid = makeGridWithCover('elevation');
    const state = makeCombatState({ targetHullDown: true });
    const targetToken = makeToken({
      unitId: 'target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
    });

    const coverState = deriveTargetCoverState({
      grid,
      attackerPosition: { q: 0, r: 0 },
      targetPosition: { q: 2, r: 0 },
      visibleTargetToken: targetToken,
      projectedTargetUnit: state.units.target,
    });

    // Raw cover & posture facts stay intact for LOS/hit-location consumers.
    expect(coverState.targetCover.coverLevel).toBe(CoverLevel.Partial);
    expect(coverState.targetCover.partialCover).toBe(true);
    expect(coverState.targetHullDown).toBe(true);

    // Applied modifiers match calculateToHit: partial cover is replaced (0), hull-down is +2.
    expect(coverState.targetCover.modifier).toBe(0);
    expect(coverState.targetCover.reason).toBe(
      'Target behind elevation +1 partial cover at (1, 0)',
    );
    expect(coverState.targetCover.reason).not.toContain('(+1)');
    expect(coverState.targetHullDownModifier).toMatchObject({
      name: 'Hull-Down',
      value: 2,
      source: 'terrain',
      description: 'Target in hull-down position: +2',
    });
    expect(coverState.targetHullDownReason).toBe(
      'Target in hull-down position: +2',
    );
  });

  it('matches applied cover/hull-down modifiers between calculateToHit and deriveCombatRangeHexes across all 4 posture/cover states', () => {
    const cases: readonly {
      readonly label: string;
      readonly coverKind: 'none' | 'elevation' | 'building-los' | 'water';
      readonly hullDown: boolean;
      readonly expectedPartialCover: boolean;
      readonly expectedCoverModifier: number;
      readonly expectedHullDownModifier: number | undefined;
      readonly expectedTotalDefense: number;
      readonly expectedToHit: number;
    }[] = [
      {
        label: 'exposed, not hull-down',
        coverKind: 'none',
        hullDown: false,
        expectedPartialCover: false,
        expectedCoverModifier: 0,
        expectedHullDownModifier: undefined,
        expectedTotalDefense: 0,
        expectedToHit: 4,
      },
      {
        label: 'partial cover only (elevation)',
        coverKind: 'elevation',
        hullDown: false,
        expectedPartialCover: true,
        expectedCoverModifier: 1,
        expectedHullDownModifier: undefined,
        expectedTotalDefense: 1,
        expectedToHit: 5,
      },
      {
        label: 'hull-down without cover',
        coverKind: 'none',
        hullDown: true,
        expectedPartialCover: false,
        expectedCoverModifier: 0,
        expectedHullDownModifier: undefined,
        expectedTotalDefense: 0,
        expectedToHit: 4,
      },
      {
        label: 'hull-down with elevation partial cover',
        coverKind: 'elevation',
        hullDown: true,
        expectedPartialCover: true,
        expectedCoverModifier: 0,
        expectedHullDownModifier: 2,
        expectedTotalDefense: 2,
        expectedToHit: 6,
      },
      {
        label: 'hull-down with building LOS partial cover',
        coverKind: 'building-los',
        hullDown: true,
        expectedPartialCover: true,
        expectedCoverModifier: 0,
        expectedHullDownModifier: 2,
        expectedTotalDefense: 2,
        expectedToHit: 6,
      },
      {
        label: 'hull-down with depth-1 water partial cover',
        coverKind: 'water',
        hullDown: true,
        expectedPartialCover: true,
        expectedCoverModifier: 0,
        expectedHullDownModifier: 2,
        expectedTotalDefense: 2,
        expectedToHit: 6,
      },
    ];

    for (const scenario of cases) {
      const grid = makeGridWithCover(scenario.coverKind);
      const state = makeCombatState({ targetHullDown: scenario.hullDown });
      const attacker = makeToken({
        unitId: 'attacker',
        isSelected: true,
        position: { q: 0, r: 0 },
      });
      const target = makeToken({
        unitId: 'target',
        side: GameSide.Opponent,
        position: { q: 2, r: 0 },
      });

      const projectedHex = deriveCombatRangeHexes({
        attacker,
        hexes: Array.from(grid.hexes.values(), (hex) => hex.coord),
        grid,
        tokens: [attacker, target],
        weapons: [makeWeapon()],
        combatState: state,
      }).find((hex) => hex.hex.q === 2 && hex.hex.r === 0);

      expect(projectedHex).toBeDefined();
      expect(projectedHex!.targetPartialCover).toBe(
        scenario.expectedPartialCover,
      );
      expect(projectedHex!.targetCoverModifier).toBe(
        scenario.expectedCoverModifier,
      );
      expect(projectedHex!.targetHullDownModifier).toBe(
        scenario.expectedHullDownModifier,
      );
      expect(projectedHex!.toHitNumber).toBe(scenario.expectedToHit);

      const direct = calculateToHit({
        attacker: makeAttacker(),
        target: makeTarget({
          partialCover: scenario.expectedPartialCover,
          hullDown: scenario.hullDown,
        }),
        rangeBracket: RangeBracket.Short,
        range: 2,
      });
      expect(direct.finalToHit).toBe(scenario.expectedToHit);

      const directDefenseTotal = direct.modifiers
        .filter((m) => m.name === 'Partial Cover' || m.name === 'Hull-Down')
        .reduce((sum, m) => sum + m.value, 0);
      const projectedDefenseTotal =
        projectedHex!.targetCoverModifier +
        (projectedHex!.targetHullDownModifier ?? 0);

      expect(directDefenseTotal).toBe(scenario.expectedTotalDefense);
      expect(projectedDefenseTotal).toBe(directDefenseTotal);
    }
  });

  it('preserves canonical v1 default TN 8, modifier names, and ordering with 2 wounds + hull-down + partial cover', () => {
    const result = calculateToHit({
      attacker: makeAttacker({ pilotWounds: 2 }),
      target: makeTarget({ partialCover: true, hullDown: true }),
      rangeBracket: RangeBracket.Short,
      range: 2,
    });

    expect(result.finalToHit).toBe(8);
    expect(result.modifiers.map((m) => [m.name, m.value])).toEqual([
      ['Gunnery Skill', 4],
      ['Range (short)', 0],
      ['Attacker Movement', 0],
      ['Target Movement (TMM)', 0],
      ['Heat', 0],
      ['Hull-Down', 2],
      ['Pilot Wounds', 2],
    ]);
  });
});
