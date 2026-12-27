import { describe, expect, it } from '@jest/globals';

import type { IPendingPSR } from './pilotingSkillRolls.test-helpers';

import {
  PSRTrigger,
  createChargeMissPSR,
  createChargedPSR,
  createDFAMissPSR,
  createDFATargetPSR,
  createDamagePSR,
  createEnteringWaterPSR,
  createFlankingAndTurningPSR,
  createIcePSR,
  createKickMissPSR,
  createKickedPSR,
  createMASCFailurePSR,
  createPushedPSR,
  createRubblePSR,
  createRunningDamagedGyroPSR,
  createRunningDamagedHipPSR,
  createShutdownPSR,
  createSkiddingPSR,
  createStandingUpPSR,
  createSuperchargerFailurePSR,
  createSwampBogDownPSR,
} from './pilotingSkillRolls.test-helpers';

describe('Piloting Skill Rolls', () => {
  describe('PSR Trigger Generators', () => {
    const triggerTests: Array<
      [source: PSRTrigger, fn: (id: string) => IPendingPSR, mod: number]
    > = [
      [PSRTrigger.PhaseDamage20Plus, createDamagePSR, 1],
      [PSRTrigger.Kicked, createKickedPSR, 0],
      [PSRTrigger.Charged, createChargedPSR, 2],
      [PSRTrigger.DFATarget, createDFATargetPSR, 2],
      [PSRTrigger.Pushed, createPushedPSR, 0],
      [PSRTrigger.KickMiss, createKickMissPSR, 0],
      [PSRTrigger.ChargeMiss, createChargeMissPSR, 0],
      [PSRTrigger.DFAMiss, createDFAMissPSR, 4],
      [PSRTrigger.Shutdown, createShutdownPSR, 0],
      [PSRTrigger.StandingUp, createStandingUpPSR, 0],
      [PSRTrigger.EnteringRubble, createRubblePSR, 0],
      [PSRTrigger.MovingOnIce, createIcePSR, 0],
      [PSRTrigger.EnteringWater, createEnteringWaterPSR, 0],
      [PSRTrigger.SwampBogDown, createSwampBogDownPSR, 0],
      [PSRTrigger.Skidding, createSkiddingPSR, 0],
      [PSRTrigger.RunningDamagedHip, createRunningDamagedHipPSR, 0],
      [PSRTrigger.RunningDamagedGyro, createRunningDamagedGyroPSR, 0],
      [PSRTrigger.FlankingAndTurning, createFlankingAndTurningPSR, 0],
      [PSRTrigger.MASCFailure, createMASCFailurePSR, 0],
      [PSRTrigger.SuperchargerFailure, createSuperchargerFailurePSR, 0],
    ];

    it.each(triggerTests)(
      'trigger %s should create valid IPendingPSR',
      (expectedSource, fn, expectedMod) => {
        const psr = fn('test-unit');
        expect(psr.entityId).toBe('test-unit');
        expect(psr.triggerSource).toBe(expectedSource);
        expect(psr.additionalModifier).toBe(expectedMod);
        expect(psr.reason).toBeTruthy();
      },
    );

    it('should list all 20 trigger generators', () => {
      expect(triggerTests).toHaveLength(20);
    });

    it.each([
      [1, -1],
      [2, 0],
      [3, 1],
    ])(
      'stamps source-backed Depth %s water-entry modifier',
      (waterDepth, mod) => {
        const psr = createEnteringWaterPSR('test-unit', undefined, {
          waterDepth,
        });

        expect(psr.additionalModifier).toBe(mod);
        expect(psr.terrainLevel).toBe(waterDepth);
      },
    );
  });
});
