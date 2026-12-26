/**
 * Scenario objective lifecycle event builders + the per-turn control-
 * detection pass that emits them.
 */

import type {
  IGameEvent,
  IGameState,
  IObjectiveCapturedPayload,
  IObjectiveLostPayload,
  IObjectiveProgressPayload,
  IVictoryPointsScoredPayload,
} from '@/types/gameplay';
import type {
  IObjectiveMarker,
  ObjectiveSide,
} from '@/types/scenario/ScenarioInterfaces';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { entryAt } from '@/utils/indexed';

import { pointsThisTurn } from './battleMission';
import { advanceObjectiveControl } from './objectiveEngine';

/**
 * Builds an `ObjectiveCaptured` event. Emitted when a marker's
 * `controlSide` changes to a concrete side.
 */
function createObjectiveCapturedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  objectiveId: string,
  hexKey: string,
  capturingSide: ObjectiveSide,
  phase: GamePhase,
): IGameEvent {
  const payload: IObjectiveCapturedPayload = {
    objectiveId,
    hexKey,
    capturingSide,
    turn,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.ObjectiveCaptured,
      turn,
      phase,
    ),
    payload,
  };
}

/**
 * Builds an `ObjectiveLost` event. Emitted when a marker a side
 * controlled becomes contested / neutral / flips.
 */
function createObjectiveLostEvent(
  gameId: string,
  sequence: number,
  turn: number,
  objectiveId: string,
  hexKey: string,
  losingSide: ObjectiveSide,
  phase: GamePhase,
): IGameEvent {
  const payload: IObjectiveLostPayload = {
    objectiveId,
    hexKey,
    losingSide,
    turn,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.ObjectiveLost,
      turn,
      phase,
    ),
    payload,
  };
}

/**
 * Builds an `ObjectiveProgress` event. Emitted when a marker's
 * `holdProgress` changes during the control-detection pass.
 */
function createObjectiveProgressEvent(
  gameId: string,
  sequence: number,
  turn: number,
  marker: IObjectiveMarker,
  phase: GamePhase = GamePhase.End,
): IGameEvent {
  const payload: IObjectiveProgressPayload = {
    objectiveId: marker.id,
    hexKey: marker.hexKey,
    controlSide: marker.controlSide,
    holdProgress: marker.holdProgress,
    holdTurnsRequired: marker.holdTurnsRequired,
    turn,
  };
  return {
    ...createEventBase(
      gameId,
      sequence,
      GameEventType.ObjectiveProgress,
      turn,
      phase,
    ),
    payload,
  };
}

/**
 * Result of running the once-per-turn objective control-detection
 * pass: the updated objective map plus the lifecycle events to append
 * to the game event log.
 */
interface IObjectiveControlPassResult {
  /** Objective map after control + hold-progress advancement. */
  readonly objectives: Record<string, IObjectiveMarker>;
  /** Lifecycle events produced this pass, in deterministic order. */
  readonly events: readonly IGameEvent[];
}

/**
 * Runs the per-turn control-detection pass over every objective marker
 * in `state.objectives`. Markers are processed in `hexKey`-sorted order
 * so event emission is deterministic. Returns the new objective map and
 * the `ObjectiveCaptured` / `ObjectiveLost` / `ObjectiveProgress`
 * events to append. Events are sequenced starting at `startSequence`.
 *
 * Designed to be a pure function of `state` (unit positions) so
 * replaying the event log reconstructs objective state exactly.
 */
export function runObjectiveControlPass(
  gameId: string,
  state: IGameState,
  startSequence: number,
  turn: number,
  phase: GamePhase = GamePhase.End,
): IObjectiveControlPassResult {
  const current = state.objectives ?? {};
  const keys = Object.keys(current).sort();
  if (keys.length === 0) {
    return { objectives: {}, events: [] };
  }

  const nextObjectives: Record<string, IObjectiveMarker> = {};
  const events: IGameEvent[] = [];
  let sequence = startSequence;

  for (const key of keys) {
    const change = advanceObjectiveControl(entryAt(current, key), state);
    nextObjectives[key] = change.marker;

    if (change.lost) {
      events.push(
        createObjectiveLostEvent(
          gameId,
          sequence++,
          turn,
          change.marker.id,
          change.marker.hexKey,
          change.previousControlSide,
          phase,
        ),
      );
    }

    if (change.captured) {
      events.push(
        createObjectiveCapturedEvent(
          gameId,
          sequence++,
          turn,
          change.marker.id,
          change.marker.hexKey,
          change.marker.controlSide,
          phase,
        ),
      );
    }

    if (change.progressChanged) {
      events.push(
        createObjectiveProgressEvent(
          gameId,
          sequence++,
          turn,
          change.marker,
          phase,
        ),
      );
    }
  }

  if (state.mission?.kind === 'control_points') {
    for (const side of [GameSide.Player, GameSide.Opponent] as const) {
      const points = pointsThisTurn(nextObjectives, side);
      if (points === 0) continue;
      const payload: IVictoryPointsScoredPayload = { side, points, turn };
      events.push({
        ...createEventBase(
          gameId,
          sequence++,
          GameEventType.VictoryPointsScored,
          turn,
          phase,
        ),
        payload,
      });
    }
  }

  return { objectives: nextObjectives, events };
}
