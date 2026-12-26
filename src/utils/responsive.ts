import { useState, useEffect } from 'react';

import { BREAKPOINTS as LAYOUT_BREAKPOINTS } from '@/constants/layout';

/**
 * Tailwind-keyed breakpoints derived from the canonical layout constants.
 * @see packages/engine/src/constants/layout.ts
 */
export const BREAKPOINTS = {
  sm: LAYOUT_BREAKPOINTS.SM,
  md: LAYOUT_BREAKPOINTS.MD,
  lg: LAYOUT_BREAKPOINTS.LG,
  xl: LAYOUT_BREAKPOINTS.XL,
  '2xl': LAYOUT_BREAKPOINTS.XXL,
} as const;

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const media = window.matchMedia(query);
    setMatches(media.matches);

    const listener = (event: MediaQueryListEvent) => {
      setMatches(event.matches);
    };

    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [query]);

  return matches;
}
