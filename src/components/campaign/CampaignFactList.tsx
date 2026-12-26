import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

/** Named values under each other, for what no icon says clearly. */
export function CampaignFactList({
  facts,
  className = '',
  'data-testid': testId,
}: {
  readonly facts: readonly {
    readonly label: string;
    readonly icon?: AppIconName;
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
      {facts.map(({ label, icon, value }) => (
        <div key={label} className="flex items-start justify-between gap-3">
          <dt className="text-text-theme-secondary flex items-center gap-1.5 whitespace-nowrap">
            {icon && <AppIcon name={icon} size="inline" className="shrink-0" />}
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
