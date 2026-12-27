import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_COMP_DAMAGE,
  UNIT_QUIRK_IDS,
  calculatePSRModifiers,
  PSRTrigger,
  createPlainPSR,
  createFlankingAndTurningPSR,
  createKickedPSR,
  createRubblePSR,
  createSkiddingPSR,
  createStandingUpPSR,
} from './pilotingSkillRolls.test-helpers';

describe('Piloting Skill Rolls', () => {
  describe('calculatePSRModifiers', () => {
    it.each([
      ['rubble at piloting 5', createRubblePSR, 5, [-1]],
      ['plain at piloting 5', createPlainPSR, 5, [-1]],
      ['rubble at piloting 3', createRubblePSR, 3, []],
      ['kick at piloting 5', createKickedPSR, 5, []],
    ])(
      'should apply Easy Pilot by trigger and skill: %s',
      (_label, createPSR, pilotingSkill, values) => {
        const mods = calculatePSRModifiers({
          psr: createPSR('unit-1'),
          componentDamage: DEFAULT_COMP_DAMAGE,
          pilotWounds: 0,
          unitQuirks: [UNIT_QUIRK_IDS.EASY_TO_PILOT],
          pilotAbilities: [],
          isQuadMek: false,
          pilotingSkill,
        });

        expect(mods).toEqual(
          values.map((value) => ({
            name: 'Piloting quirks',
            source: 'quirk',
            value,
          })),
        );
      },
    );

    it.each([
      ['Unbalanced', 'terrain', UNIT_QUIRK_IDS.UNBALANCED, createRubblePSR, 1],
      ['No Arms', 'stand-up', UNIT_QUIRK_IDS.NO_ARMS, createStandingUpPSR, 2],
    ])(
      'should apply %s only to %s PSRs',
      (_name, _trigger, quirkId, createPSR, value) => {
        const modsFor = (psr: ReturnType<typeof createPSR>) =>
          calculatePSRModifiers({
            psr,
            componentDamage: DEFAULT_COMP_DAMAGE,
            pilotWounds: 0,
            unitQuirks: [quirkId],
          });

        expect(modsFor(createPSR('unit-1'))).toEqual([
          { name: 'Piloting quirks', source: 'quirk', value },
        ]);
        expect(modsFor(createPlainPSR('unit-1'))).toHaveLength(0);
      },
    );

    it('should apply Maneuvering Ace to skidding, flanking-and-turning, and out-of-control PSRs only', () => {
      const ace = [{ name: 'Maneuvering Ace', source: 'spa', value: -1 }];
      const outOfControl = {
        ...createPlainPSR('unit-1'),
        reasonCode: PSRTrigger.OutOfControl,
        triggerSource: PSRTrigger.OutOfControl,
      };
      for (const [psr, ability, modifiers] of [
        [createSkiddingPSR('unit-1'), 'maneuvering-ace', ace],
        [createFlankingAndTurningPSR('unit-1'), 'maneuvering_ace', ace],
        [outOfControl, 'maneuvering_ace', ace],
        [createPlainPSR('unit-1'), 'maneuvering_ace', []],
      ] as const) {
        const mods = calculatePSRModifiers({
          psr,
          componentDamage: DEFAULT_COMP_DAMAGE,
          pilotWounds: 0,
          unitQuirks: [],
          pilotAbilities: [ability],
        });

        expect(mods).toEqual(modifiers);
      }
    });

    it('should apply Animal Mimicry only to quad Mek PSRs', () => {
      const quadMods = calculatePSRModifiers({
        psr: createPlainPSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['animal-mimicry'],
        isQuadMek: true,
      });
      const bipedMods = calculatePSRModifiers({
        psr: createPlainPSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['animal_mimic'],
        isQuadMek: false,
      });

      expect(quadMods).toEqual([
        { name: 'Quad bonus', source: 'quad', value: -2 },
        {
          name: 'Animal Mimicry',
          source: 'spa',
          value: -1,
        },
      ]);
      expect(bipedMods).toHaveLength(0);
    });
  });
});
