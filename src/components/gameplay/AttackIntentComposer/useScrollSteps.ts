/**
 * Turn a mouse wheel or trackpad scroll over one compact control into whole
 * steps. The scroll never reaches the page or the map underneath.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { useEffect, useLayoutEffect, useRef } from 'react';

/** A mouse notch reports about 100px. Trackpads send many small deltas. */
const SCROLL_STEP = 50;
const LINE_HEIGHT = 40;

export function useScrollSteps(
  element: () => HTMLElement | null | undefined,
  enabled: boolean,
  onStep: (direction: 1 | -1) => void,
): void {
  const find = useRef(element);
  const step = useRef(onStep);
  useLayoutEffect(() => {
    find.current = element;
    step.current = onStep;
  });
  useEffect(() => {
    const host = enabled ? find.current() : null;
    if (!host) return;
    let travel = 0;
    // React registers wheel listeners as passive. Only a native listener
    // can stop the same notch from also scrolling the page.
    const onWheel = (event: WheelEvent) => {
      // Leave browser zoom and pinch gestures alone.
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      event.stopPropagation();
      travel += event.deltaY * (event.deltaMode === 1 ? LINE_HEIGHT : 1);
      if (Math.abs(travel) < SCROLL_STEP) return;
      const direction = travel > 0 ? 1 : -1;
      travel = 0;
      step.current(direction);
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, [enabled]);
}
