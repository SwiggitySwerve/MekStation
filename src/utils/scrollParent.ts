/** Nearest ancestor that scrolls vertically, or null when the page scrolls. */
export function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (
    let parent = element.parentElement;
    parent;
    parent = parent.parentElement
  ) {
    const { overflowY } = getComputedStyle(parent);
    if (overflowY === 'auto' || overflowY === 'scroll') return parent;
  }
  return null;
}

/**
 * Brings a view that just opened to the top of the scroller that holds it:
 * the nearest scrolling ancestor (Layout's <main>), else the page. A new
 * view otherwise inherits the scroll offset of the screen it replaced.
 */
export function scrollArrivalToTop(element: HTMLElement): void {
  const scroller = scrollParentOf(element) ?? document.scrollingElement;
  if (scroller) scroller.scrollTop = 0;
}
