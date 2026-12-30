import React from 'react';

import type { IFogViewState } from '@/types/gameplay/FogView';

import { MAP_TOLD_PAINT } from '@/constants/mapOverlays';

import { MapHexTab } from './MapHexTab';
import { toldPlaces } from './toldPlaces';

/** The mark on the hex of each unit the game master showed (`toldPlaces`). */
export function ToldContactsLayer({
  fogView,
}: {
  readonly fogView: IFogViewState | undefined;
}): React.ReactElement | null {
  const told = toldPlaces(fogView);
  if (told.length === 0) return null;
  return (
    <g data-testid="told-contacts-layer" pointerEvents="none">
      {told.map(({ unitId, turn, hex }) => (
        <MapHexTab
          key={unitId}
          hex={hex}
          icon="eye"
          paint={MAP_TOLD_PAINT}
          rise={1.15}
          label={`Shown by the game master in round ${turn}: hex ${hex.q}, ${hex.r}`}
          mapKey="told"
          testId={`told-contact-${unitId}`}
        />
      ))}
    </g>
  );
}
