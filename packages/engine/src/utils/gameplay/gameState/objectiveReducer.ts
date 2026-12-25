/**
 * Objective lifecycle event reducers.
 *
 * `ObjectiveCaptured`
 * / `ObjectiveLost` / `ObjectiveProgress` events fully describe the
 * mutable objective state, so replaying the event log reconstructs
 * `state.objectives` exactly.
 */

import type {
  IGameState,
  IObjectiveCapturedPayload,
  IObjectiveLostPayload,
  IObjectiveProgressPayload,
  IVictoryPointsScoredPayload,
  IVictoryProposalChangedPayload,
} from '@/types/gameplay';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';

/**
 * Writes `patch` onto the objective marker with this id. Returns the same state
 * object when there is no such marker.
 */
function patchObjective(
  state: IGameState,
  objectiveId: string,
  patch: Partial<Pick<IObjectiveMarker, 'controlSide' | 'holdProgress'>>,
): IGameState {
  if (!state.objectives) return state;
  const found = Object.entries(state.objectives).find(
    ([, marker]) => marker.id === objectiveId,
  );
  if (!found) return state;
  const [hexKey, marker] = found;
  return {
    ...state,
    objectives: { ...state.objectives, [hexKey]: { ...marker, ...patch } },
  };
}

/**
 * Applies an `ObjectiveCaptured` event — sets the marker's
 * `controlSide` to the capturing side.
 */
export function applyObjectiveCaptured(
  state: IGameState,
  payload: IObjectiveCapturedPayload,
): IGameState {
  return patchObjective(state, payload.objectiveId, {
    controlSide: payload.capturingSide,
  });
}

/**
 * Applies an `ObjectiveLost` event — resets the marker's accrued hold.
 * `controlSide` is sticky: a contested / vacated hex
 * keeps its last controller, so only `holdProgress` clears here.
 */
export function applyObjectiveLost(
  state: IGameState,
  payload: IObjectiveLostPayload,
): IGameState {
  return patchObjective(state, payload.objectiveId, { holdProgress: 0 });
}

/**
 * Applies an `ObjectiveProgress` event — the canonical carrier of the
 * marker's mutable state. Sets both `controlSide` and `holdProgress`
 * from the payload so a log that contains progress events fully
 * reconstructs objective state on replay.
 */
export function applyObjectiveProgress(
  state: IGameState,
  payload: Pick<
    IObjectiveProgressPayload,
    'objectiveId' | 'controlSide' | 'holdProgress'
  >,
): IGameState {
  return patchObjective(state, payload.objectiveId, {
    controlSide: payload.controlSide,
    holdProgress: payload.holdProgress,
  });
}

/** Adds what a side's control points paid to its victory points. */
export function applyVictoryPointsScored(
  state: IGameState,
  { side, points }: IVictoryPointsScoredPayload,
): IGameState {
  const tally = state.victoryPoints ?? { player: 0, opponent: 0 };
  return {
    ...state,
    victoryPoints: { ...tally, [side]: tally[side] + points },
  };
}

/** Opens a side's custom objective claim, or clears the open one. */
export function applyVictoryProposalChanged(
  state: IGameState,
  { by, winner }: IVictoryProposalChangedPayload,
): IGameState {
  const { victoryProposal: _closed, ...rest } = state;
  return winner === null ? rest : { ...rest, victoryProposal: { by, winner } };
}
