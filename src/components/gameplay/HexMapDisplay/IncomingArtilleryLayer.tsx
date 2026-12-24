import React, { useMemo } from 'react';

import type { IGameEvent, IHexCoordinate } from '@/types/gameplay';

import { MAP_ARTILLERY_PAINT } from '@/constants/mapOverlays';
import { incomingShells } from '@/utils/gameplay/artilleryFlight';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { MapMarkPlate } from './MapMarkPlate';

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
        <g
          key={key}
          role="img"
          aria-label={`Artillery lands on hex ${hex.q}, ${hex.r} in turn ${turn}`}
          data-testid={`incoming-artillery-${key}`}
          data-map-key="artillery"
        >
          <MapMarkPlate
            hex={hex}
            icon="indirect-fire"
            text={`T${turn}`}
            paint={MAP_ARTILLERY_PAINT}
          />
        </g>
      ))}
    </g>
  );
}
