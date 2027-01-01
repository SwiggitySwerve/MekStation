import React from 'react';

/** The main number of a dashboard card under the words that say what it is. */
export function CampaignDashboardFigure({
  label,
  children,
  'data-testid': testId,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
  /** On the number alone. */
  readonly 'data-testid'?: string;
}): React.ReactElement {
  return (
    <dl>
      <dt className="text-text-theme-secondary text-sm">{label}</dt>
      <dd
        data-testid={testId}
        className="text-text-theme-primary text-card tabular-nums"
      >
        {children}
      </dd>
    </dl>
  );
}
