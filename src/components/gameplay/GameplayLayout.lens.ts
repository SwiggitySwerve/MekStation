import { useEffect, useRef } from 'react';

import { useTacticalLensState } from '@/hooks/gameplay/useTacticalLensState';

import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';

export function useGameplayLayoutLensState(
  mapInteraction: MapInteractionState | null,
): ReturnType<typeof useTacticalLensState> {
  const lensState = useTacticalLensState();
  const { applyLensLayers } = lensState;
  const setMapLayerVisibility = mapInteraction?.setLayerVisibility;

  // Switching camera modes preserves manual layer choices. A lens reset
  // uses the projection active at the time it is cleared.
  const projection = useRef(mapInteraction?.projectionMode);
  projection.current = mapInteraction?.projectionMode;

  useEffect(() => {
    if (!setMapLayerVisibility) return;
    applyLensLayers(setMapLayerVisibility, projection.current);
  }, [applyLensLayers, setMapLayerVisibility]);

  return lensState;
}
