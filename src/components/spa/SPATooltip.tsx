/**
 * SPATooltip — wraps an SPA badge to expose the canonical description and
 * source rulebook on hover/focus.
 *
 * Implementation notes:
 *   - No external tooltip library — a plain `role="tooltip"` div is shown
 *     via local state on `mouseenter`/`focusin` and hidden on the matching
 *     leave/blur events. Keeps the dependency surface flat and lets the
 *     same chrome render on the gameplay map (where a heavier popper
 *     library would trip on the canvas overlay layout).
 *   - The tooltip is positioned via absolute CSS in the trigger's relative
 *     wrapper. We bias up + center; consumers concerned about clipping can
 *     wrap in a `relative` container with sufficient room above. For most
 *     use sites (pilot mech card, pilot detail page) the badges live in a
 *     scrollable list with comfortable overhead.
 *   - `aria-describedby` ties the trigger to the tooltip so screen readers
 *     announce the description when focus lands on the badge.
 */

import React, { useId, useState } from 'react';

interface SPATooltipProps {
  /** The trigger node (typically `<SPABadge>`). */
  children: React.ReactElement<{ 'aria-describedby'?: string }>;
  /** Tooltip body — usually the SPA description + source line. */
  content: React.ReactNode;
}

/**
 * Render `children` with a hover/focus tooltip overlay. Visibility is
 * controlled via the four pointer/focus events so keyboard users get the
 * same affordance.
 */
export function SPATooltip({
  children,
  content,
}: SPATooltipProps): React.ReactElement {
  const tooltipId = useId();
  const [visible, setVisible] = useState(false);

  // Screen readers announce the tooltip when the trigger gains focus.
  const child = React.cloneElement(children, {
    'aria-describedby': visible ? tooltipId : undefined,
  });

  return (
    <span
      className="relative inline-block"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {child}
      {visible && (
        <span
          role="tooltip"
          id={tooltipId}
          className="border-border-theme-subtle bg-surface-deep text-text-theme-primary pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg border p-3 text-xs shadow-lg"
        >
          {content}
        </span>
      )}
    </span>
  );
}
