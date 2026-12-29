/** Measure only the visible pieces and marks on this board. A panel may
 * change edges as the camera turns or zooms, without moving the map. */
export function observeMapDock(
  board: Element,
  panel: HTMLElement,
  units: readonly (string | null | undefined)[],
  marks: readonly (Element | null)[],
  place: (keep: readonly DOMRect[]) => void,
): () => void {
  const pieces = [
    ...board.querySelectorAll<SVGGraphicsElement>('[data-token-map-position]'),
  ].filter(({ dataset }) =>
    units.some((id) => id && dataset.testid === 'unit-token-' + id),
  );
  const measure = () =>
    place(
      [...pieces, ...marks]
        .flatMap((node) => (node ? [node.getBoundingClientRect()] : []))
        .filter((box) => box.width && box.height),
    );
  measure();
  const sizes =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
  sizes?.observe(panel);
  sizes?.observe(board);
  const camera = pieces[0]?.ownerSVGElement;
  const view = new MutationObserver(measure);
  if (camera) view.observe(camera, { attributeFilter: ['viewBox'] });
  return () => {
    sizes?.disconnect();
    view.disconnect();
  };
}
