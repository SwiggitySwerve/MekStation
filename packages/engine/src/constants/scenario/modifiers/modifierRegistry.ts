import type { IEnvironmentalConditions } from '@/types/gameplay';
import type { IBattleModifier } from '@/types/scenario';
import type { BiomeType, ScenarioObjectiveType } from '@/types/scenario';

import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';

import {
  MINEFIELD,
  ARTILLERY_SUPPORT,
  ENEMY_ARTILLERY,
} from './equipmentModifiers';
import {
  AMBUSH,
  SENSOR_GHOSTS,
  INTEL_ADVANTAGE,
  DAMAGED_UNITS,
} from './forceModifiers';
import { TIME_PRESSURE, EXTENDED_ENGAGEMENT } from './objectiveModifiers';
import {
  ENEMY_REINFORCEMENTS,
  ALLIED_REINFORCEMENTS,
} from './reinforcementModifiers';
import {
  HEAVY_FOG,
  NIGHT_BATTLE,
  EXTREME_HEAT,
  FREEZING_CONDITIONS,
  DUST_STORM,
} from './terrainModifiers';

export const BATTLE_MODIFIERS: readonly IBattleModifier[] = [
  ENEMY_REINFORCEMENTS,
  ALLIED_REINFORCEMENTS,
  HEAVY_FOG,
  NIGHT_BATTLE,
  EXTREME_HEAT,
  FREEZING_CONDITIONS,
  DUST_STORM,
  MINEFIELD,
  ARTILLERY_SUPPORT,
  ENEMY_ARTILLERY,
  AMBUSH,
  SENSOR_GHOSTS,
  INTEL_ADVANTAGE,
  DAMAGED_UNITS,
  TIME_PRESSURE,
  EXTENDED_ENGAGEMENT,
];

export function getModifierById(id: string): IBattleModifier | undefined {
  return BATTLE_MODIFIERS.find((m) => m.id === id);
}

export function getModifiersForScenarioType(
  scenarioType: ScenarioObjectiveType,
): readonly IBattleModifier[] {
  return BATTLE_MODIFIERS.filter(
    (m) =>
      !m.applicability.scenarioTypes ||
      m.applicability.scenarioTypes.includes(scenarioType),
  );
}

export function getModifiersForBiome(
  biome: BiomeType,
): readonly IBattleModifier[] {
  return BATTLE_MODIFIERS.filter(
    (m) => !m.applicability.biomes || m.applicability.biomes.includes(biome),
  );
}

/**
 * Whether a battle carries this modifier's effect: it sets environmental
 * conditions, lays mines, adds a battle rule, damages armor, brings units before
 * the last turn, or changes a finite turn limit.
 */
export function isModifierApplied(
  modifier: IBattleModifier,
  turnLimit: number,
): boolean {
  if (modifier.implementation.type === 'objective_modifier') {
    return turnLimit > 0;
  }
  if (modifier.implementation.type === 'reinforcement') {
    const { arrivalTurn } = modifier.implementation.parameters;
    return turnLimit === 0 || (arrivalTurn as number) < turnLimit;
  }
  const { conditions, minefields, optionalRules, parameters } =
    modifier.implementation;
  return (
    conditions !== undefined ||
    minefields !== undefined ||
    optionalRules !== undefined ||
    parameters.armorDamageMax !== undefined
  );
}

/**
 * The current catalogue entries for a saved scenario's modifiers, keeping
 * only those a battle applies.
 */
export function getAppliedModifiers(
  modifiers: readonly IBattleModifier[],
  turnLimit: number,
): readonly IBattleModifier[] {
  return modifiers
    .map((modifier) => getModifierById(modifier.id))
    .filter(
      (modifier): modifier is IBattleModifier =>
        modifier !== undefined && isModifierApplied(modifier, turnLimit),
    );
}

/**
 * The environmental conditions a scenario's modifiers set, or undefined when
 * none sets any.
 */
export function getModifierConditions(
  modifiers: readonly IBattleModifier[],
): IEnvironmentalConditions | undefined {
  const overrides = modifiers.flatMap(
    (modifier) => getModifierById(modifier.id)?.implementation.conditions ?? [],
  );
  return overrides.length > 0
    ? createEnvironmentalConditions(Object.assign({}, ...overrides))
    : undefined;
}
