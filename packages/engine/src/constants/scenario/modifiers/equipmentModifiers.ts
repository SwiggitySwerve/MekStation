import { GameSide } from '@/types/gameplay';
import { ModifierEffect, ScenarioObjectiveType } from '@/types/scenario';
import {
  SUPPORT_RULES,
  SUPPORT_SHELLS,
} from '@/utils/gameplay/artillery/artillerySupport';
import { MINEFIELD_CHOICES } from '@/utils/gameplay/minefields/minefieldSetting';

import { defineBattleModifier } from './modifierDefinition';

const BATTERY = `${SUPPORT_SHELLS} shells, one a turn. A unit calls each one in on a hex; it lands after the next turn's movement and does 15 damage there and 5 next to it.`;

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
  descriptionParts: [`A Thumper battery off the map fires for you: ${BATTERY}`],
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
    parameters: { shells: SUPPORT_SHELLS },
    optionalRules: [SUPPORT_RULES[GameSide.Player]],
  },
  tags: ['support', 'artillery', 'help'],
});

export const ENEMY_ARTILLERY = defineBattleModifier({
  id: 'enemy_artillery',
  name: 'Enemy Artillery',
  descriptionParts: [
    `A Thumper battery off the map fires for the enemy: ${BATTERY}`,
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
    parameters: { shells: SUPPORT_SHELLS },
    optionalRules: [SUPPORT_RULES[GameSide.Opponent]],
  },
  tags: ['hazard', 'artillery', 'difficulty'],
});
