export type { IRATEntry } from './rats/ratTypes';
export { Faction, FACTION_NAMES } from './rats/ratTypes';
export type { IEnemyChoice } from './rats/ratRegistry';
export {
  ENEMY_ERA_OPTIONS,
  enemyFactionsForEra,
  resolveEnemyChoice,
  FACTION_OPTIONS,
  getRAT,
  selectUnitFromRAT,
  selectUnitsFromRAT,
} from './rats/ratRegistry';
