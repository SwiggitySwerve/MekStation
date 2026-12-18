/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import { useMemo } from 'react';

import type { ReplayProjection } from '@/components/audit/replay/GameReplayPage.types';
import type { IBaseEvent } from '@/types/events';
import type { IGameEvent } from '@/types/gameplay';

import { useSharedReplayPlayer } from '@/hooks/replay';
import { EventCategory } from '@/types/events';

function adaptGameEventToBase(event: IGameEvent): IBaseEvent {
  return {
    id: event.id,
    sequence: event.sequence,
    timestamp: event.timestamp,
    category: EventCategory.Game,
    type: event.type,
    payload: event.payload,
    context: { gameId: event.gameId },
  };
}

// Adapt the recorded game once. The event list, marker track and cursor use
// the same player and the same sequence, including gaps in viewer-safe logs.
export function useGameReplayProjection(
  gameId: string,
  events: readonly IGameEvent[],
) {
  const player = useSharedReplayPlayer({ gameId, events, baseInterval: 1000 });
  const activeEvents = useMemo(
    () => events.map(adaptGameEventToBase),
    [events],
  );
  const markers = useMemo(
    () =>
      player.markers.map((marker) => ({
        ...marker,
        category: EventCategory.Game,
      })),
    [player.markers],
  );
  const replay: ReplayProjection = {
    ...player,
    currentEvent: activeEvents[player.currentIndex] ?? null,
    markers,
  };
  return { replay, activeEvents };
}
