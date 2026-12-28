import React from 'react';

import { AppIcon } from './AppIcon';

interface DisclosureProps {
  title: React.ReactNode;
  children: React.ReactNode;
  /** Only when the page itself opens or closes it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * `line` for a part of a box, `box` when it stands by itself. Without it: a
   * line, or what `className` draws.
   */
  frame?: 'line' | 'box';
  className?: string;
  'data-testid'?: string;
}

/** A line that opens to show more. The browser keeps the open state. */
export function Disclosure({
  title,
  children,
  open,
  onOpenChange,
  frame,
  className,
  'data-testid': testId,
}: DisclosureProps): React.ReactElement {
  const line = frame === 'line' || (!frame && className === undefined);
  const side = line ? '' : 'px-3';
  return (
    <details
      open={open}
      onToggle={
        onOpenChange && ((event) => onOpenChange(event.currentTarget.open))
      }
      className={`${line ? 'border-edge-box border-t' : frame === 'box' ? 'border-edge-box rounded-control border' : ''} ${className ?? ''}`}
      data-testid={testId}
    >
      <summary
        className={`text-text-theme-secondary hover:text-text-theme-primary focus-visible:ring-accent rounded-control flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 py-1 text-sm font-normal transition-colors focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden ${side}`}
      >
        {title}
        <AppIcon
          name="chevron-down"
          size="inline"
          className="transition-transform [[open]>summary>&]:rotate-180"
        />
      </summary>
      <div className={`pt-1 pb-3 ${side}`}>{children}</div>
    </details>
  );
}
