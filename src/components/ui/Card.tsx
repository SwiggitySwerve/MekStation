/**
 * Card Component
 * Reusable card container with multiple variants.
 */
import React from 'react';

type CardVariant =
  | 'default'
  | 'dark'
  | 'header'
  | 'interactive'
  | 'gradient'
  | 'accent-left' // 4px colored left border
  | 'accent-bottom'; // Full-width colored bottom bar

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
  header:
    'bg-surface-base/50 border border-border-theme-subtle rounded-xl p-4 sm:p-6',
  interactive:
    'bg-surface-base/30 border border-border-theme-subtle rounded-xl p-4 hover:border-border-theme hover:bg-surface-base/50 transition-all cursor-pointer',
  gradient:
    'bg-surface-base/40 backdrop-blur border border-border-theme-subtle/50 rounded-2xl p-6 transition-all duration-300 hover:border-border-theme hover:bg-surface-base/60 hover:shadow-xl hover:shadow-amber-900/10',
  'accent-left':
    'bg-surface-base/40 border border-border-theme-subtle/50 border-l-4 border-l-amber-500/70 hover:border-l-amber-400 rounded-lg p-4 transition-all hover:bg-surface-base/60',
  'accent-bottom':
    'bg-surface-raised rounded-lg overflow-hidden transition-all hover:shadow-lg',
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

  // For accent-bottom, we wrap children with the bottom bar
  if (variant === 'accent-bottom') {
    return (
      <Component
        className={`${classes} ${className}`}
        onClick={onClick}
        data-testid={testId}
      >
        <div className="p-4">{children}</div>
        <div className="flex h-8 items-center bg-amber-700 px-3">
          {/* Bottom bar content area - can be used for category labels */}
        </div>
      </Component>
    );
  }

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
