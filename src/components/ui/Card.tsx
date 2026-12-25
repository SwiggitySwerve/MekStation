/**
 * Card Component
 * Reusable card container with multiple variants.
 */
import React from 'react';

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

const variantClasses: Record<CardVariant, string> = {
  default:
    'bg-surface-base/50 border border-border-theme-subtle rounded-xl p-4 sm:p-6',
  dark: 'bg-surface-base/30 border border-border-theme-subtle rounded-xl p-4 sm:p-6',
  interactive:
    'bg-surface-base/30 border border-border-theme-subtle rounded-xl p-4 hover:border-border-theme hover:bg-surface-base/50 transition-all cursor-pointer',
  'accent-left':
    'bg-surface-base/40 border border-border-theme-subtle/50 border-l-4 border-l-amber-500/70 hover:border-l-amber-400 rounded-lg p-4 transition-all hover:bg-surface-base/60',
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
    </Component>
  );
}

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
        className={`text-lg font-semibold ${children ? 'mb-4' : ''} flex items-center gap-2 ${titleColorClasses[titleColor]}`}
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
