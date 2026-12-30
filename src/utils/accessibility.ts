/** CSS selector for all natively focusable elements. */
const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, details > summary:first-of-type:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

/**
 * Trap keyboard focus within an element (e.g., modal/dialog).
 *
 * Wraps Tab navigation so that focus cycles between the first and last
 * focusable elements inside the container.
 *
 * @param element - Container to trap focus within
 * @returns Cleanup function to remove the event listener
 */
export function trapFocus(element: HTMLElement): () => void {
  // Visibility is checked by attributes: `offsetParent` is null for every
  // `position: fixed` element (modals) and always null in jsdom.
  const getFocusableElements = (): HTMLElement[] =>
    Array.from(
      element.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter(
      (el) =>
        !el.hasAttribute('disabled') &&
        !el.hidden &&
        el.getAttribute('aria-hidden') !== 'true',
    );

  const handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Tab') return;

    const focusable = getFocusableElements();
    if (focusable.length === 0) return;

    const firstElement = focusable[0];
    const lastElement = focusable[focusable.length - 1];

    if (e.shiftKey && document.activeElement === firstElement) {
      e.preventDefault();
      lastElement.focus();
    } else if (!e.shiftKey && document.activeElement === lastElement) {
      e.preventDefault();
      firstElement.focus();
    }
  };

  element.addEventListener('keydown', handleKeyDown);
  return () => element.removeEventListener('keydown', handleKeyDown);
}

/* ========================================================================== */
/*  Tailwind Class Helpers                                                     */
/* ========================================================================== */

/**
 * Inset focus ring classes (for elements where offset would break layout).
 */
export const FOCUS_RING_INSET_CLASSES =
  'focus:outline-none focus:ring-2 focus:ring-accent focus:ring-inset';

/**
 * Screen-reader-only utility class string.
 * Visually hides content while keeping it accessible to assistive technology.
 */
export const SR_ONLY_CLASSES =
  'absolute w-px h-px p-0 -m-px overflow-hidden whitespace-nowrap border-0';
