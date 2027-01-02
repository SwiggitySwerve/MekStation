/**
 * The entrances of a battle's tunnels: their mark on the board, flat and
 * Tabletop alike, and their row in the tooltips of a hex. Everybody knows them.
 */
import React, { createContext, useContext, useMemo } from 'react';

import type { ITunnel } from '@/types/battlefield/Tunnel';
import type { IHexTerrain } from '@/types/gameplay';

import { MAP_TUNNEL_PAINT } from '@/constants/mapOverlays';
import { isBunker } from '@/types/gameplay/Bunker';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { entranceAt } from '@/utils/gameplay/tunnels';

import { MapHexTab } from './MapHexTab';

const Tunnels = createContext<readonly ITunnel[]>([]);
/** The tunnels of the board its tooltips stand on. */
export const TunnelsProvider = Tunnels.Provider;

const name = ({ tunnel, number }: NonNullable<ReturnType<typeof entranceAt>>) =>
  `${tunnel.name}: Entrance ${number} of ${tunnel.entrances.length}`;

/** Which entrance a hex is, in every terrain tooltip. */
export function TunnelRow({
  terrain,
}: {
  readonly terrain: IHexTerrain;
}): React.ReactElement | null {
  const at = entranceAt(useContext(Tunnels), terrain.coordinate);
  return (
    (at && (
      <div data-testid="terrain-tunnel">
        {name(at)}
        {!terrain.features.some(isBunker) && ', Collapsed'}
      </div>
    )) ??
    null
  );
}

/** An arch on each entrance that stands. */
export function MapTunnelsLayer({
  hexTerrain,
}: {
  readonly hexTerrain: readonly IHexTerrain[] | undefined;
}): React.ReactElement | null {
  const tunnels = useContext(Tunnels);
  const standing = useMemo(
    () =>
      new Set(
        tunnels.length
          ? hexTerrain
              ?.filter(({ features }) => features.some(isBunker))
              .map(({ coordinate }) => coordToKey(coordinate))
          : [],
      ),
    [tunnels, hexTerrain],
  );
  if (standing.size === 0) return null;
  return (
    <g data-testid="map-tunnels-layer" pointerEvents="none">
      {tunnels.flatMap((tunnel) =>
        tunnel.entrances.map((hex, index) => {
          const key = coordToKey(hex);
          return (
            standing.has(key) && (
              <MapHexTab
                key={key}
                hex={hex}
                icon="tunnel"
                paint={MAP_TUNNEL_PAINT}
                // Below a unit that stands in it.
                rise={0.55}
                label={name({ tunnel, number: index + 1 })}
                mapKey="tunnel"
                testId={`map-tunnel-${key}`}
              />
            )
          );
        }),
      )}
    </g>
  );
}
