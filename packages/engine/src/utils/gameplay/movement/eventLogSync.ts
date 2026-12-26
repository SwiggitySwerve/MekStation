import type { IGameEvent } from '@/types/gameplay';

interface MovementAnimationEventHold {
  readonly mapId: string;
  readonly kind?: string;
  /** The recorded move the animation plays. */
  readonly eventId?: string;
}

/**
 * The events before the first move that is still being played. The move is
 * found by its id: when a battle with hidden information ends, its full record
 * replaces the shown events, and the number the move had among those belongs
 * to an older event there. A log without the move holds nothing back.
 */
export function filterEventsForMovementAnimations(
  events: readonly IGameEvent[],
  animations: readonly MovementAnimationEventHold[],
  mapId: string,
): readonly IGameEvent[] {
  const playing = new Set(
    animations.flatMap(({ mapId: map, kind, eventId }) =>
      map === mapId && (kind ?? 'movement') === 'movement' && eventId
        ? [eventId]
        : [],
    ),
  );
  if (playing.size === 0) return events;
  const held = events.findIndex(({ id }) => playing.has(id));
  return held === -1 ? events : events.slice(0, held);
}
