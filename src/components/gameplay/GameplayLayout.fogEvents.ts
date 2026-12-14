import { useMemo, useRef } from 'react';

import type { IGameEvent, IGameSession, IHexGrid } from '@/types/gameplay';

import {
  redactEventsForViewer,
  type IFogEventCheckpoint,
} from '@/utils/gameplay/fogEventProjection';

/**
 * The event list the live battle page may show its viewer. Fog off: the
 * session's events, unchanged. Fog on: `redactEventsForViewer`, with the
 * same viewer, side owners and grid as the token projection.
 */
export function useFogRedactedEvents(
  session: Pick<IGameSession, 'id' | 'events' | 'config' | 'sideOwners'>,
  viewerPlayerId: string,
  grid: IHexGrid | null,
): readonly IGameEvent[] {
  const checkpointRef = useRef<IFogEventCheckpoint | null>(null);
  const fogOfWar = session.config.fogOfWar === true;
  const optionalRules = session.config.optionalRules;
  const { id: gameId, events, sideOwners } = session;
  return useMemo(() => {
    if (!fogOfWar) return events;
    const checkpoint = redactEventsForViewer(
      events,
      {
        gameId,
        viewerPlayerId,
        sideOwners: sideOwners ?? null,
        grid,
        ...(optionalRules !== undefined ? { optionalRules } : {}),
      },
      checkpointRef.current,
    );
    // A pure function of the event prefix and viewer, so keeping it from a
    // render React discards is still correct for the next one.
    checkpointRef.current = checkpoint;
    return checkpoint.delivered;
  }, [
    events,
    fogOfWar,
    gameId,
    grid,
    optionalRules,
    sideOwners,
    viewerPlayerId,
  ]);
}
