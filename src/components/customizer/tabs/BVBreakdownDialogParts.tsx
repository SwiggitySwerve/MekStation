/**
 * The frame, section headings and rows the Battle Value breakdown dialogs share.
 */

import React from 'react';

import { Dialog } from '@/components/ui/Dialog';

/** The dialog of a breakdown; it is mounted only while it is open. */
export function BVBreakdownDialogFrame({
  onClose,
  children,
}: {
  onClose: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <Dialog isOpen onClose={onClose} title="Battle Value Breakdown">
      <div className="space-y-3 text-sm">{children}</div>
    </Dialog>
  );
}

/** A small uppercase heading above a group of rows. */
export function BreakdownSectionTitle({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="text-text-theme-secondary text-xs font-semibold tracking-wide uppercase">
      {children}
    </div>
  );
}

/** A horizontal rule between two groups of rows. */
export function BreakdownDivider(): React.ReactElement {
  return <div className="border-border-theme-subtle my-3 border-t" />;
}

/** A label, with an optional note in brackets, and its value at the right. */
export function BreakdownRow({
  label,
  value,
  sub,
  highlight,
}: {
  label: string;
  value: number | string;
  sub?: string;
  highlight?: boolean;
}): React.ReactElement {
  return (
    <div
      className={`flex items-baseline justify-between gap-3 ${highlight ? 'text-text-theme-primary font-semibold' : 'text-text-theme-secondary'}`}
    >
      <span className="min-w-0">
        {label}
        {sub && (
          <span className="text-text-theme-secondary ml-2 text-xs">
            ({sub})
          </span>
        )}
      </span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}
