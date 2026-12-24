/**
 * Scenario Generator Service
 * Orchestrates complete scenario generation including templates, OpFor, and modifiers.
 */

import { itemAt } from '@/utils/indexed';
import { generateUUID } from '@/utils/uuid';

import type { IGeneratedMap } from '../../utils/gameplay/terrainGenerator';

import { getMapPresetsByBiome } from '../../constants/scenario/mapPresets';
import {
  BATTLE_MODIFIERS,
  getModifiersForBiome,
  getModifiersForScenarioType,
  isModifierApplied,
} from '../../constants/scenario/modifiers';
import { Faction } from '../../constants/scenario/rats';
import {
  getScenarioTemplateById,
  SCENARIO_TEMPLATES,
} from '../../constants/scenario/templates';
import {
  BiomeType,
  type IBattleModifier,
  type IGeneratedScenario,
  type IOpForGeneratorResult,
  type IMapPreset,
  type IScenarioGeneratorConfig,
  type IScenarioTemplate,
  ModifierEffect,
  OpForSkillLevel,
  ScenarioObjectiveType,
  UnitTypeCategory,
  type IScenarioReinforcements,
} from '../../types/scenario';
import { generateScenarioTerrainMap } from '../../utils/gameplay/scenarioTerrain';
import { opForGenerator } from './OpForGeneratorService';

// =============================================================================
// Scenario Generator Class
// =============================================================================

const MAX_OPPONENT_DRAWS = 20;

/**
 * Scenario Generator Service
 * Creates complete battle scenarios with OpFor, modifiers, and map configuration.
 */
export class ScenarioGeneratorService {
  private seed: number | null = null;
  /** Current state of the PRNG (separate from original seed for reproducibility) */
  private prngState: number | null = null;

  /**
   * Set a seed for reproducible random generation.
   */
  setSeed = (seed: number): void => {
    this.seed = seed;
    this.prngState = seed;
  };

  /**
   * Clear the seed to use true random generation.
   */
  clearSeed = (): void => {
    this.seed = null;
    this.prngState = null;
  };

  /**
   * Generate a random number (seeded or true random).
   * Uses prngState to advance the sequence while preserving the original seed.
   */
  private random(): number {
    if (this.prngState !== null) {
      // Simple seeded PRNG (LCG)
      this.prngState = (this.prngState * 1664525 + 1013904223) % 4294967296;
      return this.prngState / 4294967296;
    }
    return Math.random();
  }

  /**
   * Pick a random element from an array.
   */
  private pickRandom<T>(array: readonly T[]): T {
    return itemAt(array, Math.floor(this.random() * array.length));
  }

  /**
   * Generate a complete scenario.
   */
  generate = (config: IScenarioGeneratorConfig): IGeneratedScenario => {
    // Set seed if provided
    if (config.seed !== undefined) {
      this.setSeed(config.seed);
    }

    // Select scenario template
    const template = this.selectTemplate(config);

    // Select biome and map preset
    const biome = config.biome || this.selectBiome(template);
    const mapPreset = this.selectMapPreset(biome);

    // Generate OpFor
    const opFor = this.generateOpFor(config, template);

    // Select modifiers
    const modifiers = this.selectModifiers(config, template, biome);

    const reinforcements = this.generateReinforcements(
      config,
      template,
      opFor.totalBV,
      modifiers,
    );

    // Calculate effective turn limit (may be modified)
    const turnLimit = this.calculateTurnLimit(template, modifiers);

    // Procedurally generate the battle map terrain from the selected preset
    // (`add-procedural-map-variety`). The preset's feature directives are
    // overlaid on base biome generation so the map reflects the preset.
    const generatedMap = this.generateMapTerrain(mapPreset, config.seed);

    // Clear seed after generation
    this.clearSeed();

    return {
      id: generateUUID(),
      template,
      mapPreset,
      opFor,
      modifiers,
      ...(reinforcements.length > 0 ? { reinforcements } : {}),
      turnLimit,
      generatedAt: new Date().toISOString(),
      seed: config.seed,
      ...(generatedMap ? { generatedMap } : {}),
    };
  };

  /**
   * Generate the procedural battle-map terrain for the selected preset.
   *
   * The preset describes a hex-radius scenario map; the terrain generator
   * works on a rectangular grid, so a `radius` of `R` yields a
   * `(2R + 1) × (2R + 1)` grid. Terrain generation is seeded deterministically
   * from the scenario seed so identical seeds yield identical maps. When the
   * scenario runs unseeded the map is left undefined (callers that need a
   * reproducible map should always supply a seed).
   */
  private generateMapTerrain(
    preset: IMapPreset,
    seed: number | undefined,
  ): IGeneratedMap | undefined {
    if (seed === undefined) {
      return undefined;
    }
    return generateScenarioTerrainMap(preset, seed);
  }

