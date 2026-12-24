import React from 'react';

import type { IGameState } from '@/types/gameplay';

import { MAP_MINE_PAINT } from '@/constants/mapOverlays';
import { keyToCoord } from '@/utils/gameplay/hexMath';

import { MapHexTab } from './MapHexTab';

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
