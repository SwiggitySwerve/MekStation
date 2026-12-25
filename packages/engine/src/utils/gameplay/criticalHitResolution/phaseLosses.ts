import {
  type CombatLocation,
  GameEventType,
  type GamePhase,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { getFrontCombatLocation } from '@/types/gameplay/CombatLocationHelpers';

/** Whether a location lost slots in the phase under way. */
export type LostThisPhase = (location: CombatLocation) => boolean;

/**
 * Reads the log for the slots a unit lost since the phase began. MegaMek
 * 48fcb2f64a calls a lost slot "hit" and turns it "destroyed" only when the
 * phase ends (Entity.java:8329-8347), and only destroyed slots let a critical
 * hit pass on inward (Entity.java:6279). Events from `from` on count whatever phase they carry.
 */
export function lostThisPhase(
  events: readonly IGameEvent[],
  unitId: string,
  turn: number,
  phase: GamePhase,
  from = events.length,
): LostThisPhase {
  return (location) => {
    const front = getFrontCombatLocation(location);
    for (let index = events.length - 1; index >= 0; index--) {
      const event = events[index]!;
      if (event.turn < turn) return false;
      if (index < from && event.phase !== phase) continue;
      const payload = event.payload as
        | ICriticalHitResolvedPayload
        | IDamageAppliedPayload;
      const lost =
        event.type === GameEventType.CriticalHitResolved
          ? (payload as ICriticalHitResolvedPayload).destroyed
          : event.type === GameEventType.DamageApplied &&
            (payload as IDamageAppliedPayload).locationDestroyed;
      if (
        lost &&
        payload.unitId === unitId &&
        getFrontCombatLocation(payload.location as CombatLocation) === front
      )
        return true;
    }
    return false;
  };
}