  /**
   * Select a scenario template based on config.
   */
  private selectTemplate(config: IScenarioGeneratorConfig): IScenarioTemplate {
    // If specific type requested, find matching template
    if (config.scenarioType) {
      const matching = SCENARIO_TEMPLATES.filter(
        (t) => t.objectiveType === config.scenarioType,
      );
      if (matching.length > 0) {
        return this.pickRandom(matching);
      }
    }

    // Filter templates by unit count compatibility
    const compatible = SCENARIO_TEMPLATES.filter((t) => {
      // Control Points is only played when asked for.
      if (t.objectiveType === ScenarioObjectiveType.Custom) return false;
      if (t.minPlayerUnits > config.playerUnitCount) return false;
      if (t.maxPlayerUnits > 0 && t.maxPlayerUnits < config.playerUnitCount)
        return false;
      return true;
    });

    if (compatible.length > 0) {
      return this.pickRandom(compatible);
    }

    // Fallback to first template
    return SCENARIO_TEMPLATES[0];
  }

  /**
   * Select a biome based on template suggestions.
   */
  private selectBiome(template: IScenarioTemplate): BiomeType {
    if (template.suggestedBiomes.length > 0) {
      return this.pickRandom(template.suggestedBiomes);
    }
    // Default to plains
    return BiomeType.Plains;
  }

  /**
   * Select a map preset for the biome.
   */
  private selectMapPreset(biome: BiomeType): IMapPreset {
    const presets = getMapPresetsByBiome(biome);
    if (presets.length > 0) {
      return this.pickRandom(presets);
    }
    // Fallback - use seeded random via pickRandom instead of unseeded getRandomMapPresetForBiome
    const fallbackPresets = getMapPresetsByBiome(BiomeType.Plains);
    return this.pickRandom(fallbackPresets);
  }

  /**
   * Draw a new enemy force for a scenario that already has its map and rules.
   * Redraws until the machines differ from `previous`; a very short unit list
   * can still give the same ones with new pilots.
   */
  generateOpponent = (
    config: IScenarioGeneratorConfig,
    template: IScenarioTemplate,
    previous: IOpForGeneratorResult,
  ): IOpForGeneratorResult => {
    if (config.seed !== undefined) this.setSeed(config.seed);
    const machines = (force: IOpForGeneratorResult): string =>
      force.units
        .map((unit) => unit.sourceUnitId)
        .sort()
        .join('|');
    let force = this.generateOpFor(config, template);
    for (
      let draws = 1;
      draws < MAX_OPPONENT_DRAWS && machines(force) === machines(previous);
      draws++
    )
      force = this.generateOpFor(config, template);
    this.clearSeed();
    return force;
  };

  /**
   * Generate OpFor based on config and template.
   */
  private generateOpFor(
    config: IScenarioGeneratorConfig,
    template: IScenarioTemplate,
  ) {
    // Adjust difficulty based on template
    const effectiveDifficulty =
      config.difficulty * template.defaultOpForMultiplier;

    const skillLevel =
      config.skillLevel ?? this.difficultyToSkillLevel(config.difficulty);

    return opForGenerator.generate(
      {
        playerBV: config.playerBV,
        difficultyMultiplier: effectiveDifficulty,
        faction: config.faction,
        era: config.era,
        year: config.year,
        unitTypeMix: {
          [UnitTypeCategory.BattleMech]: 100,
        },
        skillLevel,
        skillVariance: {
          gunneryVariance: 1,
          pilotingVariance: 1,
          eliteChance: skillLevel === OpForSkillLevel.Mixed ? 0.15 : 0.05,
          greenChance: skillLevel === OpForSkillLevel.Mixed ? 0.15 : 0.05,
        },
        minLanceSize: Math.max(1, Math.floor(config.playerUnitCount * 0.5)),
        maxLanceSize: Math.ceil(config.playerUnitCount * 1.5),
        bvFloor: config.playerBV * effectiveDifficulty * 0.85,
        bvCeiling: config.playerBV * effectiveDifficulty * 1.15,
        allowCombinedArms: false,
      },
      this.random.bind(this),
    );
  }

  /**
   * Draw the units a reinforcement modifier brings: its share of the side's
   * Battle Value, one or two machines. The enemy's come from their own list,
   * the player's from the mercenary one.
   */
  private generateReinforcements(
    config: IScenarioGeneratorConfig,
    template: IScenarioTemplate,
    enemyBV: number,
    modifiers: readonly IBattleModifier[],
  ): readonly IScenarioReinforcements[] {
    return modifiers.flatMap(({ implementation: { type, parameters } }) => {
      if (type !== 'reinforcement') return [];
      const enemy = parameters.side === 'enemy';
      const force = this.generateOpFor(
        {
          ...config,
          playerBV:
            ((enemy ? enemyBV : config.playerBV) *
              (parameters.bvPercentage as number)) /
            100,
          playerUnitCount: 1,
          difficulty: 1,
          ...(enemy ? {} : { faction: Faction.MERCENARY }),
        },
        { ...template, defaultOpForMultiplier: 1 },
      );
      return force.units.length > 0
        ? [
            {
              side: enemy ? ('opponent' as const) : ('player' as const),
              turn: parameters.arrivalTurn as number,
              force,
            },
          ]
        : [];
    });
  }

