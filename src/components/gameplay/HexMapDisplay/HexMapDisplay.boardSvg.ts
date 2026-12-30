/** How the board's svg element sits in the map and pauses when covered. */
import React from 'react';

// The board svg sits over the in-flow sizer svg; with overscan it is
// `margin` px larger than the measured viewport on every side, so its
// focus outline would sit in the clipped overscan. BOARD_FOCUS_RING_CLASS:
// keyboard focus (:focus-visible) draws the ring just inside the visible
// edge (via `--map-overscan`); mouse focus draws none, as before overscan
// (Chrome paints it on any :focus, and parked in the overscan it would
// slide into view with the layer mid-drag).
export function boardSvgStyle(
  margin: number,
  size: { readonly width: number; readonly height: number } | null,
): React.CSSProperties {
  if (margin <= 0 || !size) {
    return { position: 'absolute', left: 0, top: 0 };
  }
  return {
    position: 'absolute',
    left: -margin,
    top: -margin,
    width: size.width + 2 * margin,
    height: size.height + 2 * margin,
    '--map-overscan': `${margin}px`,
  } as React.CSSProperties;
}

/**
 * The board's svg. It is there from the first commit, empty until the default
 * camera has been fitted (`framed`), so the hexes are drawn once, at the
 * heading that fit picks.
 */
export function BoardSvg({
  framed,
  children,
  ...svg
}: React.ComponentProps<'svg'> & {
  readonly framed?: boolean;
}): React.ReactElement {
  return React.createElement('svg', svg, framed && children);
}

export const BOARD_FOCUS_RING_CLASS =
  'not-focus-visible:outline-none focus-visible:outline-offset-[calc(-2px_-_var(--map-overscan,0px))]';

/**
 * Pause the board's SMIL animations (target pulse, effects) while another
 * board replaces it on screen. jsdom has no SMIL, hence the feature check.
 */
export function usePausedSvgAnimations(
  svgRef: React.RefObject<SVGSVGElement | null>,
  paused: boolean,
): void {
  React.useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof svg.pauseAnimations !== 'function') return;
    if (paused) svg.pauseAnimations();
    else svg.unpauseAnimations();
  }, [svgRef, paused]);
}
