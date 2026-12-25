import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

/** Heat the unit has made this turn that the Heat phase still has to add. */
export function HeatToCome({
  amount,
  className = 'text-amber-600 dark:text-amber-400',
}: {
  readonly amount: number;
  readonly className?: string;
}): React.ReactElement | null {
  if (amount <= 0) return null;
  const label = `${amount} heat still to come this turn`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex items-center gap-0.5 text-sm font-semibold whitespace-nowrap tabular-nums ${className}`}
      data-testid="heat-to-come"
    >
      +{amount}
      <AppIcon name="flame" className="size-3.5" />
    </span>
  );
}
