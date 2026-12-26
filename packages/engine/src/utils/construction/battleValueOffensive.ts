/** Public compatibility facade; implementations are split by responsibility. */
export type {
  OffensiveBVConfig,
  OffensiveBVResult,
} from './battleValueOffensiveTypes';
export { calculateOffensiveBVWithHeatTracking } from './battleValueHeatTracking';
export { getWeaponBV } from './battleValueWeapons';
