import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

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
      <AppIcon
        name="chevron-down"
        size="inline"
        className="text-text-theme-secondary pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
      />
    </span>
  );
}
