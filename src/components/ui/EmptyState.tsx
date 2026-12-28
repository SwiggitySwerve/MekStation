import React from 'react';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  message?: React.ReactNode;
  /** The button that fills it. */
  action?: React.ReactNode;
  'data-testid'?: string;
}

/** Nothing here yet, or nothing matches. Not for a failure: that is a Notice. */
export function EmptyState({
  icon,
  title,
  message,
  action,
  'data-testid': testId,
}: EmptyStateProps): React.ReactElement {
  return (
    <div
      className="text-text-theme-secondary p-6 text-center"
      data-testid={testId}
    >
      {icon && <div className="mb-2 flex justify-center">{icon}</div>}
      <p className="text-text-theme-primary font-normal">{title}</p>
      {message && <p className="mt-1 text-sm">{message}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
