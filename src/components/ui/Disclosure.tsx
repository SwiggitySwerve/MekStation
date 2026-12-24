import React from 'react';

import { AppIcon } from './AppIcon';

interface DisclosureProps {
  title: React.ReactNode;
  children: React.ReactNode;
  /** Only when the page itself opens or closes it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  'data-testid'?: string;
}

/** A line that opens to show more. The browser keeps the open state. */
export function Disclosure({
  title,
  children,
  open,
  onOpenChange,
  className = 'border-border-theme-subtle rounded border',
  'data-testid': testId,
}: DisclosureProps): React.ReactElement {
  return (
    <details
      open={open}
      onToggle={
        onOpenChange && ((event) => onOpenChange(event.currentTarget.open))
      }
      className={`group/disclosure ${className}`}
      data-testid={testId}
    >
      <summary className="text-text-theme-secondary hover:text-text-theme-primary focus-visible:ring-accent flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 rounded px-3 py-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        {title}
        <AppIcon
          name="chevron-down"
          size="inline"
          className="transition-transform group-open/disclosure:rotate-180"
        />
      </summary>
      <div className="px-3 pt-1 pb-3">{children}</div>
    </details>
  );
}
