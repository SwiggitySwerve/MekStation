/**
 * Tests for `getPSRReasonCategory` — the bucket helper that partitions
 * the 40-code `PSRTrigger` taxonomy into the four `PSRReasonCategory`
 * buckets (movement / damage / heat / recovery).
 */
import {
  PSRTrigger,
  type PSRReasonCategory,
  getPSRReasonCategory,
} from '../types';

describe('getPSRReasonCategory', () => {
  describe('spot checks (one per bucket)', () => {
    it('maps Kicked to movement', () => {
      expect(getPSRReasonCategory(PSRTrigger.Kicked)).toBe('movement');
    });

    it('maps PhaseDamage20Plus to damage', () => {
      expect(getPSRReasonCategory(PSRTrigger.PhaseDamage20Plus)).toBe('damage');
    });

    it('maps Shutdown (heat-induced) to heat', () => {
      expect(getPSRReasonCategory(PSRTrigger.Shutdown)).toBe('heat');
    });

    it('maps StandingUp to recovery', () => {
      expect(getPSRReasonCategory(PSRTrigger.StandingUp)).toBe('recovery');
    });

    it('maps SwampUnstuck (movement-start swamp recovery) to recovery', () => {
      expect(getPSRReasonCategory(PSRTrigger.SwampUnstuck)).toBe('recovery');
    });
  });

  describe('exhaustive partitioning over all 40 codes', () => {
    const allTriggers = Object.values(PSRTrigger) as readonly PSRTrigger[];

    it('enumerates the canonical PSRTrigger codes', () => {
      // Sanity check on the enum size — if a code is added in a follow-on
      // change, this assertion fails first and forces a category decision.
      // The original spec proposal called out a smaller canonical set; the
      // enum carries one extra (`Pushed` in the physical-attack target
      // family) and a source-backed domino-effect physical displacement
      // PSR, plus AirMek landing, swamp bog-down, represented
      // controlled-sideslip checks, represented flanking-and-turning
      // pending checks, represented out-of-control movement checks, the
      // movement-start swamp recovery roll, being fallen on and the heavy
      // Gauss recoil roll, extreme gravity and the backward level change, for a
      // total of 40. These counts
      // are stable; if either changes the
      // test fails and forces a spec / enum reconciliation.
      expect(allTriggers).toHaveLength(40);
    });

    it('every PSRTrigger value maps to exactly one of the four buckets', () => {
      const valid: readonly PSRReasonCategory[] = [
        'movement',
        'damage',
        'heat',
        'recovery',
      ];
      for (const trigger of allTriggers) {
        const bucket = getPSRReasonCategory(trigger);
        expect(valid).toContain(bucket);
      }
    });

    it('all four buckets are non-empty', () => {
      const buckets: Record<PSRReasonCategory, number> = {
        movement: 0,
        damage: 0,
        heat: 0,
        recovery: 0,
      };
      for (const trigger of allTriggers) {
        buckets[getPSRReasonCategory(trigger)] += 1;
      }
      expect(buckets.movement).toBeGreaterThan(0);
      expect(buckets.damage).toBeGreaterThan(0);
      expect(buckets.heat).toBeGreaterThan(0);
      expect(buckets.recovery).toBeGreaterThan(0);
    });

    it('matches the canonical partition documented in the spec', () => {
      // 29 movement + 8 damage + 1 heat + 2 recovery = 40
      // (8 + 21 + 1 + 1; the spec text mentions 27 but the enum carries
      // 32 — the bucket helper treats every enum member, regardless).
      const buckets: Record<PSRReasonCategory, number> = {
        movement: 0,
        damage: 0,
        heat: 0,
        recovery: 0,
      };
      for (const trigger of allTriggers) {
        buckets[getPSRReasonCategory(trigger)] += 1;
      }
      expect(buckets.damage).toBe(8);
      expect(buckets.movement).toBe(29);
      expect(buckets.heat).toBe(1);
      expect(buckets.recovery).toBe(2);
    });
  });

  describe('per-code expectations from the spec table', () => {
    const damageCodes: readonly PSRTrigger[] = [
      PSRTrigger.PhaseDamage20Plus,
      PSRTrigger.LegDamage,
      PSRTrigger.HipActuatorDestroyed,
      PSRTrigger.GyroHit,
      PSRTrigger.EngineHit,
      PSRTrigger.UpperLegActuatorHit,
      PSRTrigger.LowerLegActuatorHit,
      PSRTrigger.FootActuatorHit,
    ];
    const movementCodes: readonly PSRTrigger[] = [
      PSRTrigger.Kicked,
      PSRTrigger.Charged,
      PSRTrigger.DFATarget,
      PSRTrigger.Pushed,
      PSRTrigger.DominoEffect,
      PSRTrigger.KickMiss,
      PSRTrigger.ChargeMiss,
      PSRTrigger.DFAMiss,
      PSRTrigger.EnteringRubble,
      PSRTrigger.RunningRoughTerrain,
      PSRTrigger.MovingOnIce,
      PSRTrigger.EnteringWater,
      PSRTrigger.ExitingWater,
      PSRTrigger.Skidding,
      PSRTrigger.ExtremeGravity,
      PSRTrigger.SwampBogDown,
      PSRTrigger.AirMekLanding,
      PSRTrigger.RunningDamagedHip,
      PSRTrigger.RunningDamagedGyro,
      PSRTrigger.SprintingWithBooster,
      PSRTrigger.ControlledSideslip,
      PSRTrigger.FlankingAndTurning,
      PSRTrigger.OutOfControl,
      PSRTrigger.BuildingCollapse,
      PSRTrigger.MASCFailure,
      PSRTrigger.SuperchargerFailure,
    ];

    it.each(damageCodes)('%s maps to damage', (code) => {
      expect(getPSRReasonCategory(code)).toBe('damage');
    });

    it.each(movementCodes)('%s maps to movement', (code) => {
      expect(getPSRReasonCategory(code)).toBe('movement');
    });
  });
});
