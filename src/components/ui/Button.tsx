/**
 * Button Component
 * Reusable button component with multiple variants and states.
 */
import React, { useId } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { CONTROL_HEIGHT } from './controlSize';

/**
 * What the button means, never how loud it should look:
 * - `primary`: the next step, one on a screen.
 * - `secondary`: everything else that does something.
 * - `ghost`: quiet, for Back, Cancel and Leave.
 * - `danger`: loses something. Opens a question.
 * - `danger-confirm`: the answer to that question, only inside the question.
 */
export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'danger-confirm';

interface ButtonProps extends React.ComponentPropsWithRef<'button'> {
  variant?: ButtonVariant;
  /** Has no effect: every button has one size. Do not write it in new code. */
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

/**
 * Shared disabled style of every button without a fill: a faint solid border,
 * no fill, dimmed text, `not-allowed` cursor and no hover change. Never
 * dashed: a dashed border means "empty slot to fill" in Critical Slots.
 */
export const disabledButtonClasses =
  'disabled:border disabled:border-solid disabled:border-border-theme disabled:bg-transparent disabled:text-text-theme-secondary/60 disabled:opacity-100 disabled:shadow-none disabled:cursor-not-allowed';

/** A filled button that is off keeps its shape, with the fill dimmed. */
const disabledFilled =
  'disabled:opacity-100 disabled:shadow-none disabled:cursor-not-allowed disabled:text-text-theme-primary/70';

const variantClasses: Record<ButtonVariant, string> = {
  primary: `bg-accent hover:bg-accent-hover text-on-accent border-transparent disabled:bg-accent/25 ${disabledFilled}`,
  secondary: `bg-transparent hover:bg-surface-raised border-border-theme-strong/60 text-text-theme-primary ${disabledButtonClasses}`,
  ghost:
    'bg-transparent hover:bg-surface-raised/50 text-text-theme-secondary hover:text-text-theme-primary border-transparent disabled:bg-transparent disabled:text-text-theme-secondary/60 disabled:opacity-100 disabled:cursor-not-allowed',
  danger: `bg-transparent hover:bg-red-950/40 border-red-500/70 text-danger ${disabledButtonClasses}`,
  'danger-confirm': `bg-red-600 hover:bg-red-500 text-white border-transparent disabled:bg-red-600/30 ${disabledFilled}`,
};

/**
 * The look of a button, also for a link that stands among buttons. The
 * height comes from `controlSize`.
 */
export function buttonClasses(variant: ButtonVariant = 'secondary'): string {
  return `inline-flex ${CONTROL_HEIGHT} items-center justify-center gap-2 rounded-md border px-3 py-1 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-text-theme-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-deep focus-visible:outline-none ${variantClasses[variant]}`;
}

export function Button({
  children,
  variant = 'secondary',
  size: _size,
  isLoading = false,
  leftIcon,
  rightIcon,
  disabled,
  fullWidth = false,
  className = '',
  ...props
}: ButtonProps): React.ReactElement {
  const widthClass = fullWidth ? 'w-full' : '';

  return (
    <button
      className={`${buttonClasses(variant)} ${widthClass} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <AppIcon name="loader" size="inline" className="animate-spin" />
      ) : (
        leftIcon
      )}
      {children}
      {!isLoading && rightIcon}
    </button>
  );
}

// Pagination button group helper
interface PaginationButtonsProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export function PaginationButtons({
  currentPage,
  totalPages,
  onPageChange,
}: PaginationButtonsProps): React.ReactElement | null {
  const pageId = useId();
  if (totalPages <= 1) return null;

  return (
    <div className="flex items-center justify-center gap-2">
      <Button
        onClick={() => onPageChange(1)}
        disabled={currentPage === 1}
        aria-describedby={pageId}
      >
        First
      </Button>
      <Button
        onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        disabled={currentPage === 1}
        aria-describedby={pageId}
      >
        Prev
      </Button>
      <span id={pageId} className="text-text-theme-secondary px-2 text-sm">
        Page {currentPage} of {totalPages}
      </span>
      <Button
        onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
        disabled={currentPage === totalPages}
        aria-describedby={pageId}
      >
        Next
      </Button>
      <Button
        onClick={() => onPageChange(totalPages)}
        disabled={currentPage === totalPages}
        aria-describedby={pageId}
      >
        Last
      </Button>
    </div>
  );
}

export default Button;
