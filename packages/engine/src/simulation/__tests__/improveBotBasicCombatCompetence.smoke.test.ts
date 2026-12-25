/**
 * Per-change smoke test for improve-bot-basic-combat-competence.
 *
 * Asserts:
 * - DEFAULT_BEHAVIOR carries safeHeatThreshold (default 13)
 * - scoreTarget produces threat × killProbability (higher gunnery = lower threat;
 *   farther target = lower kill probability)
 * - selectTarget(attacker) picks the highest-scored target (deterministic;
 *   not uniform random anymore)
 * - applyHeatBudget drops the lowest damage-per-heat weapon when projected
 *   heat exceeds the safe threshold
 */

import { describe, it, expect } from '@jest/globals';

import { AI_TIER_REGISTRY } from '@/simulation/ai/AITierRegistry';
import {
  AttackAI,
  applyHeatBudget,
  scoreTarget,
} from '@/simulation/ai/AttackAI';
import { planVolley } from '@/simulation/ai/BotPlayerVolley';
import {
  DEFAULT_BEHAVIOR,
  type IAIUnitState,
  type IWeapon,
} from '@/simulation/ai/types';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { Facing, MovementType } from '@/types/gameplay';

function makeWeapon(
  id: string,
  damage: number,
  heat: number,
  longRange = 9,
): IWeapon {
  return {
    id,
    name: id,
    damage,
    heat,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange,
    ammoPerTon: 0,
    destroyed: false,
  };
}

function makeUnit(
  unitId: string,
  pos: { q: number; r: number },
  weapons: IWeapon[],
  gunnery = 4,
): IAIUnitState {
  return {
    unitId,
    position: pos,
    facing: Facing.North,
    heat: 0,
    weapons,
    ammo: {},
    destroyed: false,
    gunnery,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
  };
}

