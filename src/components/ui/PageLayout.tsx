import Link from 'next/link';
/**
 * PageLayout Component
 * Consistent page layout wrapper with optional back navigation.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { Breadcrumb, BreadcrumbItem } from './Breadcrumb';
import { Button, buttonClasses } from './Button';
import { Notice } from './Notice';

interface PageLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  maxWidth?: 'default' | 'narrow' | 'wide' | 'full';
  /** Breadcrumb navigation - when provided, replaces backLink */
  breadcrumbs?: BreadcrumbItem[];
  /** The page has its own way back on a phone, so the breadcrumbs stay away. */
  hideBreadcrumbsOnPhone?: boolean;
  /** Back link - can be object for Link or string href. Ignored when breadcrumbs are provided. */
  backLink?: string | { href: string; label: string };
  /** Label for back link when backLink is a string */
  backLabel?: string;
  /** Callback for custom back navigation (e.g., state change instead of route) */
  onBack?: () => void;
  backTestId?: string;
  headerContent?: React.ReactNode;
  'data-testid'?: string;
}

const maxWidthClasses: Record<string, string> = {
  default: 'max-w-7xl',
  narrow: 'max-w-5xl',
  wide: 'max-w-screen-2xl',
  full: 'max-w-full',
};

export function PageLayout({
  children,
  title,
  subtitle,
  maxWidth = 'default',
  breadcrumbs,
  hideBreadcrumbsOnPhone = false,
  backLink,
  backLabel = 'Back',
  onBack,
  backTestId,
  headerContent,
  'data-testid': testId,
}: PageLayoutProps): React.ReactElement {
  // Normalize backLink
  const normalizedBackLink =
    typeof backLink === 'string'
      ? { href: backLink, label: backLabel }
      : backLink;

  const BackIcon = () => (
    <AppIcon name="arrow-left" size="inline" className="mr-2" />
  );

  const showBackLink = !breadcrumbs && (normalizedBackLink || onBack);

  return (
    <div
      className="bg-surface-deep min-h-screen px-4 py-6 sm:px-6"
      data-testid={testId}
    >
      <div className={`${maxWidthClasses[maxWidth]} mx-auto`}>
        {/* Breadcrumb navigation - replaces backLink when provided */}
        {breadcrumbs && breadcrumbs.length > 0 && (
          <Breadcrumb
            items={breadcrumbs}
            className={`mb-4 ${hideBreadcrumbsOnPhone ? 'max-sm:hidden' : ''}`}
          />
        )}

        {/* Back navigation - only shown when no breadcrumbs, button if onBack provided, Link otherwise */}
        {showBackLink &&
          (onBack ? (
            <button
              onClick={onBack}
              data-testid={backTestId}
              className="text-text-theme-secondary hover:text-accent mb-3 inline-flex min-h-8 items-center transition-colors pointer-coarse:min-h-11"
            >
              <BackIcon />
              {normalizedBackLink?.label || backLabel}
            </button>
          ) : (
            normalizedBackLink && (
              <Link
                prefetch={false}
                href={normalizedBackLink.href}
                className="text-text-theme-secondary hover:text-accent mb-3 inline-flex min-h-8 items-center transition-colors pointer-coarse:min-h-11"
              >
                <BackIcon />
                {normalizedBackLink.label}
              </Link>
            )
          ))}

        {/* Header */}
        <div className="mb-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1
                className="text-text-theme-primary mb-1 text-3xl font-bold [overflow-wrap:anywhere]"
                data-testid="page-title"
              >
                {title}
              </h1>
              {subtitle && (
                <p className="text-text-theme-secondary">{subtitle}</p>
              )}
            </div>
            {headerContent}
          </div>
        </div>

        {children}
      </div>
    </div>
  );
}

/** A page that cannot be shown, with the way back. */
export function PageError({
  title = 'Error',
  message,
  backLink,
  backLabel = 'Go Back',
  onRetry,
}: {
  title?: string;
  message: string;
  backLink?: string;
  backLabel?: string;
  /** Offers Try Again: the page may exist, only loading it failed. */
  onRetry?: () => void;
}): React.ReactElement {
  return (
    <div className="bg-surface-deep flex min-h-screen items-center justify-center p-8">
      <Notice
        title={title}
        asPageHeading
        className="max-w-md"
        action={
          (backLink || onRetry) && (
            <div className="flex flex-wrap gap-2">
              {backLink && (
                <Link
                  prefetch={false}
                  href={backLink}
                  className={buttonClasses()}
                >
                  {backLabel}
                </Link>
              )}
              {onRetry && (
                <Button variant="primary" onClick={onRetry}>
                  Try Again
                </Button>
              )}
            </div>
          )
        }
      >
        <p>{message}</p>
      </Notice>
    </div>
  );
}
