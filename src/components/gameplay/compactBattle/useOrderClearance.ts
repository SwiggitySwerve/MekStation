import { useCallback, type RefCallback } from 'react';

import { useBattleSurface } from './BattleSurface';

/**
 * Orders wrap, share icon rows and expand for confirmation. Reserve their
 * rendered height for the targets without restyling the map.
 * Either neighbour can mount after the orders, including on a layer change.
 */
export function useOrderClearance(): RefCallback<HTMLDivElement> {
  const systems = useBattleSurface()?.systems;
  return useCallback(
    (node) => {
      if (!node || !systems) return;
      const measure = () => {
        const height = systems.getBoundingClientRect().height;
        const gap = height
          ? parseFloat(getComputedStyle(systems).marginBottom) || 0
          : 0;
        node.style.setProperty('--systems-space', `${height + gap}px`);
      };
      measure();
      const observer =
        typeof ResizeObserver === 'undefined'
          ? null
          : new ResizeObserver(measure);
      observer?.observe(systems);
      return () => {
        observer?.disconnect();
        node.style.removeProperty('--systems-space');
      };
    },
    [systems],
  );
}
