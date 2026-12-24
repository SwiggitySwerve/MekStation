import type React from 'react';

import { Notice } from '@/components/ui';

export function MissionRefitReturnStatus({
  customizerResult,
}: {
  readonly customizerResult: string | null;
}): React.ReactElement | null {
  if (customizerResult !== 'saved') return null;

  return (
    <Notice tone="success" data-testid="mission-readiness-refit-return-status">
      Refit order saved. Deployment validation refreshed for the selected unit.
    </Notice>
  );
}
