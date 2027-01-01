import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  IMapLayerStateById,
  MapLayerId,
  MapIsometricRotationStep,
  MapProjectionMode,
} from '@/types/gameplay';

import { defaultMapLayers, setMapLayerVisibility } from '@/types/gameplay';

import type { ITabletopProjection } from './tabletopProjection';

import { normalizeRotationStep } from './projection';

export interface IMapLayerInteractionState {
  readonly tabletop?: ITabletopProjection | null;
  projectionMode: MapProjectionMode;
  setProjectionMode: React.Dispatch<React.SetStateAction<MapProjectionMode>>;
  /** The heading drawn: the board's own in the flat view, else the player's. */
  isometricRotationStep: MapIsometricRotationStep;
  setIsometricRotationStep: React.Dispatch<
    React.SetStateAction<MapIsometricRotationStep>
  >;
  rotateIsometricLeft: () => void;
  rotateIsometricRight: () => void;
  layerState: IMapLayerStateById;
  setLayerVisibility: (
    id: MapLayerId,
    next: React.SetStateAction<boolean>,
  ) => void;
  showMovementOverlay: boolean;
  setShowMovementOverlay: React.Dispatch<React.SetStateAction<boolean>>;
  showElevationBadges: boolean;
  setShowElevationBadges: React.Dispatch<React.SetStateAction<boolean>>;
  showCoverOverlay: boolean;
  setShowCoverOverlay: React.Dispatch<React.SetStateAction<boolean>>;
  showFiringArcOverlay: boolean;
  setShowFiringArcOverlay: React.Dispatch<React.SetStateAction<boolean>>;
  showLOSOverlay: boolean;
  setShowLOSOverlay: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useMapLayerState(
  initialProjectionMode: MapProjectionMode,
  home: MapIsometricRotationStep,
  initialFiringArcs?: boolean,
  automaticArcs = true,
): {
  readonly layers: IMapLayerInteractionState;
  readonly manualHeading: boolean;
  readonly fitHeading: (step: MapIsometricRotationStep) => void;
} {
  const [projectionMode, setProjectionMode] = useState<MapProjectionMode>(
    initialProjectionMode,
  );
  // A resize can request several fits before React paints. Commit the
  // heading and who chose it together so these never look like user turns.
  const [{ step: chosenStep, manual: manualHeading }, setHeading] = useState<{
    step: MapIsometricRotationStep;
    manual: boolean;
  }>({ step: home, manual: false });
  // The player does not turn the flat view. Their heading waits for the others.
  const isometricRotationStep =
    projectionMode === 'topDown' ? home : chosenStep;
  const fitHeading = useCallback((step: MapIsometricRotationStep) => {
    setHeading((prev) =>
      prev.step === step && !prev.manual ? prev : { step, manual: false },
    );
  }, []);
  const setIsometricRotationStep = useCallback<
    IMapLayerInteractionState['setIsometricRotationStep']
  >((next) => {
    setHeading((prev) => {
      const step = typeof next === 'function' ? next(prev.step) : next;
      return prev.step === step ? prev : { step, manual: true };
    });
  }, []);
  // A player's layer choice persists. Only the automatic view follows the phase.
  const [manualArcs, setManualArcs] = useState(initialFiringArcs !== undefined);
  const [savedLayers, setLayerState] = useState<IMapLayerStateById>(() => {
    const layers = defaultMapLayers(initialProjectionMode);
    return initialFiringArcs === undefined
      ? layers
      : setMapLayerVisibility(layers, 'firingArcs', initialFiringArcs);
  });

  const layerState = useMemo(
    () =>
      manualArcs || automaticArcs
        ? savedLayers
        : setMapLayerVisibility(savedLayers, 'firingArcs', false),
    [manualArcs, automaticArcs, savedLayers],
  );

  useEffect(() => {
    setProjectionMode(initialProjectionMode);
  }, [initialProjectionMode]);

  const setLayerVisibility = useCallback(
    (id: MapLayerId, next: React.SetStateAction<boolean>) => {
      const automatic = id === 'firingArcs' && !manualArcs;
      if (automatic) setManualArcs(true);
      setLayerState((prev) => {
        const current = automatic ? automaticArcs : prev[id].visible;
        const visible = typeof next === 'function' ? next(current) : next;
        return setMapLayerVisibility(prev, id, visible);
      });
    },
    [manualArcs, automaticArcs],
  );

  const setShowMovementOverlay = useCallback<
    React.Dispatch<React.SetStateAction<boolean>>
  >((next) => setLayerVisibility('movement', next), [setLayerVisibility]);

  const setShowElevationBadges = useCallback<
    React.Dispatch<React.SetStateAction<boolean>>
  >((next) => setLayerVisibility('elevation', next), [setLayerVisibility]);

  const setShowCoverOverlay = useCallback<
    React.Dispatch<React.SetStateAction<boolean>>
  >((next) => setLayerVisibility('cover', next), [setLayerVisibility]);

  const setShowFiringArcOverlay = useCallback<
    React.Dispatch<React.SetStateAction<boolean>>
  >((next) => setLayerVisibility('firingArcs', next), [setLayerVisibility]);

  const setShowLOSOverlay = useCallback<
    React.Dispatch<React.SetStateAction<boolean>>
  >((next) => setLayerVisibility('los', next), [setLayerVisibility]);

  const rotateIsometricLeft = useCallback(() => {
    setIsometricRotationStep((step) => normalizeRotationStep(step - 1));
  }, [setIsometricRotationStep]);

  const rotateIsometricRight = useCallback(() => {
    setIsometricRotationStep((step) => normalizeRotationStep(step + 1));
  }, [setIsometricRotationStep]);

  const layers = useMemo<IMapLayerInteractionState>(
    () => ({
      projectionMode,
      setProjectionMode,
      isometricRotationStep,
      setIsometricRotationStep,
      rotateIsometricLeft,
      rotateIsometricRight,
      layerState,
      setLayerVisibility,
      showMovementOverlay: layerState.movement.visible,
      setShowMovementOverlay,
      showElevationBadges: layerState.elevation.visible,
      setShowElevationBadges,
      showCoverOverlay: layerState.cover.visible,
      setShowCoverOverlay,
      showFiringArcOverlay: layerState.firingArcs.visible,
      setShowFiringArcOverlay,
      showLOSOverlay: layerState.los.visible,
      setShowLOSOverlay,
    }),
    [
      projectionMode,
      isometricRotationStep,
      setIsometricRotationStep,
      layerState,
      rotateIsometricLeft,
      rotateIsometricRight,
      setLayerVisibility,
      setShowMovementOverlay,
      setShowElevationBadges,
      setShowCoverOverlay,
      setShowFiringArcOverlay,
      setShowLOSOverlay,
    ],
  );
  return { layers, fitHeading, manualHeading };
}
