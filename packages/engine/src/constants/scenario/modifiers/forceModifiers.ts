import type { IBattleModifier } from '@/types/scenario';

import {
  BiomeType,
  ModifierEffect,
  ScenarioObjectiveType,
} from '@/types/scenario';

export const AMBUSH: IBattleModifier = {
  id: 'ambush',
  name: 'Ambush',
  effect: ModifierEffect.Negative,
  applicability: {
    weight: 12,
    scenarioTypes: [
      ScenarioObjectiveType.Escort,
      ScenarioObjectiveType.Recon,
      ScenarioObjectiveType.Breakthrough,
    ],
    biomes: [BiomeType.Forest, BiomeType.Urban, BiomeType.Jungle],
  },
  implementation: {
    type: 'force_modifier',
    parameters: {
      hiddenUnits: 50,
      spotRange: 4,
    },
  },
  tags: ['tactical', 'surprise', 'difficulty'],
  description:
    'The enemy has set up an ambush. Some enemy units deploy hidden and are revealed when they attack or are spotted.',
};

export const DAMAGED_UNITS: IBattleModifier = {
  id: 'damaged_units',
  name: 'Battered Force',
  effect: ModifierEffect.Negative,
  applicability: {
    weight: 8,
    scenarioTypes: [
      ScenarioObjectiveType.Defend,
      ScenarioObjectiveType.Breakthrough,
      ScenarioObjectiveType.Escort,
    ],
  },
  implementation: {
    type: 'force_modifier',
    parameters: {
      armorDamageMin: 10,
      armorDamageMax: 30,
      affectsSide: 'player',
    },
  },
  tags: ['damage', 'attrition', 'difficulty'],
  description:
    "Your force has seen recent action. Each of your 'Mechs, vehicles and aircraft starts with 10-30% of its armor gone, spread at random. Infantry platoons start with 10-30% of their troopers gone instead.",
};
