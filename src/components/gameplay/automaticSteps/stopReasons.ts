/** What makes automatic steps wait for the player: a new injury or a reveal. */
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IPilotHitPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';

import { humanLocation } from '../damageFeedback';

export function injuryReasons(
  events: readonly IGameEvent[],
  isMine: (unitId: string) => boolean,
  nameOf: (unitId: string) => string,
): string[] {
  const reasons: string[] = [];
  for (const event of events) {
    if (event.type === GameEventType.PilotHit) {
      const { unitId } = event.payload as IPilotHitPayload;
      if (isMine(unitId)) reasons.push(`${nameOf(unitId)}: Pilot wounded`);
    } else if (event.type === GameEventType.UnitDestroyed) {
      const { unitId } = event.payload as IUnitDestroyedPayload;
      if (isMine(unitId)) reasons.push(`${nameOf(unitId)}: Unit destroyed`);
    } else if (event.type === GameEventType.DamageApplied) {
      const { unitId, location, locationDestroyed } =
        event.payload as IDamageAppliedPayload;
      if (locationDestroyed && isMine(unitId))
        reasons.push(`${nameOf(unitId)}: ${humanLocation(location)} lost`);
    }
  }
  return Array.from(new Set(reasons));
}
