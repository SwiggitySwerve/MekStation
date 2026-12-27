/** These readers check the event type only and trust its payload. */

import {
  type IGameEvent,
  GameEventType,
  type IGameCreatedPayload,
  type IGameEndedPayload,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';

export function getGameCreatedPayload(
  event: IGameEvent,
): IGameCreatedPayload | null {
  if (event.type !== GameEventType.GameCreated) return null;
  return event.payload as IGameCreatedPayload;
}

export function getGameEndedPayload(
  event: IGameEvent,
): IGameEndedPayload | null {
  if (event.type !== GameEventType.GameEnded) return null;
  return event.payload as IGameEndedPayload;
}

export function getAttackResolvedPayload(
  event: IGameEvent,
): IAttackResolvedPayload | null {
  if (event.type !== GameEventType.AttackResolved) return null;
  return event.payload as IAttackResolvedPayload;
}

export function getDamageAppliedPayload(
  event: IGameEvent,
): IDamageAppliedPayload | null {
  if (event.type !== GameEventType.DamageApplied) return null;
  return event.payload as IDamageAppliedPayload;
}

export function getUnitDestroyedPayload(
  event: IGameEvent,
): IUnitDestroyedPayload | null {
  if (event.type !== GameEventType.UnitDestroyed) return null;
  return event.payload as IUnitDestroyedPayload;
}
