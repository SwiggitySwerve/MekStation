import React, { useMemo } from 'react';

import type { IGameEvent, IHexCoordinate } from '@/types/gameplay';

import { MAP_ARTILLERY_PAINT } from '@/constants/mapOverlays';
import { incomingShells } from '@/utils/gameplay/artilleryFlight';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { MapHexTab } from './MapHexTab';

/**
 * The hexes this side's own artillery is still falling on, with the turn the
 * next shell lands. `events` holds no enemy order for a later turn.
 */
export function IncomingArtilleryLayer({
  events,
}: {
  readonly events: readonly IGameEvent[];
}): React.ReactElement | null {
  const byHex = useMemo(() => {
    const landing = new Map<string, readonly [IHexCoordinate, number]>();
    for (const { hex, landsTurn } of incomingShells(events)) {
      const key = coordToKey(hex);
      const next = landing.get(key)?.[1] ?? landsTurn;
      landing.set(key, [hex, Math.min(next, landsTurn)]);
    }
    return landing;
  }, [events]);
  if (byHex.size === 0) return null;
  return (
    <g data-testid="incoming-artillery-layer" pointerEvents="none">
      {[...byHex].map(([key, [hex, turn]]) => (
        <MapHexTab
          key={key}
          hex={hex}
          icon="indirect-fire"
          paint={MAP_ARTILLERY_PAINT}
          rise={0.65}
          text={`R${turn}`}
          label={`Artillery lands on hex ${hex.q}, ${hex.r} in round ${turn}`}
          mapKey="artillery"
          testId={`incoming-artillery-${key}`}
        />
      ))}
    </g>
  );
}
