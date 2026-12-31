/**
 * The order of the sandbox panel's rows: lost units above the others. It is
 * settled when the panel opens and when a unit is lost, so a unit brought back
 * keeps its row, and never while a press is held on the panel: a row must not
 * move from under the finger.
 */
import { useEffect, useRef, useState } from 'react';

import type { ISandboxPlace } from '@/lib/sandbox/useSandboxUnits';

export function useLostFirst(places: readonly ISandboxPlace[]): {
  readonly sorted: readonly ISandboxPlace[];
  readonly onPointerDown: () => void;
} {
  const lost = places.filter(({ state }) => state).map(({ slot }) => slot);
  const held = useRef(false);
  const seen = useRef(new Set<string>());
  const top = useRef(new Set<string>());
  const [, released] = useState(0);
  if (!held.current) {
    if (lost.some((slot) => !seen.current.has(slot)))
      top.current = new Set(lost);
    seen.current = new Set(lost);
  }
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    // After the click of this press has found its button.
    const release = (): void => {
      if (!held.current) return;
      timer = setTimeout(() => {
        held.current = false;
        released((count) => count + 1);
      });
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, []);
  return {
    sorted: [...places].sort(
      (a, b) =>
        Number(top.current.has(b.slot)) - Number(top.current.has(a.slot)),
    ),
    onPointerDown: () => {
      held.current = true;
    },
  };
}
