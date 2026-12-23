export type { IRATEntry, IRandomAssignmentTable } from './rats/ratTypes';
export { Faction, FACTION_NAMES } from './rats/ratTypes';
export {
  FACTION_OPTIONS,
  getRAT,
  getAvailableFactions,
  getAvailableErasForFaction,
  selectUnitFromRAT,
  selectUnitsFromRAT,
} from './rats/ratRegistry';
