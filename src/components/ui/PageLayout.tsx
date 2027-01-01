import Link from 'next/link';
/**
 * PageLayout Component
 * Consistent page layout wrapper with optional back navigation.
 */
import React, { useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { useMediaQuery } from '@/utils/responsive';

import { Breadcrumb, BreadcrumbItem } from './Breadcrumb';
import { Button, buttonClasses } from './Button';
import { Notice } from './Notice';

interface PageLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  /** `narrow` is for forms and reading; lists and cards use the whole frame. */
  maxWidth?: 'default' | 'narrow';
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
  /**
   * For a page whose own state stands right under the header. On a phone the
   * title takes two lines until it is opened, with less space below. Header
   * content that gets a row of its own fills it; from 768 px the title makes
   * room for it instead, and a long title is one size smaller below 1280 px.
   */
  compact?: boolean;
  'data-testid'?: string;
}

/** Title of a page that draws its own header inside a `PageFrame`. */
export const pageTitleClasses = 'text-text-theme-primary text-page';

interface PageFrameProps extends React.ComponentPropsWithRef<'div'> {
  /** `narrow` is for forms and reading; lists and cards use the whole frame. */
  width?: 'default' | 'narrow';
}

/**
 * The edges of a page. One frame for every page, so the title never moves from
 * page to page; a narrow page ends sooner on the right.
 */
export function PageFrame({
  width = 'default',
  className = '',
  children,
  ...props
}: PageFrameProps): React.ReactElement {
  return (
    <div className={`page-edges py-6 ${className}`} {...props}>
      <div className={width === 'narrow' ? 'max-w-5xl' : undefined}>
        {children}
      </div>
    </div>
  );
}

/** More characters than this rarely fit two lines of a phone at page size. */
const LONG_TITLE = 40;

/**
 * A title of two lines on a phone. While words are cut, the heading is a
 * button that opens the whole title. Other widths always show all of it.
 */
function CompactTitle({
  title,
  type,
}: {
  title: string;
  /** The type of the heading, which a button does not take over. */
  type: string;
}): React.ReactElement {
  const words = useRef<HTMLSpanElement>(null);
  // The same width as the `max-sm:` classes.
  const phone = useMediaQuery('(width < 40rem)');
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  const folds = phone && cut;
  useEffect(() => {
    // An open title hides nothing, so it cannot tell whether it would be cut.
    if (open) return;
    let done = false;
    const measure = (): void => {
      const text = words.current;
      // The font can arrive after the title was opened.
      if (text && !done) setCut(text.scrollHeight > text.clientHeight + 1);
    };
    measure();
    // A cut title keeps its height when the font arrives.
    void document.fonts?.ready.then(measure);
    const observer = new ResizeObserver(measure);
    if (words.current) observer.observe(words.current);
    return () => {
      done = true;
      observer.disconnect();
    };
  }, [folds, open]);

  const text = (
    <span
      ref={words}
      className={`block min-w-0 grow ${open ? '' : 'max-sm:line-clamp-2'}`}
    >
      {title}
    </span>
  );
  if (!folds) return text;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className={`${type} focus-visible:ring-accent focus-visible:ring-offset-surface-deep rounded-control flex w-full items-end gap-2 p-0 text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none`}
    >
      {text}
      <AppIcon
        name={open ? 'chevron-up' : 'chevron-down'}
        size="inline"
        className="text-text-theme-secondary mb-1 shrink-0"
      />
    </button>
  );
}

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
  compact = false,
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
  const titleType =
    compact && title.length > LONG_TITLE
      ? 'text-page max-xl:text-section'
      : 'text-page';

  return (
    <PageFrame
      width={maxWidth}
      className="bg-surface-deep min-h-screen"
      data-testid={testId}
    >
      {/* Breadcrumb navigation - replaces backLink when provided */}
      {breadcrumbs && breadcrumbs.length > 0 && (
        <Breadcrumb
          items={breadcrumbs}
          className={`mb-2 min-h-8 ${hideBreadcrumbsOnPhone ? 'max-sm:hidden' : ''}`}
        />
      )}

      {/* Back navigation - only shown when no breadcrumbs, button if onBack provided, Link otherwise */}
      {showBackLink &&
        (onBack ? (
          <button
            onClick={onBack}
            data-testid={backTestId}
            className="text-text-theme-secondary hover:text-accent mb-2 inline-flex min-h-8 items-center p-0 transition-colors pointer-coarse:min-h-11"
          >
            <BackIcon />
            {normalizedBackLink?.label || backLabel}
          </button>
        ) : (
          normalizedBackLink && (
            <Link
              prefetch={false}
              href={normalizedBackLink.href}
              className="text-text-theme-secondary hover:text-accent mb-2 inline-flex min-h-8 items-center transition-colors pointer-coarse:min-h-11"
            >
              <BackIcon />
              {normalizedBackLink.label}
            </Link>
          )
        ))}

      {/* Header */}
      <div className={compact ? 'mb-6 max-sm:mb-4' : 'mb-6'}>
        <div
          className={`flex flex-wrap items-start justify-between gap-4${compact ? ' max-sm:gap-y-3' : ''}`}
        >
          <div
            className={compact ? 'min-w-0 grow-[999] md:basis-80' : 'min-w-0'}
          >
            <h1
              className={`text-text-theme-primary ${titleType} mb-1 [overflow-wrap:anywhere]`}
              data-testid="page-title"
            >
              {compact ? (
                <CompactTitle key={title} title={title} type={titleType} />
              ) : (
                title
              )}
            </h1>
            {subtitle && (
              <p className="text-text-theme-secondary">{subtitle}</p>
            )}
          </div>
          {headerContent}
        </div>
      </div>

      {children}
    </PageFrame>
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
