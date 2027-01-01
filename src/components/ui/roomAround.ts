export type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/**
 * The part of the page in view round an element, and the bars in it that
 * nothing may cover (`data-menu-avoid`), such as one with the next step.
 */
export function roomAround(element: HTMLElement): {
  readonly view: Box;
  readonly bars: readonly Box[];
} {
  const page = (
    element.closest('main') ?? document.documentElement
  ).getBoundingClientRect();
  return {
    view: {
      left: page.left,
      right: Math.min(window.innerWidth, page.right),
      top: Math.max(0, page.top),
      bottom: Math.min(window.innerHeight, page.bottom),
    },
    bars: Array.from(document.querySelectorAll('[data-menu-avoid]'))
      .filter((bar) => !bar.contains(element))
      .map((bar) => bar.getBoundingClientRect())
      .filter((bar) => bar.bottom > bar.top),
  };
}
