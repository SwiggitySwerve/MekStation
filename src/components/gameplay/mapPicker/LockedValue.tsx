import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

/** A value somebody else fixed: the text in place of its control. */
export function LockedValue({
  label,
  by,
  children,
}: {
  readonly label: string;
  /** Who, as a sentence goes on: "the host". */
  readonly by: string;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <dl>
      <dt className="text-text-theme-secondary mb-1 text-sm">{label}</dt>
      <dd className="text-text-theme-primary flex min-h-8 items-center gap-2 text-sm pointer-coarse:min-h-11">
        <AppIcon
          name="lock"
          size="inline"
          className="text-text-theme-secondary shrink-0"
        />
        {/* In a narrow field who set it goes under the value. */}
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span>{children}</span>
          <span className="text-text-theme-secondary text-xs">{`Set by ${by}`}</span>
        </span>
      </dd>
    </dl>
  );
}
