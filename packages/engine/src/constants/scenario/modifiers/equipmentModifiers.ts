import { ModifierEffect, ScenarioObjectiveType } from '@/types/scenario';
import { MINEFIELD_CHOICES } from '@/utils/gameplay/minefields/minefieldSetting';

import { defineBattleModifier } from './modifierDefinition';

export const MINEFIELD = defineBattleModifier({
  id: 'minefield',
  name: 'Minefield',
  descriptionParts: [
    'Eight hidden minefields lie between the forces. A unit of either side that enters one sets it off on 9 or more and takes 10 damage.',
  ],
  effect: ModifierEffect.Negative,
  applicability: {
    weight: 12,
    scenarioTypes: [
      ScenarioObjectiveType.Capture,
      ScenarioObjectiveType.Breakthrough,
    ],
  },
  implementation: {
    type: 'equipment_effect',
    parameters: {
      mineCount: 8,
      mineDamage: 10,
      deploymentZone: 'center',
    },
    minefields: MINEFIELD_CHOICES[0].setting,
  },
  tags: ['hazard', 'mines', 'difficulty'],
});

export const ARTILLERY_SUPPORT = defineBattleModifier({
  id: 'artillery_support',
  name: 'Artillery Support',
  descriptionParts: [
    'You have access to off-map artillery support. Once per game, call in a barrage dealing 15 damage to a 3-hex radius.',
  ],
  effect: ModifierEffect.Positive,
  applicability: {
    weight: 8,
    scenarioTypes: [
      ScenarioObjectiveType.Destroy,
      ScenarioObjectiveType.Capture,
      ScenarioObjectiveType.Defend,
    ],
  },
  implementation: {
    type: 'equipment_effect',
    parameters: {
      uses: 1,
      damage: 15,
      radius: 3,
      callTime: 2,
    },
  },
  tags: ['support', 'artillery', 'help'],
});

export const ENEMY_ARTILLERY = defineBattleModifier({
  id: 'enemy_artillery',
  name: 'Enemy Artillery',
  descriptionParts: [
    'The enemy has artillery support. Every 3 turns, a random player unit is targeted with a 10-damage strike.',
  ],
  effect: ModifierEffect.Negative,
  applicability: {
    weight: 10,
    scenarioTypes: [
      ScenarioObjectiveType.Destroy,
      ScenarioObjectiveType.Capture,
      ScenarioObjectiveType.Breakthrough,
    ],
  },
  implementation: {
    type: 'equipment_effect',
    parameters: {
      frequency: 3,
      damage: 10,
      targetSelection: 'random',
    },
  },
  tags: ['hazard', 'artillery', 'difficulty'],
});
