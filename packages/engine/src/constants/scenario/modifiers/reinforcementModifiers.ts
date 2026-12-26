import type { IBattleModifier } from '@/types/scenario';

import { ModifierEffect, ScenarioObjectiveType } from '@/types/scenario';

export const ENEMY_REINFORCEMENTS: IBattleModifier = {
  id: 'enemy_reinforcements',
  name: 'Enemy Reinforcements',
  effect: ModifierEffect.Negative,
  applicability: {
    weight: 15,
    minTurn: 4,
    scenarioTypes: [
      ScenarioObjectiveType.Destroy,
      ScenarioObjectiveType.Capture,
      ScenarioObjectiveType.Defend,
    ],
  },
  implementation: {
    type: 'reinforcement',
    parameters: {
      side: 'enemy',
      arrivalTurn: 4,
      bvPercentage: 25,
      deploymentEdge: 'enemy',
    },
  },
  tags: ['reinforcement', 'enemy', 'difficulty'],
  description:
    'More enemy units, worth a quarter of the enemy force, arrive on turn 4 from the enemy edge.',
};

export const ALLIED_REINFORCEMENTS: IBattleModifier = {
  id: 'allied_reinforcements',
  name: 'Allied Reinforcements',
  effect: ModifierEffect.Positive,
  applicability: {
    weight: 10,
    minTurn: 5,
    scenarioTypes: [
      ScenarioObjectiveType.Destroy,
      ScenarioObjectiveType.Defend,
      ScenarioObjectiveType.Capture,
    ],
  },
  implementation: {
    type: 'reinforcement',
    parameters: {
      side: 'player',
      arrivalTurn: 5,
      bvPercentage: 20,
      deploymentEdge: 'player',
    },
  },
  tags: ['reinforcement', 'allied', 'help'],
  description:
    'Allied units worth a fifth of your force arrive on turn 5 from your own edge. You command them.',
};
