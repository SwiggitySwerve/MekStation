/**
 * Cycle detection algorithm and detector tracking state
 */

import type { IAnomaly } from '@/types/simulation-viewer/IAnomaly';

import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { itemAt } from '@/utils/indexed';

import type { BasicBattleState } from '../shared/battleState';

import {
  type BattleStateSnapshot,
  serializeSnapshot,
  snapshotsEqual,
} from '../shared/snapshots';
import {
  createTurnTracking,
  trackTurnEvent,
  turnEndSnapshot,
  type TurnTracking,
} from '../shared/turnTracking';

/** Default threshold for state cycle detection (repetitions) */
const DEFAULT_STATE_CYCLE_THRESHOLD = 3;

/**
 * Internal tracking state for the detector
 */
interface DetectorTrackingState extends TurnTracking {
  snapshotHistory: BattleStateSnapshot[];
  anomalies: IAnomaly[];
  anomalyCounter: number;
  anomalyTriggered: boolean;
}

/**
 * Detects state cycle anomalies from a stream of game events.
 *
 * Tracks battle state (armor, structure, heat) across turns.
 * When the same state repeats N times, creates an anomaly.
 * This indicates an infinite loop or deadlock situation.
 */
export class StateCycleDetector {
  /**
   * Detects state cycle anomalies from a stream of game events.
   *
   * @param events - Ordered array of game events to process
   * @param battleState - Static battle context (units, sides)
   * @param threshold - State cycle threshold (default: 3)
   * @returns Array of detected anomalies
   */
  detect(
    events: readonly IGameEvent[],
    battleState: BasicBattleState,
    threshold: number = DEFAULT_STATE_CYCLE_THRESHOLD,
  ): IAnomaly[] {
    const state = this.initializeTrackingState();

    for (const event of events) {
      this.processEvent(event, battleState, state, threshold);
    }

    return state.anomalies;
  }

  private initializeTrackingState(): DetectorTrackingState {
    return {
      snapshotHistory: [],
      ...createTurnTracking(),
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
    if (event.type === GameEventType.TurnEnded) {
      this.processTurnEnded(event, battleState, state, threshold);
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
      state.snapshotHistory.at(-1),
      battleState,
    );

    this.recordCycleAnomalyIfNeeded(
      event,
      currentSnapshot,
      battleState,
      state,
      threshold,
    );

    state.snapshotHistory.push(currentSnapshot);
  }

  private recordCycleAnomalyIfNeeded(
    event: IGameEvent,
    currentSnapshot: BattleStateSnapshot,
    battleState: BasicBattleState,
    state: DetectorTrackingState,
    threshold: number,
  ): void {
    const cycleCount = this.countTrailingMatchingSnapshots(
      currentSnapshot,
      battleState,
      state,
    );

    // No matching turn behind this one, so any earlier cycle is over.
    if (cycleCount === 0) {
      state.anomalyTriggered = false;
    }

    if (this.shouldCreateCycleAnomaly(cycleCount, state, threshold)) {
      const anomaly = this.createAnomaly(
        event,
        state,
        currentSnapshot,
        threshold,
      );
      state.anomalies.push(anomaly);
      state.anomalyTriggered = true;
    }
  }

  private countTrailingMatchingSnapshots(
    currentSnapshot: BattleStateSnapshot,
    battleState: BasicBattleState,
    state: DetectorTrackingState,
  ): number {
    let cycleCount = 0;

    for (let i = state.snapshotHistory.length - 1; i >= 0; i--) {
      if (
        !snapshotsEqual(
          itemAt(state.snapshotHistory, i),
          currentSnapshot,
          battleState,
        )
      ) {
        break;
      }

      cycleCount++;
    }

    return cycleCount;
  }

  private shouldCreateCycleAnomaly(
    cycleCount: number,
    state: DetectorTrackingState,
    threshold: number,
  ): boolean {
    return (
      cycleCount > 0 && cycleCount >= threshold - 1 && !state.anomalyTriggered
    );
  }

  private createAnomaly(
    event: IGameEvent,
    state: DetectorTrackingState,
    snapshot: BattleStateSnapshot,
    threshold: number,
  ): IAnomaly {
    const id = `anom-state-cycle-${event.turn}-${state.anomalyCounter++}`;

    return {
      id,
      type: 'state-cycle',
      severity: 'critical',
      battleId: event.gameId,
      turn: event.turn,
      unitId: null,
      message: `Battle state repeating in cycle (threshold: ${threshold})`,
      thresholdUsed: threshold,
      actualValue: threshold,
      configKey: 'stateCycleThreshold',
      snapshot: serializeSnapshot(snapshot),
      timestamp: Date.parse(event.timestamp) || Date.now(),
    };
  }
}
