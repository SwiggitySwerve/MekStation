import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_COMP_DAMAGE,
  UNIT_QUIRK_IDS,
  calculatePSRModifiers,
  PSRTrigger,
  createDamagePSR,
  createFlankingAndTurningPSR,
  createLegDamagePSR,
  createRubblePSR,
  createSkiddingPSR,
  createStandingUpPSR,
} from './pilotingSkillRolls.test-helpers';

describe('Piloting Skill Rolls', () => {
  describe('calculatePSRModifiers', () => {
    it('should apply Easy Pilot to source-backed PSRs only when piloting is worse than 3', () => {
      const terrainMods = calculatePSRModifiers({
        psr: createRubblePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.EASY_TO_PILOT],
        pilotAbilities: [],
        isQuadMek: false,
        pilotingSkill: 5,
      });
      const damageMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.EASY_TO_PILOT],
        pilotAbilities: [],
        isQuadMek: false,
        pilotingSkill: 5,
      });
      const skilledPilotMods = calculatePSRModifiers({
        psr: createRubblePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.EASY_TO_PILOT],
        pilotAbilities: [],
        isQuadMek: false,
        pilotingSkill: 3,
      });
      const legDamageMods = calculatePSRModifiers({
        psr: createLegDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.EASY_TO_PILOT],
        pilotAbilities: [],
        isQuadMek: false,
        pilotingSkill: 5,
      });

      expect(terrainMods).toEqual([
        {
          name: 'Piloting quirks',
          source: 'quirk',
          value: -1,
        },
      ]);
      expect(damageMods).toEqual([
        {
          name: 'Piloting quirks',
          source: 'quirk',
          value: -1,
        },
      ]);
      expect(skilledPilotMods).toHaveLength(0);
      expect(legDamageMods).toHaveLength(0);
    });

    it('should apply Unbalanced only to terrain PSRs', () => {
      const terrainMods = calculatePSRModifiers({
        psr: createRubblePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.UNBALANCED],
      });
      const damageMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.UNBALANCED],
      });

      expect(terrainMods).toEqual([
        {
          name: 'Piloting quirks',
          source: 'quirk',
          value: 1,
        },
      ]);
      expect(damageMods).toHaveLength(0);
    });

    it('should apply No Arms only to stand-up PSRs', () => {
      const standUpMods = calculatePSRModifiers({
        psr: createStandingUpPSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.NO_ARMS],
      });
      const damageMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [UNIT_QUIRK_IDS.NO_ARMS],
      });

      expect(standUpMods).toEqual([
        {
          name: 'Piloting quirks',
          source: 'quirk',
          value: 2,
        },
      ]);
      expect(damageMods).toHaveLength(0);
    });

    it('should apply Maneuvering Ace to skidding, flanking-and-turning, and out-of-control PSRs only', () => {
      const skidMods = calculatePSRModifiers({
        psr: createSkiddingPSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['maneuvering-ace'],
      });
      const flankingAndTurningMods = calculatePSRModifiers({
        psr: createFlankingAndTurningPSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['maneuvering_ace'],
      });
      const outOfControlMods = calculatePSRModifiers({
        psr: {
          ...createDamagePSR('unit-1'),
          reasonCode: PSRTrigger.OutOfControl,
          triggerSource: PSRTrigger.OutOfControl,
        },
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['maneuvering_ace'],
      });
      const damageMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['maneuvering_ace'],
      });

      expect(skidMods).toEqual([
        {
          name: 'Maneuvering Ace',
          source: 'spa',
          value: -1,
        },
      ]);
      expect(flankingAndTurningMods).toEqual([
        {
          name: 'Maneuvering Ace',
          source: 'spa',
          value: -1,
        },
      ]);
      expect(outOfControlMods).toEqual([
        {
          name: 'Maneuvering Ace',
          source: 'spa',
          value: -1,
        },
      ]);
      expect(damageMods).toHaveLength(0);
    });

    it('should apply Animal Mimicry only to quad Mek PSRs', () => {
      const quadMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['animal-mimicry'],
        isQuadMek: true,
      });
      const bipedMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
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
