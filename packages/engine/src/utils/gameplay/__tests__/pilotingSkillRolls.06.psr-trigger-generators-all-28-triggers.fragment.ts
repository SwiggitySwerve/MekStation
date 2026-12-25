import { describe, expect, it } from '@jest/globals';

import type { IPendingPSR } from './pilotingSkillRolls.test-helpers';

import {
  PSRTrigger,
  createBuildingCollapsePSR,
  createChargeMissPSR,
  createChargedPSR,
  createDFAMissPSR,
  createDFATargetPSR,
  createDamagePSR,
  createEnteringWaterPSR,
  createExitingWaterPSR,
  createFlankingAndTurningPSR,
  createIcePSR,
  createKickMissPSR,
  createKickedPSR,
  createLegDamagePSR,
  createMASCFailurePSR,
  createPushedPSR,
  createRubblePSR,
  createRunningDamagedGyroPSR,
  createRunningDamagedHipPSR,
  createRunningRoughTerrainPSR,
  createShutdownPSR,
  createSkiddingPSR,
  createStandingUpPSR,
  createSuperchargerFailurePSR,
  createSwampBogDownPSR,
} from './pilotingSkillRolls.test-helpers';

describe('Piloting Skill Rolls', () => {
  describe('PSR Trigger Generators', () => {
    const triggerTests: Array<{
      fn: (id: string) => IPendingPSR;
      expectedSource: PSRTrigger;
      expectedMod: number;
    }> = [
      {
        fn: createDamagePSR,
        expectedSource: PSRTrigger.PhaseDamage20Plus,
        expectedMod: 0,
      },
      {
        fn: createLegDamagePSR,
        expectedSource: PSRTrigger.LegDamage,
        expectedMod: 0,
      },
      {
        fn: createKickedPSR,
        expectedSource: PSRTrigger.Kicked,
        expectedMod: 0,
      },
      {
        fn: createChargedPSR,
        expectedSource: PSRTrigger.Charged,
        expectedMod: 2,
      },
      {
        fn: createDFATargetPSR,
        expectedSource: PSRTrigger.DFATarget,
        expectedMod: 2,
      },
      {
        fn: createPushedPSR,
        expectedSource: PSRTrigger.Pushed,
        expectedMod: 0,
      },
      {
        fn: createKickMissPSR,
        expectedSource: PSRTrigger.KickMiss,
        expectedMod: 0,
      },
      {
        fn: createChargeMissPSR,
        expectedSource: PSRTrigger.ChargeMiss,
        expectedMod: 0,
      },
      {
        fn: createDFAMissPSR,
        expectedSource: PSRTrigger.DFAMiss,
        expectedMod: 4,
      },
      {
        fn: createShutdownPSR,
        expectedSource: PSRTrigger.Shutdown,
        expectedMod: 0,
      },
      {
        fn: createStandingUpPSR,
        expectedSource: PSRTrigger.StandingUp,
        expectedMod: 0,
      },
      {
        fn: createRubblePSR,
        expectedSource: PSRTrigger.EnteringRubble,
        expectedMod: 0,
      },
      {
        fn: createRunningRoughTerrainPSR,
        expectedSource: PSRTrigger.RunningRoughTerrain,
        expectedMod: 0,
      },
      {
        fn: createIcePSR,
        expectedSource: PSRTrigger.MovingOnIce,
        expectedMod: 0,
      },
      {
        fn: createEnteringWaterPSR,
        expectedSource: PSRTrigger.EnteringWater,
        expectedMod: 0,
      },
      {
        fn: createExitingWaterPSR,
        expectedSource: PSRTrigger.ExitingWater,
        expectedMod: 0,
      },
      {
        fn: createSwampBogDownPSR,
        expectedSource: PSRTrigger.SwampBogDown,
        expectedMod: 0,
      },
      {
        fn: createSkiddingPSR,
        expectedSource: PSRTrigger.Skidding,
        expectedMod: 0,
      },
      {
        fn: createRunningDamagedHipPSR,
        expectedSource: PSRTrigger.RunningDamagedHip,
        expectedMod: 0,
      },
      {
        fn: createRunningDamagedGyroPSR,
        expectedSource: PSRTrigger.RunningDamagedGyro,
        expectedMod: 0,
      },
      {
        fn: createFlankingAndTurningPSR,
        expectedSource: PSRTrigger.FlankingAndTurning,
        expectedMod: 0,
      },
      {
        fn: createBuildingCollapsePSR,
        expectedSource: PSRTrigger.BuildingCollapse,
        expectedMod: 0,
      },
      {
        fn: createMASCFailurePSR,
        expectedSource: PSRTrigger.MASCFailure,
        expectedMod: 0,
      },
      {
        fn: createSuperchargerFailurePSR,
        expectedSource: PSRTrigger.SuperchargerFailure,
        expectedMod: 0,
      },
    ];

    it.each(triggerTests)(
      'trigger $expectedSource should create valid IPendingPSR',
      ({ fn, expectedSource, expectedMod }) => {
        const psr = fn('test-unit');
        expect(psr.entityId).toBe('test-unit');
        expect(psr.triggerSource).toBe(expectedSource);
        expect(psr.additionalModifier).toBe(expectedMod);
        expect(psr.reason).toBeTruthy();
      },
    );

    it('should list all 24 trigger generators', () => {
      expect(triggerTests).toHaveLength(24);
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
