/** Where the player's reinforcements arrive, and the hexes one may be sent to. */
import React from 'react';

import { HEX_SIZE } from '@/constants/hexMap';
import { MAP_ARRIVAL_PAINT } from '@/constants/mapOverlays';

import type { IArrivalPick } from '../ArrivalOrders';

import { MapHexTab } from './MapHexTab';
import {
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import { hexPath } from './renderHelpers';

export function ArrivalHexLayer({
  arrival,
}: {
  readonly arrival: IArrivalPick | undefined;
}): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  if (!arrival) return null;
  const { orders, picking } = arrival;
  if (!picking && !orders.some(({ hex }) => hex)) return null;
  return (
    <g data-testid="arrival-hex-layer" pointerEvents="none">
      {picking?.hexes.map((hex) => {
        const { x, y } = overlayHexCenter(projection, hex);
        return (
          <path
            key={`${hex.q},${hex.r}`}
            data-testid={`arrival-hex-${hex.q},${hex.r}`}
            data-map-key="arrival-hex"
            // Almost every hex may take a pick from outside: it is outlined,
            // and its ground stays as it is.
            d={hexPath(x, y, HEX_SIZE * (picking.outside ? 0.8 : 0.92))}
            fill={picking.outside ? 'none' : MAP_ARRIVAL_PAINT.fill}
            fillOpacity={0.35}
            stroke={
              picking.outside ? MAP_ARRIVAL_PAINT.fill : MAP_ARRIVAL_PAINT.edge
            }
            strokeWidth={2}
          />
        );
      })}
      {orders.map(
        ({ unitId, name, turn, hex }) =>
          hex && (
            <MapHexTab
              key={unitId}
              hex={hex}
              icon="location"
              paint={MAP_ARRIVAL_PAINT}
              rise={0}
              text={`R${turn}`}
              label={`${name} arrives at hex ${hex.q}, ${hex.r} in round ${turn}`}
              mapKey="arrival"
              testId={`arrival-order-${unitId}`}
            />
          ),
      )}
    </g>
  );
}
