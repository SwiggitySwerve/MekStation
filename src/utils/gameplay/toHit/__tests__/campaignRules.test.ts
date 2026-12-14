/**
 * @spec openspec/specs/to-hit-resolution/spec.md
 * MekStation v1 examples in openspec/planning/CAMPAIGN-HOUSE-RULES.md.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * ComputeAttackerToHitMods.java:424-430, LosEffects.java:1142-1157,
 * ComputeTerrainMods.java:155,287-291 describe the two alternatives.
 */
import { MovementType, RangeBracket } from '@/types/gameplay';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  battleContinuationRules,
  HISTORICAL_BATTLE_SOURCE,
  reviewBattleRules,
} from '../../battleOpening';
import { calculateToHit } from '../calculate';
import { buildToHitForecast } from '../forecast';

const shot = {
  attacker: {
    unitType: 'BattleMech',
    gunnery: 4,
    pilotWounds: 2,
    movementType: MovementType.Stationary,
    heat: 0,
    damageModifiers: [],
  },
  target: {
    unitType: 'BattleMech',
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    prone: false,
    immobile: false,
    hullDown: true,
    partialCover: true,
  },
  rangeBracket: RangeBracket.Short,
  range: 3,
} as const;

it.each([
  [1, 'replace', 8, 2, 0],
  [0, 'replace', 6, 0, 0],
  [1, 'stack', 9, 2, 1],
  [0, 'stack', 7, 0, 1],
] as const)(
  'uses %i per wound and %s cover for the same shot',
  (rangedPenaltyPerWound, hullDownCover, expected, wounds, cover) => {
    const input = { ...shot, rules: { rangedPenaltyPerWound, hullDownCover } };
    const result = calculateToHit(input);
    const rows = (name: string) =>
      result.modifiers.filter((m) => m.name === name).map((m) => m.value);
    expect({
      gunnery: result.baseToHit,
      needed: result.finalToHit,
      wounds: rows('Pilot Wounds'),
      cover: rows('Partial Cover'),
      posture: rows('Hull-Down'),
    }).toEqual({
      gunnery: 4,
      needed: expected,
      wounds: wounds ? [wounds] : [],
      cover: cover ? [cover] : [],
      posture: [2],
    });
  },
);

const both = { rangedPenaltyPerWound: 0, hullDownCover: 'stack' } as const;

it('uses the same choices for direct and C3 forecasts, including a zero penalty', () => {
  const weapon = {
    weaponId: 'ml',
    weaponName: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    minRange: 0,
  };
  const [row] = buildToHitForecast(shot.attacker, shot.target, [weapon], 5, {
    rules: both,
    c3Targeting: () => ({
      benefitApplied: true,
      bestBracket: RangeBracket.Short,
      spotterId: 'scout',
      spotterRange: 2,
      denialReason: null,
    }),
  });
  expect(row.finalToHit).toBe(7);
  expect(row.modifiers.map((m) => m.name)).toContain('C3 Network');
  expect(
    buildToHitForecast(shot.attacker, shot.target, [weapon], 5, {
      rules: both,
    })[0].finalToHit,
  ).toBe(9);
});

it('keeps the target and attacker gates independent and leaves other crew rows alone', () => {
  const target = { ...shot.target, unitType: 'Vehicle' };
  const attacker = {
    ...shot.attacker,
    unitType: 'Aerospace',
    pilotWounds: undefined,
    damageModifiers: [
      { name: 'Aerospace Pilot Hits', value: 2, source: 'other' as const },
    ],
  };
  expect(calculateToHit({ ...shot, rules: both, target }).finalToHit).toBe(4);
  expect(calculateToHit({ ...shot, rules: both, attacker }).finalToHit).toBe(9);
  expect(
    calculateToHit({ ...shot, rules: both, attacker, target }).finalToHit,
  ).toBe(6);
  expect(
    calculateToHit({
      ...shot,
      rules: both,
      target: { ...shot.target, hullDown: false },
    }).finalToHit,
  ).toBe(5);
});

it('continues the verified d5b4184e8 shot without relabeling ambiguous producer 2 logs', () => {
  const historical = {
    replayFidelityVersion: 2 as const,
    units: [],
    config: {
      mapRadius: 6,
      turnLimit: 7,
      optionalRules: ['terrain:ice'],
      victoryConditions: [],
    },
  };
  const bytes = JSON.stringify(historical);
  expect(reviewBattleRules(historical)).toBe('Rules not recorded');
  expect(() => battleContinuationRules(historical)).toThrow(/original build/);
  expect(() =>
    battleContinuationRules(
      { ...historical, replayFidelityVersion: 1 },
      HISTORICAL_BATTLE_SOURCE,
    ),
  ).toThrow();
  const uncovered = {
    ...shot,
    target: { ...shot.target, partialCover: false },
  };
  expect(
    calculateToHit({
      ...uncovered,
      rules: battleContinuationRules(historical, HISTORICAL_BATTLE_SOURCE),
    }).finalToHit,
  ).toBe(8);
  const prone = calculateToHit({
    ...uncovered,
    target: { ...uncovered.target, prone: true },
    rules: battleContinuationRules(historical, HISTORICAL_BATTLE_SOURCE),
  });
  expect(prone.modifiers).toContainEqual(
    expect.objectContaining({ name: 'Hull-Down', value: 2 }),
  );
  expect(calculateToHit(uncovered).finalToHit).toBe(6);
  expect(calculateToHit({ ...uncovered, rules: both }).finalToHit).toBe(4);
  expect(JSON.stringify(historical)).toBe(bytes);
});

it.each([UnitType.VEHICLE, UnitType.AEROSPACE, UnitType.PROTOMECH])(
  'leaves a historical %s open for review without assuming its crew and target rules',
  (unitType) => {
    const mixed = {
      replayFidelityVersion: 2 as const,
      config: {
        mapRadius: 6,
        turnLimit: 7,
        optionalRules: [],
        victoryConditions: [],
      },
      units: [
        {
          id: 'other',
          side: GameSide.Player,
          unitRef: 'unit',
          pilotRef: 'pilot',
          name: 'Other',
          gunnery: 4,
          piloting: 5,
          unitType,
        },
      ],
    };
    expect(reviewBattleRules(mixed)).toBe('Rules not recorded');
    expect(() =>
      battleContinuationRules(mixed, HISTORICAL_BATTLE_SOURCE),
    ).toThrow(/original build/);
  },
);
