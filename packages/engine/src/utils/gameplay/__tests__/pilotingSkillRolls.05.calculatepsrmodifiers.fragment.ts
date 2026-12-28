import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_COMP_DAMAGE,
  PSRTrigger,
  calculatePSRModifiers,
  createPlainPSR,
  createEnteringWaterPSR,
  createRubblePSR,
  createSwampBogDownPSR,
} from './pilotingSkillRolls.test-helpers';

describe('Piloting Skill Rolls', () => {
  describe('calculatePSRModifiers', () => {
    it('should apply Frogman only to depth-2+ entering-water PSRs for Meks', () => {
      const depthTwoMods = calculatePSRModifiers({
        psr: createEnteringWaterPSR('unit-1', undefined, { waterDepth: 2 }),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['terrain-master-frogman'],
        isQuadMek: false,
        unitType: 'BattleMech',
      });
      const shallowWaterMods = calculatePSRModifiers({
        psr: createEnteringWaterPSR('unit-1', undefined, { waterDepth: 1 }),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['tm_frogman'],
        isQuadMek: false,
        unitType: 'BattleMech',
      });
      const vehicleMods = calculatePSRModifiers({
        psr: createEnteringWaterPSR('unit-1', undefined, { waterDepth: 2 }),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['tm_frogman'],
        isQuadMek: false,
        unitType: 'Vehicle',
      });

      expect(depthTwoMods).toEqual([
        {
          name: 'Frogman',
          source: 'spa',
          value: -1,
        },
      ]);
      expect(shallowWaterMods).toContainEqual({
        name: 'Entering water modifier',
        source: PSRTrigger.EnteringWater,
        value: -1,
      });
      expect(shallowWaterMods).not.toContainEqual(
        expect.objectContaining({ name: 'Frogman' }),
      );
      expect(vehicleMods).toHaveLength(0);
    });

    it.each([
      [
        'Mountaineer',
        'entering-rubble',
        createRubblePSR,
        ['terrain-master-mountaineer', 'tm_mountaineer'],
      ],
      [
        'Swamp Beast',
        'swamp bog-down',
        createSwampBogDownPSR,
        ['terrain-master-swamp-beast', 'tm_swamp_beast'],
      ],
    ])(
      'should apply %s only to %s PSRs',
      (name, _trigger, createPSR, abilityIds) => {
        for (const abilityId of abilityIds) {
          const modsFor = (psr: ReturnType<typeof createPSR>) =>
            calculatePSRModifiers({
              psr,
              componentDamage: DEFAULT_COMP_DAMAGE,
              pilotWounds: 0,
              unitQuirks: [],
              pilotAbilities: [abilityId],
            });

          expect(modsFor(createPSR('unit-1'))).toEqual([
            { name, source: 'spa', value: -1 },
          ]);
          expect(modsFor(createPlainPSR('unit-1'))).toHaveLength(0);
        }
      },
    );
  });
});