describe('improve-bot-basic-combat-competence — smoke test', () => {
  describe('DEFAULT_BEHAVIOR (task 1.1)', () => {
    it('carries safeHeatThreshold = 13', () => {
      expect(DEFAULT_BEHAVIOR.safeHeatThreshold).toBe(13);
    });
  });

  describe('scoreTarget (task 2)', () => {
    it('returns 0 for destroyed targets', () => {
      const attacker = makeUnit('a', { q: 0, r: 0 }, [makeWeapon('w', 5, 3)]);
      const dead: IAIUnitState = {
        ...makeUnit('d', { q: 0, r: 1 }, [makeWeapon('w', 5, 3)]),
        destroyed: true,
      };
      expect(scoreTarget(attacker, dead)).toBe(0);
    });

    it('returns 0 for self', () => {
      const a = makeUnit('a', { q: 0, r: 0 }, [makeWeapon('w', 5, 3)]);
      expect(scoreTarget(a, a)).toBe(0);
    });

    it('higher-damage target scores higher than lower-damage target at same range', () => {
      const attacker = makeUnit('attacker', { q: 0, r: 0 }, [
        makeWeapon('mlaser', 5, 3),
      ]);
      const heavyHitter = makeUnit('heavy', { q: 0, r: 1 }, [
        makeWeapon('ppc', 10, 10),
        makeWeapon('ac20', 20, 7),
      ]);
      const lightHitter = makeUnit('light', { q: 0, r: 1 }, [
        makeWeapon('mg', 2, 0),
      ]);
      expect(scoreTarget(attacker, heavyHitter)).toBeGreaterThan(
        scoreTarget(attacker, lightHitter),
      );
    });

    it('goes for an unarmed truck of the convoy it is there to stop', () => {
      const attacker = makeUnit('attacker', { q: 0, r: 0 }, [
        makeWeapon('lrm', 5, 5, 21),
      ]);
      const truck = makeUnit('truck', { q: 0, r: 4 }, []);
      const escort = makeUnit('escort', { q: 0, r: 4 }, [
        makeWeapon('ppc', 10, 10),
        makeWeapon('ac20', 20, 7),
      ]);
      expect(scoreTarget(attacker, truck)).toBe(0);
      expect(scoreTarget(attacker, { ...truck, quarry: true })).toBeGreaterThan(
        scoreTarget(attacker, escort),
      );
    });

    it('closer target scores higher than far target at equal damage', () => {
      const attacker = makeUnit('attacker', { q: 0, r: 0 }, [
        makeWeapon('lrm', 5, 5, 21),
      ]);
      const close = makeUnit('close', { q: 0, r: 2 }, [makeWeapon('w', 5, 3)]);
      const far = makeUnit('far', { q: 0, r: 15 }, [makeWeapon('w', 5, 3)]);
      // Close target has lower TN range modifier → higher killProbability
      // → higher score, with threat held equal.
      expect(scoreTarget(attacker, close)).toBeGreaterThan(
        scoreTarget(attacker, far),
      );
    });
  });

  describe('AttackAI.selectTarget with attacker (task 2.5)', () => {
    it('picks the highest-scored target deterministically when scores differ', () => {
      const ai = new AttackAI();
      const attacker = makeUnit('a', { q: 0, r: 0 }, [
        makeWeapon('mlaser', 5, 3),
      ]);
      const big = makeUnit('big', { q: 0, r: 1 }, [
        makeWeapon('ac20', 20, 7),
        makeWeapon('ppc', 10, 10),
      ]);
      const small = makeUnit('small', { q: 0, r: 1 }, [makeWeapon('sl', 3, 1)]);
      const random = new SeededRandom(1);
      const target = ai.selectTarget([small, big], random, attacker);
      expect(target?.unitId).toBe('big');
    });

    it('returns null when target list is empty', () => {
      const ai = new AttackAI();
      const attacker = makeUnit('a', { q: 0, r: 0 }, [
        makeWeapon('mlaser', 5, 3),
      ]);
      const random = new SeededRandom(1);
      expect(ai.selectTarget([], random, attacker)).toBeNull();
    });
  });

  describe('applyHeatBudget (task 5)', () => {
    it('keeps full list when projected heat fits under threshold', () => {
      const weapons = [makeWeapon('mlaser', 5, 3), makeWeapon('sl', 3, 1)];
      const result = applyHeatBudget(weapons, 0, 0, 13);
      expect(result.map((w) => w.id)).toEqual(['mlaser', 'sl']);
    });

    it('drops lowest damage-per-heat weapon when projected exceeds threshold', () => {
      // PPC: 10/10 = 1.0 efficiency
      // Medium Laser: 5/3 = 1.67 efficiency
      // Small Laser: 3/1 = 3.0 efficiency
      // Total heat 14 + currentHeat 0 = 14 > 13. Drop PPC (worst).
      const weapons = [
        makeWeapon('ppc', 10, 10),
        makeWeapon('mlaser', 5, 3),
        makeWeapon('sl', 3, 1),
      ];
      const result = applyHeatBudget(weapons, 0, 0, 13);
      expect(result.map((w) => w.id)).toEqual(['mlaser', 'sl']);
    });

    it('keeps a weapon that makes no heat', () => {
      const weapons = [makeWeapon('laser', 5, 2), makeWeapon('mg', 2, 0)];
      const result = applyHeatBudget(weapons, 12, 0, 13);
      expect(result.map((w) => w.id)).toEqual(['mg']);
    });

    it('still fires the best weapon beside a free one when the planner throttles', () => {
      // 12 heat, 10 sinks: the laser fits this turn (23 of 23), but not the
      // lowered budget of a planner that sees 14 heat the turn after.
      const attacker = {
        ...makeUnit('a', { q: 0, r: 0 }, [
          makeWeapon('laser', 25, 11),
          makeWeapon('mg', 2, 0),
        ]),
        heat: 12,
        heatDissipation: 10,
      };
      const target = makeUnit('t', { q: 0, r: 1 }, []);
      const { weapons } = planVolley(attacker, target, {
        attackAI: new AttackAI(),
        behavior: DEFAULT_BEHAVIOR,
        resource: AI_TIER_REGISTRY.Veteran.resource,
      });
      expect(weapons.map((w) => w.id)).toEqual(['laser', 'mg']);
    });

    it('drops everything when even the lightest weapon overflows', () => {
      const weapons = [makeWeapon('mlaser', 5, 3)];
      const result = applyHeatBudget(weapons, 50, 5, 13);
      expect(result).toEqual([]);
    });
  });
});
