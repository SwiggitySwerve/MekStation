import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

import type {
  MapGesturePreview,
  ViewportRect,
} from './useMapInteraction.gesturePreview';

import { rectInside } from '../tabletop/labelSlots';
import {
  battleOverlayScope,
  measureFitFrame,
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
  readonly viewport?: ViewportRect;
  readonly activation?: string;
  readonly live?: readonly ViewportFrame[];
  readonly stable?: readonly ViewportFrame[];
  readonly gm?: boolean;
  readonly sandbox?: boolean;
  readonly refitDetails?: boolean;
}

// A menu can keep its opening insets, but never in a differently sized map.
function sameSize(previous: ViewportRect | undefined, rect: ViewportRect) {
  return previous?.width === rect.width && previous.height === rect.height;
}

/**
 * Labels follow the live controls. The camera reserves the space occupied
 * by the permanent controls even when Map moves them into a temporary menu.
 */
export function useMapControlInsets(
  {
    cameraLayerRef,
    viewportRect,
    viewportSize,
    measureViewport,
    onViewportRef,
  }: Pick<
    MapGesturePreview,
    'cameraLayerRef' | 'viewportRect' | 'viewportSize'
  > &
    Partial<Pick<MapGesturePreview, 'measureViewport' | 'onViewportRef'>>,
  hasPositions: boolean,
  {
    trackControls,
    holdFitInsets,
    fitActivation: activation,
  }: IControlInsetOptions,
  refit?: RefObject<() => void>,
): {
  readonly controlInsets?: readonly ViewportFrame[];
  /** The space the camera keeps clear, as last measured. */
  readonly fitInsets: () => readonly ViewportFrame[] | undefined;
  readonly insetsForFit: (rect: ViewportRect) => readonly ViewportFrame[];
  /** Measures now, for a camera about to be fitted. */
  readonly measureControls: () => void;
} {
  const track = hasPositions && trackControls;
  // The ranked contacts and the roll breakdown occupy the same edge.
  // Capture their initial footprint once per shooter and viewport. Continue
  // publishing the live footprint to labels as weapons are assigned.
  const [insets, setInsets] = useState<IControlInsets>({});
  // The measurement runs ahead of the draw it causes, and the camera is
  // fitted to it at once. The names then see both in the same draw.
  const latest = useRef(insets);
  const controlInsets = track ? insets.live : undefined;
  const fitInsets = useCallback(
    () => (track ? latest.current.stable : undefined),
    [track],
  );
  const measureRef = useRef<(() => void) | null>(null);
  const measureControls = useCallback(() => measureRef.current?.(), []);
  useLayoutEffect(() => {
    const root = cameraLayerRef.current?.parentElement;
    if (!root || !track) return;
    const measure = () => {
      const rect = viewportRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const {
        insets: next,
        refitDetails,
        controls,
      } = measureFitFrame(root, rect);
      const labels = measureLabelInsets(root, rect, controls ?? next);
      // Re-measure on close so transient boxes never trigger a second fit.
      const previous = latest.current;
      const sameViewport = sameSize(previous.viewport, rect);
      // Opening the editor reserves its footprint once. Selecting a unit
      // widens the team button, and an inbox count widens the round bar.
      // Neither changes where the player is looking.
      const battle = battleOverlayScope(root);
      const gm = !!battle.querySelector('[data-gm-tools]');
      const unread =
        !battle.hasAttribute('data-finished') &&
        !!battle.querySelector('[data-message-toggle]');
      // The sandbox's panel reserves its footprint once, as it opens. Its
      // list and its questions change height under the player's eyes; the
      // map must not move for that.
      const sandbox =
        refitDetails && battle.getAttribute('data-panel') === 'sandbox';
      const hold =
        sameViewport &&
        ((gm && previous.gm) ||
          (sandbox && previous.sandbox) ||
          (!refitDetails &&
            (holdFitInsets ||
              (unread &&
                !previous.refitDetails &&
                previous.activation === activation))));
      // A menu can temporarily hold the framing of an order that just closed.
      const pendingRefit = refitDetails || (hold && !!previous.refitDetails);
      const live = sameFitInsets(previous.live, labels)
        ? previous.live
        : labels;
      // On a narrow phone Shot Details can reach above the wheel. Keep
      // the shooter's fit only if it already reserved the whole sheet.
      const reserved =
        sameViewport &&
        activation !== undefined &&
        activation === previous.activation
          ? previous.stable
          : undefined;
      const uncoveredShot =
        refitDetails &&
        battle.getAttribute('data-panel') === 'volley' &&
        labels.some(
          (frame) =>
            frame.window && !reserved?.some((box) => rectInside(frame, box, 0)),
        );
      // Release the fixed framing until Shot Details or Strafe closes.
      const key = hold
        ? previous.activation
        : uncoveredShot || next.some((frame) => frame.window)
          ? undefined
          : activation;
      const stable =
        hold ||
        (sameViewport && key !== undefined && key === previous.activation) ||
        sameFitInsets(previous.stable, next)
          ? previous.stable
          : next;
      measureViewport?.();
      if (
        sameViewport &&
        gm === previous.gm &&
        sandbox === previous.sandbox &&
        pendingRefit === previous.refitDetails &&
        key === previous.activation &&
        live === previous.live &&
        stable === previous.stable
      )
        return;
      latest.current = {
        live,
        stable,
        activation: key,
        viewport: rect,
        gm,
        sandbox,
        refitDetails: pendingRefit,
      };
      setInsets(latest.current);
      refit?.current();
    };
    measureRef.current = measure;
    if (onViewportRef) onViewportRef.current = measure;
    const stop = observeFitInsets(root, measure);
    return () => {
      stop();
      measureRef.current = null;
      if (onViewportRef) onViewportRef.current = null;
    };
  }, [
    cameraLayerRef,
    track,
    holdFitInsets,
    viewportRect,
    viewportSize,
    measureViewport,
    onViewportRef,
    refit,
    activation,
  ]);

  const insetsForFit = useCallback(
    (rect: ViewportRect) => {
      const stable = fitInsets();
      return stable &&
        sameSize(latest.current.viewport, rect) &&
        (holdFitInsets ||
          (activation !== undefined &&
            latest.current.activation === activation))
        ? stable
        : measureFitInsets(cameraLayerRef.current?.parentElement, rect);
    },
    [cameraLayerRef, fitInsets, holdFitInsets, activation],
  );
  return { controlInsets, fitInsets, insetsForFit, measureControls };
}
