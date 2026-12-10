export {
  ScenarioGenerator,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
  defaultTurnLimit,
} from './ScenarioGenerator';
export { LIGHT_SKIRMISH, STANDARD_LANCE, STRESS_TEST } from './presets';
export {
  UNIT_TEMPLATES,
  LIGHT_MECH,
  MEDIUM_MECH,
  HEAVY_MECH,
  ASSAULT_MECH,
  type IUnitTemplate,
  type IWeaponTemplate,
} from '@/constants/scenario/unitTemplates';
export type { IGenerationOptions } from './types';
