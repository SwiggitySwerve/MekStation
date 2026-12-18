/** Touch-tap LOS target: a tap pins the LOS overlay's hovered hex.
 *
 * On touch there is no lasting hover: the tap's compatibility mouseenter
 * sets the hover and its click clears it, so the independently enabled LOS
 * overlay vanished on every tap. While the LOS layer is on, a click that
 * follows a primary touch press on this map's own board pins that hex as
 * the LOS target instead. The press is spent by the first click, and a
 * press anywhere else, a pointer cancellation or a key press forgets it, so
 * a touch elsewhere or on another map never pins this map's next mouse or
 * keyboard activation. Drags and pinches never pin: their touchmove is
 * cancelled, so no click follows. The pin drops on any other click, when
 * the LOS layer turns off and when the acting unit changes. It only
 * selects a hex for the existing projected LOS pipeline; it reads no hidden
 * state and adds no rules.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

interface ITapLosPin {
  readonly hex: IHexCoordinate;
  readonly actorId: string | null;
}

/** The map's board element; only presses inside it can pin. */
export interface ITouchTapLosMapRef {
  readonly current: Element | null;
}

export interface ITouchTapLosHex {
  /** The pinned LOS hex, or null when nothing applies. */
  readonly hex: IHexCoordinate | null;
  /** Call on every hex click; pins on a touch tap, clears otherwise. */
  readonly onHexClick: (hex: IHexCoordinate) => void;
}

/** Whether the pending primary press was a touch on this map's board. */
function useMapTouchPress(mapRef: ITouchTapLosMapRef): {
  current: boolean;
} {
  const touchPress = useRef(false);
  useEffect(() => {
    const press = (event: PointerEvent): void => {
      if (event.isPrimary === false) return;
      const map = mapRef.current;
      touchPress.current =
        event.pointerType === 'touch' &&
        map !== null &&
        event.target instanceof Node &&
        map.contains(event.target);
    };
    const forget = (): void => {
      touchPress.current = false;
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointercancel', forget, true);
    document.addEventListener('keydown', forget, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointercancel', forget, true);
      document.removeEventListener('keydown', forget, true);
    };
  }, [mapRef]);
  return touchPress;
}

export function useTouchTapLosHex(
  showLOSOverlay: boolean,
  actorId: string | null,
  mapRef: ITouchTapLosMapRef,
): ITouchTapLosHex {
  const touchPress = useMapTouchPress(mapRef);
  const [pin, setPin] = useState<ITapLosPin | null>(null);
  const live =
    pin !== null && showLOSOverlay && pin.actorId === actorId ? pin : null;
  // Drop a stale pin so it cannot come back when the layer is re-enabled
  // or the same unit acts again; `live` already hides it this render.
  useEffect(() => {
    if (pin !== null && live === null) setPin(null);
  }, [live, pin]);
  const onHexClick = useCallback(
    (hex: IHexCoordinate) => {
      // A pin taken with the layer off is never live and the effect
      // above drops it.
      const touch = touchPress.current;
      touchPress.current = false;
      setPin(touch ? { hex, actorId } : null);
    },
    [actorId, touchPress],
  );
  return useMemo(
    () => ({ hex: live?.hex ?? null, onHexClick }),
    [live, onHexClick],
  );
}
