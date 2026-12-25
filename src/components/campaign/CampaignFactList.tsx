import React from 'react';

/** Named values under each other, for what no icon says clearly. */
export function CampaignFactList({
  facts,
  className = '',
  'data-testid': testId,
}: {
  readonly facts: readonly {
    readonly label: string;
    readonly value: React.ReactNode;
  }[];
  /** Column classes, where there is room for two. */
  readonly className?: string;
  readonly 'data-testid'?: string;
}): React.ReactElement {
  return (
    <dl
      className={`grid gap-x-6 gap-y-1 text-[13px] ${className}`}
      data-testid={testId}
    >
      {facts.map(({ label, value }) => (
        <div key={label} className="flex justify-between gap-3">
          <dt className="text-text-theme-secondary whitespace-nowrap">
            {label}
          </dt>
          <dd className="text-text-theme-primary min-w-0 text-right">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
