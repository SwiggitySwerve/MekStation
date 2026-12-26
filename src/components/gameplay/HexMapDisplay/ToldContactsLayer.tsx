import React from 'react';

import type { IFogViewState } from '@/types/gameplay/FogView';

import { MAP_TOLD_PAINT } from '@/constants/mapOverlays';

import { MapHexTab } from './MapHexTab';

/**
 * The places of units the player knows only from the game master. The mark
 * goes when the unit comes into sight, or its hex is seen to be empty.
 */
export function ToldContactsLayer({
  fogView,
}: {
  readonly fogView: IFogViewState | undefined;
}): React.ReactElement | null {
  const told = Object.entries(fogView?.contacts ?? {}).flatMap(
    ([unitId, contact]) =>
      contact.told && contact.lastKnown
        ? [{ unitId, turn: contact.turn, hex: contact.lastKnown.position }]
        : [],
  );
  if (told.length === 0) return null;
  return (
    <g data-testid="told-contacts-layer" pointerEvents="none">
      {told.map(({ unitId, turn, hex }) => (
        <MapHexTab
          key={unitId}
          hex={hex}
          icon="eye"
          paint={MAP_TOLD_PAINT}
          rise={0.8}
          label={`Shown by the game master in turn ${turn}: hex ${hex.q}, ${hex.r}`}
          mapKey="told"
          testId={`told-contact-${unitId}`}
        />
      ))}
    </g>
  );
}
