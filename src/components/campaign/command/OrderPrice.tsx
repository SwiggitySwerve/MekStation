import React from 'react';

import { formatCBills } from '@/types/campaign/Money';

/** The price of an order, and whether the campaign can pay it. */
export function OrderPrice({
  price,
  funds,
  employerShare = 0,
  testId,
}: {
  readonly price: number;
  readonly funds: number;
  /** The part of the full price the employer pays, 0 to 1; not in `price`. */
  readonly employerShare?: number;
  readonly testId: string;
}): React.ReactElement {
  return (
    <p
      id={testId}
      className={`text-sm ${price > funds ? 'text-red-400' : 'text-text-theme-secondary'}`}
      data-testid={testId}
    >
      {price === 0 ? 'No charge' : formatCBills(price)}
      {price > funds ? ' (not enough funds)' : ''}
      {employerShare > 0 && (
        <span className="text-text-theme-secondary block text-xs">
          Employer pays {Math.round(employerShare * 100)}%
        </span>
      )}
    </p>
  );
}
