/** Put critical hits into a battle's log, as the engine records them. */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { applyCriticalHitEffect } from '@/utils/gameplay/criticalHitResolution';

import { recordEvent } from './recordEvent';

/** The sequence of the event recorded. */
export function recordPayload(
  session: InteractiveSession,
  type: GameEventType,
  payload: object,
): number {
  recordEvent(
    session,
    ({ id, currentState: { turn, phase } }, sequence) =>
      ({
        id: `event-${sequence}`,
        gameId: id,
        timestamp: '2026-12-25T00:00:00.000Z',
        sequence,
        turn,
        phase,
        type,
        payload,
      }) as IGameEvent,
  );
  return session.getSession().events.length - 1;
}

/** A critical hit on one slot of the target. */
export function recordHit(
  session: InteractiveSession,
  location: string,
  slotIndex: number,
): number {
  const unit = session.getState().units.target;
  const slot = unit.criticalSlotManifest?.[location]?.find(
    (entry) => entry.slotIndex === slotIndex,
  );
  if (!slot) throw new Error(`No slot ${slotIndex} in ${location}`);
  const [hit] = applyCriticalHitEffect(
    slot,
    unit.id,
    location,
    unit.componentDamage!,
  ).events;
  const sequence = recordPayload(
    session,
    GameEventType.CriticalHitResolved,
    hit.payload,
  );
  recordPayload(session, GameEventType.ComponentDestroyed, hit.payload);
  return sequence;
}
