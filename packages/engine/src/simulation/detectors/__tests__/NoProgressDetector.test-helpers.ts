/**
 * NoProgressDetector Test Helpers
 *
 * Comprehensive test suite covering:
 * - State comparison (armor, structure, heat)
 * - Movement detection and progress reset
 * - No-progress counter and threshold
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

import { NoProgressDetector, type BattleState } from '../NoProgressDetector';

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

export interface NoProgressDetectorTestContext {
  readonly getDetector: () => NoProgressDetector;
}

export { NoProgressDetector, GameEventType, GamePhase, GameSide };
export type { BattleState, IGameEvent, IDamageAppliedPayload, IHeatPayload };
