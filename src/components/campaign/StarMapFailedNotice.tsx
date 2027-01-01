/** A page's word that the star map did not arrive, with another try. */
import React from 'react';

import { Button, Notice } from '@/components/ui';

export function StarMapFailedNotice({
  onRetry,
}: {
  readonly onRetry: () => void;
}): React.ReactElement {
  return (
    <Notice
      action={
        <Button variant="primary" onClick={onRetry}>
          Try Again
        </Button>
      }
    >
      The star map could not be loaded. Check the connection and try again.
    </Notice>
  );
}