  /**
   * Convert difficulty number to skill level.
   */
  private difficultyToSkillLevel(difficulty: number): OpForSkillLevel {
    if (difficulty < 0.7) return OpForSkillLevel.Green;
    if (difficulty < 0.9) return OpForSkillLevel.Regular;
    if (difficulty < 1.1) return OpForSkillLevel.Mixed;
    if (difficulty < 1.3) return OpForSkillLevel.Veteran;
    if (difficulty < 1.6) return OpForSkillLevel.Elite;
    return OpForSkillLevel.Legendary;
  }

  /**
   * Select battle modifiers for the scenario.
   */
  private selectModifiers(
    config: IScenarioGeneratorConfig,
    template: IScenarioTemplate,
    biome: BiomeType,
  ): readonly IBattleModifier[] {
    if (config.maxModifiers <= 0) {
      return [];
    }

    // Get applicable modifiers
    const scenarioModifiers = getModifiersForScenarioType(
      template.objectiveType,
    );
    const biomeModifiers = getModifiersForBiome(biome);

    // Intersect the two lists (modifiers that work for both)
    const applicable = BATTLE_MODIFIERS.filter(
      (m) =>
        scenarioModifiers.includes(m) &&
        biomeModifiers.includes(m) &&
        (config.allowNegativeModifiers ||
          m.effect !== ModifierEffect.Negative) &&
        !Object.keys(m.implementation.conditions ?? {}).some(
          (field) => field in (config.conditions ?? {}),
        ),
    );

    if (applicable.length === 0) {
      return [];
    }

    // Select modifiers using weighted random
    const selected: IBattleModifier[] = [];
    const excluded = new Set<string>();

    for (let i = 0; i < config.maxModifiers && applicable.length > 0; i++) {
      // Filter out excluded modifiers
      const available = applicable.filter(
        (m) =>
          !selected.includes(m) &&
          !excluded.has(m.id) &&
          !m.applicability.exclusiveWith?.some((ex) =>
            selected.some((s) => s.id === ex),
          ),
      );

      if (available.length === 0) break;

      // Weighted selection
      const totalWeight = available.reduce(
        (sum, m) => sum + m.applicability.weight,
        0,
      );
      let roll = this.random() * totalWeight;

      for (const modifier of available) {
        roll -= modifier.applicability.weight;
        if (roll <= 0) {
          selected.push(modifier);
          // Add exclusives to excluded set
          modifier.applicability.exclusiveWith?.forEach((ex) =>
            excluded.add(ex),
          );
          break;
        }
      }
    }

    // Drop what a battle would not apply only after drawing, so a seed
    // keeps the same random sequence.
    return selected.filter((modifier) =>
      isModifierApplied(modifier, template.turnLimit),
    );
  }

  /**
   * Calculate the effective turn limit after modifiers.
   */
  private calculateTurnLimit(
    template: IScenarioTemplate,
    modifiers: readonly IBattleModifier[],
  ): number {
    if (template.turnLimit === 0) {
      return 0;
    }

    let turnLimit = template.turnLimit;

    for (const modifier of modifiers) {
      if (modifier.implementation.type === 'objective_modifier') {
        const change = modifier.implementation.parameters.turnLimitChange as
          | number
          | undefined;
        if (change) {
          turnLimit += change;
        }
      }
    }

    // Keep the five-turn floor when modifiers exhaust a finite limit.
    return Math.max(5, turnLimit);
  }

  /**
   * Get all available scenario templates.
   */
  getAvailableTemplates = (): readonly IScenarioTemplate[] => {
    return SCENARIO_TEMPLATES;
  };

  /**
   * Get a template by ID.
   */
  getTemplateById = (id: string): IScenarioTemplate | undefined => {
    return getScenarioTemplateById(id);
  };

  /**
   * Get all available biomes.
   */
  getAvailableBiomes = (): readonly BiomeType[] => {
    return Object.values(BiomeType);
  };

  /**
   * Get map presets for a biome.
   */
  getMapPresetsForBiome = (biome: BiomeType): readonly IMapPreset[] => {
    return getMapPresetsByBiome(biome);
  };

  /**
   * Get all available modifiers.
   */
  getAvailableModifiers = (): readonly IBattleModifier[] => {
    return BATTLE_MODIFIERS;
  };
}

// =============================================================================
// Singleton Instance
// =============================================================================

/**
 * Singleton scenario generator service.
 */
export const scenarioGenerator = new ScenarioGeneratorService();
