import Link from 'next/link';
/**
 * Breadcrumb Component
 * Hierarchical navigation indicator showing current location in site structure.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

export interface BreadcrumbItem {
  /** Display label for the breadcrumb item */
  label: string;
  /** Navigation href - undefined for current page (renders as non-clickable text) */
  href?: string;
}

export interface BreadcrumbProps {
  /** Array of breadcrumb items from root to current page */
  items: BreadcrumbItem[];
  /** Additional CSS classes */
  className?: string;
}

/** Chevron separator icon */
function ChevronSeparator() {
  return (
    <AppIcon
      name="chevron-right"
      size="inline"
      className="text-text-theme-muted"
    />
  );
}

export function Breadcrumb({
  items,
  className = '',
}: BreadcrumbProps): React.ReactElement {
  if (items.length === 0) {
    return <nav aria-label="Breadcrumb" className="hidden" />;
  }

  return (
    <nav
      aria-label="Breadcrumb"
      className={`flex flex-wrap items-center gap-2 text-sm ${className}`}
    >
      <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          const isClickable = item.href && !isLast;

          return (
            <li key={index} className="flex items-center gap-2">
              {index > 0 && <ChevronSeparator />}
              {isClickable ? (
                <Link
                  prefetch={false}
                  href={item.href!}
                  className="hover:text-accent text-text-theme-secondary max-w-[150px] truncate transition-colors duration-150 sm:max-w-none pointer-coarse:-mx-2 pointer-coarse:px-2 pointer-coarse:py-3 max-sm:pointer-coarse:max-w-[166px]"
                  title={item.label}
                >
                  {item.label}
                </Link>
              ) : (
                <span
                  className={`max-w-[calc(100vw-4rem)] truncate sm:max-w-none ${
                    isLast
                      ? 'text-text-theme-primary font-normal'
                      : 'text-text-theme-secondary'
                  }`}
                  title={item.label}
                  aria-current={isLast ? 'page' : undefined}
                >
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
