/**
 * Type-Safe Event Payload Extractors
 * Utility functions for extracting typed payloads from game events.
 */

import {
  type IGameEvent,
  GameEventType,
  type IGameCreatedPayload,
  type IGameEndedPayload,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';

// =============================================================================
// Payload Extractors
// =============================================================================

/**
 * Extract GameCreated payload.
 */
export function getGameCreatedPayload(
  event: IGameEvent,
): IGameCreatedPayload | null {
  if (event.type !== GameEventType.GameCreated) return null;
  return event.payload as IGameCreatedPayload;
}

/**
 * Extract GameEnded payload.
 */
export function getGameEndedPayload(
  event: IGameEvent,
): IGameEndedPayload | null {
  if (event.type !== GameEventType.GameEnded) return null;
  return event.payload as IGameEndedPayload;
}

/**
 * Extract AttackResolved payload.
 */
export function getAttackResolvedPayload(
  event: IGameEvent,
): IAttackResolvedPayload | null {
  if (event.type !== GameEventType.AttackResolved) return null;
  return event.payload as IAttackResolvedPayload;
}

/**
 * Extract DamageApplied payload.
 */
export function getDamageAppliedPayload(
  event: IGameEvent,
): IDamageAppliedPayload | null {
  if (event.type !== GameEventType.DamageApplied) return null;
  return event.payload as IDamageAppliedPayload;
}

/**
 * Extract UnitDestroyed payload.
 */
export function getUnitDestroyedPayload(
  event: IGameEvent,
): IUnitDestroyedPayload | null {
  if (event.type !== GameEventType.UnitDestroyed) return null;
  return event.payload as IUnitDestroyedPayload;
}
