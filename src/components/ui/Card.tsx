/**
 * Card Component
 * Reusable card container with multiple variants.
 */
import Link from 'next/link';
import React from 'react';

import { AppIcon } from './AppIcon';

type CardVariant = 'default' | 'dark' | 'interactive' | 'accent-left'; // 4px colored left border

interface CardProps {
  children: React.ReactNode;
  variant?: CardVariant;
  className?: string;
  onClick?: () => void;
  as?: 'div' | 'section' | 'article';
  /** Test ID for E2E testing */
  'data-testid'?: string;
}

/**
 * A card that is one press: solid, with the strong edge, an arrowhead at the
 * right, and an edge that turns to the accent under the pointer.
 */
const pressCardClasses =
  'group relative pr-8 bg-surface-base border border-edge-press rounded-box p-4 hover:border-accent hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none transition-colors cursor-pointer';

const variantClasses: Record<CardVariant, string> = {
  default: 'bg-surface-base/50 border border-edge-box rounded-box p-4',
  dark: 'bg-surface-base/30 border border-edge-box rounded-box p-4',
  /** The whole card opens one place. A card that is a link or button: PressCard. */
  interactive: pressCardClasses,
  'accent-left':
    'bg-surface-base/40 border border-edge-box border-l-4 border-l-amber-500/70 hover:border-l-amber-400 rounded-box p-4 transition-all hover:bg-surface-base/60',
};

export function Card({
  children,
  variant = 'default',
  className = '',
  onClick,
  as: Component = 'div',
  'data-testid': testId,
}: CardProps): React.ReactElement {
  const classes = variantClasses[variant];

  return (
    <Component
      className={`${classes} ${className}`}
      onClick={onClick}
      data-testid={testId}
    >
      {children}
      {variant === 'interactive' && <PressArrow />}
    </Component>
  );
}

/** Says "this opens something" on every card that is one press. */
function PressArrow(): React.ReactElement {
  return (
    <AppIcon
      name="chevron-right"
      size="inline"
      className="text-text-theme-secondary group-hover:text-accent group-disabled:text-text-theme-secondary pointer-events-none absolute top-1/2 right-2 -translate-y-1/2"
    />
  );
}

type PressCardProps =
  | ({ readonly href: string } & Omit<
      React.ComponentProps<typeof Link>,
      'href' | 'prefetch'
    >)
  | ({ readonly href?: undefined } & React.ComponentProps<'button'>);

/** A card that is one link (`href`) or one button. Nothing in it is pressed by itself. */
export function PressCard({
  className = '',
  children,
  ...props
}: PressCardProps): React.ReactElement {
  const classes = `${pressCardClasses} ${className}`;
  if (props.href !== undefined)
    return (
      <Link prefetch={false} {...props} className={classes}>
        {children}
        <PressArrow />
      </Link>
    );
  return (
    <button
      type="button"
      {...props}
      className={`${classes} disabled:hover:border-edge-press disabled:hover:bg-surface-base flex flex-col text-left`}
    >
      {children}
      <PressArrow />
    </button>
  );
}

/**
 * The link in the title of a `Card variant="interactive"` that also holds other
 * controls: it covers the card, so a press anywhere follows it and the focus
 * ring goes round the card. The other controls lie above it (`relative z-10`).
 */
export const cardLinkClasses =
  'after:absolute after:inset-0 after:rounded-box focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent';

// Card section title - can be used standalone or with children
interface CardSectionProps {
  children?: React.ReactNode;
  title: string;
  titleColor?: 'white' | 'amber' | 'cyan' | 'rose' | 'emerald' | 'violet';
  icon?: React.ReactNode;
  className?: string;
  /** If true, renders as a standalone card. Otherwise just renders title + children inline */
  asCard?: boolean;
}

const titleColorClasses: Record<string, string> = {
  white: 'text-text-theme-primary',
  amber: 'text-accent',
  cyan: 'text-cyan-400',
  rose: 'text-rose-400',
  emerald: 'text-emerald-400',
  violet: 'text-violet-400',
};

export function CardSection({
  children,
  title,
  titleColor = 'white',
  icon,
  className = '',
  asCard = false,
}: CardSectionProps): React.ReactElement {
  const content = (
    <>
      <h3
        className={`text-card ${children ? 'mb-4' : ''} flex items-center gap-2 ${titleColorClasses[titleColor]}`}
      >
        {icon}
        {title}
      </h3>
      {children}
    </>
  );

  if (asCard) {
    return <Card className={className}>{content}</Card>;
  }

  return <div className={className}>{content}</div>;
}
