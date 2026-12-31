/**
 * Which rows of the sandbox panel stand in its group of lost units. The group is
 * settled when the panel opens and when a unit is lost, so a unit brought back
 * keeps its row, and never while a press is held on the panel: a row must not
 * move from under the finger.
 */
import { useEffect, useRef, useState } from 'react';

import type { ISandboxPlace } from '@/lib/sandbox/useSandboxUnits';

export function useLostFirst(places: readonly ISandboxPlace[]): {
  readonly grouped: ReadonlySet<string>;
  /** No press is held: the group is as the battle is. */
  readonly settled: boolean;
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
    grouped: top.current,
    settled: !held.current,
    onPointerDown: () => {
      held.current = true;
    },
  };
}
