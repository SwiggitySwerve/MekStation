/**
 * No-progress detection algorithm and detector tracking state
 */

import type { IAnomaly } from '@/types/simulation-viewer/IAnomaly';

import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import type { BasicBattleState } from '../shared/battleState';

import { type BattleStateSnapshot, snapshotsEqual } from '../shared/snapshots';
import {
  createTurnTracking,
  trackTurnEvent,
  turnEndSnapshot,
  type TurnTracking,
} from '../shared/turnTracking';

/** Default threshold for no-progress detection (turns) */
const DEFAULT_NO_PROGRESS_THRESHOLD = 5;

/**
 * Internal tracking state for the detector
 */
interface DetectorTrackingState extends TurnTracking {
  /** Last snapshot of battle state */
  lastSnapshot: BattleStateSnapshot | null;
  /** Counter for consecutive turns with no progress */
  noProgressCounter: number;
  /** Whether movement occurred this turn */
  movementThisTurn: boolean;
  /** Anomalies detected */
  anomalies: IAnomaly[];
  /** ID counter for anomaly generation */
  anomalyCounter: number;
  /** Whether anomaly has been triggered for current no-progress period */
  anomalyTriggered: boolean;
}

/**
 * Detects no-progress anomalies from a stream of game events.
 *
 * Tracks battle state (armor, structure, heat) across turns.
 * When state remains unchanged for N consecutive turns, creates an anomaly.
 * Movement-only changes count as progress and reset the counter.
 */
export class NoProgressDetector {
  /**
   * Detects no-progress anomalies from a stream of game events.
   *
   * @param events - Ordered array of game events to process
   * @param battleState - Static battle context (units, sides)
   * @param threshold - No-progress threshold in turns (default: 5)
   * @returns Array of detected anomalies
   */
  detect(
    events: readonly IGameEvent[],
    battleState: BasicBattleState,
    threshold: number = DEFAULT_NO_PROGRESS_THRESHOLD,
  ): IAnomaly[] {
    const state = this.initializeTrackingState();

    for (const event of events) {
      this.processEvent(event, battleState, state, threshold);
    }

    return state.anomalies;
  }

  private initializeTrackingState(): DetectorTrackingState {
    return {
      lastSnapshot: null,
      noProgressCounter: 0,
      ...createTurnTracking(),
      movementThisTurn: false,
      anomalies: [],
      anomalyCounter: 0,
      anomalyTriggered: false,
    };
  }

  private processEvent(
    event: IGameEvent,
    battleState: BasicBattleState,
    state: DetectorTrackingState,
    threshold: number,
  ): void {
    trackTurnEvent(event, state);
    switch (event.type) {
      case GameEventType.MovementDeclared:
      case GameEventType.MovementLocked:
        state.movementThisTurn = true;
        break;

      case GameEventType.TurnEnded:
        this.processTurnEnded(event, battleState, state, threshold);
        break;

      default:
        break;
    }
  }

  private processTurnEnded(
    event: IGameEvent,
    battleState: BasicBattleState,
    state: DetectorTrackingState,
    threshold: number,
  ): void {
    const currentSnapshot = turnEndSnapshot(
      event.turn,
      state,
      state.lastSnapshot ?? undefined,
      battleState,
    );

    if (this.initializeFirstSnapshot(currentSnapshot, state)) {
      return;
    }

    this.updateNoProgressState(
      event,
      currentSnapshot,
      battleState,
      state,
      threshold,
    );

    state.lastSnapshot = currentSnapshot;
    state.movementThisTurn = false;
  }

  private initializeFirstSnapshot(
    currentSnapshot: BattleStateSnapshot,
    state: DetectorTrackingState,
  ): boolean {
    if (state.lastSnapshot === null) {
      state.lastSnapshot = currentSnapshot;
      state.noProgressCounter = state.movementThisTurn ? 0 : 1;
      state.movementThisTurn = false;
      return true;
    }

    return false;
  }

  private updateNoProgressState(
    event: IGameEvent,
    currentSnapshot: BattleStateSnapshot,
    battleState: BasicBattleState,
    state: DetectorTrackingState,
    threshold: number,
  ): void {
    const stateChanged = !snapshotsEqual(
      state.lastSnapshot!,
      currentSnapshot,
      battleState,
    );
    const progressDetected = stateChanged || state.movementThisTurn;

    if (progressDetected) {
      state.noProgressCounter = 0;
      state.anomalyTriggered = false;
    } else {
      state.noProgressCounter++;

      if (state.noProgressCounter >= threshold && !state.anomalyTriggered) {
        const anomaly = this.createAnomaly(event, state, threshold);
        state.anomalies.push(anomaly);
        state.anomalyTriggered = true;
      }
    }
  }

  private createAnomaly(
    event: IGameEvent,
    state: DetectorTrackingState,
    threshold: number,
  ): IAnomaly {
    const id = `anom-no-progress-${event.turn}-${state.anomalyCounter++}`;

    return {
      id,
      type: 'no-progress',
      severity: 'warning',
      battleId: event.gameId,
      turn: event.turn,
      unitId: null,
      message: `Battle state unchanged for ${state.noProgressCounter} turns (threshold: ${threshold})`,
      thresholdUsed: threshold,
      actualValue: state.noProgressCounter,
      configKey: 'noProgressThreshold',
      timestamp: Date.parse(event.timestamp) || Date.now(),
    };
  }
}
