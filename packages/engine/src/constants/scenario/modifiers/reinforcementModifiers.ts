import { ModifierEffect, ScenarioObjectiveType } from '@/types/scenario';

import { defineBattleModifier } from './modifierDefinition';

export const ENEMY_REINFORCEMENTS = defineBattleModifier({
  id: 'enemy_reinforcements',
  name: 'Enemy Reinforcements',
  descriptionParts: [
    'More enemy units, worth a quarter of the enemy force, arrive on turn 4 from the enemy edge.',
  ],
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
});

export const ALLIED_REINFORCEMENTS = defineBattleModifier({
  id: 'allied_reinforcements',
  name: 'Allied Reinforcements',
  descriptionParts: [
    'Allied units worth a fifth of your force arrive on turn 5 from your own edge. You command them.',
  ],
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
});
