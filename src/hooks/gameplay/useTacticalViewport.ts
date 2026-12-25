/**
 * useTacticalViewport
 *
 * Returns the active breakpoint for the tactical command shell.
 *
 * Breakpoint detection is derived from the canonical layout breakpoints in
 * `packages/engine/src/constants/layout.ts`. The `constrained-height` variant takes priority
 * over width-based breakpoints when the viewport height falls below
 * `TACTICAL_MIN_HEIGHT_PX` (600 px).
 */

import { useEffect, useState } from 'react';

import type { TacticalBreakpoint } from '@/types/gameplay/TacticalViewportInterfaces';

import { BREAKPOINTS } from '@/constants/layout';
import { TACTICAL_MIN_HEIGHT_PX } from '@/types/gameplay/TacticalViewportInterfaces';

// ---------------------------------------------------------------------------
// Resize debounce
// ---------------------------------------------------------------------------

/** Debounce delay for resize listener — mirrors useDeviceType.ts pattern. */
const RESIZE_DEBOUNCE_MS = 150;

// ---------------------------------------------------------------------------
// Breakpoint resolution helpers
// ---------------------------------------------------------------------------

/**
 * Resolve the `TacticalBreakpoint` from the current viewport dimensions.
 *
 * `constrained-height` is evaluated first so a narrow-height desktop still
 * gets the compact chrome treatment even if the width is ≥ 1280 px.
 */
function resolveBreakpoint(width: number, height: number): TacticalBreakpoint {
  // Height constraint overrides width classification.
  if (height < TACTICAL_MIN_HEIGHT_PX) {
    return 'constrained-height';
  }

  // Width-based tiers — thresholds from packages/engine/src/constants/layout.ts BREAKPOINTS.
  if (width < BREAKPOINTS.MD) {
    return 'phone'; // < 768 px
  }
  if (width < BREAKPOINTS.LG) {
    return 'tablet'; // 768–1023 px
  }
  if (width < BREAKPOINTS.XL) {
    return 'laptop'; // 1024–1279 px
  }
  if (width < BREAKPOINTS.XXL) {
    return 'desktop'; // 1280–1535 px
  }
  return 'ultrawide'; // >= 1536 px
}

/** The breakpoint of the current window; desktop during server rendering. */
function currentBreakpoint(): TacticalBreakpoint {
  if (typeof window === 'undefined') return 'desktop';
  return resolveBreakpoint(window.innerWidth, window.innerHeight);
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Returns the active tactical HUD breakpoint.
 *
 * It updates on every debounced `resize` event, so consumers can adapt their
 * rendering without running independent media queries.
 */
export function useTacticalViewport(): {
  readonly breakpoint: TacticalBreakpoint;
} {
  const [breakpoint, setBreakpoint] =
    useState<TacticalBreakpoint>(currentBreakpoint);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Trigger an immediate measurement to replace the lazy-init value.
    setBreakpoint(currentBreakpoint());

    let timeoutId: ReturnType<typeof setTimeout>;
    const handleResize = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        setBreakpoint(currentBreakpoint());
      }, RESIZE_DEBOUNCE_MS);
    };

    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(timeoutId);
    };
  }, []);

  return { breakpoint };
}
