import React from 'react';

import { formatCBills } from '@/types/campaign/Money';

/** The price of an order, and whether the campaign can pay it. */
export function OrderPrice({
  price,
  funds,
  testId,
}: {
  readonly price: number;
  readonly funds: number;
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
    </p>
  );
}
