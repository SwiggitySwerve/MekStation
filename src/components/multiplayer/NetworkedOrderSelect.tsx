// @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
import React from 'react';

// The global select rule paints a background caret; `bg-none` clears it so
// only the positioned caret below shows, inside the reserved right padding.
const orderSelectField =
  'min-h-11 appearance-none rounded-md border border-border-theme bg-surface-raised bg-none pl-2 pr-7 text-sm text-text-theme-primary focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:text-text-theme-secondary';

/** A hosted order picker with a single caret and a 44px touch target. */
export function OrderSelect({
  className = '',
  wrapperClassName = 'shrink-0',
  caption,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  readonly wrapperClassName?: string;
  /** Short visible caption. The native field keeps its full accessible name. */
  readonly caption?: string;
}): React.ReactElement {
  return (
    <span className={`relative inline-flex ${wrapperClassName}`}>
      {caption && (
        <span
          className="pointer-events-none absolute top-1 left-2.5 z-1 text-[10px] leading-3 font-medium"
          aria-hidden="true"
        >
          {caption}
        </span>
      )}
      <select
        className={`${orderSelectField} ${caption ? 'pt-3' : ''} ${className}`}
        {...props}
      >
        {children}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        className="text-text-theme-secondary pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2"
      >
        <path
          d="M2 4l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
    </span>
  );
}
