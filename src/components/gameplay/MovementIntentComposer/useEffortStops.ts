/**
 * Input for the compact effort stops: a drag across the round mode
 * buttons previews the stop nearest the pointer and picks it on release
 * (reversible until then; a cancelled drag picks nothing), and the arrow,
 * Home and End keys move between stops, picking each. Taps stay the buttons'
 * own clicks. Nothing here locks in or picks without a player action.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import type React from 'react';

import { useRef, useState } from 'react';

import type { MovementType } from '@/types/gameplay';

/** Pointer travel (px) before a press becomes a drag instead of a tap. */
const DRAG_THRESHOLD_PX = 4;
/** A drag's trailing click arrives right after release; later clicks count. */
const SWALLOW_CLICK_MS = 400;

const STOP_SELECTOR = '[data-budget-mode]';

const NEXT_KEYS = new Set(['ArrowRight', 'ArrowUp']);
const PREVIOUS_KEYS = new Set(['ArrowLeft', 'ArrowDown']);

interface IEffortDrag {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  moved: boolean;
}

export interface IEffortTrackProps {
  readonly onPointerDown: React.PointerEventHandler<HTMLElement>;
  readonly onPointerMove: React.PointerEventHandler<HTMLElement>;
  readonly onPointerUp: React.PointerEventHandler<HTMLElement>;
  readonly onPointerCancel: React.PointerEventHandler<HTMLElement>;
  readonly onLostPointerCapture: React.PointerEventHandler<HTMLElement>;
  readonly onClickCapture: React.MouseEventHandler<HTMLElement>;
  readonly onKeyDown: React.KeyboardEventHandler<HTMLElement>;
}

function stopElements(track: HTMLElement): HTMLElement[] {
  return Array.from(track.querySelectorAll<HTMLElement>(STOP_SELECTOR));
}

export function useEffortStops({
  modes,
  pendingMode,
  onPickMode,
}: {
  /** The legal modes, in the order their stops are rendered. */
  readonly modes: readonly MovementType[];
  readonly pendingMode: MovementType | null;
  readonly onPickMode: (mode: MovementType) => void;
}): {
  readonly preview: MovementType | null;
  readonly trackProps: IEffortTrackProps;
} {
  const [preview, setPreview] = useState<MovementType | null>(null);
  const drag = useRef<IEffortDrag | null>(null);
  const releasedAt = useRef<number | null>(null);

  const modeOf = (stop: HTMLElement | undefined): MovementType | null =>
    modes.find((mode) => mode === stop?.dataset.budgetMode) ?? null;

  /** The stop whose centre is nearest the pointer; ends clamp naturally. */
  const stopAt = (
    track: HTMLElement,
    clientX: number,
    clientY: number,
  ): MovementType | null => {
    let nearest: HTMLElement | undefined;
    let distance = Infinity;
    for (const stop of stopElements(track)) {
      const rect = stop.getBoundingClientRect();
      const gap = Math.hypot(
        clientX - (rect.left + rect.right) / 2,
        clientY - (rect.top + rect.bottom) / 2,
      );
      if (gap < distance) {
        distance = gap;
        nearest = stop;
      }
    }
    return modeOf(nearest);
  };

  const cancel = (): void => {
    if (!drag.current) return;
    drag.current = null;
    setPreview(null);
  };

  const trackProps: IEffortTrackProps = {
    onPointerDown: (event) => {
      if (event.button !== 0 || drag.current) return;
      const target = event.target as Element;
      // Other buttons in the track (an inline Lock In) keep their own press.
      if (target.closest('button') && !target.closest(STOP_SELECTOR)) return;
      if (!target.closest(STOP_SELECTOR) && modes.length === 0) return;
      releasedAt.current = null;
      drag.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
      };
      try {
        // Browsers dispatch a mouse click to the element holding capture
        // at pointerup. Capture on the stop so a short press still clicks
        // that button. Drag events bubble to the track from either owner.
        const owner = target.closest(STOP_SELECTOR) ?? event.currentTarget;
        owner.setPointerCapture?.(event.pointerId);
      } catch {
        // Synthetic or already-released pointers cannot be captured.
      }
    },
    onPointerMove: (event) => {
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      if (
        !current.moved &&
        Math.hypot(
          event.clientX - current.startX,
          event.clientY - current.startY,
        ) <= DRAG_THRESHOLD_PX
      )
        return;
      current.moved = true;
      const mode = stopAt(event.currentTarget, event.clientX, event.clientY);
      setPreview((previous) => (previous === mode ? previous : mode));
    },
    onPointerUp: (event) => {
      const current = drag.current;
      if (!current || current.pointerId !== event.pointerId) return;
      drag.current = null;
      if (!current.moved) return;
      releasedAt.current = performance.now();
      setPreview(null);
      const mode = stopAt(event.currentTarget, event.clientX, event.clientY);
      if (mode !== null && mode !== pendingMode) onPickMode(mode);
    },
    onPointerCancel: cancel,
    onLostPointerCapture: (event) => {
      if (drag.current?.pointerId === event.pointerId) cancel();
    },
    onClickCapture: (event) => {
      const released = releasedAt.current;
      if (released === null) return;
      releasedAt.current = null;
      if (performance.now() - released > SWALLOW_CLICK_MS) return;
      // The drag already picked; its trailing click must not pick again.
      event.preventDefault();
      event.stopPropagation();
    },
    onKeyDown: (event) => {
      const stop = (event.target as Element).closest<HTMLElement>(
        STOP_SELECTOR,
      );
      if (!stop) return;
      const stops = stopElements(event.currentTarget);
      const index = stops.indexOf(stop);
      if (index < 0) return;
      let next: number;
      if (NEXT_KEYS.has(event.key))
        next = Math.min(index + 1, stops.length - 1);
      else if (PREVIOUS_KEYS.has(event.key)) next = Math.max(index - 1, 0);
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = stops.length - 1;
      else return;
      event.preventDefault();
      event.stopPropagation();
      if (next === index) return;
      const mode = modeOf(stops[next]);
      stops[next].focus();
      if (mode !== null && mode !== pendingMode) onPickMode(mode);
    },
  };

  return { preview, trackProps };
}
