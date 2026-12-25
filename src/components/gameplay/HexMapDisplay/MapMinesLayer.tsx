import React from 'react';

import type { GameSide, IGameState } from '@/types/gameplay';

import { MAP_MINE_PAINT } from '@/constants/mapOverlays';
import { keyToCoord } from '@/utils/gameplay/hexMath';

import { MapHexTab } from './MapHexTab';

/**
 * The minefields the viewer knows of: those that went off and can again, and
 * those a unit of `side` found. No other hidden field is drawn, whoever looks,
 * and a spent one is harmless.
 */
export function MapMinesLayer({
  minefields,
  side,
}: {
  readonly minefields: IGameState['minefields'];
  /** Left out for a watcher, who has no finds of their own. */
  readonly side?: GameSide;
}): React.ReactElement | null {
  const known = Object.entries(minefields ?? {}).filter(
    ([, field]) =>
      !field.detonated &&
      (!field.hidden || (side && field.detectedBySides?.includes(side))),
  );
  if (known.length === 0) return null;
  return (
    <g data-testid="map-mines-layer" pointerEvents="none">
      {known.map(([key, { density }]) => {
        const hex = keyToCoord(key);
        return (
          <MapHexTab
            key={key}
            hex={hex}
            icon="mine"
            paint={MAP_MINE_PAINT}
            rise={0.3}
            text={density ? `${density}` : undefined}
            label={`Minefield at hex ${hex.q}, ${hex.r}${density ? `, density ${density}` : ''}`}
            mapKey="mines"
            testId={`map-mine-${key}`}
          />
        );
      })}
    </g>
  );
}
