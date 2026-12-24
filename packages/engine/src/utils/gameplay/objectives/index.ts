/**
 * Scenario Objective Engine — public barrel.
 */

export {
  ATTACKER_SIDE,
  advanceObjectiveControl,
  detectObjectiveControl,
  evaluateObjectiveOutcome,
  gameSideToObjectiveSide,
} from './objectiveEngine';

export {
  deriveObjectivePlacementConfig,
  objectiveMarkerTypeFor,
  placeObjectives,
} from './objectivePlacement';

export { runObjectiveControlPass } from './objectiveEvents';
