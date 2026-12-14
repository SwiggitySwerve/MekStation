import {
  GameEventType,
  type IGameEvent,
  type IMovementDeclaredPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

/**
 * These seeded scenarios contain only ordinary Meks, without displacement.
 * Check each declaration against the preceding positions, including units
 * yet to move. The runner does not emit a separate deployment event.
 * MegaMek 48fcb2f64, Compute.java:681-727.
 */
export function expectNoMekStacking(events: readonly IGameEvent[]): void {
  const positions = new Map<string, string>();
  for (const event of events) {
    if (event.type !== GameEventType.MovementDeclared) continue;
    const { unitId, from } = event.payload as IMovementDeclaredPayload;
    if (!positions.has(unitId)) positions.set(unitId, coordToKey(from));
  }
  expect(positions.size).toBeGreaterThan(1);
  const collisions = [];
  for (const event of events) {
    if (event.type === GameEventType.UnitDestroyed) {
      positions.delete((event.payload as IUnitDestroyedPayload).unitId);
    }
    if (event.type !== GameEventType.MovementDeclared) continue;
    const { unitId, to } = event.payload as IMovementDeclaredPayload;
    const destination = coordToKey(to);
    for (const [occupantId, key] of positions) {
      if (occupantId !== unitId && key === destination) {
        collisions.push({ turn: event.turn, unitId, occupantId, destination });
      }
    }
    positions.set(unitId, destination);
  }
  expect(collisions).toEqual([]);
}
