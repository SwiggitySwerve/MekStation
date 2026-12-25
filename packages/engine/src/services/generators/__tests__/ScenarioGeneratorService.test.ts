/**
 * Scenario Generator Service Tests
 */

import { getMapPresetsByBiome } from '@/constants/scenario/mapPresets';
import { BATTLE_MODIFIERS } from '@/constants/scenario/modifiers';
import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import { SCENARIO_TEMPLATES } from '@/constants/scenario/templates';
import {
  BiomeType,
  OpForSkillLevel,
  ScenarioObjectiveType,
} from '@/types/scenario';
import { Era } from '@/types/temporal/Era';

import {
  ScenarioGeneratorService,
  scenarioGenerator,
} from '../ScenarioGeneratorService';

beforeAll(loadFactionForces);

describe('ScenarioGeneratorService', () => {
  let service: ScenarioGeneratorService;

  beforeEach(() => {
    service = new ScenarioGeneratorService();
  });

  describe('generate', () => {
    function generatePilots(difficulty: number, skillLevel?: OpForSkillLevel) {
      return service.generate({
        playerBV: 2000,
        playerUnitCount: 4,
        faction: 'PIR',
        era: Era.LATE_SUCCESSION_WARS,
        scenarioType: ScenarioObjectiveType.Destroy,
        difficulty,
        maxModifiers: 0,
        allowNegativeModifiers: false,
        seed: 54321,
        ...(skillLevel === undefined ? {} : { skillLevel }),
      });
    }

    it.each([
      [OpForSkillLevel.Green, 1.5, 5, 6],
      [OpForSkillLevel.Regular, 1.5, 4, 5],
      [OpForSkillLevel.Veteran, 1.5, 3, 4],
      [OpForSkillLevel.Elite, 0.5, 2, 3],
    ] as const)(
      'prefers explicit %s pilot skills over difficulty %s',
      (skillLevel, difficulty, gunnery, piloting) => {
        const result = generatePilots(difficulty, skillLevel);
        expect(result.opFor.units.length).toBeGreaterThan(0);
        for (const unit of result.opFor.units) {
          expect(unit.pilot).toMatchObject({ gunnery, piloting });
        }
      },
    );

    it.each([
      [0.5, 5, 6],
      [0.8, 4, 5],
      [1.2, 3, 4],
      [1.5, 2, 3],
      [1.8, 1, 2],
    ] as const)(
      'preserves difficulty-derived pilots at %s when no override is supplied',
      (difficulty, gunnery, piloting) => {
        const result = generatePilots(difficulty);
        expect(result.opFor.units.length).toBeGreaterThan(0);
        for (const unit of result.opFor.units) {
          expect(unit.pilot).toMatchObject({ gunnery, piloting });
        }
      },
    );

    it('should generate a complete scenario', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'DC',
        era: Era.LATE_SUCCESSION_WARS,
        difficulty: 1.0,
        maxModifiers: 2,
        allowNegativeModifiers: true,
      });

      expect(result).toBeDefined();
      expect(result.id).toBeDefined();
      expect(result.template).toBeDefined();
      expect(result.mapPreset).toBeDefined();
      expect(result.opFor).toBeDefined();
      expect(result.modifiers).toBeDefined();
      expect(result.generatedAt).toBeDefined();
    });

    it('should use requested scenario type', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        scenarioType: ScenarioObjectiveType.Defend,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });

      expect(result.template.objectiveType).toBe(ScenarioObjectiveType.Defend);
    });

    it('should use requested biome', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        biome: BiomeType.Urban,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });

      expect(result.mapPreset.biome).toBe(BiomeType.Urban);
    });

    it('should generate OpFor with expected BV', () => {
      const result = service.generate({
        playerBV: 6000,
        playerUnitCount: 4,
        faction: 'LA',
        era: Era.LATE_SUCCESSION_WARS,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });

      // Should be within reasonable range of target
      // Template may have its own multiplier affecting this
      expect(result.opFor.totalBV).toBeGreaterThan(3000);
      expect(result.opFor.totalBV).toBeLessThan(12000);
    });

    it('should generate modifiers when requested', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 1.0,
        maxModifiers: 3,
        allowNegativeModifiers: true,
      });

      // May get 0-3 modifiers depending on compatibility
      expect(result.modifiers.length).toBeLessThanOrEqual(3);
    });

    it('should exclude negative modifiers when not allowed', () => {
      // Run multiple times to check consistency
      for (let i = 0; i < 5; i++) {
        const result = service.generate({
          playerBV: 5000,
          playerUnitCount: 4,
          faction: 'PIR',
          era: Era.CLAN_INVASION,
          difficulty: 1.0,
          maxModifiers: 3,
          allowNegativeModifiers: false,
        });

        for (const modifier of result.modifiers) {
          expect(modifier.effect).not.toBe('negative');
        }
      }
    });

    it('should be reproducible with seed', () => {
      const config = {
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 1.0,
        maxModifiers: 2,
        allowNegativeModifiers: true,
        seed: 12345,
      };

      const result1 = service.generate(config);
      const result2 = service.generate(config);

      expect(result1.template.id).toBe(result2.template.id);
      expect(result1.mapPreset.id).toBe(result2.mapPreset.id);
      expect(result1.seed).toBe(result2.seed);
      expect(result1.modifiers.map((modifier) => modifier.id)).toEqual(
        result2.modifiers.map((modifier) => modifier.id),
      );
      expect(result1.turnLimit).toBe(result2.turnLimit);
    });

    it('should calculate turn limit correctly', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        scenarioType: ScenarioObjectiveType.Defend,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });

      // Defense scenarios have turn limits
      expect(result.turnLimit).toBeGreaterThan(0);
    });

    it('should increase difficulty with higher multiplier', () => {
      const easyResult = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 0.5,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });

      const hardResult = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 1.5,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });

      // Hard should have higher target BV
      expect(hardResult.opFor.targetBV).toBeGreaterThan(
        easyResult.opFor.targetBV,
      );
    });
  });

  // ===========================================================================
  // Procedural map terrain wiring
  // ===========================================================================

  describe('procedural map terrain', () => {
    it('attaches a generatedMap consuming the selected preset when seeded', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'DC',
        era: Era.LATE_SUCCESSION_WARS,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
        seed: 24680,
      });

      expect(result.generatedMap).toBeDefined();
      // The map records the originating preset id (D8).
      expect(result.generatedMap?.presetId).toBe(result.mapPreset.id);
      // The grid covers a (2R + 1) x (2R + 1) area for a radius-R preset.
      const dimension = result.mapPreset.radius * 2 + 1;
      expect(result.generatedMap?.grid).toHaveLength(dimension * dimension);
    });

    it('regenerates an identical generatedMap for the same seed', () => {
      const cfg = {
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'DC',
        era: Era.LATE_SUCCESSION_WARS,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
        seed: 11111,
      };
      const a = service.generate(cfg);
      const b = service.generate(cfg);
      expect(a.generatedMap).toEqual(b.generatedMap);
    });

    it('round-trips presetId through JSON serialization', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'DC',
        era: Era.LATE_SUCCESSION_WARS,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
        seed: 33333,
      });
      const roundTripped = JSON.parse(JSON.stringify(result));
      expect(roundTripped.generatedMap.presetId).toBe(
        result.generatedMap?.presetId,
      );
    });

    it('omits generatedMap for an unseeded scenario', () => {
      const result = service.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'DC',
        era: Era.LATE_SUCCESSION_WARS,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });
      expect(result.generatedMap).toBeUndefined();
    });
  });

  describe('data the generator draws from', () => {
    it('should have the expected templates and modifiers', () => {
      const templateIds = SCENARIO_TEMPLATES.map((t) => t.id);
      expect(templateIds).toContain('standup_fight');
      expect(templateIds).toContain('base_assault');
      expect(templateIds).toContain('defensive_hold');

      const modifierIds = BATTLE_MODIFIERS.map((m) => m.id);
      expect(modifierIds).toContain('enemy_reinforcements');
      expect(modifierIds).toContain('heavy_fog');
      expect(modifierIds).toContain('night_battle');
    });

    it('should return only urban presets for the urban biome', () => {
      const presets = getMapPresetsByBiome(BiomeType.Urban);

      expect(presets.length).toBeGreaterThan(0);
      for (const preset of presets) {
        expect(preset.biome).toBe(BiomeType.Urban);
      }
    });
  });

  describe('singleton instance', () => {
    it('should export a singleton instance', () => {
      expect(scenarioGenerator).toBeDefined();
      expect(scenarioGenerator).toBeInstanceOf(ScenarioGeneratorService);
    });

    it('should generate scenarios using singleton', () => {
      const result = scenarioGenerator.generate({
        playerBV: 5000,
        playerUnitCount: 4,
        faction: 'PIR',
        era: Era.CLAN_INVASION,
        difficulty: 1.0,
        maxModifiers: 0,
        allowNegativeModifiers: false,
      });

      expect(result.opFor.units.length).toBeGreaterThan(0);
    });
  });
});
