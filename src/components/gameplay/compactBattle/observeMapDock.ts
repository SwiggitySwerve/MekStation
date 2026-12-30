import { orbitMapBounds } from '../overlays/orbitMapBounds';

/** A hidden SVG group still has a layout box. */
export function visibleMapRects(nodes: Iterable<Element | null>): DOMRect[] {
  const rects: DOMRect[] = [];
  for (const node of nodes) {
    if (!node || node.checkVisibility?.({ visibilityProperty: true }) === false)
      continue;
    const rect = node.getBoundingClientRect();
    if (rect.width && rect.height) rects.push(rect);
  }
  return rects;
}

export function mapUnitPieces(
  board: Element,
  units: readonly (string | null | undefined)[],
): SVGGraphicsElement[] {
  return [
    ...board.querySelectorAll<SVGGraphicsElement>('[data-token-map-position]'),
  ].filter(({ dataset }) =>
    units.some((id) => id && dataset.testid === 'unit-token-' + id),
  );
}

/** Measure only the visible pieces and marks on this board. A panel may
 * change edges as the camera turns or zooms, without moving the map. */
export function observeMapDock(
  board: Element,
  panel: HTMLElement,
  units: readonly (string | null | undefined)[],
  marks: readonly (Element | null)[],
  place: (
    keep: readonly DOMRect[],
    otherFigures: readonly DOMRect[],
    orbitFrame: boolean,
  ) => void,
  sections: readonly (Element | null)[] = [],
): () => void {
  const pieces = mapUnitPieces(board, units);
  const orbit = board.querySelector('[data-testid="battle-view-3d"]');
  const measure = (orbitFrame = false) => {
    const keep = visibleMapRects([...pieces, ...marks]);
    const others: DOMRect[] = [];
    if (orbit?.isConnected) {
      const origin = orbit.getBoundingClientRect();
      for (const tag of orbit.querySelectorAll<
        SVGSVGElement | HTMLCanvasElement
      >('svg[data-unit-id], canvas')) {
        const r = orbitMapBounds.get(tag);
        if (!r) continue;
        const list =
          !tag.dataset.unitId || units.includes(tag.dataset.unitId)
            ? keep
            : others;
        list.push(
          new DOMRect(origin.left + r.x, origin.top + r.y, r.width, r.height),
        );
      }
    }
    place(keep, others, orbitFrame);
  };
  measure();
  const sizes =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => measure());
  sizes?.observe(panel);
  sizes?.observe(board);
  const camera = pieces[0]?.ownerSVGElement;
  const view = new MutationObserver((records) => {
    if (!panel.isConnected || panel.hidden) return;
    const live = records.filter(
      ({ target, attributeName }) =>
        target.isConnected &&
        (target === camera ||
          target === orbit ||
          (target instanceof HTMLElement &&
            panel.contains(target) &&
            (attributeName === 'hidden' || !target.hidden))),
    );
    if (live.length) measure(live.every(({ target }) => target === orbit));
  });
  if (camera) view.observe(camera, { attributeFilter: ['viewBox'] });
  if (orbit) view.observe(orbit, { attributeFilter: ['data-frame-count'] });
  // A tab or list switch can leave the outer height unchanged under a cap.
  for (const section of sections) {
    if (section)
      view.observe(section, {
        attributeFilter: ['hidden', 'data-armor-overview', 'data-full-names'],
      });
  }
  return () => {
    sizes?.disconnect();
    view.disconnect();
  };
}
