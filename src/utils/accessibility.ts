/**
 * Accessibility utility functions for WCAG 2.1 AA compliance.
 *
 * Screen reader announcements, focus trapping and shared class strings.
 */

/* ========================================================================== */
/*  Screen Reader Announcements                                                */
/* ========================================================================== */

/**
 * Announce a message to screen readers via a live region.
 *
 * Creates a temporary live region element, appends it to the document body,
 * and removes it after the announcement is read.
 *
 * @param message - Text to announce
 * @param priority - 'polite' waits for idle, 'assertive' interrupts
 */
export function announce(
  message: string,
  priority: 'polite' | 'assertive' = 'polite',
): void {
  const announcement = document.createElement('div');
  announcement.setAttribute('role', 'status');
  announcement.setAttribute('aria-live', priority);
  announcement.setAttribute('aria-atomic', 'true');
  announcement.className = 'sr-only';
  announcement.style.cssText =
    'position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0';
  announcement.textContent = message;
  document.body.appendChild(announcement);

  setTimeout(() => {
    if (document.body.contains(announcement)) {
      document.body.removeChild(announcement);
    }
  }, 1000);
}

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
