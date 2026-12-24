/**
 * The frame, section headings and rows the Battle Value breakdown dialogs share.
 */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { BreakdownDialogShell } from './BreakdownDialogShell';

/**
 * A titled modal that closes from its close button or a click outside the
 * panel.
 */
export function BVBreakdownDialogFrame({
  titleId,
  onClose,
  children,
}: {
  titleId: string;
  onClose: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <BreakdownDialogShell
      onClose={onClose}
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-surface-deep/80"
      panelClassName="bg-surface-base border-border-theme-subtle max-h-[80vh] w-[480px] max-w-[90vw] overflow-auto rounded-lg border p-6 shadow-2xl"
      labelledBy={titleId}
    >
      <div className="mb-4 flex items-start justify-between">
        <h2
          id={titleId}
          className="text-text-theme-primary text-xl font-semibold"
        >
          Battle Value Breakdown
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="text-text-theme-secondary hover:text-text-theme-primary"
          aria-label="Close"
        >
          {' '}
          <AppIcon name="close" size="control" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-3 text-sm">{children}</div>
    </BreakdownDialogShell>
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
