import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

/**
 * Marks an order button whose order cannot be given as drafted. The reason is
 * in the button's tooltip and accessible name, never as words on it.
 */
export function RefusedMark(): React.ReactElement {
  return (
    <AppIcon
      name="warning"
      size="inline"
      className="text-tactical-warning pointer-events-none absolute top-0 right-0"
      data-testid="order-refused"
      aria-hidden="true"
    />
  );
}
