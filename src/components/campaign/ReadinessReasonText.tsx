/** Why a unit cannot go, or what to know first, with a sign beside the color. */
import type { ReactElement } from 'react';

import type { IMissionReadinessReason } from '@/lib/campaign/readiness/missionReadinessProjection';

import { AppIcon } from '@/components/ui/AppIcon';

export function ReadinessReasonText({
  severity,
  message,
}: Pick<IMissionReadinessReason, 'severity' | 'message'>): ReactElement {
  const blocks = severity === 'blocker';
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs ${blocks ? 'text-rose-300' : 'text-amber-300'}`}
    >
      <AppIcon
        name={blocks ? 'close' : 'warning'}
        size="inline"
        aria-hidden="true"
      />
      {message}
    </span>
  );
}
