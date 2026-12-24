import React from 'react';

import type { IGameState } from '@/types/gameplay';

import { MAP_MINE_PAINT } from '@/constants/mapOverlays';
import { keyToCoord } from '@/utils/gameplay/hexMath';

import { MapMarkPlate } from './MapMarkPlate';

/**
 * The minefields everyone knows of: those that went off and can again. A
 * hidden field is never drawn, whoever looks, and a spent one is harmless.
 */
export function MapMinesLayer({
  minefields,
}: {
  readonly minefields: IGameState['minefields'];
}): React.ReactElement | null {
  const known = Object.entries(minefields ?? {}).filter(
    ([, field]) => !field.hidden && !field.detonated,
  );
  if (known.length === 0) return null;
  return (
    <g data-testid="map-mines-layer" pointerEvents="none">
      {known.map(([key, { density }]) => {
        const hex = keyToCoord(key);
        return (
          <g
            key={key}
            role="img"
            aria-label={`Minefield at hex ${hex.q}, ${hex.r}${density ? `, density ${density}` : ''}`}
            data-testid={`map-mine-${key}`}
            data-map-key="mines"
          >
            <MapMarkPlate
              hex={hex}
              icon="mine"
              text={density ? `${density}` : undefined}
              paint={MAP_MINE_PAINT}
            />
          </g>
        );
      })}
    </g>
  );
}
