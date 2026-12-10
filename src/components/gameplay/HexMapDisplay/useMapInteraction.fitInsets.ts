/** A rectangle in px, relative to the map viewport's top-left corner. */
export interface ViewportFrame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Marks a map overlay the default camera frames the units clear of (the
 * control row, the shortcut hint). The fit measures marked elements when
 * it runs, so their size and corner follow the layout at every breakpoint.
 */
const FIT_INSET_ATTRIBUTE = 'data-map-fit-inset';

/**
 * The part of a `width` x `height` viewport the map's overlays leave
 * clear. Each overlay that reaches into the viewport is cut off with a
 * strip along one edge, the edge whose strip costs the least area (a
 * full-width row hugs the top or bottom, a column the left or right).
 * Null when the strips leave no area.
 */
export function insetFitViewport(
  viewport: { readonly width: number; readonly height: number },
  overlays: readonly ViewportFrame[],
): ViewportFrame | null {
  const { width, height } = viewport;
  let top = 0;
  let bottom = 0;
  let left = 0;
  let right = 0;
  for (const o of overlays) {
    const reaches =
      o.width > 0 &&
      o.height > 0 &&
      o.x < width &&
      o.x + o.width > 0 &&
      o.y < height &&
      o.y + o.height > 0;
    if (!reaches) continue;
    const strips = [
      { edge: 'top', area: (o.y + o.height) * width },
      { edge: 'bottom', area: (height - o.y) * width },
      { edge: 'left', area: (o.x + o.width) * height },
      { edge: 'right', area: (width - o.x) * height },
    ] as const;
    // On equal areas the earlier edge wins: top, bottom, left, right.
    const cheapest = strips.reduce((a, b) => (b.area < a.area ? b : a));
    if (cheapest.edge === 'top') top = Math.max(top, o.y + o.height);
    else if (cheapest.edge === 'bottom')
      bottom = Math.max(bottom, height - o.y);
    else if (cheapest.edge === 'left') left = Math.max(left, o.x + o.width);
    else right = Math.max(right, width - o.x);
  }
  const frame = {
    x: left,
    y: top,
    width: width - left - right,
    height: height - top - bottom,
  };
  return frame.width > 0 && frame.height > 0 ? frame : null;
}

/**
 * The marked overlays inside `root`, as rects relative to the viewport's
 * client rect.
 */
export function measureFitInsets(
  root: ParentNode | null | undefined,
  viewport: { readonly left: number; readonly top: number },
): ViewportFrame[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll(`[${FIT_INSET_ATTRIBUTE}]`)).map(
    (el) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.left - viewport.left,
        y: r.top - viewport.top,
        width: r.width,
        height: r.height,
      };
    },
  );
}
