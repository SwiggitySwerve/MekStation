import Link from 'next/link';
import React from 'react';

const variants = {
  primary: 'bg-accent hover:bg-accent-hover text-on-accent border-transparent',
  secondary:
    'bg-surface-raised hover:bg-border-theme border-border-theme text-text-theme-primary',
} as const;

/** A link to another campaign screen that looks like a `Button`. */
export function CampaignLinkButton({
  variant = 'secondary',
  className = '',
  ...props
}: React.ComponentPropsWithRef<typeof Link> & {
  readonly variant?: keyof typeof variants;
}): React.ReactElement {
  return (
    <Link
      {...props}
      className={`focus-visible:ring-text-theme-primary inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11 ${variants[variant]} ${className}`}
    />
  );
}
