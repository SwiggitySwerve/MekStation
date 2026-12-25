/**
 * Accessibility utility functions for WCAG 2.1 AA compliance.
 *
 * Focus trapping and shared class strings.
 */

/* ========================================================================== */
/*  Focus Management                                                           */
/* ========================================================================== */

/** CSS selector for all natively focusable elements. */
const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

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
  // Visibility is decided WITHOUT `offsetParent`, which this filter used
  // until it acquired its first production caller and the check turned
  // out to be wrong twice over. `offsetParent` is null for any
  // `position: fixed` element - which is essentially every modal, the one
  // thing a focus trap exists for - so the filter emptied itself and the
  // trap silently did nothing in a real browser. It is also a layout
  // property, and jsdom performs no layout, so it is null for EVERY
  // element under test: any component test asserting the trap would have
  // passed vacuously. The attribute checks below mean the same thing for
  // the hidden elements actually worth skipping, and mean it in both
  // environments.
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
