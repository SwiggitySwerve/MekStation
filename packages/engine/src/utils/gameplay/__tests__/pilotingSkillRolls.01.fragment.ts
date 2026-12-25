import { describe, expect, it } from '@jest/globals';

import type {
  IComponentDamageState,
  IPendingPSR,
} from './pilotingSkillRolls.test-helpers';

import {
  ActuatorType,
  DEFAULT_COMP_DAMAGE,
  PSRTrigger,
  UNIT_QUIRK_IDS,
  createDFAAttackerPSR,
  createDFAMissPSR,
  createDamagePSR,
  createMASCFailurePSR,
  createShutdownPSR,
  getMASCOrSuperchargerFailureTargetNumber,
  makeDiceSequence,
  resolvePSR,
} from './pilotingSkillRolls.test-helpers';

describe('Piloting Skill Rolls', () => {
  describe('resolvePSR', () => {
    it('should pass when 2d6 >= piloting skill (no modifiers)', () => {
      const psr: IPendingPSR = createDamagePSR('unit-1');
      const roller = makeDiceSequence([4, 3]); // total = 7
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: roller,
      });

      expect(result.targetNumber).toBe(5);
      expect(result.roll).toBe(7);
      expect(result.passed).toBe(true);
    });

    it('should fail when 2d6 < piloting skill', () => {
      const psr: IPendingPSR = createDamagePSR('unit-1');
      const roller = makeDiceSequence([1, 2]); // total = 3
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: roller,
      });

      expect(result.targetNumber).toBe(5);
      expect(result.roll).toBe(3);
      expect(result.passed).toBe(false);
    });

    it('should pass when roll exactly meets target number (meet-or-beat)', () => {
      const psr: IPendingPSR = createDamagePSR('unit-1');
      const roller = makeDiceSequence([3, 2]); // total = 5
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: roller,
      });

      expect(result.targetNumber).toBe(5);
      expect(result.roll).toBe(5);
      expect(result.passed).toBe(true);
    });

    it('should add gyro damage modifier (+3 per hit)', () => {
      const psr: IPendingPSR = createDamagePSR('unit-1');
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        gyroHits: 1,
      };
      const roller = makeDiceSequence([4, 3]); // total = 7
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: compDamage,
        pilotWounds: 0,
        diceRoller: roller,
      });

      expect(result.targetNumber).toBe(8); // 5 + 3
      expect(result.passed).toBe(false); // 7 < 8
    });

    it('should add actuator damage modifiers', () => {
      const psr: IPendingPSR = createDamagePSR('unit-1');
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        actuatorsByLocation: {
          left_leg: { [ActuatorType.HIP]: true },
          right_leg: { [ActuatorType.FOOT]: true },
        },
      };
      const roller = makeDiceSequence([5, 5]); // total = 10
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: compDamage,
        pilotWounds: 0,
        diceRoller: roller,
      });

      expect(result.targetNumber).toBe(8); // 5 + 2 (hip) + 1 (foot)
      expect(result.passed).toBe(true);
    });

    // MegaMek 48fcb2f64 HeatResolver.java:700/746 queue PilotingRollData
    // (id, 3, "reactor shutdown"); TWGameManager.java:18399-18401 appends it
    // to the base piloting roll, so the target is piloting + modifiers + 3.
    it('targets piloting skill + 3 for the reactor-shutdown PSR', () => {
      const psr: IPendingPSR = createShutdownPSR('unit-1');
      const failed = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: makeDiceSequence([3, 4]),
      });
      expect(failed.targetNumber).toBe(8);
      expect(failed.passed).toBe(false);

      const passed = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: makeDiceSequence([4, 4]),
      });
      expect(passed.passed).toBe(true);
      expect(passed.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Reactor shutdown modifier',
          value: 3,
        }),
      );
    });

    it('adds damage modifiers to the reactor-shutdown PSR (gyro hit +3)', () => {
      const result = resolvePSR({
        pilotingSkill: 5,
        psr: createShutdownPSR('unit-1'),
        componentDamage: { ...DEFAULT_COMP_DAMAGE, gyroHits: 1 },
        pilotWounds: 0,
        diceRoller: makeDiceSequence([6, 6]),
      });
      expect(result.targetNumber).toBe(11);
    });

    it('uses source-backed fixed MASC/Supercharger target numbers without piloting modifiers', () => {
      const psr: IPendingPSR = createMASCFailurePSR('unit-1', 2);
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        gyroHits: 1,
      };
      const roller = makeDiceSequence([3, 3]); // total = 6
      const result = resolvePSR({
        pilotingSkill: 3,
        psr,
        componentDamage: compDamage,
        pilotWounds: 2,
        diceRoller: roller,
        unitQuirks: [UNIT_QUIRK_IDS.STABLE],
      });

      expect(getMASCOrSuperchargerFailureTargetNumber(2)).toBe(7);
      expect(psr.fixedTargetNumber).toBe(7);
      expect(result.targetNumber).toBe(7);
      expect(result.roll).toBe(6);
      expect(result.passed).toBe(false);
      expect(result.modifiers).toEqual([]);
    });

    it('applies explicit trigger modifiers on fixed target numbers without piloting modifiers', () => {
      const psr: IPendingPSR = {
        entityId: 'unit-1',
        reason: 'Fixed system check',
        additionalModifier: 1,
        triggerSource: 'system_check',
        fixedTargetNumber: 7,
      };
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        gyroHits: 1,
      };
      const roller = makeDiceSequence([3, 5]); // total = 8
      const result = resolvePSR({
        pilotingSkill: 3,
        psr,
        componentDamage: compDamage,
        pilotWounds: 2,
        diceRoller: roller,
        unitQuirks: [UNIT_QUIRK_IDS.STABLE],
      });

      expect(result.targetNumber).toBe(8);
      expect(result.roll).toBe(8);
      expect(result.passed).toBe(true);
      expect(result.modifiers).toEqual([
        {
          name: 'Fixed system check modifier',
          value: 1,
          source: 'system_check',
        },
      ]);
    });

    it('should apply DFA miss +4 modifier', () => {
      const psr: IPendingPSR = createDFAMissPSR('unit-1');
      const roller = makeDiceSequence([5, 4]); // total = 9
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: roller,
      });

      expect(result.targetNumber).toBe(9); // 5 + 4
      expect(result.passed).toBe(true); // 9 >= 9
    });

    it('should apply source-backed DFA attacker +4 modifier', () => {
      const psr: IPendingPSR = createDFAAttackerPSR('unit-1');
      const roller = makeDiceSequence([5, 4]); // total = 9
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: roller,
      });

      expect(psr).toMatchObject({
        reason: 'Executed DFA',
        reasonCode: PSRTrigger.DFATarget,
        triggerSource: 'dfa_attacker_hit',
      });
      expect(result.targetNumber).toBe(9);
      expect(result.passed).toBe(true);
    });

    it('should return modifier breakdown', () => {
      const psr: IPendingPSR = createDFAMissPSR('unit-1');
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        gyroHits: 1,
      };
      const roller = makeDiceSequence([6, 6]); // total = 12
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: compDamage,
        pilotWounds: 1,
        diceRoller: roller,
      });

      expect(result.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Gyro damage', value: 3 }),
          expect.objectContaining({ value: 4, source: PSRTrigger.DFAMiss }),
        ]),
      );
      expect(result.targetNumber).toBe(12); // 5 + 3 + 4; the wound adds nothing
    });

    it('does not apply Stable to non-kick/push PSR target numbers', () => {
      const psr: IPendingPSR = createDamagePSR('unit-1');
      const roller = makeDiceSequence([2, 2]); // total = 4
      const result = resolvePSR({
        pilotingSkill: 5,
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        diceRoller: roller,
        unitQuirks: [UNIT_QUIRK_IDS.STABLE],
      });

      expect(result.targetNumber).toBe(5);
      expect(result.roll).toBe(4);
      expect(result.passed).toBe(false);
      expect(result.modifiers).toEqual([]);
    });
  });
});
