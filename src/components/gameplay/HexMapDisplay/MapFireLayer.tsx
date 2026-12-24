import React from 'react';

import { MAP_FIRE_PAINT, MAP_SMOKE_PAINT } from '@/constants/mapOverlays';
import { TerrainType, type IHexTerrain } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { MapHexTab } from './MapHexTab';

/** Heavy smoke, plain and laser-inhibiting (Terrains.java:93-94). */
const HEAVY_SMOKE: readonly number[] = [2, 4];

/** The hexes that burn, and those the smoke hangs over. */
export function MapFireLayer({
  hexTerrain,
}: {
  readonly hexTerrain: readonly IHexTerrain[] | undefined;
}): React.ReactElement | null {
  const marked = (hexTerrain ?? []).flatMap(({ coordinate: hex, features }) => {
    const key = coordToKey(hex);
    const at = `at hex ${hex.q}, ${hex.r}`;
    return features.flatMap(({ type, level }) => {
      if (type === TerrainType.Fire)
        return (
          <MapHexTab
            key={`fire-${key}`}
            hex={hex}
            icon="flame"
            paint={MAP_FIRE_PAINT}
            rise={-0.35}
            label={`Fire ${at}`}
            mapKey="fire"
            testId={`map-fire-${key}`}
          />
        );
      if (type !== TerrainType.Smoke) return [];
      const heavy = HEAVY_SMOKE.includes(level);
      return (
        <MapHexTab
          key={`smoke-${key}`}
          hex={hex}
          icon="smoke"
          paint={MAP_SMOKE_PAINT}
          rise={0.3}
          text={heavy ? '+' : undefined}
          label={`${heavy ? 'Heavy' : 'Light'} smoke ${at}`}
          mapKey="smoke"
          testId={`map-smoke-${key}`}
        />
      );
    });
  });
  if (marked.length === 0) return null;
  return (
    <g data-testid="map-fire-layer" pointerEvents="none">
      {marked}
    </g>
  );
}
