import {
  GameEventType,
  type IGameEvent,
  type IMovementDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

/** A wreck, a unit off the map and one its pilot left free their hex. */
const LEAVES_ITS_HEX: ReadonlySet<GameEventType> = new Set([
  GameEventType.UnitDestroyed,
  GameEventType.UnitRetreated,
  GameEventType.UnitEjected,
]);

/**
 * These seeded scenarios contain only ordinary Meks. Check each declaration
 * against the preceding positions, including units yet to move and units a
 * charge, Death From Above or push has displaced. The runner does not emit a
 * separate deployment event.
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
  const gone = new Set<string>();
  for (const event of events) {
    if (LEAVES_ITS_HEX.has(event.type)) {
      const { unitId } = event.payload as IUnitDestroyedPayload;
      gone.add(unitId);
      positions.delete(unitId);
    }
    if (event.type === GameEventType.PhysicalAttackResolved) {
      const { displacements } = event.payload as IPhysicalAttackResolvedPayload;
      for (const { unitId, to } of displacements ?? [])
        if (!gone.has(unitId)) positions.set(unitId, coordToKey(to));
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
