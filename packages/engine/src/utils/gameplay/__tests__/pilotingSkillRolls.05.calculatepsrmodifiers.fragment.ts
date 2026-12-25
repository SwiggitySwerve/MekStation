import { describe, expect, it } from '@jest/globals';

import {
  DEFAULT_COMP_DAMAGE,
  PSRTrigger,
  calculatePSRModifiers,
  createDamagePSR,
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

    it('should apply Mountaineer only to entering-rubble PSRs', () => {
      const rubbleMods = calculatePSRModifiers({
        psr: createRubblePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['terrain-master-mountaineer'],
      });
      const damageMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['tm_mountaineer'],
      });

      expect(rubbleMods).toEqual([
        {
          name: 'Mountaineer',
          source: 'spa',
          value: -1,
        },
      ]);
      expect(damageMods).toHaveLength(0);
    });

    it('should apply Swamp Beast only to swamp bog-down PSRs', () => {
      const swampMods = calculatePSRModifiers({
        psr: createSwampBogDownPSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['terrain-master-swamp-beast'],
      });
      const damageMods = calculatePSRModifiers({
        psr: createDamagePSR('unit-1'),
        componentDamage: DEFAULT_COMP_DAMAGE,
        pilotWounds: 0,
        unitQuirks: [],
        pilotAbilities: ['tm_swamp_beast'],
      });

      expect(swampMods).toEqual([
        {
          name: 'Swamp Beast',
          source: 'spa',
          value: -1,
        },
      ]);
      expect(damageMods).toHaveLength(0);
    });
  });
});
