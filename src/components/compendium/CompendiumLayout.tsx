import React from 'react';

import { PageLayout, type BreadcrumbItem } from '@/components/ui';

interface CompendiumLayoutProps {
  title: string;
  subtitle?: string;
  /** The trail below Compendium; the last item is this page. None on the hub. */
  breadcrumbs?: BreadcrumbItem[];
  children: React.ReactNode;
  /** The search or button of the page, on the right of the title. */
  headerActions?: React.ReactNode;
  maxWidth?: 'default' | 'wide' | 'full';
}

const widths = { default: 'narrow', wide: 'default', full: 'full' } as const;

/** A page of the compendium: the shared page frame with the trail back to the hub. */
export function CompendiumLayout({
  breadcrumbs = [],
  headerActions,
  maxWidth = 'default',
  ...page
}: CompendiumLayoutProps): React.ReactElement {
  return (
    <PageLayout
      {...page}
      gradient
      maxWidth={widths[maxWidth]}
      headerContent={headerActions}
      breadcrumbs={
        breadcrumbs.length
          ? [{ label: 'Compendium', href: '/compendium' }, ...breadcrumbs]
          : undefined
      }
    />
  );
}
