import Link from 'next/link';
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

/** A blue link with an arrow, from a dashboard card to the page with the rest. */
export function CampaignDashboardLink({
  href,
  children,
  'data-testid': testId,
}: {
  readonly href: string;
  readonly children: React.ReactNode;
  readonly 'data-testid'?: string;
}): React.ReactElement {
  return (
    <Link
      prefetch={false}
      href={href}
      data-testid={testId}
      className="inline-flex items-center gap-1 text-sm text-sky-400 hover:text-sky-200 pointer-coarse:min-h-11"
    >
      {children}
      <AppIcon name="arrow-right" size="inline" />
    </Link>
  );
}
