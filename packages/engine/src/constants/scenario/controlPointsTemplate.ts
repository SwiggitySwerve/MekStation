import {
  BiomeType,
  DeploymentZone,
  type IScenarioTemplate,
  ScenarioObjectiveType,
} from '../../types/scenario';

/**
 * Control Points scenario - two points for each side. What wins it is the
 * battle mission (`objectives/battleMission.ts`).
 */
export const CONTROL_POINTS_TEMPLATE: IScenarioTemplate = {
  id: 'control_points',
  name: 'Control Points',
  description:
    'Two points for each side. Holding one of your own and one of the enemy pays 1 victory point a turn, holding all four pays 2.',
  objectiveType: ScenarioObjectiveType.Custom,
  victoryConditions: [],
  playerDeployment: {
    zone: DeploymentZone.South,
    depth: 3,
  },
  enemyDeployment: {
    zone: DeploymentZone.North,
    depth: 3,
  },
  turnLimit: 12,
  specialRules: [],
  suggestedBiomes: [BiomeType.Plains, BiomeType.Desert, BiomeType.Badlands],
  defaultOpForMultiplier: 1.0,
  supportsReinforcements: false,
  minPlayerUnits: 1,
  maxPlayerUnits: 0,
  tags: ['objective', 'intermediate'],
};
