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
  calculatePSRModifiers,
  createDFAMissPSR,
  createPlainPSR,
  createKickedPSR,
  createPushedPSR,
  createSkiddingPSR,
} from './pilotingSkillRolls.test-helpers';

describe('Piloting Skill Rolls', () => {
  describe('calculatePSRModifiers', () => {
    it('should return empty for an undamaged unit with no wounds or additional modifier', () => {
      const psr: IPendingPSR = createPlainPSR('unit-1');
      const mods = calculatePSRModifiers({
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
      });
      expect(mods).toHaveLength(0);
    });

    it('should include gyro +3 per hit', () => {
      const psr: IPendingPSR = createPlainPSR('unit-1');
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        gyroHits: 2,
      };
      const mods = calculatePSRModifiers({
        psr,
        componentDamage: compDamage,
        pilotWounds: 0,
      });
      const gyroMod = mods.find((m) => m.source === 'gyro');
      expect(gyroMod).toBeDefined();
      expect(gyroMod!.value).toBe(6); // 2 * 3
    });

    it('lets a wounded pilot roll as well as a healthy one', () => {
      const psr: IPendingPSR = createPlainPSR('unit-1');
      expect(
        calculatePSRModifiers({
          psr,
          componentDamage: DEFAULT_COMP_DAMAGE,
          pilotWounds: 3,
        }),
      ).toEqual([]);
    });

    it('should include hip actuator +2', () => {
      const psr: IPendingPSR = createPlainPSR('unit-1');
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        actuatorsByLocation: { left_leg: { [ActuatorType.HIP]: true } },
      };
      const mods = calculatePSRModifiers({
        psr,
        componentDamage: compDamage,
        pilotWounds: 0,
      });
      const hipMod = mods.find(
        (m) => m.name === 'Left leg: hip actuator destroyed',
      );
      expect(hipMod).toBeDefined();
      expect(hipMod!.value).toBe(2);
    });

    it('should include upper/lower leg and foot +1 each', () => {
      const psr: IPendingPSR = createPlainPSR('unit-1');
      const compDamage: IComponentDamageState = {
        ...DEFAULT_COMP_DAMAGE,
        actuatorsByLocation: {
          left_leg: {
            [ActuatorType.UPPER_LEG]: true,
            [ActuatorType.LOWER_LEG]: true,
            [ActuatorType.FOOT]: true,
          },
        },
      };
      const mods = calculatePSRModifiers({
        psr,
        componentDamage: compDamage,
        pilotWounds: 0,
      });
      const actuatorMods = mods.filter((m) => m.source === 'actuator');
      expect(actuatorMods).toHaveLength(3);
      expect(actuatorMods.reduce((s, m) => s + m.value, 0)).toBe(3);
    });

    it('should include PSR additional modifier', () => {
      const psr: IPendingPSR = createDFAMissPSR('unit-1');
      const mods = calculatePSRModifiers({
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
      });
      const dfaMod = mods.find((m) => m.source === PSRTrigger.DFAMiss);
      expect(dfaMod).toBeDefined();
      expect(dfaMod!.value).toBe(4);
    });

    it('should include source-backed skidding movement-distance modifier', () => {
      const psr: IPendingPSR = createSkiddingPSR('unit-1', undefined, 2);
      const mods = calculatePSRModifiers({
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
      });
      const skidMod = mods.find((m) => m.source === PSRTrigger.Skidding);

      expect(skidMod).toEqual({
        name: 'Skidding modifier',
        source: PSRTrigger.Skidding,
        value: 2,
      });
    });

    it.each([
      [UNIT_QUIRK_IDS.HARD_TO_PILOT, 1],
      [UNIT_QUIRK_IDS.CRAMPED_COCKPIT, 1],
    ])('should apply %s to non-terrain PSRs', (quirkId, expectedValue) => {
      const psr: IPendingPSR = createPlainPSR('unit-1');
      const mods = calculatePSRModifiers({
        psr,
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [quirkId],
      });

      expect(mods).toEqual([
        {
          name: 'Piloting quirks',
          source: 'quirk',
          value: expectedValue,
        },
      ]);
    });

    it('suppresses source-backed Cramped Cockpit PSR penalties for Small Pilot', () => {
      const psr: IPendingPSR = createPlainPSR('unit-1');
      const crampedWith = (pilotAbilities: string[]) =>
        calculatePSRModifiers({
          psr,
          componentDamage: DEFAULT_COMP_DAMAGE,
          pilotWounds: 0,
          unitQuirks: [UNIT_QUIRK_IDS.CRAMPED_COCKPIT],
          pilotAbilities,
          isQuadMek: false,
          pilotingSkill: 5,
        });
      const crampedMods = crampedWith([]);
      const smallPilotMods = crampedWith(['small_pilot']);

      expect(crampedMods).toEqual([
        { name: 'Piloting quirks', source: 'quirk', value: 1 },
      ]);
      expect(smallPilotMods).toHaveLength(0);
    });

    it.each([
      ['kick', createKickedPSR, -1],
      ['push', createPushedPSR, -1],
      ['plain', createPlainPSR, 0],
    ])('should apply Stable to a %s PSR as %i', (_label, createPSR, value) => {
      const mods = calculatePSRModifiers({
        psr: createPSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.STABLE],
      });

      expect(mods).toEqual(
        value === 0
          ? []
          : [{ name: 'Piloting quirks', source: 'quirk', value }],
      );
    });
  });
});
