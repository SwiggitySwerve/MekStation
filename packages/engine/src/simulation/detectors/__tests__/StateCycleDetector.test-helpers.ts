/**
 * StateCycleDetector Test Helpers
 *
 * Comprehensive test suite covering:
 * - State cycle detection and threshold
 * - Snapshot comparison (armor, structure, heat)
 * - Cycle counter and anomaly triggering
 * - Anomaly structure and metadata
 * - Edge cases and boundary conditions
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IDamageAppliedPayload,
  type IHeatPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import { MovementType, Facing } from '@/types/gameplay/HexGridInterfaces';

import { StateCycleDetector, type BattleState } from '../StateCycleDetector';

// =============================================================================
// Test Fixtures
// =============================================================================

export {
  createTurnEndedEvent,
  createMovementEvent,
  createDamageEvent,
  createHeatEvent,
  createDestroyedEvent,
  createBattleState,
} from './detectorFixtures.test-helpers';
export type { DamageEventFixture } from './detectorFixtures.test-helpers';

export interface StateCycleDetectorTestContext {
  readonly getDetector: () => StateCycleDetector;
}

export {
  StateCycleDetector,
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
};
export type { BattleState, IGameEvent, IDamageAppliedPayload, IHeatPayload };
