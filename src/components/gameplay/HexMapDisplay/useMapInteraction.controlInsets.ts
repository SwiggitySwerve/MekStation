import { useCallback, useLayoutEffect, useState } from 'react';

import type {
  MapGesturePreview,
  ViewportRect,
} from './useMapInteraction.gesturePreview';

import {
  measureFitInsets,
  measureLabelInsets,
  observeFitInsets,
  sameFitInsets,
  type ViewportFrame,
} from './useMapInteraction.fitInsets';

export interface IControlInsetOptions {
  readonly trackControls?: boolean;
  /** Temporary controls move without reframing an untouched camera. */
  readonly holdFitInsets?: boolean;
  /** Keep the opening camera while this unit edits its volley. */
  readonly fitActivation?: string;
}

interface IControlInsets {
  readonly activation?: string;
  readonly live?: readonly ViewportFrame[];
  readonly stable?: readonly ViewportFrame[];
}

/**
 * Labels follow the live controls. The camera reserves the space occupied
 * by the permanent controls even when Map moves them into a temporary menu.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
export function useMapControlInsets(
  {
    cameraLayerRef,
    viewportRect,
    viewportSize,
  }: Pick<
    MapGesturePreview,
    'cameraLayerRef' | 'viewportRect' | 'viewportSize'
  >,
  hasPositions: boolean,
  {
    trackControls,
    holdFitInsets,
    fitActivation: activation,
  }: IControlInsetOptions,
): {
  readonly controlInsets?: readonly ViewportFrame[];
  readonly fitInsets?: readonly ViewportFrame[];
  readonly insetsForFit: (rect: ViewportRect) => readonly ViewportFrame[];
} {
  const track = hasPositions && trackControls;
  // The ranked contacts and the roll breakdown occupy the same edge.
  // Capture their initial footprint once per shooter and viewport. Continue
  // publishing the live footprint to labels as weapons are assigned.
  const frameKey = useCallback(
    (rect: ViewportRect) =>
      activation && [activation, rect.width, rect.height].join('/'),
    [activation],
  );
  const [insets, setInsets] = useState<IControlInsets>({});
  const controlInsets = track ? insets.live : undefined;
  const fitInsets = track ? insets.stable : undefined;
  useLayoutEffect(() => {
    const root = cameraLayerRef.current?.parentElement;
    if (!root || !track) return;
    return observeFitInsets(root, () => {
      const rect = viewportRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const next = measureFitInsets(root, rect);
      const labels = measureLabelInsets(root, rect, next);
      // Re-measure on close so transient boxes never trigger a second fit.
      setInsets((previous) => {
        const live = sameFitInsets(previous.live, labels)
          ? previous.live
          : labels;
        const key = holdFitInsets ? previous.activation : frameKey(rect);
        const stable =
          holdFitInsets ||
          (key !== undefined && key === previous.activation) ||
          sameFitInsets(previous.stable, next)
            ? previous.stable
            : next;
        return key === previous.activation &&
          live === previous.live &&
          stable === previous.stable
          ? previous
          : { live, stable, activation: key };
      });
    });
  }, [
    cameraLayerRef,
    track,
    holdFitInsets,
    viewportRect,
    viewportSize,
    frameKey,
  ]);

  const insetsForFit = useCallback(
    (rect: ViewportRect) =>
      fitInsets &&
      (holdFitInsets ||
        (activation !== undefined && insets.activation === frameKey(rect)))
        ? fitInsets
        : measureFitInsets(cameraLayerRef.current?.parentElement, rect),
    [
      cameraLayerRef,
      fitInsets,
      holdFitInsets,
      activation,
      frameKey,
      insets.activation,
    ],
  );
  return { controlInsets, fitInsets, insetsForFit };
}
